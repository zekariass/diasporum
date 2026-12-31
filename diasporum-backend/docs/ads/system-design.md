# Ads module: system design (V48, 2026-11-17)

## Scope

The `ads` module covers:
- advertiser campaigns and creatives for individual users and business accounts;
- platform-admin review and funding;
- delivery of sponsored slots;
- impression and click counting, and spend accrual.

The mobile home feed renders `FEED_NATIVE` slots (see "Mobile client" below). Marketplace
screens do not render ads yet.

## Data model

```
advertiser (user XOR business_account)
  └─ ad_campaigns ──┬─ ad_campaign_placements ── ad_placement_types (catalogue: code, surface, format)
     │              ├─ ad_campaign_targets      (audience rules)
     │              ├─ ad_creatives ──┬─ ad_creative_assets (media, AD_CREATIVE purpose)
     │              │                 └─ ad_creative_sources (promoted listing)
     │              ├─ ad_campaign_budget_ledger (immutable money journal)
     │              ├─ ad_campaign_metrics       (daily aggregates)
     │              ├─ ad_campaign_status_history (written by trigger)
     │              └─ ad_viewer_counters        (per viewer per window; purged)
  ad_viewer_preferences (personalised-ads opt-in, default off)
```

### Formats

Each creative has a `format`:
- NATIVE_CARD
- BANNER
- INTERSTITIAL
- CAROUSEL
- VIDEO

A creative serves only in placements of the same format.

Common fields are columns. Format-specific extras go in the `attributes` JSON object, so a new format
needs a catalogue row and a check value, not new columns.

`creative_type` is either:
- `DEDICATED`: a sponsored post or banner with its own copy and media.
- `PROMOTED_CONTENT`: points at the advertiser's own listing.

### One promotion system

A paid promoted listing is a campaign with a `PROMOTED_CONTENT` creative:
- `featured_items` is now editorial only (`ck_featured_items_editorial_only`, NOT VALID).
- `business_listings.is_sponsored` is deprecated and ad delivery does not read it.

## Targeting

Rules live in `ad_campaign_targets` as (dimension, INCLUDE | EXCLUDE, id). The dimensions are:
- `COMMUNITY`
- `ORIGIN_COUNTRY`
- `DESTINATION_COUNTRY`
- `INTEREST`

Rules are evaluated against the **viewer's browsing community**, never against the advertiser's
profile:
- Within a dimension, rules combine with OR. Across dimensions, they combine with AND.
- Any matching EXCLUDE rule removes the viewer.
- `INTEREST` rules match only viewers who opted in (`PUT /api/v1/me/ad-preferences`).

The database function `ad_campaign_targets_viewer()` implements this. Serving and counting share
it, so they cannot disagree.

| Audience | Rules |
|---|---|
| Ethiopians in the UK | `COMMUNITY` = that community, or `ORIGIN_COUNTRY`=ET + `DESTINATION_COUNTRY`=GB |
| All Ethiopians anywhere | `ORIGIN_COUNTRY`=ET |
| Everyone in the UK except one community | `DESTINATION_COUNTRY`=GB, EXCLUDE `COMMUNITY` |

Submission requires at least one geographic INCLUDE rule; there are no platform-wide ads by default.

**Community scoping:**
- Ads are served only for a community the viewer can access (`CommunityApi.canAccess`).
- A viewer never sees ads from an individual advertiser they have blocked, or who has blocked them.
- Promoted content is served only while the source is live and openable by the viewer
  (`ad_promoted_source_visible()`, V49; feed posts added in V50). An ad never links to
  something the viewer cannot open.
  Each type mirrors its module's public discovery rule:

  | `sourceType` | Owner | Visible to a viewer when |
  |---|---|---|
  | `PROPERTY_LISTING`, `VEHICLE_LISTING`, `JOB_LISTING`, `BUSINESS_PROFILE` | user or business account | published, not expired, COUNTRY scope in the viewer's current country |
  | `EVENT` | user or business account | published, not cancelled, not over, COUNTRY scope in the viewer's country (community-only events are not promotable: `AD_SOURCE_NOT_PROMOTABLE` on submit) |
  | `SHOP_PRODUCT` | the product's marketplace seller (user or business account) | published product, ACTIVE shop and seller, enabled for sale in the viewer's country |
  | `SERVICE_LISTING` (a service provider) | user or business account | ACTIVE and onboarding APPROVED (provider discovery is not country-scoped) |
  | `SPARE_BAG_SENDER_REQUEST` | user only | published, open, from or to the viewer's country |
  | `SPARE_BAG_TRAVELLER_JOURNEY` | user only (traveller profile) | published, open, not yet travelled, ACTIVE traveller, from or to the viewer's country |
  | `FEED_POST` | user only (the post's author) | published, not deleted; `COUNTRY` posts serve in the viewer's country, `COMMUNITY` posts serve only while the viewer browses the post's own community (feed engagement must work where the ad is served) |

- Any other `source_type` (e.g. `BLOG_POST`) is rejected with `AD_SOURCE_TYPE_NOT_SUPPORTED`.
- **Images:** every asset carries a short-lived signed `url` — on served slots and on the
  advertiser/admin campaign and creative views. A promoted creative without its own image or logo
  borrows the source's cover image (as `PRIMARY_IMAGE`) and logo (business logo, shop logo or
  service-provider profile image, as `LOGO`). Unusable media (not READY, deleted) is dropped
  individually instead of failing the whole batch.

## Pricing and money

All amounts are bigint minor units in the campaign currency (an FK to `currencies`).

**Prices are platform-owned rate cards, never advertiser input** — see
`docs/ads/rate-card-pricing.md` for the full design. `ad_rate_cards` (V64) holds one row per
(country, charge model) with NULL-country rows as global defaults; the advertiser's country of
residence (the profile's current country — the same resolution rule as billing, never IP) selects
the market, and the global default fills per-model gaps. `GET /api/v1/ads/pricing` returns the
viewer's pricing offer; admins manage rows under `/api/v1/admin/ads/rate-cards`. Campaign creation
and edit re-resolve the rate server-side and snapshot it onto the campaign row, so editing a rate
card never reprices existing campaigns, and client-supplied bid/fee/currency values are ignored.
A model with no row in a market is simply unavailable there — the editor hides it.

| pricing_model | charge_model | Meaning |
|---|---|---|
| FIXED_FEE | FLAT | `daily rate × billable days` covers the schedule (a billable day is each started 24h of the schedule). The fee is recognised as spend on activation. |
| PREPAID_BUDGET | CPM | snapshotted `bid_amount_minor` per 1,000 counted impressions |
| PREPAID_BUDGET | CPC | snapshotted `bid_amount_minor` per billable click |

**How spend is accrued:**
- Spend is `floor(billable_units × bid / divisor)` over **cumulative** units. A £5 CPM (0.5p per
  impression) therefore never rounds to zero.
- The per-day metrics row records the marginal cost, so the daily rows sum to the campaign total.
- A campaign is served only while `total_spend < min(budget_limit, credits)` and today's spend
  (campaign timezone) is below `daily_budget_limit`.
- The counting transaction that uses up the budget moves the campaign to `BUDGET_EXHAUSTED`.

**The ledger** (`ad_campaign_budget_ledger`):
- It is append-only (trigger) and must use the campaign's currency (composite FK).
- It is `RESTRICT` against campaign deletion.
- An ADJUSTMENT needs an actor and a reason of at least 10 characters.
- Every 5 minutes, `AdsJobs.postSpend` posts the accrued-minus-posted difference as one SPEND entry.
  It holds an advisory lock and uses the key `ad-spend:{campaign}:{accruedTotal}`, so a retry or a
  second instance never posts twice.

**Funding.** There are two ways a deposit reaches the ledger:

- *Admin-recorded:* `POST /api/v1/admin/ads/campaigns/{id}/deposits` records a payment confirmed
  outside Diasporum. The idempotency key is required and is checked against the amount.
- *In-app ("Add funds", V106, V112):* the advertiser pays through the same billing rails as Premium
  checkout. `X-Client-Platform` and `country_billing_settings.local_payment_platforms` decide which:
  the country's own methods (`payWith = LOCAL`: ArifPay, manual transfer) or the app store through
  RevenueCat (`payWith = STORE`), never both.
  - In a store the advertiser buys a pack of views (`ad_boost_packs`; `packId` instead of an
    amount). The store holds the price; the campaign is credited with the pack's views at its own
    CPM rate, so only CPM campaigns can be paid this way.
  - `GET /api/v1/ads/campaigns/{id}/funding` says what can be paid: a FLAT fee in full (minus
    credits already received), or for prepaid budgets 1..(budget limit − credits). Fundable
    statuses are PENDING_PAYMENT, ACTIVE, PAUSED and BUDGET_EXHAUSTED, before `ends_at`. When it
    is not fundable, `reason` is one of `AD_CAMPAIGN_NOT_FUNDABLE`, `AD_SCHEDULE_ENDED`,
    `AD_CAMPAIGN_FULLY_FUNDED`, `AD_CURRENCY_NOT_PAYABLE`, `AD_NO_PAYMENT_METHOD`.
  - `POST /api/v1/ads/campaigns/{id}/deposits` (`AdFundingService.startDeposit`) asks
    `BillingPurchasesApi.startOneTimePurchase` for a billing order with
    `purpose = AD_DEPOSIT`, `purpose_reference_id = campaign`. The order/payment rows, idempotency
    (`ad-deposit:{campaign}:{key}`, replays return the same checkout) and the provider call are
    billing's. The response carries the hosted page URL or the transfer instructions.
  - Confirmation is server-side only: `POST /me/billing/payments/{paymentId}/confirm` (provider
    pull, also run by the billing reconcile job), a store event from RevenueCat, the veritas.et check
    of a manual transfer (`ManualTransferService`), or an admin verifying the transfer proof at
    `/api/v1/admin/billing/payment-proofs/{id}/verify` (web console: Billing → Payment proofs).
    On settlement `BillingOrderFulfilment` publishes `OneTimePurchasePaidEvent`; the ads listener
    runs in the same transaction, locks the campaign, and appends one DEPOSIT (key
    `ad-billing-order:{orderId}`, so it can never post twice). A PENDING_PAYMENT or
    BUDGET_EXHAUSTED campaign that is now funded becomes ACTIVE.
  - `GET /api/v1/ads/deposits` lists the caller's in-app deposits (PAID, AWAITING_PAYMENT,
    AWAITING_VERIFICATION, PROOF_REJECTED, FAILED).
  - Refunds of unspent budget remain an admin ADJUSTMENT.

## Conversions (V107)

Click-through attribution only (`AdConversionService` holds the authoritative definition):

- A **conversion** is a member who made a *valid* (counted, non-self) click on a campaign's ad and then, within
  **7 days** of that click, performs the campaign's target action:
  - **CONTACT:** sends a direct message to the advertiser (the business account, or the
    individual for a personal campaign). Messages sent as a business and dating chats do not count.
  - **PURCHASE:** pays for a shop order containing the promoted SHOP_PRODUCT, or gets a ticket
    (paid or free) for the promoted EVENT.
  - **SAVE:** saves the promoted BUSINESS_PROFILE (first save only).
- Attribution is last click: one action credits only the matching campaign the member clicked
  most recently, on that click's creative, placement and community. Each (member, campaign)
  converts **at most once**.
- The signals are domain events the other modules publish after commit
  (`MessagingApi.DirectMessageSentEvent`, `ShopMarketplaceApi.OrderPaidEvent`,
  `EventsApi.TicketOrderPaidEvent`, `BusinessSavedEvent`); ads listens, other modules never call
  ads. Failures are logged and never affect the action itself.
- **Storage:** `ad_click_attributions` (campaign, viewer → latest valid click: creative,
  placement, community, time) is the only place a viewer id lives; rows are deleted on conversion
  and purged after 8 days. `ad_conversion_events` keeps one row per conversion with a SHA-256
  hash of (campaign, viewer) for the at-most-once rule, no user id, and is purged 8 days after the
  campaign ends. `ad_campaign_metrics.conversions_count` is the per day/creative/placement/community
  aggregate (campaign timezone, day of the conversion).
- **Exposure:** `GET /campaigns/{id}/metrics` rows carry `conversions`; nothing anywhere says who
  converted. The hash is pseudonymisation, not anonymisation, while the campaign is live.

## Lifecycle

The database enforces the status flow (`ad_campaign_status_transition()`) and writes
`ad_campaign_status_history` with actor, source and reason taken from transaction-local settings.

```
DRAFT → PENDING_REVIEW → PENDING_PAYMENT → ACTIVE ⇄ PAUSED
          ↓      ↑                          ↓  ↑
       REJECTED → DRAFT              BUDGET_EXHAUSTED
Any non-terminal → CANCELLED;   ACTIVE / PAUSED / BUDGET_EXHAUSTED → COMPLETED when ends_at passes
```

- Scheduling is derived from `starts_at` / `ends_at`, so no SCHEDULED status is needed.
- Submission consumes the `AD_CAMPAIGN_CREATE` entitlement once per campaign (idempotent key). A
  resubmission after rejection does not consume it again.
- Creatives move DRAFT → PENDING_REVIEW → APPROVED | REJECTED, and can be ARCHIVED.
- Editing an APPROVED creative returns it to PENDING_REVIEW, and it stops serving until an admin
  approves it again. Campaign settings can only be edited in DRAFT or REJECTED.

## Counting and abuse limits

**Re-checks:** `recordImpression` and `recordClick` re-run the full eligibility query for that exact
campaign, creative, placement, community and viewer. A replayed or forged reference for an ad the
viewer could not have been shown is ignored.

**Impressions:**
- Counted up to the frequency cap per window.
- With no cap set, at most 50 per viewer per 24h are counted.

**Clicks:**
- Billable only for the viewer's first click in the window, and only after a counted impression.
- Other clicks are recorded as `invalid_clicks_count`.

**Viewer counters:** one row per (campaign, viewer, window), purged after 8 days. The frequency
window is capped at 168h.

## API

| Audience | Endpoints |
|---|---|
| Advertiser | `/api/v1/ads/placements`, `/call-to-actions`, `/campaigns` (CRUD), `/campaigns/{id}/{submit,withdraw,pause,resume,cancel,metrics,ledger,creatives,funding,deposits}`, `/deposits`, `/creatives/{id}`, `/creatives/{id}/archive` |
| Client delivery | `GET /api/v1/ads/serve?placement=&communityId=&limit=`, `POST /api/v1/ads/{impressions,clicks}`, `GET/PUT /api/v1/me/ad-preferences` |
| Admin (PLATFORM_ADMIN, audited) | `/api/v1/admin/ads/review-queue`, `/campaigns/{id}/{approve,reject,deposits,adjustments,ledger}`, `/creatives/{id}/{approve,reject}` |
| Other modules | `AdsApi.eligibleAds / recordImpression / recordClick` |

## Mobile client

The code is in `diasporum-mobile/src/features/ads/`:
- `services/ads-api.ts` wraps the delivery endpoints.
- `hooks/use-sponsored-slots.ts` loads slots for one placement in the community being browsed and
  reports impressions and clicks. Every failure is swallowed, so ads can never break the host screen.
- `utils/sponsored-rows.ts` interleaves slots into a list: the first after 3 items, then every 8,
  never at the end.
- `components/sponsored-card.tsx` is the card. It is always labelled "Sponsored" with the
  advertiser's name.
- **Tap destination:** promoted content opens the in-app listing route; otherwise the CTA URL
  opens externally, https only.
- **Impressions** are reported once per slot per load, when the card is at least 50% visible
  (the FlatList viewability callback).
- **Home feed:** requests 3 `FEED_NATIVE` slots and reloads them on pull-to-refresh.
- **Settings:** the personalised-ads switch is on Account & Security
  (`components/ad-preferences-section.tsx`).

To add a surface, call `useSponsoredSlots(<placement>, communityId)`, interleave the rows, render
`SponsoredCard`, and call `reportImpression` from the list's viewability callback.

**Advertiser screens** (Ads Manager, reached from the Profile tab):

| Route | Screen | What it does |
|---|---|---|
| `/(app)/ads` | `ads-manager-screen` | Campaigns for the user and every business account they manage, filtered by lifecycle group |
| `/(app)/ads/campaigns/new`, `…/[id]/edit` | `campaign-editor-screen` | Advertiser, objective, placements, audience rules, pricing, currency, schedule, frequency cap |
| `/(app)/ads/campaigns/[id]` | `campaign-detail-screen` | Status and next step, last 30 days of performance, budget, creatives, payments ledger, lifecycle actions |
| `/(app)/ads/campaigns/[id]/creative[?creativeId=]` | `creative-editor-screen` | Sponsored post or promoted listing, format, copy, button, `AD_CREATIVE` uploads, live `SponsoredCard` preview |

- Form rules live in `utils/campaign-form.ts` and `utils/creative-form.ts`. They mirror
  `AdCampaignService`; the backend stays authoritative.
- **Schedule:** whole days in the device timezone, which becomes the campaign timezone. The end
  date is inclusive in the UI and exclusive on the wire (00:00 after the last day).
- **Currency:** the choices come from the user's billing options (`GET /me/billing/options`),
  because there is no currencies endpoint.
- **Button link:** the app requires `https` because it opens only https ad links. The backend still
  also accepts `http`.
- **Payment:** "Add funds" (`/(app)/ads/funds[?campaignId=]`, `add-funds-screen`) starts an
  in-app deposit; `funds/checkout` runs the hosted page and asks the backend to confirm,
  `funds/transfer` shows the accounts and checks the reference. With `payWith = STORE` the screen
  sells the packs instead. The billing screen lists payments in progress. Which methods a platform
  offers is set per country in the admin console (Billing → Payment methods), not in the app.
- **Conversions:** the analytics screen shows conversions and conversion rate (conversions per
  valid click) and states the definition below.

## Not implemented

- Sponsored slots on marketplace, jobs, property, vehicle, events, services and spare-bag lists
  (mobile), and anywhere on web.
- An admin review UI. Review exists only as a REST API.
- Rendering carousel and video creatives. `SponsoredCard` shows the best still image only.
- Store in-app purchase for flat-fee and per-click campaigns, and an automatic refund of unspent
  budget on cancel (use an admin adjustment).
- Community sponsorships (`ad_community_sponsorships`): the table exists but no API uses it.
- View-through conversions and advertiser-defined conversion events (pixels, web purchases).
- Integration with the moderation queue: review is the admin API only.
- Promoting feed posts.
