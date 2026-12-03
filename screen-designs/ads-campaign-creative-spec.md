# Ads — Campaign & Creative Screen Spec

Data spec for designing the **advertiser-facing Ads Manager** screens of the
Diasporum app (diaspora community social platform, iOS/Android + web, dark-mode
capable): campaign list, campaign editor, campaign detail, creative editor —
plus the viewer-facing sponsored slot. Field names match the REST API exactly;
all screens must be designed around these fields and states only.

Concepts in one paragraph: a **campaign** belongs to either an individual user
or a business account, picks **placements** (where ads appear), **audience
rules** (who sees them), a **pricing** setup, a **schedule**, and holds one or
more **creatives**. A creative is either a **dedicated** sponsored post/banner
(its own copy + media) or a **promotion of an existing listing** the advertiser
owns. Campaigns and creatives go through platform review before serving; payment
is confirmed manually by the Diasporum team today (no in-app checkout).

---

## 1. Screens inventory

| # | Screen | Purpose |
|---|---|---|
| 1 | Ads Manager (campaign list) | All campaigns of the user + every business account they manage, grouped/filtered by lifecycle |
| 2 | Campaign editor (new / edit) | Advertiser, name, objective, placements, audience rules, pricing, currency, schedule, frequency cap |
| 3 | Campaign detail | Status + next step, performance chart, budget/ledger, creatives list, lifecycle actions |
| 4 | Creative editor (new / edit) | Dedicated post vs promoted listing, format, copy, CTA button, media uploads, live preview |
| 5 | Sponsored slot (viewer-facing) | How the ad renders inside feed/marketplace lists — the "output" the creative editor previews |
| 6 | Ad preferences (settings) | Single opt-in switch for interest-based targeting |

Entry point: an "Ads" / "Ads Manager" row on the Profile tab, visible to every
user (anyone can advertise as an individual; business accounts appear as
advertiser choices for their managers).

---

## 2. Campaign data model

### CampaignInput (what the editor submits)

| Field | Type | Required | Validation / notes for the designer |
|---|---|---|---|
| `businessAccountId` | UUID \| null | — | null = advertise as the individual user. Chosen once at creation; **immutable afterwards** (`AD_ADVERTISER_IMMUTABLE`) |
| `name` | string 1–200 | yes | internal name, never shown to viewers |
| `description` | string ≤5000 \| null | no | internal notes, never shown to viewers |
| `campaignKind` | `"STANDARD"` \| `"MARKETPLACE_AD"` | yes | always `STANDARD` from the UI today; do not expose a picker |
| `objective` | enum, see §3 | yes | defaults to `AWARENESS` |
| `pricingModel` | `"FIXED_FEE"` \| `"PREPAID_BUDGET"` | yes | derived from the pricing choice, see §5 |
| `chargeModel` | `"FLAT"` \| `"CPM"` \| `"CPC"` | yes | `FLAT` ⇔ FIXED_FEE; `CPM`/`CPC` ⇔ PREPAID_BUDGET |
| `bidAmountMinor` | int minor units \| null | CPM/CPC only | must be > 0; null on FLAT |
| `fixedFeeAmountMinor` | int minor units \| null | FIXED_FEE only | must be > 0; null on PREPAID_BUDGET |
| `currencyCode` | char(3) ISO | yes | upper-case `[A-Z]{3}`, must be an active currency |
| `budgetLimitMinor` | int minor units \| null | PREPAID_BUDGET | total budget cap, > 0 |
| `dailyBudgetLimitMinor` | int minor units \| null | no | optional; when set: > 0 and ≤ `budgetLimitMinor` |
| `startsAt` | ISO instant | yes | see schedule rules, §6 |
| `endsAt` | ISO instant | yes | must be after `startsAt` **and** in the future; exclusive bound |
| `timezone` | IANA string | yes | defaults to the device timezone; length 1–64 |
| `frequencyCapCount` | int \| null | paired | either both cap fields or neither; each > 0 |
| `frequencyCapWindowHours` | int \| null | paired | 1–168 (one week max) |
| `placements` | string[] of codes | yes* | at least one required to submit; codes from the placements catalogue, §3 |
| `targets` | TargetInput[] | yes* | at least one geographic INCLUDE rule required to submit; max 200 rules |

`TargetInput = { dimension, mode, id }` — see §4. One rule per (dimension, id);
the same target can't be both INCLUDE and EXCLUDE (`AD_TARGET_CONFLICT`).

### CampaignView (what the API returns — drives list & detail screens)

All input fields, plus:

| Field | Type | Notes |
|---|---|---|
| `id` | UUID | |
| `individualUserId` / `businessAccountId` | UUID \| null | exactly one is set — who the advertiser is |
| `status` | enum, §7 | the lifecycle state |
| `rejectionReason` | string \| null | show prominently when REJECTED |
| `totalImpressions` | int | lifetime counters |
| `totalClicks` | int | |
| `totalSpendMinor` | int minor units | accrued spend in campaign currency |
| `fundedMinor` | int minor units | total deposits/credits on the ledger |
| `availableMinor` | int minor units | `funded − spent` — remaining balance |
| `createdAt` / `updatedAt` | instant | |
| `placements` | string[] | placement codes |
| `targets` | TargetView[] | `{ id, dimension, mode, communityId\|countryId\|interestId }` — exactly one of the three ids set per row |
| `creatives` | CreativeView[] | embedded creatives with their statuses |

---

## 3. Reference data / catalogues

### Objectives (picker, single choice)

| Value | Label |
|---|---|
| `AWARENESS` | Awareness |
| `TRAFFIC` | Traffic |
| `ENGAGEMENT` | Engagement |
| `LEADS` | Leads |
| `CONVERSIONS` | Conversions |

The objective is declarative only (reporting/organising) — it doesn't change
delivery. Simple segmented control or radio list.

### Placements — `GET /api/v1/ads/placements` → `{ items: [{ code, name, surface, format }] }`

Seeded catalogue (multi-select chips/checkboxes in the editor):

| Code | Name | Surface | Format |
|---|---|---|---|
| `FEED_NATIVE` | Feed Native Ad | FEED | NATIVE_CARD |
| `FEED_BANNER` | Feed Banner | FEED | BANNER |
| `MARKETPLACE_NATIVE` | Marketplace Ad | MARKETPLACE | NATIVE_CARD |
| `EVENTS_NATIVE` | Events Ad | EVENTS | NATIVE_CARD |
| `JOBS_NATIVE` | Jobs Ad | JOBS | NATIVE_CARD |
| `PROPERTY_NATIVE` | Property Ad | PROPERTY | NATIVE_CARD |
| `VEHICLE_NATIVE` | Vehicle Ad | VEHICLE | NATIVE_CARD |
| `SPARE_BAG_NATIVE` | Spare Bag Ad | SPARE_BAG | NATIVE_CARD |
| `SERVICE_NATIVE` | Service Ad | SERVICE | NATIVE_CARD |

Design note: always fetch the catalogue rather than hard-coding. The placement's
`format` constrains which creative formats can serve there — the creative editor
only offers formats covered by the campaign's chosen placements.

### Call-to-action buttons — `GET /api/v1/ads/call-to-actions` → `{ items: [{ code, label }] }`

17 seeded values: LEARN_MORE ("Learn More"), SHOP_NOW, BOOK_NOW, CONTACT_US,
SIGN_UP, GET_OFFER, GET_DIRECTIONS, SEND_MESSAGE, CALL_NOW, VISIT_WEBSITE,
VIEW_EVENT, VIEW_LISTING, VIEW_PRODUCT, APPLY_NOW, DOWNLOAD, GET_QUOTE,
VIEW_PROFILE. Optional — a creative may have no CTA button. When a CTA is
chosen on a dedicated creative, a destination URL becomes mandatory.

### Creative formats

| Value | UI label | Asset requirement |
|---|---|---|
| `NATIVE_CARD` | Feed card | none mandatory (image strongly recommended) |
| `BANNER` | Banner | dedicated creatives: PRIMARY_IMAGE required |
| `INTERSTITIAL` | Full screen | dedicated creatives: PRIMARY_IMAGE required |
| `CAROUSEL` | Carousel | ≥ 2 CAROUSEL_IMAGE assets |
| `VIDEO` | Video | PRIMARY_VIDEO required |

### Asset roles

`PRIMARY_IMAGE` ("Main image"), `PRIMARY_VIDEO` ("Video"), `THUMBNAIL`,
`CAROUSEL_IMAGE`, `LOGO`. Roles offered per format:

- VIDEO → PRIMARY_VIDEO, THUMBNAIL, LOGO
- CAROUSEL → CAROUSEL_IMAGE, LOGO
- all others → PRIMARY_IMAGE, LOGO

Max **10 assets per creative**; each media id once. Media must be uploaded with
purpose `AD_CREATIVE` and be READY before attach. Image crop guidance in the
editor: **1.91:1** for primary/carousel images (link-card look), **1:1** for
logo, **16:9** for thumbnail.

---

## 4. Audience targeting

`TargetInput { dimension, mode, id }`:

| Dimension | Picker source | Meaning |
|---|---|---|
| `COMMUNITY` | community search (taxonomy) | viewers browsing that specific diaspora community |
| `ORIGIN_COUNTRY` | country list | viewers browsing any community whose origin country matches — "all Ethiopians anywhere" |
| `DESTINATION_COUNTRY` | country list | viewers browsing any community in that country of residence — "everyone in the UK" |
| `INTEREST` | interest list | only matches viewers who opted in to personalised ads |

`mode` is `INCLUDE` (default) or `EXCLUDE`.

Rules semantics to convey in the UI:
- OR within a dimension, AND across dimensions; any matching EXCLUDE removes the viewer.
- Example: `DESTINATION_COUNTRY=GB` + `EXCLUDE COMMUNITY=London-Ethiopians` → everyone in the UK except that community.
- **At least one INCLUDE of COMMUNITY, ORIGIN_COUNTRY or DESTINATION_COUNTRY is mandatory to submit** — there are no platform-wide ads. INTEREST alone is never sufficient.
- Max 200 rules. Same (dimension, id) can't be both INCLUDE and EXCLUDE.
- Targeting is evaluated against the community the viewer is *browsing*, not the advertiser's profile — worth a help text, since advertisers often assume otherwise.

Suggested UI: dimension sections (Communities / Origin countries / Destination
countries / Interests), each an add-row flow with a search picker, and an
include/exclude toggle per row; selected rules shown as removable chips.

---

## 5. Pricing — how to present it

The backend splits `pricingModel`/`chargeModel`, but the UI should show **three
simple radio choices**:

| UI choice | Hint copy | Wire values |
|---|---|---|
| Fixed fee | "One price for the whole schedule." | pricingModel=FIXED_FEE, chargeModel=FLAT, `fixedFeeAmountMinor` set, bid/budget null |
| Per 1,000 views | "Pay per 1,000 counted impressions." | pricingModel=PREPAID_BUDGET, chargeModel=CPM, `bidAmountMinor` = price per 1000 views |
| Per click | "Pay for each valid click." | pricingModel=PREPAID_BUDGET, chargeModel=CPC, `bidAmountMinor` = price per click |

PREPAID_BUDGET also requires the **total budget** (`budgetLimitMinor`) and offers
an optional **daily limit** (`dailyBudgetLimitMinor`).

Money handling — important for input design:
- All amounts are integers in the currency's **minor units** on the wire; the UI edits major units ("12.50") and converts.
- No fractional minor units: a CPM bid is whole cents/pence, never fractions of a cent. Input validation must reject over-precise input.
- The currency choice is fixed at creation in practice (it drives everything downstream); present it with the pricing section. Options come from the user's billing options endpoint (`GET /api/v1/me/billing/options`) since there is no currencies endpoint.
- Formatting uses ISO-4217 exponents (0-decimal currencies like JPY have no decimals).

Payment UX: there is **no in-app payment**. After admin approval the campaign
moves to PENDING_PAYMENT and the advertiser is told the Diasporum team confirms
payment (manual bank transfer / offline process, recorded by admins as
deposits). Design the detail screen to explain this state rather than offering
a checkout.

---

## 6. Schedule

- Whole calendar days in the **device timezone**, which becomes the campaign `timezone`.
- Start day runs from 00:00; the end date is **inclusive in the UI** but the wire `endsAt` is exclusive (00:00 the day after the last day). "1–7 March" = seven full days.
- Validation: end ≥ start; the end date must not already have passed.
- Editor should show the timezone next to the date fields.
- There is no "scheduled" status — a campaign that is ACTIVE before `startsAt` simply doesn't serve yet. Don't design a scheduled state.

Optional **frequency cap**: "show at most N times per viewer per H hours"
(two paired numeric inputs, either both or neither; H ≤ 168). Default unlimited
-ish (system still caps at 50 impressions/viewer/24h for counting).

---

## 7. Campaign lifecycle

```
DRAFT ──submit──▶ PENDING_REVIEW ──admin approves──▶ PENDING_PAYMENT ──payment confirmed──▶ ACTIVE ⇄ PAUSED
  ▲                    │                                   │                                 │
  │                    │ admin rejects                     │                                 │ budget used up
  │                    ▼                                   ▼                                 ▼
  └── edit ──────── REJECTED                          (rare: direct ACTIVE)          BUDGET_EXHAUSTED
                                                                                          │ top-up → ACTIVE/PAUSED
Any non-terminal status ──▶ CANCELLED;   ACTIVE/PAUSED/BUDGET_EXHAUSTED ──ends_at passes──▶ COMPLETED
```

### Status presentation

| Status | Label | Tone | Hint copy shown on detail screen |
|---|---|---|---|
| DRAFT | Draft | neutral | "Add at least one creative, then submit for review." |
| PENDING_REVIEW | In review | info | "Our team is reviewing your campaign. You can withdraw it to make changes." |
| REJECTED | Rejected | danger | "Edit the campaign or its creatives, then submit again." (+ `rejectionReason`) |
| PENDING_PAYMENT | Awaiting payment | warning | "Approved. Your campaign starts once your payment is confirmed by the Diasporum team." |
| ACTIVE | Active | success | "Your ads are eligible to show in the selected placements." |
| PAUSED | Paused | neutral | "Your ads are not showing. Resume to continue." |
| BUDGET_EXHAUSTED | Budget used up | warning | "Your budget has been used up. Contact the Diasporum team to add funds and keep running." |
| COMPLETED | Completed | neutral | "This campaign has ended." |
| CANCELLED | Cancelled | neutral | "This campaign was cancelled. Contact support about any unspent funds." |

Tones map to: neutral=grey, info=blue, success=green, warning=amber,
danger=red. Use pill/badge components.

### Actions available per status (buttons on the detail screen)

| Action | DRAFT | PENDING_REVIEW | REJECTED | PENDING_PAYMENT | ACTIVE | PAUSED | BUDGET_EXHAUSTED | COMPLETED/CANCELLED |
|---|---|---|---|---|---|---|---|---|
| Edit campaign | ✓ | | ✓ | | | | | |
| Submit for review | ✓* | | ✓* | | | | | |
| Withdraw | | ✓ | | | | | | |
| Pause | | | | | ✓ | | ✓ | |
| Resume | | | | | | ✓ | | |
| Cancel | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | |
| Delete | ✓† | | | | | | | |
| Add creative | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | |

\* submit requires at least one non-archived creative. † delete additionally
requires `fundedMinor === 0` (no money recorded yet) — destructive, confirm dialog.

Behavioural notes:
- Editing a REJECTED campaign returns it to DRAFT automatically.
- Submitting consumes a per-campaign entitlement; re-submitting after rejection does not — don't warn about "charges" on resubmit.
- Pause is also available in BUDGET_EXHAUSTED; resume re-checks funding and may land back in BUDGET_EXHAUSTED.
- Cancelling does not auto-refund; copy should say unspent funds are handled by support.
- Withdraw (PENDING_REVIEW → DRAFT) also returns its creatives to draft.

### List-screen filters (Ads Manager)

Segmented filter: **All / Live / Drafts / Ended**
- LIVE = ACTIVE, PAUSED, BUDGET_EXHAUSTED, PENDING_PAYMENT
- DRAFTS = DRAFT, PENDING_REVIEW, REJECTED
- ENDED = COMPLETED, CANCELLED

List item contents: campaign name, advertiser label (personal vs business
account name), status pill, schedule dates, spend/budget summary, small
performance figures (impressions, clicks). Campaigns from every business
account the user manages appear in the same list — group or badge by
advertiser.

---

## 8. Creative lifecycle

```
DRAFT ──(campaign submitted)──▶ PENDING_REVIEW ──admin──▶ APPROVED │ REJECTED
                                                              edit ▼
                                            any edit of an APPROVED creative → back to PENDING_REVIEW
Any non-archived ──▶ ARCHIVED (permanent, advertiser action)
```

| Status | Label | Tone |
|---|---|---|
| DRAFT | Draft | neutral |
| PENDING_REVIEW | In review | info |
| APPROVED | Approved | success |
| REJECTED | Rejected (+ `rejectionReason`) | danger |
| ARCHIVED | Archived | neutral |

- Only APPROVED creatives serve. A creative in a draft-like campaign starts as DRAFT; in an already-live campaign it starts as PENDING_REVIEW (or APPROVED in auto-approve environments).
- Creatives are editable until the campaign is COMPLETED/CANCELLED or the creative is ARCHIVED. Editing an approved creative silently re-enters review and it **stops serving until re-approved** — this deserves a confirmation notice in the UI.
- Archive is the only "delete" — destructive confirm dialog.

---

## 9. Creative data model

### CreativeInput / CreativeView

| Field | Type | Required | Validation / notes |
|---|---|---|---|
| `name` | string 1–200 | yes | internal name, not shown to viewers |
| `creativeType` | `"DEDICATED"` \| `"PROMOTED_CONTENT"` | yes | the big fork of the editor — own content vs promote existing listing |
| `format` | enum §3 | yes | constrained by campaign placements |
| `headline` | string ≤300 \| null | yes for DEDICATED | shown bold in the ad |
| `primaryText` | string ≤2000 \| null | no | body copy of the ad |
| `description` | string ≤2000 \| null | no | secondary copy |
| `callToActionCode` | CTA enum \| null | no | button label, catalogue §3 |
| `callToActionUrl` | URL ≤2048 \| null | required when CTA set on DEDICATED | must match `^https?://`; **mobile UI should require https** since the app only opens https links |
| `languageCode` | BCP-47-ish \| null | no | not exposed in current mobile UI — optional advanced field |
| `attributes` | JSON object ≤4 KB | no | format-specific extras (carousel captions, video poster time); not exposed in the basic editor |
| `assets` | AssetInput[] | per format §3 | `{ mediaId, role }`, max 10, unique media ids |
| `source` | `{ type, id }` \| null | required for PROMOTED_CONTENT, forbidden otherwise | the listing being promoted |

CreativeView adds: `id`, `campaignId`, `status`, `rejectionReason`, `assets` as
`{ mediaId, role, displayOrder, url }` (`url` is a short-lived signed download
URL — always re-fetch views rather than caching URLs), plus flat `sourceType` /
`sourceId`.

### Promotable source types (PROMOTED_CONTENT picker)

| `sourceType` | What the advertiser picks | Eligibility rules worth surfacing in the picker |
|---|---|---|
| `PROPERTY_LISTING` | own property listing | published, not expired, country-wide visibility |
| `VEHICLE_LISTING` | own vehicle listing | same |
| `JOB_LISTING` | own job listing | published, not closed, country-wide visibility |
| `EVENT` | own event | published, not cancelled, not over, **country-wide only — community-only events cannot be promoted** |
| `SHOP_PRODUCT` | product of own shop | published product, active shop & seller |
| `SERVICE_LISTING` | own service-provider profile | active, onboarding approved |
| `BUSINESS_PROFILE` | own business listing | published, country-wide visibility |
| `SPARE_BAG_SENDER_REQUEST` | own sender request | published, open (individual advertisers only) |
| `SPARE_BAG_TRAVELLER_JOURNEY` | own traveller journey | published, open, not yet travelled (individuals only) |
| `FEED_POST` | own feed post | published (individuals only) |

Ownership is enforced server-side: the source must belong to the campaign's
advertiser (`AD_SOURCE_NOT_OWNED`). For a business-account campaign, business
sources only. The picker should list only the advertiser's own items, grouped
by type; items that fail the visibility rules are rejected at submit with
`AD_SOURCE_NOT_PROMOTABLE` — ideally grey them out with an explanation.
Unsupported types (e.g. BLOG_POST) → `AD_SOURCE_TYPE_NOT_SUPPORTED`.

Promoted creatives can still carry their own copy/media (headline/image/logo
override); when they don't, the served ad borrows the source's cover image and
logo automatically — the preview should communicate this fallback.

---

## 10. Sponsored slot (viewer-facing anatomy)

What the creative editor **previews**, and what viewers see interleaved in
lists. Delivery payload (`GET /api/v1/ads/serve`):

```ts
AdSlot = {
  campaignId, creativeId, placementCode, communityId,
  format,                       // NATIVE_CARD | BANNER | ...
  advertiserName,               // always shown
  headline, primaryText, description,
  callToActionCode, callToActionLabel, callToActionUrl,
  sourceType, sourceId,         // tap-through target for promoted content
  assets: [{ mediaId, role, displayOrder, url }],
  attributes,
  engagementPostId,             // dedicated ads back a hidden feed post
}
```

Two looks in the mobile app — design both:

1. **"Post" look (home feed, NATIVE_CARD):** mirrors a normal feed post row —
   circular advertiser logo/avatar (fallback: initials disc), advertiser name,
   always-visible **"Ad" / "Sponsored" label** (regulatory, non-negotiable),
   body copy, media, and a like/comment/share/save action row (dedicated ads
   are backed by a hidden feed post so engagement works). Media + destination
   render as one rounded link card: image on top (1.91:1 crop), a strip beneath
   with the link host + headline, and a CTA pill with the button label.
2. **"Card" look (marketplace-style lists):** a bordered card — image, headline,
   primary text clamped, CTA button; whole card taps through.

Interaction rules:
- Tap destination: promoted content opens the in-app listing screen for
  (`sourceType`, `sourceId`); dedicated ads open `callToActionUrl` externally
  (https only on mobile).
- Impression is reported when ≥50% visible, once per slot per load.
- Slots are interleaved into organic lists — first after 3 items, then every 8,
  never the last row. Home feed requests 3 slots.
- Everything ad-related fails silently for the viewer — no error states inside
  host screens.
- Viewers never see ads from advertisers they blocked / who blocked them.

---

## 11. Campaign detail screen contents

1. **Header:** name, advertiser, status pill + hint copy (§7), rejection reason banner when present.
2. **Lifecycle action bar:** the buttons of §7 per status, destructive ones (cancel/delete) behind confirm dialogs.
3. **Performance (last 30 days default):** totals row — impressions, clicks, CTR, spend — plus a daily bar/line chart. Endpoint `GET /campaigns/{id}/metrics?from=&to=` returns rows `{ date, creativeId, placementCode, communityId, impressions, clicks, invalidClicks, costMinor }`; aggregate client-side. CTR = valid clicks ÷ impressions (clicks include invalid ones — subtract). Empty state: "No delivery yet".
4. **Budget section:** pricing summary (fee or bid + budget), `fundedMinor` (paid in), `totalSpendMinor` (spent), `availableMinor` (remaining), daily limit. Prepaid campaigns: a progress bar of budget consumed.
5. **Payments ledger:** `GET /campaigns/{id}/ledger` rows `{ entryType, amountMinor, currencyCode, reference, reason, createdAt }` — entry types DEPOSIT (+, credit), REFUND (+), SPEND (−), ADJUSTMENT (±). Render as a signed-amount statement list.
6. **Creatives section:** cards per creative with thumbnail, name, format, type badge (Dedicated/Promoted), status pill, rejection reason; tap → creative editor. "Add creative" button per §7.
7. **Settings summary:** objective, placements, audience rules (chips), schedule + timezone, frequency cap — read-only unless editable.

---

## 12. Editor validation (inline errors)

Mirror these client-side; the backend stays authoritative.

**Campaign editor:**
- name required, ≤200; description ≤5000
- fixed fee / bid / budget: positive amounts in major units, no sub-minor precision; daily ≤ total budget, or blank
- end date ≥ start date; end date not already passed
- frequency cap: both or neither, positive integers, window ≤ 168 h
- at least one placement
- at least one geographic INCLUDE rule (community, origin or destination country)
- currency must be chosen (3-letter)

**Creative editor:**
- name required ≤200; headline required for DEDICATED ≤300; primaryText/description ≤2000
- CTA URL: full `https://` link (mobile; backend tolerates http), ≤2048, required when a CTA button is chosen on a dedicated creative
- PROMOTED_CONTENT requires a chosen source; DEDICATED must not have one
- format asset minimums: VIDEO → a video; CAROUSEL → ≥2 carousel images; BANNER/INTERSTITIAL dedicated → a main image; ≤10 assets total
- format must be serveable in at least one of the campaign's placements

**Submission gates** (checked again on submit, surface as a checklist or error):
schedule not ended · ≥1 placement · ≥1 geographic INCLUDE · ≥1 non-archived
creative · every creative's format matches a campaign placement · every
promoted source still owned + promotable.

---

## 13. Error codes (API `code` field → user messaging)

Campaign: `AD_CAMPAIGN_NOT_FOUND`, `AD_CAMPAIGN_REQUIRED`,
`AD_CAMPAIGN_NAME_INVALID`, `AD_CAMPAIGN_DESCRIPTION_INVALID`,
`AD_CAMPAIGN_KIND_INVALID`, `AD_OBJECTIVE_INVALID`, `AD_PRICING_INVALID`,
`AD_FIXED_FEE_REQUIRED`, `AD_BID_REQUIRED`, `AD_BUDGET_REQUIRED`,
`AD_DAILY_BUDGET_INVALID`, `AD_CURRENCY_INVALID`, `AD_SCHEDULE_INVALID`,
`AD_SCHEDULE_ENDED`, `AD_TIMEZONE_INVALID`, `AD_FREQUENCY_CAP_INVALID`,
`AD_PLACEMENT_INVALID`, `AD_PLACEMENT_REQUIRED`, `AD_TARGETING_REQUIRED`,
`AD_TARGET_INVALID`, `AD_TARGET_NOT_FOUND`, `AD_TARGET_CONFLICT`,
`AD_TARGETS_TOO_MANY`, `AD_METRICS_RANGE_INVALID`, `AD_CAMPAIGN_NOT_EDITABLE`,
`AD_CAMPAIGN_NOT_DELETABLE`, `AD_CAMPAIGN_INVALID_TRANSITION`,
`AD_ADVERTISER_IMMUTABLE`, `BUSINESS_ROLE_REQUIRED`.

Creative: `AD_CREATIVE_REQUIRED`, `AD_CREATIVE_NOT_FOUND`,
`AD_CREATIVE_NAME_INVALID`, `AD_CREATIVE_TYPE_INVALID`,
`AD_CREATIVE_FORMAT_INVALID`, `AD_CREATIVE_FORMAT_NOT_PLACEABLE`,
`AD_HEADLINE_INVALID`, `AD_PRIMARY_TEXT_INVALID`, `AD_DESCRIPTION_INVALID`,
`AD_CALL_TO_ACTION_INVALID`, `AD_CALL_TO_ACTION_URL_INVALID`,
`AD_CALL_TO_ACTION_URL_REQUIRED`, `AD_LANGUAGE_INVALID`,
`AD_ATTRIBUTES_TOO_LARGE`, `AD_ASSET_INVALID`, `AD_ASSET_ROLE_INVALID`,
`AD_ASSET_NOT_USABLE`, `AD_ASSETS_TOO_MANY`, `AD_VIDEO_ASSET_REQUIRED`,
`AD_CAROUSEL_ASSETS_REQUIRED`, `AD_IMAGE_ASSET_REQUIRED`,
`AD_CREATIVE_NOT_EDITABLE`, `AD_SOURCE_REQUIRED`, `AD_SOURCE_NOT_ALLOWED`,
`AD_SOURCE_NOT_OWNED`, `AD_SOURCE_NOT_PROMOTABLE`, `AD_SOURCE_TYPE_NOT_SUPPORTED`.

Design a generic inline-error pattern (field-level where the code maps to a
field, toast/banner otherwise); never show raw codes to users.

---

## 14. API endpoints (advertiser)

| Method & path | Use |
|---|---|
| `GET /api/v1/ads/placements` | placement catalogue |
| `GET /api/v1/ads/call-to-actions` | CTA catalogue |
| `GET /api/v1/ads/campaigns?status=` | list (optional status filter) |
| `POST /api/v1/ads/campaigns` | create → 201 CampaignView |
| `GET /api/v1/ads/campaigns/{id}` | detail |
| `PUT /api/v1/ads/campaigns/{id}` | edit (DRAFT/REJECTED only) |
| `DELETE /api/v1/ads/campaigns/{id}` | delete (unfunded DRAFT only) |
| `POST /api/v1/ads/campaigns/{id}/submit` `/withdraw` `/pause` `/resume` `/cancel` | lifecycle actions, return updated CampaignView |
| `GET /api/v1/ads/campaigns/{id}/metrics?from=&to=` | daily rows, default last 30 days, max range 366 |
| `GET /api/v1/ads/campaigns/{id}/ledger` | payment/spend statement |
| `POST /api/v1/ads/campaigns/{id}/creatives` | add creative → 201 CreativeView |
| `PUT /api/v1/ads/creatives/{id}` | edit creative |
| `POST /api/v1/ads/creatives/{id}/archive` | archive creative → 204 |

Viewer-side (context for the sponsored slot): `GET /api/v1/ads/serve?placement=&communityId=&limit=`,
`POST /api/v1/ads/impressions`, `POST /api/v1/ads/clicks`,
`GET/PUT /api/v1/me/ad-preferences` (`{ interestTargeting: boolean }` — the
single settings switch, default off).

Admin review exists as REST-only today (`/api/v1/admin/ads/review-queue`,
approve/reject with reason, deposits, adjustments) — no admin UI designed yet;
if the external scope includes an admin console, that's a separate spec.

---

## 15. States to design per screen

- **Ads Manager:** loading skeletons; empty state ("You have no campaigns yet — create your first"); error + retry; the four filter segments each need an empty variant.
- **Campaign editor:** create vs edit mode (edit locks the advertiser picker);
  validation inline per §12; the editor is unavailable outside DRAFT/REJECTED.
- **Campaign detail:** every status of §7 with its hint; rejection banner;
  zero-delivery metrics empty state; ledger empty state.
- **Creative editor:** the DEDICATED/PROMOTED_CONTENT fork (ideally a type
  chooser first); per-format asset pickers with crop guidance; live preview
  panel rendering the sponsored slot of §10 in both looks; notice before
  editing an approved creative ("goes back through review").
- **Sponsored slot:** missing-image fallback (borrowed source cover or
  text-only), missing-logo fallback (initials disc), long-copy clamping,
  dark mode, small-width layouts.
- **Settings:** the personalised-ads switch with one sentence of explainer
  copy ("Allow ads to be tailored using your interests").

Implementation reference (for engineers, not the designer): mobile feature in
`diasporum-mobile/src/features/ads/`, backend module `com.diasporum.backend.ads`,
system design in `diasporum-backend/docs/ads/system-design.md`.
