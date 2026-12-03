# Diasporum v10.17 — Database Migration Design

**Status:** Design — awaiting implementation  
**Date:** 2026-11-29  
**Migration:** V62 (next after V61__matchmaking_interact_entitlement.sql)  
**Companion:** Diasporum_v10.17_System_Design.md

---

## 1. Schema inspection baseline

Applied migrations at time of design: V1 through V61.

Key tables affected by this migration:

| Table | Current state | Change |
|---|---|---|
| `country_categories` | 13 subject-based slugs per country | Add `category_code` column; deactivate old rows; insert 9 new canonical rows |
| `country_category_modules` | Existing module mappings | Insert new FEED mappings for new categories |
| `feed_posts` | `post_type` CHECK IN 10 values; `category_id` optional | No schema change — existing constraints remain valid |
| `category_module` enum | IN ('FEED','EVENT','COMMUNITY_HELP') | No change |

No other tables change schema. No tables are dropped.

---

## 2. Migration V62 — full SQL

**File:** `diasporum-backend/src/main/resources/db/migration/V62__feed_category_taxonomy_refactor.sql`

```sql
-- =============================================================================
-- V62: Feed Category Taxonomy Refactor
--
-- Introduces the new contribution-purpose feed category taxonomy:
--   GENERAL, QUESTIONS, HELP, JOB, PROPERTY, VEHICLE, SPARE_BAG, SERVICE, POLL
--
-- Strategy:
--   1. Add category_code column to country_categories (nullable; NULL = legacy).
--   2. Deactivate legacy subject-based categories (is_active = false).
--      These rows are preserved — historical posts reference them via FK.
--   3. Insert new canonical category rows for every active country using
--      ON CONFLICT DO NOTHING (idempotent).
--   4. Insert FEED module mappings for new categories.
--   5. Create a partial index on category_code for fast lookup by code.
--
-- Flyway runs this in a single transaction; no BEGIN/COMMIT wrapper needed.
-- Safe to run against a database that already has the new rows (idempotent).
-- =============================================================================

-- =====================================================================
-- 1. ADD category_code COLUMN
-- =====================================================================

ALTER TABLE country_categories
    ADD COLUMN IF NOT EXISTS category_code text
        CHECK(category_code IS NULL
              OR (category_code = upper(trim(category_code))
                  AND length(category_code) BETWEEN 1 AND 60));

COMMENT ON COLUMN country_categories.category_code IS
    'Stable canonical code for contribution-purpose categories '
    '(GENERAL, QUESTIONS, HELP, JOB, PROPERTY, VEHICLE, SPARE_BAG, SERVICE, POLL). '
    'NULL for legacy subject-based rows. Set at creation; never changed.';

-- Fast lookup by canonical code within a country.
CREATE INDEX IF NOT EXISTS ix_country_categories_code
    ON country_categories(country_id, category_code)
    WHERE category_code IS NOT NULL;

-- =====================================================================
-- 2. DEACTIVATE LEGACY SUBJECT-BASED CATEGORIES
--
-- These slugs were seeded by seed_categories.sql. They must be preserved
-- (historical posts reference them via FK) but must not appear in category
-- pickers for new posts.
--
-- Slugs that map clearly to new canonical categories are recorded in a
-- migration comment but NOT automatically reassigned — post category_id
-- values are immutable; we only add new canonical rows alongside.
-- =====================================================================

UPDATE country_categories
SET    is_active = false,
       updated_at = now()
WHERE  slug IN (
    'general',              -- superseded by GENERAL canonical
    'housing',              -- superseded by PROPERTY canonical
    'immigration-legal',    -- superseded by QUESTIONS / HELP canonical
    'work-career',          -- superseded by JOB canonical
    'money-banking',        -- no direct replacement; general help
    'health-wellbeing',     -- no direct replacement; general help
    'education-family',     -- no direct replacement; general help
    'transport-driving',    -- partially superseded by VEHICLE canonical
    'food-culture',         -- no direct replacement
    'events-meetups',       -- superseded by EVENT_REFERENCE in feed
    'language-integration', -- no direct replacement
    'faith-community',      -- no direct replacement
    'recommendations'       -- superseded by GENERAL / QUESTIONS canonical
)
AND    category_code IS NULL;   -- never touch rows already given a canonical code

-- =====================================================================
-- 3. INSERT CANONICAL CATEGORY ROWS FOR EVERY ACTIVE COUNTRY
--
-- Uses a temporary staging table to hold the canonical definitions.
-- Each row is inserted per active country (ON CONFLICT DO NOTHING).
-- UNIQUE constraint: (country_id, slug) — the slug is the canonical slug.
--
-- color_token values must be in the CHECK set:
--   slate|blue|green|amber|rose|violet|teal|orange|indigo|pink|cyan|lime|red|purple
-- =====================================================================

CREATE TEMPORARY TABLE _v62_canonical_cats (
    category_code text,
    slug          text,
    name          text,
    description   text,
    color_token   text,
    icon_key      text,
    sort_order    int
);

INSERT INTO _v62_canonical_cats VALUES
('GENERAL',   'general',   'General',   'Community discussions and information',               'slate',   'chatbubbles-outline',   1),
('QUESTIONS', 'questions', 'Questions', 'Asking questions and requesting information',          'blue',    'help-circle-outline',   2),
('HELP',      'help',      'Help',      'Requesting assistance or support from the community',  'teal',    'hand-left-outline',     3),
('POLL',      'poll',      'Poll',      'Community polls and votes',                            'amber',   'stats-chart-outline',   4),
('JOB',       'job',       'Jobs',      'Employment opportunities and job-related information', 'indigo',  'briefcase-outline',     5),
('PROPERTY',  'property',  'Property',  'Accommodation and property information',               'violet',  'home-outline',          6),
('VEHICLE',   'vehicle',   'Vehicles',  'Vehicle information and opportunities',                'cyan',    'car-outline',           7),
('SPARE_BAG', 'spare-bag', 'Spare Bag', 'Travel logistics and baggage assistance',              'orange',  'bag-handle-outline',    8),
('SERVICE',   'service',   'Services',  'Offering, requesting or recommending services',        'green',   'construct-outline',     9);

-- Insert one row per active country for each canonical category.
INSERT INTO country_categories
       (country_id, name, slug, description, color_token, icon_key, sort_order,
        is_active, category_code, created_at, updated_at)
SELECT c.id,
       v.name,
       v.slug,
       v.description,
       v.color_token,
       v.icon_key,
       v.sort_order,
       true,
       v.category_code,
       now(),
       now()
FROM   _v62_canonical_cats v
CROSS JOIN countries c
WHERE  c.is_active = true
ON CONFLICT (country_id, slug) DO NOTHING;

-- For countries where the slug already existed (e.g. 'general' was seeded before)
-- and was just deactivated above: re-activate and set the category_code.
-- This handles the case where the old 'general' slug is reused for GENERAL.
UPDATE country_categories cc
SET    is_active      = true,
       category_code  = v.category_code,
       color_token    = v.color_token,
       icon_key       = v.icon_key,
       sort_order     = v.sort_order,
       updated_at     = now()
FROM   _v62_canonical_cats v
JOIN   countries c ON c.is_active = true
WHERE  cc.country_id = c.id
AND    cc.slug       = v.slug
AND    cc.category_code IS DISTINCT FROM v.category_code;

DROP TABLE _v62_canonical_cats;

-- =====================================================================
-- 4. INSERT FEED MODULE MAPPINGS FOR NEW CANONICAL CATEGORIES
--
-- Uses ON CONFLICT DO NOTHING — safe to re-run.
-- =====================================================================

INSERT INTO country_category_modules (category_id, module_key)
SELECT cc.id, 'FEED'::category_module
FROM   country_categories cc
WHERE  cc.category_code IN
           ('GENERAL','QUESTIONS','HELP','JOB','PROPERTY',
            'VEHICLE','SPARE_BAG','SERVICE','POLL')
ON CONFLICT DO NOTHING;

-- =====================================================================
-- 5. VERIFY (advisory — does not block migration)
-- =====================================================================

DO $$
DECLARE
    v_active_countries int;
    v_new_rows        int;
    v_module_rows     int;
BEGIN
    SELECT count(*) INTO v_active_countries FROM countries WHERE is_active;
    SELECT count(*) INTO v_new_rows
      FROM country_categories WHERE category_code IS NOT NULL;
    SELECT count(*) INTO v_module_rows
      FROM country_category_modules ccm
      JOIN country_categories cc ON cc.id = ccm.category_id
     WHERE cc.category_code IS NOT NULL AND ccm.module_key = 'FEED';

    RAISE NOTICE 'V62 verify: % active countries, % canonical category rows, % FEED module mappings',
        v_active_countries, v_new_rows, v_module_rows;

    -- Expect 9 canonical categories × v_active_countries rows (minus any
    -- conflicts if slug was already present before migration).
    IF v_new_rows < v_active_countries THEN
        RAISE WARNING 'V62: fewer canonical rows than active countries — check for slug conflicts';
    END IF;
END $$;
```

---

## 3. Fresh-install canonical SQL update

After applying V62, regenerate the canonical SQL files:

```bash
./mvnw test -Dtest=FreshInstallSchemaEquivalenceTest -Ddiasporum.schema.export=true
```

This regenerates:
- `Diasporum_v10.16/Diasporum_v10_16_strict_clean_install.sql`
- `Diasporum_v10.16/Diasporum_v10_16_full_schema.sql`

(The version in the filename does not need to change — the files reflect the
current applied Flyway state regardless of the v10.16 label.)

---

## 4. seed_categories.sql update

The root `seed_categories.sql` is updated to seed the new canonical categories
instead of the subject-based ones. It remains idempotent.

**Updated seed strategy:**
1. Canonical categories are seeded per active country, referencing the new slugs.
2. Old subject-based slugs are deactivated (mirrors V62).
3. Business categories are unchanged.

The updated seed is for local development and new environments. In production,
V62 performs the same operation automatically via Flyway.

**Key change in seed_categories.sql:**
```sql
-- Replace the _seed_country_cats INSERT block with:
INSERT INTO _seed_country_cats VALUES
('general',   'General',   ..., '{FEED}'),
('questions', 'Questions', ..., '{FEED}'),
('help',      'Help',      ..., '{FEED}'),
('poll',      'Poll',      ..., '{FEED}'),
('job',       'Jobs',      ..., '{FEED}'),
('property',  'Property',  ..., '{FEED}'),
('vehicle',   'Vehicles',  ..., '{FEED}'),
('spare-bag', 'Spare Bag', ..., '{FEED}'),
('service',   'Services',  ..., '{FEED}');
```

After `INSERT INTO country_categories`, also set `category_code`:
```sql
UPDATE country_categories cc
SET    category_code = v.code
FROM   _seed_country_cats v
WHERE  cc.slug = v.slug AND cc.category_code IS NULL;
```

The old subject-based INSERT block is replaced (not appended) since these rows
will be deactivated in V62 anyway.

---

## 5. Impact on existing constraints and triggers

| Object | Impact |
|---|---|
| `trg_feed_post_country_category` | No change — still validates category by country + module |
| `assert_country_category()` function | No change |
| `ck_feed_posts_cta_url` | No change |
| `guard_community_help_parent_post()` trigger | No change — COMMUNITY_HELP post_type still valid |
| UNIQUE(country_id, slug) on country_categories | Respected by ON CONFLICT DO NOTHING |
| `ix_country_categories_active` index | Remains; covers (country_id, is_active, sort_order) |
| New `ix_country_categories_code` index | Added in V62 — covers (country_id, category_code) |

---

## 6. Impact on other tables (none)

The following tables are **not modified** by V62 or any subsequent v10.17 migration:

- `feed_posts` — no column changes; existing FK to `country_categories` unchanged
- `feed_polls` — unchanged
- `community_help_posts` — unchanged; COMMUNITY_HELP post_type preserved
- `job_listings`, `property_listings`, `vehicle_listings` — preserved, not dropped
- `spare_bag_listings`, `spare_bag_match_requests` — preserved
- `service_listings` and related service marketplace tables — preserved
- `events`, `event_listing_communities` — unchanged
- All billing, payments, ads, shopping tables — unchanged
- All matchmaking tables — unchanged

---

## 7. Historical data integrity

### 7.1 Posts with deactivated categories

After V62, `feed_posts` rows with `category_id` pointing to deactivated
subject-based categories remain fully intact.

| Check | Result |
|---|---|
| FK constraint | Valid — rows still exist in `country_categories` |
| `is_active = false` | Only prevents new posts from using that category |
| Display in post card | The category name is still resolved correctly |
| Feed filter by old category_id | Still works (direct id filter) |
| New post creation with old category_id | Blocked by trigger (`assert_country_category` checks `is_active=true`) |

### 7.2 Foreign key audit

```sql
-- Verify no orphaned category references after migration:
SELECT COUNT(*) FROM feed_posts fp
LEFT JOIN country_categories cc ON cc.id = fp.category_id
WHERE fp.category_id IS NOT NULL AND cc.id IS NULL;
-- Expected: 0
```

### 7.3 Event-community mapping

No change to `event_listing_communities`. The feed query extension (backend
service, not SQL migration) uses the existing table without schema changes.

---

## 8. Rollback notes

V62 is additive:
- Adding a nullable column is backward-compatible
- Deactivating category rows is reversible by setting `is_active = true`
- Inserted canonical rows can be deleted if rollback is needed
- Index creation is reversible

There is no irreversible operation in V62. Per project rules, applied migrations
are never modified — rollback means a new V63 that undoes specific changes.

---

## 9. Migration sequence for future countries

When a new country is activated (admin operation), the following must happen:

1. The country row is created (`countries` table, `is_active = true`)
2. Country categories are created (admin UI or admin endpoint) — either:
   - By copying the canonical category set programmatically, OR
   - Via the admin `TaxonomyAdminService.createCategory()` with `category_code` set

A future admin API enhancement could auto-seed canonical categories when a country
is activated. This is not in scope for V62.

The existing `TaxonomyAdminService` manages category creation at runtime.
It must be updated to accept and persist `category_code` as part of category
creation (see backend implementation plan §3.1).

---

## 10. Enum changes

No new enum values are introduced in V62. The `category_module` enum remains
`('FEED','EVENT','COMMUNITY_HELP')`.

If a future version adds a `COMMUNITY_FEED` or separate module distinction, that
would be a new enum value via a separate migration, following the existing
pattern of splitting enum additions across two migrations (V31/V33 pattern).

---

## 11. Validation checklist

Before declaring V62 complete:

- [ ] `./mvnw verify` passes (ArchUnit + all tests)
- [ ] `FreshInstallSchemaEquivalenceTest` passes
- [ ] `./mvnw test -Dtest=FreshInstallSchemaEquivalenceTest -Ddiasporum.schema.export=true` regenerates canonical SQL
- [ ] Canonical SQL files committed
- [ ] Manual check: `SELECT count(*) FROM country_categories WHERE category_code IS NOT NULL` = 9 × (active country count)
- [ ] Manual check: deactivated legacy categories have `is_active = false`
- [ ] Manual check: historical posts with old category_id still display correctly
- [ ] `seed_categories.sql` updated and idempotent (re-run produces 0 new rows)
