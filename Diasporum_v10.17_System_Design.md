# Diasporum v10.17 — System Design: Community-First Feed Refactoring

**Status:** Design — awaiting implementation  
**Date:** 2026-11-29  
**Scope:** Feed category taxonomy, marketplace retirement, event feed integration, navigation refactor  
**Next migration:** V62

---

## 1. Audit findings

This design is grounded in an inspection of the actual repository. Key findings that
directly shape decisions:

### 1.1 Existing category model

`country_categories` stores per-country categories with the following columns:

| Column | Notes |
|---|---|
| `id` uuid PK | |
| `country_id` uuid FK countries | Per-country row |
| `name` text | Display name |
| `slug` text | URL-safe id; UNIQUE(country_id, slug) |
| `description` text | |
| `color_token` text | CHECK IN 14 named tokens |
| `icon_key` text | Ionicons key |
| `sort_order` int | Per-country ordering |
| `is_active` boolean | Enable/disable per country |
| `created_at` / `updated_at` | |

`country_category_modules` maps each category to one or more modules from the
enum `category_module` IN ('FEED', 'EVENT', 'COMMUNITY_HELP').

`feed_posts.category_id` is an optional FK to `country_categories`. A DB trigger
(`trg_feed_post_country_category`) validates that the category belongs to the
correct country and module on every insert/update — this guard stays in place.

### 1.2 Existing seed categories (subject-based)

`seed_categories.sql` seeds 13 practical-life categories per country:
general, housing, immigration-legal, work-career, money-banking, health-wellbeing,
education-family, transport-driving, food-culture, events-meetups,
language-integration, faith-community, recommendations.

These are the categories that must be superseded as *primary* feed categories.
They must be preserved as data because historical posts reference them via FK.

### 1.3 Feed post types

`feed_posts.post_type` CHECK IN:
`'GENERAL','ANNOUNCEMENT','RECOMMENDATION','RESOURCE','WARNING','OPPORTUNITY',
'EVENT_NOTICE','POLL','REEL','COMMUNITY_HELP'`

The `COMMUNITY_HELP` post_type has a mandatory companion row in
`community_help_posts` with a lifecycle (OPEN/PAUSED/RESOLVED/CLOSED/EXPIRED).
This is distinct from the new HELP *category* (see §4.3).

### 1.4 Taxonomy API

`GET /api/v1/taxonomy/categories?countryId={id}&module={module}` returns:
```json
{ "items": [{ "id", "countryId", "name", "slug", "active" }] }
```
This is missing `iconKey`, `description`, `colorToken`, `sortOrder`, `categoryCode`.
The API is extended in this design (see §6.1).

### 1.5 Mobile navigation

**Bottom tabs:** Home (feed), Rooms, +Create, Messages, Profile  
**Market Hub tab** (`/(app)/(tabs)/market.tsx`): Shopping, Jobs, Services, Properties,
Vehicles, Business Directory, Spare Bag  
**Dedicated routes:** `/(app)/jobs`, `/(app)/properties`, `/(app)/vehicles`,
`/(app)/spare-bag`, `/(app)/services`, `/(app)/shop`, `/(app)/businesses`,
`/(app)/events`, `/(app)/matchmaking`

**CreateSheet** (hardcoded): Post, Reel, Help & Offer, Poll  
**FeatureNav** (hardcoded): inline tabs (Feed, Help, Polls) + route chips
(Clips, Events, Businesses, Baggage)

### 1.6 Events community mapping

`event_listing_communities(event_id, community_id)` already maps events to
community audiences for the SELECTED_COMMUNITIES visibility scope. V58 added
`ix_event_listing_communities_community(community_id, event_id)` for community
event feed queries. No new mapping table is needed.

### 1.7 Standalone marketplaces (screens to retire)

| Module | Key tables | Routes to remove |
|---|---|---|
| Jobs | job_listings, job_listing_categories, job_media, job_applications | `/(app)/jobs` |
| Properties | property_listings, property_media | `/(app)/properties` |
| Vehicles | vehicle_listings, vehicle_media, vehicle_saved_searches | `/(app)/vehicles` |
| Spare Bag | spare_bag_listings, spare_bag_match_requests | `/(app)/spare-bag` |
| Services | service_listings, service_leads, service_packages, etc. | `/(app)/services` |

**All tables are preserved. Only the mobile screens are removed.**

---

## 2. Product structure after v10.17

### 2.1 Community Feed (primary experience)

The feed becomes the central Diasporum experience. All content types use the same
standard `feed_posts` row with an appropriate category.

| Category code | Display name | Post type (DB) | Notes |
|---|---|---|---|
| `GENERAL` | General | `GENERAL` | Catch-all discussions |
| `QUESTIONS` | Questions | `GENERAL` | Asking questions |
| `HELP` | Help | `GENERAL` | Requesting assistance |
| `JOB` | Jobs | `GENERAL` | Employment information |
| `PROPERTY` | Property | `GENERAL` | Accommodation information |
| `VEHICLE` | Vehicles | `GENERAL` | Vehicle information |
| `SPARE_BAG` | Spare Bag | `GENERAL` | Travel logistics |
| `SERVICE` | Services | `GENERAL` | Service offers/requests |
| `POLL` | Poll | `POLL` | Uses feed_polls lifecycle |

The `category_code` column (new in V62) provides stable canonical identifiers.
Per-country rows continue to store country-specific display names, icons, ordering
and enabled status — the architecture is unchanged.

### 2.2 Dedicated experiences (preserved)

| Experience | Tab / route | Notes |
|---|---|---|
| Shopping | Market Hub tab, `/(app)/shop` | Fully preserved — out of scope |
| Dating | `/(app)/matchmaking` | Fully preserved — out of scope |
| Events | `/(app)/events` | Preserved + integrated into feed |
| Business Directory | Market Hub tab, `/(app)/businesses` | Fully preserved |

---

## 3. Category architecture

### 3.1 Canonical category codes

Each new primary category has a stable `category_code` value stored on its
`country_categories` row. This decouples the display name (editable per country)
from the code (invariant).

Canonical codes: `GENERAL`, `QUESTIONS`, `HELP`, `JOB`, `PROPERTY`, `VEHICLE`,
`SPARE_BAG`, `SERVICE`, `POLL`

### 3.2 Database changes (V62)

A new column `category_code` is added to `country_categories`. See the DB design
document (`Diasporum_v10.17_DB_Migration_Design.md`) for the full migration SQL.

```
country_categories
  + category_code text NULL   -- NULL for old subject-based rows
                               -- e.g. 'GENERAL', 'JOB', 'POLL'
```

Old subject-based categories (housing, work-career, immigration-legal, etc.) keep
`category_code = NULL` and are **deactivated** by the migration (`is_active = false`).
Historical posts continue to reference them via FK — no broken references.

New canonical categories are **inserted** for every country via the migration
(ON CONFLICT DO NOTHING) with `module_key = 'FEED'`.

### 3.3 Country-specific configuration

Each country continues to have its own `country_categories` row per canonical
category. A country administrator can:
- Change the display name (e.g., translate to local language)
- Change the icon key
- Change the color token
- Reorder categories via `sort_order`
- Disable a category (`is_active = false`)

The `category_code` column is immutable after creation (enforced at application
layer — no need for a DB constraint since it is set only during admin-managed
category creation).

### 3.4 Backend validation unchanged

The existing DB trigger (`trg_feed_post_country_category`) continues to validate
that any supplied `category_id` belongs to the correct country and is active for the
`FEED` module. No trigger changes are required.

The application service (`FeedService.createPost()`) must additionally:
- Reject `post_type = 'COMMUNITY_HELP'` for new standard HELP category posts
  (COMMUNITY_HELP is a legacy post type — new HELP posts use post_type='GENERAL')
- Reject `post_type = 'POLL'` unless a companion `feed_polls` row is being created
  (existing validation — no change)

### 3.5 Seed file update

`seed_categories.sql` is updated to seed the new canonical categories instead of
(or alongside) the old subject-based ones. The old subject-based rows are deactivated.
The seed remains idempotent.

---

## 4. Publishing model

### 4.1 Standard post composer (most categories)

Categories `GENERAL`, `QUESTIONS`, `HELP`, `JOB`, `PROPERTY`, `VEHICLE`,
`SPARE_BAG`, `SERVICE` all use the existing standard post composer
(`create-post-screen.tsx`) with:

- Text body
- Images (`FEED_IMAGE` media)
- Videos (`FEED_VIDEO` media)
- Community audience selection
- Optional title
- Category pre-selected from URL param

No separate forms. No mandatory structured fields. The category badge appears on
the published post card.

The URL param scheme changes from `mode=help|poll` to `categoryCode=GENERAL|HELP|...`.
Poll is a special case (see §4.2).

### 4.2 Poll composer

`categoryCode=POLL` opens the existing poll composer (`poll-form.tsx`).
The post is created via `POST /api/v1/feed/polls` with `categoryId` set to the
country's POLL category id. No change to poll behaviour.

### 4.3 COMMUNITY_HELP post type (legacy)

The existing `COMMUNITY_HELP` post_type (with `community_help_posts` lifecycle
table) is preserved for historical posts. New posts do NOT use it.

The Help & Offer option in the CreateSheet is replaced by the `HELP` category
(post_type='GENERAL'). The old `/community-help` endpoint and backend service
remain to serve historical data and existing deep links — they just won't be
exposed through the UI for new posts.

### 4.4 Event feed integration

Events appear in the community feed as `EVENT_REFERENCE` items alongside standard
posts. They reference the Events domain — no event data is duplicated into
`feed_posts`.

**Feed query extension:** `FeedService.communityFeed()` unions a query over `events`
joined with `event_listing_communities` to include events eligible for the given
community. The union produces a `FeedItem` with `itemType='EVENT_REFERENCE'` and
an event summary payload.

**Payload fields added to `FeedItem` for event references:**
```
eventId, eventTitle, eventDescription, eventStartsAt, eventEndsAt,
eventMode, eventStatus, eventCoverMediaId, organizerSummary, rsvpCount,
ticketsAvailable
```

**No new DB table.** The existing `event_listing_communities` table provides
the community membership. Events are eligible for a community's feed when:
- `events.community_id = :communityId` (organising community), OR
- An `event_listing_communities` row exists for the community (SELECTED_COMMUNITIES scope)

**Event lifecycle handling in feed:**
- PUBLISHED upcoming/recent events: shown normally
- CANCELLED events: shown with CANCELLED badge
- COMPLETED events: shown per existing event visibility rules
- DRAFT events: excluded from feed query
- Deleted / inaccessible events: left-join — null event produces no item

---

## 5. Navigation refactor

### 5.1 Bottom tabs (unchanged)

Home | Rooms | +Create | Messages | Profile — no changes.

### 5.2 Market Hub tab

After refactor, the Market Hub shows only:
- **Shopping** (SHOP_MARKETPLACE module)
- **Business Directory** (BUSINESS_DIRECTORY module)

`MARKET_MODULES` constant is updated to `['SHOP_MARKETPLACE', 'BUSINESS_DIRECTORY']`.

The Market tab remains visible when at least one of these is enabled, as before.

### 5.3 Retired routes

The following routes and their associated screens are removed:

```
/(app)/jobs/            → /(app)/(tabs)/market.tsx hub entry removed
/(app)/properties/      → /(app)/(tabs)/market.tsx hub entry removed
/(app)/vehicles/        → /(app)/(tabs)/market.tsx hub entry removed
/(app)/spare-bag/       → FeatureNav "Baggage" chip removed
/(app)/services/        → /(app)/(tabs)/market.tsx hub entry removed
```

Removal process: verify no remaining references, then delete layout and screen
files. The backend routes for these modules remain (historical API access).

### 5.4 CreateSheet refactor

The CreateSheet options are **dynamically loaded** from the taxonomy API instead of
being hardcoded. The sheet:

1. Fetches categories from `GET /api/v1/taxonomy/categories?countryId={id}&module=FEED`
2. Renders one option per active category, ordered by `sort_order`
3. Navigates to `/(app)/posts/create?categoryCode={code}` for standard categories
4. Navigates to `/(app)/posts/create?categoryCode=POLL` for the Poll category
   (composer detects POLL and shows poll form)
5. Navigates to `/(app)/reels/create` for the Reel option (not a feed category —
   rendered as a fixed additional option)

The CreateSheet retains the ad creation link at the bottom (unchanged).

Loading and error states are displayed while the category fetch completes.

### 5.5 FeatureNav (home feed filter) refactor

The FeatureNav strip is replaced by a **category filter bar** driven by the same
taxonomy API response:

- Each active category renders as a filter chip
- The active chip filters the feed to `categoryId={id}` (or no filter = all categories)
- Chip order respects `sort_order`
- Route destination chips (Clips, Events, Businesses) remain as fixed chip group
  at the right end of the scroll strip

The hardcoded inline tabs (Feed/Help/Polls) are removed. The equivalent content
is discoverable through GENERAL, HELP and POLL category chips.

The existing `communityFeed()` API already accepts a `categoryId` filter param
(`@RequestParam(required = false) UUID categoryId`). No backend change needed for
category-based feed filtering.

---

## 6. Backend and API changes

### 6.1 Taxonomy API extension

**`TaxonomyApi.CategoryView` record — extended fields:**
```java
record CategoryView(
    UUID id,
    UUID countryId,
    String name,
    String slug,
    String description,       // NEW
    String colorToken,        // NEW
    String iconKey,           // NEW
    int sortOrder,            // NEW
    boolean active,
    String categoryCode       // NEW — null for old subject-based rows
) {}
```

**`TaxonomyService.categoriesForCountryModule()` SQL updated** to SELECT the new
columns from `country_categories`.

**`GET /api/v1/taxonomy/categories`** response items include all new fields.
The frontend no longer needs to map slugs to icons locally.

### 6.2 Feed publishing API (no breaking changes)

`POST /api/v1/feed/posts` already accepts `categoryId` and `postType`. No new
endpoint. The only new validation:
- Backend rejects `categoryCode=HELP` posts submitted with `postType=COMMUNITY_HELP`
  (guard: service checks that HELP category code maps to post_type='GENERAL')

### 6.3 Feed query — EVENT_REFERENCE items

`GET /api/v1/feed/community` is extended to include EVENT_REFERENCE items in the
returned `FeedPage.items`. The item shape:

```java
record FeedItem(
    String itemId,          // "EVENT_REFERENCE:<event_uuid>"
    String contentType,     // "EVENT_REFERENCE"
    String sourceModule,    // "events"
    String sourceId,        // event UUID
    // ... existing fields (nulled where not applicable)
    FeedPayload payload     // contains EventSummary
) {}
```

The `FeedPayload` record gains an optional `eventSummary` field:
```java
record EventSummary(
    UUID eventId, String title, String description,
    Instant startsAt, Instant endsAt, String eventMode,
    String status, UUID coverMediaId,
    String organizerDisplayName, UUID organizerAvatarMediaId,
    int rsvpCount, boolean ticketsAvailable
) {}
```

The feed query adds a UNION ALL branch that selects eligible events for the
community, ordered by `starts_at` DESC (using the same cursor-based pagination
slot). Event items participate in the same cursor pagination as post items.

**Cursor pagination:** The opaque cursor encodes `(item_type, timestamp, id)`.
Both posts and events are sorted by their publication/creation timestamp for
consistent ordering.

### 6.4 Category code validation helper

A new method on `TaxonomyService`:
```java
Optional<CategoryView> findCategoryByCode(UUID countryId, String categoryCode)
```
Used by the feed service when the client submits a `categoryCode` instead of
`categoryId` (optional convenience — the existing `categoryId` path remains primary).

### 6.5 Modules not changed

The following backend modules are untouched in this refactor:
- `shopmarketplace`, `matchmaking`, `billing`, `payments` (all shopping/dating/billing)
- `events` read path (only the feed query integration touches events data, via a
  JOIN not a module boundary violation — events queries stay in the feed service's
  SQL using public column references)
- `businessdirectory`, `businessaccounts`
- `administration`, `notifications`, `messaging`, `media`, `social`, `voice`
- `ads` module — ad placement types include FEED, MARKETPLACE, JOBS, PROPERTY,
  VEHICLE, SPARE_BAG, SERVICE surfaces; these surface codes remain valid for
  ad configuration even after the screens are retired

---

## 7. Mobile UI

### 7.1 Post card

No new card design. Standard posts for all new categories use the existing
`PostItem` component with:
- Category badge showing the configured display name (e.g. "Jobs", "Property")
- Badge tinted with `colorToken` from the category config
- Icon from `iconKey`

### 7.2 Event card

A new `EventCard` component (or `EventFeedItem`) renders `EVENT_REFERENCE` items:
- Cover image (via `coverMediaId`)
- Event title
- Short description (truncated)
- Date and time (timezone-aware)
- Event mode: in-person / online indicator
- Organiser name + avatar
- RSVP count
- Event status badge for CANCELLED/SOLD OUT
- "View event" action → `router.push('/(app)/events/' + eventId)`

Cancelled events: rendered with a CANCELLED overlay/badge; "View event" still works
(shows the cancelled event detail).

### 7.3 Feed controls / category filter bar

The existing `feed-controls.tsx` component evolves into a horizontal scrollable
category filter that:
1. Fetches categories via `useCategories(countryId, 'FEED')` hook (wraps taxonomy API)
2. Renders "All" chip (clears category filter) + one chip per active category
3. Passes selected `categoryId` down to `useFeed()` → `communityFeed()` API call
4. Resets cursor when category changes (existing cursor-reset pattern)
5. Shows skeleton loaders during initial fetch
6. Shows a graceful empty/error state if fetch fails

### 7.4 Composer

`create-post-screen.tsx` accepts `categoryCode` as a URL param. The composer:
1. Fetches categories from taxonomy API
2. Finds the category matching `categoryCode`
3. If `categoryCode=POLL`: renders poll form (existing behaviour, now via category)
4. Otherwise: renders standard composer with category pre-selected
5. Allows user to change category within the composer (dropdown/selector)
6. Submits with `categoryId` resolved from selected category

---

## 8. Historical data

### 8.1 Old subject-based categories

| Action | Detail |
|---|---|
| `is_active` set to false | Done in V62 migration — no longer appear in pickers |
| Rows preserved | FK constraint (feed_posts → country_categories) prevents deletion |
| Historical posts unaffected | Posts continue to resolve their category name |
| `category_code` = NULL | These rows never get a canonical code |

### 8.2 Old marketplace listings

| Module | Strategy |
|---|---|
| `job_listings` | Preserved. Backend API preserved. Screens removed. |
| `property_listings` | Preserved. Backend API preserved. Screens removed. |
| `vehicle_listings` | Preserved. Backend API preserved. Screens removed. |
| `spare_bag_listings` | Preserved. Backend API preserved. Screens removed. |
| `service_listings` | Preserved. Backend API preserved. Screens removed. |

No data migration to `feed_posts`. Historical records are archived in place.
If future admin tooling is needed to migrate select listings to feed posts,
that is a separate phase.

### 8.3 Conversations linked to listings

`direct_conversations` and `community_chat_messages` that reference listing IDs are
preserved. The listing tables are not dropped, so FK constraints remain valid.

### 8.4 Billing and entitlements

Feature keys referencing retired marketplace modules (e.g. `SPARE_BAG_PUBLISH`,
`SERVICE_LEAD_ACCESS`) are preserved. No `billing_features` or
`billing_plan_entitlements` rows are deleted. Historical orders and billing records
remain intact.

---

## 9. Module boundary notes

The feed module must not import from `events.internal.*`. The event feed items are
assembled by joining the `events` table directly in `FeedService` SQL queries
(public table access via JDBC — this is not a Java module boundary violation since
there is no Java import involved). Event type resolution (e.g. community membership
checks) reuses `CommunityApi` and `IdentityApi` (already injected into FeedService).

The `EventsApi` interface may need a new method `eventSummaries(Collection<UUID>)`
analogous to `FeedApi.posts()` to support batch event loading in the feed query,
while keeping the events module as the authoritative source. This avoids raw SQL
joins from FeedService into events tables (which would be an implicit module
boundary violation). **Preferred approach:** add `EventsApi.eventSummaries()` and
call it from FeedService after the initial pagination query.

---

## 10. Testing

### Backend (./mvnw verify)

- `TaxonomyServiceTest`: category API returns all new fields including `categoryCode`
- `TaxonomyServiceTest`: different countries return independent category configurations
- `FeedServiceTest`: posts can be created under all 9 canonical categories
- `FeedServiceTest`: old deactivated categories cannot be used for new posts
- `FeedServiceTest`: event references appear in `communityFeed()` results
- `FeedServiceTest`: event references exclude DRAFT/DELETED events
- `ModuleBoundaryTest`: passes (no new module boundary violations)

### Mobile (npx expo lint && npx tsc --noEmit)

- Category filter bar renders dynamically from API
- CreateSheet options load from API
- Property/Vehicle/Spare Bag/Service/Jobs routes are removed with no dangling links
- EventCard renders for EVENT_REFERENCE items
- Shopping, Dating, Events, Business Directory routes remain accessible

### Database (migration tests)

- V62 upgrades from V61 without data loss
- Fresh install via canonical SQL succeeds
- `FreshInstallSchemaEquivalenceTest` passes
- Historical posts with old category_id still resolve correctly

---

## 11. Acceptance criteria

| Criterion | Verification |
|---|---|
| Central community feed is primary experience | Home tab shows feed with category filter |
| Country categories dynamically loaded | Taxonomy API called; no hardcoded lists in mobile |
| Old subject-based categories deactivated | `is_active=false` in DB; not shown in picker |
| Old categories preserved for history | Historical posts resolve name correctly |
| Standard composer for JOB/PROPERTY/VEHICLE/SPARE_BAG/SERVICE | No separate forms; `post_type='GENERAL'` |
| Poll composer unchanged | POLL category opens poll form |
| Event cards in feed | EVENT_REFERENCE items in communityFeed response |
| Event detail navigates to existing Events screen | eventId → `/(app)/events/{id}` |
| Jobs/Properties/Vehicles/Spare Bag/Services routes removed | No accessible routes |
| Shopping, Dating, Events, Business Directory intact | All screens accessible |
| Market Hub shows only Shopping + Business Directory | MARKET_MODULES updated |
| Backend rejects disabled categories | 400 for inactive category |
| No duplicated event data in feed_posts | EVENT_REFERENCE items have no feed_posts row |
| ArchUnit module boundary tests pass | `./mvnw verify` passes |
| TypeScript compilation clean | `npx tsc --noEmit` passes |
