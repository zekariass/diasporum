# Business Directory — Fields Spec

Field-by-field specification of every data object in the business directory.
`R` = required on create, `O` = optional, `SYS` = system-managed (never
client-writable). String max-lengths match the DB CHECKs and bean validation.

---

## 1. Business listing (`business_listings`)

The public business profile. Writable fields map to `CreateBusinessRequest` /
`UpdateBusinessRequest`; the read shape is `BusinessView`.

### Identity

| Field | Type | Write | Rules |
|---|---|---|---|
| `id` | uuid | SYS | Generated on create |
| `country_id` | uuid → `countries` | R* | Destination country the listing belongs to. *Set at creation; not updatable |
| `name` | text | R | 1–180 chars, trimmed. Display name everywhere |
| `slug` | text | SYS | Derived from name; unique **per country** (`UNIQUE(country_id, slug)`) |
| `description` | text | R | 1–8000 chars. Full-text indexed with `name` (`ix_business_search`) |

### Classification

| Field | Type | Write | Rules |
|---|---|---|---|
| `category_id` | uuid → `business_categories` | R on create, O on update | Nullable in DB (`SET NULL`); `clearCategory=true` on update removes it |
| `visibility_scope` | `visibility_scope` enum | O | `COMMUNITY` (default) / `SELECTED_COMMUNITIES` / `COUNTRY` |
| `community_id` | uuid | O | Single-community scope |
| `selected_community_ids` | uuid[] | O | Rows in `business_listing_communities` (PK `(listing_id, community_id)`); only meaningful when scope is `SELECTED_COMMUNITIES`. Returned on `BusinessView.selectedCommunityIds` — **managers only**, null to public |

### Contact

| Field | Type | Write | Rules |
|---|---|---|---|
| `phone` | text | O | ≤30 chars |
| `email` | text | O | ≤320 chars |
| `website_url` | text | O | ≤2000 chars; should be http(s) — validated client-side |

> Contact data renders on the detail page only; `POST /businesses/{id}/contact`
> opens a DM conversation and never exposes these fields programmatically.

### State

| Field | Type | Write | Rules |
|---|---|---|---|
| `status` | `content_status` enum | SYS | `DRAFT / PENDING_REVIEW / PUBLISHED / HIDDEN / REMOVED / REJECTED / EXPIRED / DELETED`. Default `PENDING_REVIEW` on create; `publish()`/`unpublish()` toggle |
| `verification_status` | `business_verification_status` enum | SYS | `UNVERIFIED` (default) / `PENDING` / `VERIFIED` / `REJECTED` / `REVOKED`. Transitions only via the verification endpoints |
| `is_sponsored` | bool | SYS | Written by the ads pipeline only — never by owners |
| `deleted_at` | timestamptz | SYS | Soft delete; `DELETE` sets this, rows never hard-remove |
| `created_at` / `updated_at` | timestamptz | SYS | `now()` on insert; `updated_at` maintained on writes |

### Ownership

| Field | Type | Write | Rules |
|---|---|---|---|
| `owner_user_id` | uuid → `users` | SYS | Legacy direct owner; `RESTRICT` on delete |
| `business_account_id` | uuid | R* | Owning workspace; *accepted on create, surfaced read-only on the view |
| `business_account_name` | text | SYS | Denormalized onto `BusinessView` for display |

### Aggregates (read-only, on `BusinessView`)

| Field | Type | Rules |
|---|---|---|
| `average_rating` | numeric(3,2) | 1.00–5.00 or null when no published reviews |
| `review_count` | int ≥0 | Published reviews only |
| `listingCount` | long | Related-listing count under the account |
| `locationCount` | long | Branch count |
| `primaryCity` | text | City of the primary branch |
| `distanceMeters` | double | Null unless the request supplied a location |
| `saved` | bool | True if the viewer bookmarked it |
| `canManage` | bool | True if the viewer is an account member/owner — drives owner UI |
| `logoMediaId` / `coverMediaId` | uuid | Resolved from `business_media` roles |
| `openNow` | bool \| null | True/false when the primary branch published hours; null = no hours on file |
| `openStatusTime` | `HH:mm` \| null | Branch-local close time when open, next open time when closed |
| `openStatusDay` | int | Days until `openStatusTime` applies: 0 = today, 1 = tomorrow, … |
| `openStatusWeekday` | text \| null | English weekday name of the upcoming boundary (for `openStatusDay` > 1) |

---

## 2. Business category (`business_categories`)

| Field | Type | Write | Rules |
|---|---|---|---|
| `id` | uuid | SYS | |
| `country_id` | uuid | O | Null = **global** category; set = country-specific |
| `name` | text | R | ≤120 chars, display label |
| `slug` | text | R | Unique **within scope** — `(country_id, slug)` for country cats, `slug` alone for global |
| `icon_key` | text | O | Maps to a UI icon (community/card chips) |
| `is_active` | bool | O | Default true; inactive categories hidden from pickers |

Managed via `POST/PATCH /admin/business-categories` (admin only).

---

## 3. Branch (`business_locations`)

A business has ≥0 branches; the public detail shows all **active** branches.

| Field | Type | Write | Rules |
|---|---|---|---|
| `id` | uuid | SYS | |
| `business_id` | uuid | SYS | CASCADE with parent |
| `address_id` | uuid → `addresses` | R | Shared address record; `UNIQUE(business_id, address_id)` — no duplicate branches at one address |
| `location_name` | text | O | ≤200 chars — "Brixton branch", "Main store" |
| `phone` | text | O | ≤30 chars — branch-specific contact |
| `is_primary` | bool | O | **Exactly one per business** — unique partial index; set on another branch demotes the previous |
| `active` | bool | O | Inactive branches hidden publicly but kept for history |
| `timezone` | text | O | ≤100 chars — IANA region id (`Europe/Berlin`, `UTC`) used to render opening hours in branch-local time; offsets such as `+05:00` / `GMT+3` are refused (`INVALID_TIMEZONE`). At most 50 active branches per business (`BRANCH_LIMIT_REACHED`, 409) |

### Address (nested `AddressRequest` on branch create/update)

Shared `addresses` table fields:

| Field | Type | Rules |
|---|---|---|
| `address_line1` | text ≤240 | Street line |
| `address_line2` | text ≤240 | Optional |
| `city` | text ≤120 | Feeds `primaryCity` on the view |
| `region` | text ≤120 | State/province |
| `postal_code` | text ≤40 | |
| `formatted_address` | text ≤1000 | Display-ready one-liner |
| `latitude` / `longitude` | double | ±90 / ±180; feeds PostGIS distance (`distanceMeters`). `clearCoordinates=true` strips them |

### Opening hours (`business_hours`, per branch)

`PUT /locations/{id}/hours` replaces the **full 7-day set** atomically.

| Field | Type | Rules |
|---|---|---|
| `day_of_week` | smallint | 1–7 (Mon–Sun) |
| `open_time` / `close_time` | time | Required when not closed |
| `is_closed` | bool | When true, times must be null — `CHECK(is_closed OR (open_time AND close_time NOT NULL))` |

---

## 4. Media (`business_media`)

| Field | Type | Write | Rules |
|---|---|---|---|
| `business_id` + `media_id` | uuid,uuid | R | Composite PK — one attachment row per (business, media) |
| `sort_order` | int 0–10000 | R | Unique per business; display order in the gallery |
| `is_cover` | bool | O | **One cover per business** — unique partial index |
| `role` | text | O | `logo` / `cover` / gallery — resolves `logoMediaId`/`coverMediaId` on the view |

At most 30 attachments per business (`BUSINESS_MEDIA_LIMIT`, 409).

Media files live in `media_objects`; clients get URLs via
`POST .../media/{id}/download-url` (auth-checked), never public links.

---

## 5. Review (`business_reviews`)

| Field | Type | Write | Rules |
|---|---|---|---|
| `id` | uuid | SYS | |
| `business_id` | uuid | SYS | CASCADE |
| `reviewer_user_id` | uuid | SYS | From principal — not client-supplied |
| `rating` | smallint | R | **1–5** |
| `body` | text | O | ≤4000 chars |
| `status` | `content_status` | SYS | `PUBLISHED` default; moderatable |
| `owner_response` | text | O | ≤4000 chars — one response per review, owner only (`PUT .../response`) |
| `owner_responded_at` | timestamptz | SYS | Set when response written |
| `created_at` / `updated_at` | timestamptz | SYS | |

**Constraint:** `UNIQUE(business_id, reviewer_user_id)` — one review per member
per business; edits go through `PATCH`, re-posting is a conflict.

`ReviewView` adds `reviewer: ProfileSummary` + `mine` (viewer-authored flag).

---

## 6. Save (`business_saves`)

| Field | Type | Rules |
|---|---|---|
| `user_id` + `business_id` | uuid,uuid | Composite PK — bookmark; `PUT .../save` / `DELETE .../save`, listed at `GET /me/businesses/saved` |

---

## 7. Report (businesses + reviews)

`POST /businesses/{id}/report` and `.../reviews/{id}/report`:

| Field | Type | Rules |
|---|---|---|
| `reason` | text | Required, non-blank |
| `details` | text | Optional free-text |

Feeds the shared moderation queue; not stored on the listing itself.

---

## 8. Business account (`business_accounts` / `business_account_members`)

The workspace that owns listings (and events/jobs).

| Field | Type | Rules |
|---|---|---|
| `id`, `name`, `country_id` … | — | Account identity |
| member: `user_id`, `account_id`, `role` | uuid + enum | Membership gates `canManage` / all write endpoints (`DirectoryAuthorization`) |
| `business_account_audit_events` | — | Workspace action audit trail |

---

## 9. Enum reference

| Enum | Values |
|---|---|
| `content_status` | `DRAFT`, `PENDING_REVIEW`, `PUBLISHED`, `HIDDEN`, `REMOVED`, `REJECTED`, `EXPIRED`, `DELETED` |
| `visibility_scope` | `COMMUNITY` (default), `SELECTED_COMMUNITIES`, `COUNTRY` |
| `business_verification_status` | `UNVERIFIED` (default), `PENDING`, `VERIFIED`, `REJECTED`, `REVOKED` |
| `address_visibility` (shared) | `PUBLIC`, `PRIVATE` (default), `AUTHORISED_USERS` |
| Media `role` | `logo`, `cover`, (gallery = unset) |
| Day of week | `1`–`7` (Mon–Sun) |
| Rating | `1`–`5` |

## 10. Create-form summary (what the mobile form collects)

`business-form-screen` → `CreateBusinessRequest`:

```
countryId*  businessAccountId*  categoryId*   name*        description*
phone       email               websiteUrl    visibilityScope
communityId | selectedCommunityIds[]           (scope-dependent)
```

Branches (`location_name`, `phone`, `primary`, `active`, `timezone`, `address{}`,
`hours[]`) and media are managed from `branch-form-screen` / media pickers
**after** the listing exists — the create call itself takes no branches/media.

## 11. Discovery query contract (`GET /api/v1/businesses`)

Query params (all optional):

| Param | Type | Effect |
|---|---|---|
| `countryId`, `communityId`, `categoryId` | uuid | Scope/audience filters |
| `city` | text | Branch-city match |
| `search` | text | Name/description match (`%`/`_` are literal) |
| `verifiedOnly`, `sponsoredOnly`, `openNow` | bool | Trust/status filters; `openNow=false` = has hours and currently closed |
| `minRating` | double | Minimum `average_rating` |
| `latitude`, `longitude`, `radiusMeters` | double/int | PostGIS proximity; enables `distanceMeters` |
| `sort` | `relevant` \| `newest` (default when omitted) \| `distance` | `distance` requires coordinates; the mobile app always sends it |
| `cursor`, `size` | opaque/int | Keyset pagination |

Response `DiscoverPage`: `{items: BusinessView[], nextCursor: string|null, totalCount: int}`
— `totalCount` is the whole filtered set (visibility included), independent of page size.

`sort=relevant` orders by `average_rating` desc → `review_count` desc → recency,
with a stable keyset cursor. Open status (`openNow`, `openStatusTime`,
`openStatusDay`, `openStatusWeekday`) is computed per business from its primary
active branch's hours in the branch timezone — overnight intervals count as open
past midnight; a branch whose days are all closed reports `openNow=false` with a
null time.
