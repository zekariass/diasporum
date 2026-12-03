-- =============================================================================
-- V62: Feed Category Taxonomy Refactor
--
-- Introduces the contribution-purpose feed category taxonomy:
--   GENERAL, QUESTIONS, HELP, JOB, PROPERTY, VEHICLE, SPARE_BAG, SERVICE, POLL
--
-- Strategy:
--   1. Add nullable category_code column to country_categories.
--   2. Deactivate legacy subject-based categories (is_active = false).
--      Rows are preserved — historical posts reference them via FK.
--   3. Insert canonical category rows for every active country using
--      ON CONFLICT DO NOTHING (idempotent on slug uniqueness).
--   4. Re-activate and tag any pre-existing row whose slug matches a canonical
--      slug (handles 'general' slug collision from seed_categories.sql).
--   5. Insert FEED module mappings for all canonical rows.
--
-- Flyway runs this in a single transaction.
-- Safe to re-run: all mutations are idempotent.
-- =============================================================================

-- =====================================================================
-- 1. ADD category_code COLUMN
-- =====================================================================

ALTER TABLE country_categories
    ADD COLUMN IF NOT EXISTS category_code text
        CHECK (category_code IS NULL
               OR (category_code = upper(trim(category_code))
                   AND length(category_code) BETWEEN 1 AND 60));

COMMENT ON COLUMN country_categories.category_code IS
    'Stable canonical code for contribution-purpose categories '
    '(GENERAL, QUESTIONS, HELP, JOB, PROPERTY, VEHICLE, SPARE_BAG, SERVICE, POLL). '
    'NULL for legacy subject-based rows. Set at creation; never changed.';

CREATE INDEX IF NOT EXISTS ix_country_categories_code
    ON country_categories (country_id, category_code)
    WHERE category_code IS NOT NULL;

-- =====================================================================
-- 2. DEACTIVATE LEGACY SUBJECT-BASED CATEGORIES
--
-- Only touches rows that have no category_code yet (i.e. are not already
-- canonical). Preserves the rows — historical feed_posts.category_id FKs
-- must remain valid.
-- =====================================================================

UPDATE country_categories
SET    is_active   = false,
       updated_at  = now()
WHERE  slug IN (
           'general',
           'housing',
           'immigration-legal',
           'work-career',
           'money-banking',
           'health-wellbeing',
           'education-family',
           'transport-driving',
           'food-culture',
           'events-meetups',
           'language-integration',
           'faith-community',
           'recommendations'
       )
AND    category_code IS NULL;

-- =====================================================================
-- 3. INSERT CANONICAL CATEGORY ROWS
--
-- One row per active country × 9 canonical categories.
-- ON CONFLICT (country_id, slug) DO NOTHING — skips any slug that
-- already exists (e.g. 'general' may have been seeded before).
--
-- color_token values are constrained to the 14-token CHECK set.
-- =====================================================================

CREATE TEMPORARY TABLE _v62_canonical (
    category_code text,
    slug          text,
    name          text,
    description   text,
    color_token   text,
    icon_key      text,
    sort_order    int
);

INSERT INTO _v62_canonical VALUES
 ('GENERAL',   'general',   'General',   'Community discussions and information',                'slate',   'chatbubbles-outline', 1),
 ('QUESTIONS', 'questions', 'Questions', 'Asking questions and requesting information',           'blue',    'help-circle-outline', 2),
 ('HELP',      'help',      'Help',      'Requesting assistance or support from the community',   'teal',    'hand-left-outline',   3),
 ('POLL',      'poll',      'Poll',      'Community polls and votes',                             'amber',   'stats-chart-outline', 4),
 ('JOB',       'job',       'Jobs',      'Employment opportunities and job-related information',  'indigo',  'briefcase-outline',   5),
 ('PROPERTY',  'property',  'Property',  'Accommodation and property information',                'violet',  'home-outline',        6),
 ('VEHICLE',   'vehicle',   'Vehicles',  'Vehicle information and opportunities',                 'cyan',    'car-outline',         7),
 ('SPARE_BAG', 'spare-bag', 'Spare Bag', 'Travel logistics and baggage assistance',               'orange',  'bag-handle-outline',  8),
 ('SERVICE',   'service',   'Services',  'Offering, requesting or recommending services',         'green',   'construct-outline',   9);

INSERT INTO country_categories
    (country_id, name, slug, description, color_token, icon_key,
     sort_order, is_active, category_code, created_at, updated_at)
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
FROM   _v62_canonical v
CROSS JOIN countries c
WHERE  c.is_active = true
ON CONFLICT (country_id, slug) DO NOTHING;

-- =====================================================================
-- 4. RE-ACTIVATE AND TAG PRE-EXISTING ROWS WITH MATCHING SLUGS
--
-- Handles the 'general' slug case: the old row was deactivated in step 2
-- but ON CONFLICT DO NOTHING left it in place. This UPDATE re-activates
-- it and stamps the canonical code, icon and sort_order.
-- name is intentionally NOT overwritten — admins may have customised it.
-- =====================================================================

UPDATE country_categories cc
SET    is_active      = true,
       category_code  = v.category_code,
       color_token    = v.color_token,
       icon_key       = v.icon_key,
       sort_order     = v.sort_order,
       updated_at     = now()
FROM   _v62_canonical v
JOIN   countries c ON c.is_active = true
WHERE  cc.country_id  = c.id
AND    cc.slug        = v.slug
AND    cc.category_code IS DISTINCT FROM v.category_code;

DROP TABLE _v62_canonical;

-- =====================================================================
-- 5. INSERT FEED MODULE MAPPINGS FOR ALL CANONICAL CATEGORIES
-- =====================================================================

INSERT INTO country_category_modules (category_id, module_key)
SELECT cc.id, 'FEED'::category_module
FROM   country_categories cc
WHERE  cc.category_code IN
           ('GENERAL','QUESTIONS','HELP','JOB','PROPERTY',
            'VEHICLE','SPARE_BAG','SERVICE','POLL')
ON CONFLICT DO NOTHING;

-- =====================================================================
-- 6. ADVISORY VERIFY
-- =====================================================================

DO $$
DECLARE
    v_active_countries int;
    v_canonical_rows   int;
    v_feed_mappings    int;
    v_still_active_legacy int;
BEGIN
    SELECT count(*) INTO v_active_countries FROM countries WHERE is_active;
    SELECT count(*) INTO v_canonical_rows
      FROM country_categories WHERE category_code IS NOT NULL AND is_active;
    SELECT count(*) INTO v_feed_mappings
      FROM country_category_modules ccm
      JOIN country_categories cc ON cc.id = ccm.category_id
     WHERE cc.category_code IS NOT NULL AND ccm.module_key = 'FEED';
    SELECT count(*) INTO v_still_active_legacy
      FROM country_categories
     WHERE slug IN ('housing','immigration-legal','work-career','money-banking',
                    'health-wellbeing','education-family','transport-driving',
                    'food-culture','events-meetups','language-integration',
                    'faith-community','recommendations')
       AND is_active = true AND category_code IS NULL;

    RAISE NOTICE 'V62: % active countries | % active canonical rows | % FEED mappings | % legacy rows still active (expected 0)',
        v_active_countries, v_canonical_rows, v_feed_mappings, v_still_active_legacy;

    IF v_still_active_legacy > 0 THEN
        RAISE WARNING 'V62: % legacy subject-based categories are still active — check deactivation step', v_still_active_legacy;
    END IF;
END $$;
