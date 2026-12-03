# Rate-card pricing design

Status: implemented (V64). Supersedes the advertiser-entered pricing of V48.

## Problem

V48 let the advertiser type in their own `bid_amount_minor` / `fixed_fee_amount_minor`
and pick any active currency. Because delivery selection is random — there is no
auction — a higher "bid" buys nothing, so a rational advertiser always enters the
minimum. Self-set pricing without price discovery is not a pricing model; it is an
exploit waiting to be noticed.

## Decision

The platform owns the price list. Advertisers choose a funding model, a budget
(prepaid) or a schedule (fixed fee) — never a unit price and never a currency.

- Rates are configuration, not code: a database table keyed by **country** and
  **charge model**, managed by platform admins (`country_billing_settings` in V35 is
  the direct precedent — "a country gaining a capability is a configuration change").
- Rates have **country variants**, each denominated in that country's currency, so an
  advertiser in the UK is priced in GBP, in Ethiopia in ETB, in the US in USD.
- The rate applying to a campaign is the **advertiser's** country — the country of
  residence on the acting user's profile, never derived from IP (same resolution rule
  as `BillingCheckoutService.resolveBillingCountry`). This is purchasing-power
  pricing, a deliberate simplification: the economically "pure" alternative of
  pricing each impression by the *viewer's* market is rejected because campaigns
  target multi-country diaspora audiences and per-impression currency switching would
  make budgets unexplainable. See "Known simplifications".
- The rate is **snapshotted** onto the campaign row at save time and never changes
  afterwards (the `lead_price` snapshot of V29/V30 is the precedent). Rate-card edits
  apply to new and re-saved draft campaigns only; running campaigns are unaffected.

## Model

### `ad_rate_cards` (V64)

| column | meaning |
|---|---|
| `country_id` | the market the row prices; **NULL = global default** used when the advertiser's country has no row for that charge model |
| `charge_model` | `FLAT` (fixed-fee daily rate), `CPM` (per 1,000 counted impressions), `CPC` (per billable click) |
| `rate_minor` | bigint minor units of `currency_code`; > 0 |
| `currency_code` | FK to `currencies`; all rows of one country share one currency (enforced) |
| `is_active` | kill switch per row without deletion |

- `UNIQUE NULLS NOT DISTINCT (country_id, charge_model)` — one row per market+model,
  one global default per model.
- Which pricing options a market offers is implicit in which rows exist and are
  active: no FLAT row → fixed-fee unavailable; no CPC row → CPC unavailable. This is
  how the platform "enables one model at a time" per market — configuration, not code.
- Nothing references the table: campaigns carry snapshots, so retiring a rate is a
  soft-delete (`is_active = false`) that only affects future resolutions.

### Resolution

```
country  = acting user's profiles.current_country_id   (error AD_PRICING_COUNTRY_REQUIRED if unset)
row      = active card for (country, charge_model)
           else active card for (NULL country, charge_model)   — global default
           else error AD_RATE_UNAVAILABLE
currency = row.currency_code (must be active in currencies)
```

### Campaign pricing consequence

| pricing_model | before | now |
|---|---|---|
| FIXED_FEE / FLAT | advertiser typed any fee | `fixed_fee = FLAT daily rate × billable days`, server-computed |
| PREPAID_BUDGET / CPM | advertiser typed any bid | `bid = CPM rate`, server-snapshotted |
| PREPAID_BUDGET / CPC | advertiser typed any bid | `bid = CPC rate`, server-snapshotted |
| currency | advertiser picked any active currency | always the rate card's currency |

**Billable days** for the fixed fee: `ceil((ends_at − starts_at) / 24h)`, minimum 1 —
elapsed time, not calendar dates, so a 26-hour campaign costs 2 days and a 23-hour
campaign costs 1. Computed with exact bigint arithmetic.

`budget_limit_minor` (prepaid) stays an advertiser input — it is the one decision
that is rightly theirs: how much to spend. `daily_budget_limit_minor` unchanged.

### What does not change

- Spend accrual (`floor(billable_units × bid / divisor)` over cumulative units),
  budget/daily-budget enforcement, the ledger, `BUDGET_EXHAUSTED`, metrics — all read
  the campaign row, which now simply carries a server-set rate.
- Campaign CHECK constraints of V48 already describe exactly the invariants needed
  (FLAT ⇒ fee set, no bid; PREPAID ⇒ bid > 0). Unchanged.
- The funding flow: review → approval → deposit/manual payment → activation.

## API

### Advertiser

`GET /api/v1/ads/pricing` — the pricing offer for the caller's own country:

```json
{
  "countryId": "…", "countryName": "United Kingdom",
  "rates": [
    {"chargeModel": "FLAT", "rateMinor": 1000, "currencyCode": "GBP"},
    {"chargeModel": "CPM",  "rateMinor": 400,  "currencyCode": "GBP"}
  ]
}
```

`rates` omits unavailable charge models; the editor hides the corresponding pricing
options. Machine codes: `AD_PRICING_COUNTRY_REQUIRED` (422 — profile has no country
of residence), `AD_RATE_UNAVAILABLE` (409 — nothing configured for the market,
neither country rows nor a global default).

`POST/PUT /api/v1/ads/campaigns` — `bidAmountMinor`, `fixedFeeAmountMinor` and
`currencyCode` are removed from `CampaignInput` (ignored if sent by an old client;
the server is authoritative). Everything else unchanged. The returned `CampaignView`
carries the snapshotted rate/fee/currency exactly as before, so detail and review
screens need no change.

### Admin (`/api/v1/admin/ads/rate-cards`, PLATFORM_ADMIN, audited)

| endpoint | purpose |
|---|---|
| `GET /rate-cards` | all rows incl. inactive, global defaults first |
| `POST /rate-cards` | create `{countryId (nullable), chargeModel, rateMinor, currencyCode}` |
| `PUT /rate-cards/{id}` | update `rateMinor` / `is_active`; country+charge-model identity is immutable (delete + recreate instead) |
| `DELETE /rate-cards/{id}` | hard delete, for rows created by mistake — always safe because campaigns never reference rate rows (snapshots). Deactivation is the normal way to retire a rate. |

Validation: `rateMinor > 0`; currency active; the country's rows must share one
currency (`AD_RATE_CURRENCY_MISMATCH`); duplicates refused by the unique index
(`AD_RATE_DUPLICATE`); the global default row has `countryId = null`.

## Client (mobile editor)

- Step 1 (Objective & pricing): the rate card is fetched once and drives the UI:
  - pricing-model cards show the price inline — "Fixed fee · £10.00 per day",
    "Prepaid budget · £4.00 per 1,000 impressions" — and models with no rate are
    hidden (with a fallback notice if nothing is available at all);
  - currency picker, fixed-fee input and bid input are **removed**;
  - fixed fee is estimated live: `daily rate × billable days` from the current
    schedule fields, recomputed on the budget/schedule step and shown on both.
- Step 4 (Budget & schedule): prepaid keeps total budget + optional daily cap; fixed
  shows the computed fee summary instead of the manual input.
- Review step: shows the authoritative server-snapshotted numbers from the saved
  draft (fee/bid/currency), not the client estimate.
- Validation of bid/fee/currency is dropped client-side; schedule validation stays.

## Web admin console

New "Ad pricing" console section (`/ad-pricing`): rate rows grouped by market with
the global defaults first, a create form (country or global default × charge model),
inline rate editing, activate/deactivate toggles and deletion. Follows the existing
`ads` console section patterns (`lib/ads/api.ts` + server actions).

## Migration & seeds

- V64 creates the table and seeds **global-default** rows (NULL country, USD):
  FLAT 1000/day, CPM 500, CPC 50 — explicitly placeholder starting points so fresh
  environments work out of the box; admins are expected to add country rows and/or
  revise the defaults. All existing campaigns (in practice none) keep their already
  snapshotted prices — no data migration needed.
- Because the snapshot columns already exist and their semantics are unchanged,
  V48 campaigns need no rewriting.

## Known simplifications (documented, accepted)

1. **Advertiser-country pricing is gameable in theory**: the country of residence is
   self-declared, so an advertiser could relocate their profile to a cheaper market.
   Accepted for now: moving country changes the advertiser's whole community
   experience (default community is derived from it), which is a strong disincentive;
   and abuse can be corrected by an admin adjustment. Revisit when card checkout
   exists — payment-instrument country is the harder signal.
2. **Rate changes are not retroactive** even for drafts until they are re-saved; a
   draft that is never edited keeps its original snapshot through submission. This is
   intentional price certainty for the advertiser.
3. **Business campaigns price by the acting manager's country**, not the business's
   registered country — simple and consistent, since billing is done by the acting
   user today anyway.
4. **No per-placement or per-format price differentiation** — the rate is per
   charge-model only. The table can grow a placement column later without migration
   pain (resolution falls back to less specific rows).

## Testing

- Integration tests pin rates per test by inserting rate rows for the advertiser's
  country, so spend math stays exact and explicit.
- Coverage: resolution order (country row beats global default), unavailable rate
  errors, fee day-count rounding, currency mismatch rejection, snapshot independence
  from later rate edits, admin CRUD + audit, HTTP wiring.
