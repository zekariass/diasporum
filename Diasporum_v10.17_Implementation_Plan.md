# Diasporum v10.17 — Implementation Plan

**Status:** Planned  
**Date:** 2026-11-29  
**Companion documents:**  
- `Diasporum_v10.17_System_Design.md`  
- `Diasporum_v10.17_DB_Migration_Design.md`

---

## Overview

This plan is split into five independently testable stages that follow the
sequence defined in the system design. Each stage has explicit done criteria.
Stages 1–3 (backend + DB) should be completed and verified before Stage 4 (mobile)
begins. Stage 5 (retire old screens) must come last.

**Verification commands:**
```bash
# Backend
cd diasporum-backend && ./mvnw verify

# Mobile
cd diasporum-mobile && npx expo lint && npx tsc --noEmit
```

---

## Stage 1 — Database migration (V62)

**Goal:** Introduce `category_code` column, deactivate legacy categories, insert
canonical categories for all active countries.

### Tasks

**1.1 — Write V62 migration**  
File: `diasporum-backend/src/main/resources/db/migration/V62__feed_category_taxonomy_refactor.sql`  
Content: Exactly as specified in `Diasporum_v10.17_DB_Migration_Design.md` §2.

**1.2 — Update seed_categories.sql**  
File: `seed_categories.sql` (repo root)  
- Replace the `_seed_country_cats` INSERT block with the 9 canonical categories
- Add `category_code` UPDATE after insertion
- Remove old subject-based slugs from the seed
- Verify idempotency by running twice against a local dev DB

**1.3 — Regenerate canonical SQL files**  
```bash
./mvnw test -Dtest=FreshInstallSchemaEquivalenceTest -Ddiasporum.schema.export=true
```
Commit the regenerated `Diasporum_v10.16/` SQL files.

**1.4 — Run and verify**  
```bash
./mvnw verify
```
Check the advisory NOTICE from V62's DO block confirms expected row counts.

**Done criteria:**
- `./mvnw verify` passes
- `FreshInstallSchemaEquivalenceTest` passes
- 9 canonical category codes × active country count rows exist in `country_categories`
- Legacy categories have `is_active = false`
- Historical posts with old category_id still resolve

---

## Stage 2 — Backend: Taxonomy API extension

**Goal:** Extend `TaxonomyApi.CategoryView` and the category endpoint to return
all fields needed by the frontend (iconKey, description, colorToken, sortOrder,
categoryCode).

### Tasks

**2.1 — Extend `TaxonomyApi.CategoryView` record**  
File: `diasporum-backend/src/main/java/com/diasporum/backend/taxonomy/TaxonomyApi.java`

```java
record CategoryView(
    UUID id,
    UUID countryId,
    String name,
    String slug,
    String description,
    String colorToken,
    String iconKey,
    int sortOrder,
    boolean active,
    String categoryCode   // null for legacy subject-based rows
) {}
```

**2.2 — Update `TaxonomyService` queries**  
File: `...taxonomy/internal/application/TaxonomyService.java`

- `categoriesForCountryModule()`: SELECT `cc.description, cc.color_token, cc.icon_key, cc.sort_order, cc.category_code` in addition to existing columns
- `findCategory()`: same extension
- `isCategoryActiveInCountry()`: no change
- Add new method: `findCategoryByCode(UUID countryId, String categoryCode)` returning `Optional<CategoryView>`

**2.3 — Extend `TaxonomyAdminService.createCategory()`**  
File: `...taxonomy/internal/application/TaxonomyAdminService.java`  
Accept and persist `categoryCode` as an optional input.  
Validate: if supplied, must be `UPPER_SNAKE_CASE`, 1–60 chars, not already in use for that country.

**2.4 — Update all callers of `CategoryView`**  
Search for all usages of `TaxonomyApi.CategoryView` in the codebase and update
destructuring if any callers access fields by position (record components).  
Check: `FeedService`, `FeedPublicationService`, events module (uses `country_topic_category_id`).

**2.5 — Write integration test**  
File: `...taxonomy/TaxonomyServiceTest.java` (new or extend existing)  
- Verify GET `/api/v1/taxonomy/categories?countryId=...&module=FEED` returns all 9 canonical categories
- Verify `iconKey`, `colorToken`, `sortOrder`, `categoryCode` are non-null for canonical categories
- Verify `categoryCode` is null for legacy deactivated categories

**Done criteria:**
- `./mvnw verify` passes
- GET `/api/v1/taxonomy/categories` response includes `iconKey`, `colorToken`, `sortOrder`, `categoryCode`
- `findCategoryByCode()` correctly resolves canonical categories

---

## Stage 3 — Backend: Feed service changes

**Goal:** Add event references to the community feed. Add category_code–based
convenience helper. No breaking changes to existing endpoints.

### Tasks

**3.1 — Add `EventsApi.eventSummaries()`**  
File: `diasporum-backend/src/main/java/com/diasporum/backend/events/EventsApi.java`  

```java
/** Batch summaries for feed display — only PUBLISHED events, never DRAFT. */
List<EventSummary> eventSummaries(Collection<UUID> eventIds);

record EventSummary(
    UUID eventId, String title, String description,
    java.time.Instant startsAt, java.time.Instant endsAt,
    String eventMode, String status,
    UUID coverMediaId,
    String organizerDisplayName, UUID organizerAvatarMediaId,
    int rsvpCount, boolean ticketsAvailable
) {}
```

Implement in `EventsApiImpl` using a JdbcTemplate batch query that joins
`events`, `event_media` (for cover), `profiles` (for organizer) and
`event_rsvps` count. The query must only return rows where status is not DRAFT
and the event is not soft-deleted.

**3.2 — Extend `FeedService.FeedItem` / `FeedPayload`**  
File: `...feed/internal/application/FeedService.java`

- Add `itemType` field to `FeedItem` (or use existing `contentType`) to
  distinguish `FEED_POST` from `EVENT_REFERENCE`
- Add `EventSummary eventSummary` to `FeedPayload`

**3.3 — Extend `FeedService.communityFeed()`**  
File: `...feed/internal/application/FeedService.java`

Extend the community feed query to union event references:

```sql
-- Events eligible for community (organising community or SELECTED_COMMUNITIES)
SELECT
    'EVENT_REFERENCE:' || e.id  AS item_id,
    'EVENT_REFERENCE'           AS content_type,
    'events'                    AS source_module,
    e.id                        AS source_id,
    e.community_id,
    GREATEST(e.created_at, e.updated_at) AS published_at,
    NULL::uuid                  AS category_id,
    NULL::text                  AS category_name
FROM events e
LEFT JOIN event_listing_communities elc
       ON elc.event_id = e.id AND elc.community_id = :communityId
WHERE (e.community_id = :communityId OR elc.community_id = :communityId)
  AND e.status IN ('PUBLISHED','CANCELLED','COMPLETED')
  AND e.deleted_at IS NULL
ORDER BY published_at DESC
```

After the initial pagination query resolves event IDs, call
`eventsApi.eventSummaries(eventIds)` to populate the payload.

**Cursor pagination note:** The existing cursor encodes `(published_at, id)`.
Extend cursor encoding to include `item_type` prefix so event and post cursors
are distinct. The cursor is opaque to clients — no breaking change.

**3.4 — Filtering: category filter must skip event items**  
When `categoryId` is supplied to `communityFeed()`, the event UNION branch is
omitted (events are not categorised in the same system).

**3.5 — Write integration tests**  
File: `...feed/FeedServiceEventIntegrationTest.java`  
- Published event in community appears in `communityFeed()` as EVENT_REFERENCE
- DRAFT event does not appear
- Cancelled event appears with status CANCELLED in payload
- Event from `event_listing_communities` appears in community feed
- categoryId filter removes event items from results

**Done criteria:**
- `./mvnw verify` passes
- `communityFeed()` returns EVENT_REFERENCE items for eligible events
- Existing feed tests unchanged and passing

---

## Stage 4 — Mobile: Category-driven feed UI

**Goal:** Replace all hardcoded category lists in the mobile app with
backend-driven data from the taxonomy API.

### Tasks

**4.1 — Taxonomy hook: `useCategories`**  
File: `diasporum-mobile/src/features/feed/hooks/use-categories.ts`  

```typescript
interface CategoryConfig {
  id: string;
  countryId: string;
  name: string;
  slug: string;
  description: string | null;
  colorToken: string;
  iconKey: string;
  sortOrder: number;
  active: boolean;
  categoryCode: string | null;
}

function useCategories(countryId: string | null, module: string): {
  categories: CategoryConfig[];
  loading: boolean;
  error: Error | null;
}
```

Calls `GET /api/v1/taxonomy/categories?countryId={id}&module=FEED`.
Memoised on `countryId` — re-fetches when active community changes.

**4.2 — Update `CategoryView` type in feed-types.ts**  
File: `diasporum-mobile/src/features/feed/types/feed-types.ts`  

```typescript
export interface CategoryView {
  id: string;
  countryId: string;
  name: string;
  slug: string;
  description: string | null;
  colorToken: string;
  iconKey: string;
  sortOrder: number;
  active: boolean;
  categoryCode: string | null;
}
```

**4.3 — Refactor FeatureNav → CategoryFilterBar**  
File: `diasporum-mobile/src/features/feed/components/category-filter-bar.tsx`
(new component, replaces `feature-nav.tsx`)

- Renders "All" chip (no filter) + one chip per category from `useCategories()`
- Chip uses `iconKey` from category config (renders via Ionicons)
- Selected chip: brand primary tint
- Passes `selectedCategoryId` up to parent via `onSelect(categoryId | null)`
- Renders route chips (Clips, Events, Businesses) as fixed separate group at end
- Loading state: skeleton chips
- Error state: static fallback with "All" only

Update `home-feed-screen.tsx` to pass `selectedCategoryId` to `useFeed()`.
Remove import of old `feature-nav.tsx` (do not delete yet — see Stage 5).

**4.4 — Refactor CreateSheet**  
File: `diasporum-mobile/src/shared/components/create-sheet.tsx`

- Fetch categories from `useCategories(countryId, 'FEED')`
- Render one option card per category (sorted by `sort_order`)
- Navigate to `/(app)/posts/create?categoryCode={categoryCode}` for standard categories
- Navigate to `/(app)/posts/create?categoryCode=POLL` for POLL (composer detects and shows poll form)
- Keep Reel as a fixed additional option (not a category): `/(app)/reels/create`
- Keep "Create Ad" link at bottom (unchanged)
- Loading state: skeleton grid
- Error state: show static fallback options (GENERAL + POLL + Reel)
- Remove the hardcoded `OPTIONS` array

**4.5 — Refactor create-post-screen.tsx**  
File: `diasporum-mobile/src/features/feed/screens/create-post-screen.tsx`

- Accept `categoryCode` URL param (in addition to existing `mode` param for
  backward compatibility with any existing deep links — map `mode=help` to
  `categoryCode=HELP`, `mode=poll` to `categoryCode=POLL`)
- Fetch categories from `useCategories(countryId, 'FEED')`
- Pre-select the category matching `categoryCode`
- Allow user to change category within the composer via a category picker
- If `categoryCode=POLL`: render poll form (existing `poll-form.tsx`)
- For all other codes: render standard composer
- Submit with resolved `categoryId` from selected category
- Remove the `mode=help` branch that creates COMMUNITY_HELP post_type

**4.6 — Add EventCard component**  
File: `diasporum-mobile/src/features/feed/components/event-card.tsx`

```typescript
interface EventCardProps {
  eventSummary: EventSummary;
  onPress: () => void;
}
```

Renders:
- Cover image (using existing `MediaImage` pattern)
- Event title (bold, 2-line max)
- Short description (3-line max, truncated)
- Date/time (formatted, timezone-aware)
- Event mode badge (In Person / Online)
- Organiser avatar + name
- RSVP count
- Status badge (CANCELLED, COMPLETED)
- "View event" action button → calls `onPress`

**4.7 — Wire EventCard into PostItem / FeedList**  
File: `diasporum-mobile/src/features/feed/components/post-item.tsx`

When `item.contentType === 'EVENT_REFERENCE'`:
- Render `<EventCard>` instead of standard post card
- `onPress` navigates to `/(app)/events/{item.sourceId}`

**4.8 — Update MARKET_MODULES**  
File: `diasporum-mobile/src/core/session/community-capabilities.ts`

```typescript
export const MARKET_MODULES: readonly CommunityModuleKey[] = [
  "SHOP_MARKETPLACE",
  "BUSINESS_DIRECTORY",
];
```

**4.9 — Update Market Hub sections**  
File: `diasporum-mobile/src/features/marketplace/hooks/use-market-hub.ts`

Remove `SECTION_DEFS` entries for: `jobs`, `services`, `properties`, `vehicles`,
`spare-bag`. Keep only `shop` and `businesses`.

**4.10 — Type-check and lint**  
```bash
npx expo lint && npx tsc --noEmit
```

**Done criteria:**
- CategoryFilterBar renders with backend-sourced categories
- CreateSheet renders with backend-sourced categories
- Composer pre-selects category by code
- EventCard renders correctly for EVENT_REFERENCE items
- Market Hub shows only Shopping and Business Directory sections
- `npx expo lint && npx tsc --noEmit` passes

---

## Stage 5 — Retire obsolete routes and screens

**Goal:** Remove standalone navigation to Jobs, Properties, Vehicles, Spare Bag
and Services. Verify no dangling references.

### Tasks

**5.1 — Audit all references to retired routes**  
Search for all occurrences of:
```
/(app)/jobs
/(app)/properties
/(app)/vehicles
/(app)/spare-bag
/(app)/services
```
in the mobile `src/` directory. Verify each reference is either:
- In a file being deleted, OR
- In a navigation reference that can be safely removed (no longer needed)

**5.2 — Remove route files and screens**  

Directories and files to delete (after reference audit confirms safety):
```
src/app/(app)/jobs/
src/app/(app)/properties/
src/app/(app)/vehicles/
src/app/(app)/spare-bag/
src/app/(app)/services/
```

Associated feature directories (screen/hooks/services/components under features/)
are **not deleted** — their services may be needed for historical data display or
future admin tooling. Only the route files are removed.

Specifically for `feature-nav.tsx`: the `Baggage` route chip and `help`/`poll`
inline tabs are removed in Stage 4. After Stage 4 is complete, `feature-nav.tsx`
can be deleted (it is replaced by `category-filter-bar.tsx`).

**5.3 — Remove retired hub sections from use-market-hub.ts**  
Already done in Stage 4 (§4.9) — verify.

**5.4 — Update `communityModuleForPath()`**  
File: `diasporum-mobile/src/core/session/community-capabilities.ts`  
Remove path mappings for `/properties`, `/vehicles`, `/jobs`, `/spare-bag`,
`/services`.

**5.5 — Update FEATURE_MODULE_KEYS**  
File: `diasporum-mobile/src/core/session/community-capabilities.ts`  
Remove entries: `property`, `vehicle`, `"spare-bag"`, `jobs`, `services`  
(These module keys are no longer used as navigation gates — the feed category
system handles them.)

**5.6 — Final lint, typecheck and navigation smoke test**  
```bash
npx expo lint && npx tsc --noEmit
```

**Done criteria:**
- No TypeScript errors
- No broken imports
- Expo Router produces no warnings about missing routes
- Market Hub shows only Shopping + Business Directory
- Feed filter bar shows all 9 categories
- No accessible routes to old standalone screens

---

## Stage 6 — Final validation and documentation

**Goal:** End-to-end validation, test run, documentation updates.

### Tasks

**6.1 — Run full backend test suite**  
```bash
cd diasporum-backend && ./mvnw verify
```
Document actual test results.

**6.2 — Run mobile checks**  
```bash
cd diasporum-mobile && npx expo lint && npx tsc --noEmit
```

**6.3 — Manual smoke tests**  
Walk through the following journeys:
- Publish a GENERAL post, QUESTIONS post, JOB post, PROPERTY post, VEHICLE post
- Publish a POLL
- Filter feed by each category
- Create sheet loads category options dynamically
- Event card appears in feed for a published event
- Tapping event card navigates to event detail screen
- Shopping module fully functional
- Matchmaking / Dating fully functional
- Business Directory fully functional
- Events dedicated experience fully functional

**6.4 — Update AGENTS.md**  
Add V62 to migration notes. Update the "current state" summary.

**6.5 — Commit and tag**  
Commit with message: `feat(v10.17): community-first feed — canonical categories, event feed cards, marketplace retirement`

---

## Dependency map

```
Stage 1 (DB V62)
    └── Stage 2 (Taxonomy API extension)
            └── Stage 3 (Feed event references)
                    └── Stage 4 (Mobile UI)
                            └── Stage 5 (Remove routes)
                                    └── Stage 6 (Validation)
```

Stages 2 and 3 can be developed in parallel (no Java dependency between taxonomy
and feed modules). Stage 3 requires Stage 1 to be applied to the dev database.
Stage 4 requires Stage 2's API changes to be deployed/running locally.

---

## Risk register

| Risk | Likelihood | Mitigation |
|---|---|---|
| Legacy `general` slug conflicts with new GENERAL canonical | Medium | V62 UPDATE handles this — reactivates and sets category_code |
| Historical posts with deactivated category_id appear broken | Low | is_active only gates new posts; existing posts resolve name correctly |
| EventsApi.eventSummaries() performance on large communities | Medium | Add index on events(community_id, status, starts_at) if needed; limit to upcoming + recent events |
| Mobile CreateSheet fetch fails on slow connection | Medium | Fallback to static options (GENERAL + POLL + Reel) in error state |
| ArchUnit flags FeedService accessing events tables directly | High | Use EventsApi.eventSummaries() — do NOT add raw SQL joins from FeedService into events tables |
| Expo Router missing route warnings after route deletion | Low | Verify all router.push() references before deleting route files |

---

## Files to create (new)

| File | Stage |
|---|---|
| `diasporum-backend/.../db/migration/V62__feed_category_taxonomy_refactor.sql` | 1 |
| `diasporum-mobile/src/features/feed/hooks/use-categories.ts` | 4 |
| `diasporum-mobile/src/features/feed/components/category-filter-bar.tsx` | 4 |
| `diasporum-mobile/src/features/feed/components/event-card.tsx` | 4 |

## Files to modify (existing)

| File | Stage | Change summary |
|---|---|---|
| `seed_categories.sql` | 1 | New canonical categories |
| `Diasporum_v10.16/Diasporum_v10_16_*.sql` | 1 | Regenerated by test |
| `TaxonomyApi.java` | 2 | Extended CategoryView record |
| `TaxonomyService.java` | 2 | Extended queries + findCategoryByCode |
| `TaxonomyAdminService.java` | 2 | Accept categoryCode on creation |
| `EventsApi.java` | 3 | Add eventSummaries() |
| `EventsApiImpl.java` | 3 | Implement eventSummaries() |
| `FeedService.java` | 3 | communityFeed() union + FeedItem/FeedPayload extension |
| `feed-types.ts` | 4 | Extended CategoryView; EventSummary type |
| `create-sheet.tsx` | 4 | Dynamic categories |
| `create-post-screen.tsx` | 4 | categoryCode param; remove COMMUNITY_HELP path |
| `post-item.tsx` | 4 | EVENT_REFERENCE rendering |
| `community-capabilities.ts` | 4+5 | MARKET_MODULES; remove retired path mappings |
| `use-market-hub.ts` | 4 | Remove retired sections |
| `home-feed-screen.tsx` | 4 | Wire CategoryFilterBar |
| `feature-nav.tsx` | 4+5 | Replaced by category-filter-bar; deleted in Stage 5 |

## Files to delete (Stage 5)

```
src/app/(app)/jobs/_layout.tsx      (and all screens under jobs/)
src/app/(app)/properties/_layout.tsx
src/app/(app)/vehicles/_layout.tsx
src/app/(app)/spare-bag/_layout.tsx
src/app/(app)/services/_layout.tsx
src/features/feed/components/feature-nav.tsx   (replaced by category-filter-bar)
```
