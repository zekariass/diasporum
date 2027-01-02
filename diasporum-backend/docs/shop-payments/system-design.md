# Shop marketplace payments and payouts: system design (v10.16)

**Implemented by:**
- Migrations V40–V43.
- The `payments` module.
- `shopmarketplace` changes in `OrderLifecycleService`, `CheckoutService`, `PaymentService`,
  `SellerPayoutService` and `MarketplaceFinanceAdminService`.
- Mobile shop checkout and seller payout screens.

**Decision record:** [ADR-001](ADR-001-collection-vs-payout.md).
**Provider facts:** [provider-capability-matrix.md](provider-capability-matrix.md).

## 1. Country and market context

| Concept | Source of truth | Used for |
|---|---|---|
| Market country | `orders.market_country_id` → `marketplace_country_settings` | The marketplace rules, currency, collection routes and hold policy that apply |
| Buyer country | Delivery address country (`addresses.country_id`; must equal the market) | `COLLECT_PAYMENT` capability lookup |
| Seller (payee) country | `marketplace_sellers.legal_country_id` (verified business/legal country) | Payout methods, corridor checks |
| Payout destination country | `payee_payout_accounts.destination_country_id` | Payout route + capability lookup |
| Platform merchant country | `payment_provider_accounts.merchant_country_id` | `platform_country_id` of every capability |
| Shop market | `shops.primary_market_country_id` | Shop listing; products sell into markets via `product_market_availability` |
| Community | `shop_communities` (new) | Discovery and targeting only, never payment eligibility |

Profile origin and current country, and IP address, are **never** used for payment eligibility.

## 2. Data model

### 2.1 New and changed tables

The diagram covers the payments module and its links to the shop.

```mermaid
erDiagram
    payment_providers ||--o{ payment_provider_capabilities : has
    payment_provider_capabilities ||--o{ payment_provider_capability_history : "audited by trigger"
    payment_providers ||--o{ payment_provider_accounts : "platform accounts"
    currencies ||--o{ payment_provider_capabilities : ""
    payment_provider_accounts ||--o{ marketplace_collection_routes : collects
    payment_provider_accounts ||--o{ marketplace_payout_routes : pays
    payment_provider_accounts ||--o{ settlement_funding_routes : "collection side"
    payment_provider_accounts ||--o{ settlement_funding_routes : "payout side"
    marketplace_country_settings ||--o{ marketplace_collection_routes : "market"
    marketplace_country_settings ||--o{ marketplace_payment_corridors : "market"
    marketplace_sellers ||--o{ payee_payout_accounts : owns
    seller_payment_accounts ||--o| payee_payout_accounts : "connected account"
    payee_payout_accounts ||--o{ payee_payout_account_events : "audited by trigger"
    marketplace_sellers ||--o{ marketplace_payouts : ""
    marketplace_payouts ||--o{ marketplace_payout_items : ""
    marketplace_payouts ||--o{ marketplace_payout_attempts : ""
    seller_orders ||--o{ marketplace_payout_items : ""
    marketplace_payments }o--|| marketplace_collection_routes : "route used"
    seller_transfers }o--|| payee_payout_accounts : "destination used"
    marketplace_ledger_accounts ||--o{ marketplace_ledger_entries : "chart of accounts"
    payment_reconciliation_runs ||--o{ payment_reconciliation_items : ""
    shops ||--o{ shop_communities : "markets to"
```

| Table | Purpose |
|---|---|
| `currencies` | ISO 4217 codes and minor units. Every capability, route and payout references it. |
| `payment_providers` (V35, extended) | Shared registry. Adds `adapter_status` (whether Dyaspor code implements the provider) and `operational_status` (runtime kill switch: `SUSPENDED` removes every route without a deployment). |
| `payment_provider_capabilities` | One verified fact per row: provider × platform country × country × currency × method × operation. CHECKs: enabled ⇒ `VERIFIED_SUPPORTED`; verified ⇒ source URL and date. |
| `payment_provider_capability_history` | Append-only trigger log of verification and enablement changes, with the actor. |
| `payment_provider_accounts` | Dyaspor's own merchant accounts. Stores `secret_reference` (a config key name), **never secrets**. ACTIVE requires a compliance approval. |
| `marketplace_collection_routes` | Buyer methods per market, buyer country, currency and method, with priority, amount limits and an effective window. An activation trigger requires an enabled `COLLECT_PAYMENT` capability. |
| `marketplace_payout_routes` | Payout destinations per payee country, currency and destination type. An activation trigger requires the matching capabilities. |
| `marketplace_payment_corridors` | Explicit market → payee-country permission for cross-border sales. Domestic sales need none. ACTIVE requires approval. |
| `settlement_funding_routes` | Collection account → payout account funding (`SAME_PROVIDER_BALANCE` only within one account, or `PLATFORM_TREASURY_TRANSFER`). ACTIVE requires approval. |
| `payee_payout_accounts` | A seller's payout destinations: provider references and a masked label only. Status is one of PENDING_VERIFICATION, VERIFIED, REJECTED, RESTRICTED, SUSPENDED, EXPIRED or REVOKED. One default per seller. The owner is immutable (trigger). |
| `payee_payout_account_events` | Append-only trigger history: created, status, onboarding, default and details changes, with the actor. |
| `marketplace_payouts` / `_items` / `_attempts` | Payouts on non-transfer rails. `BLOCKED` rows record releasable earnings that have no compliant route, with a reason. |
| `payment_reconciliation_runs` / `_items` | Reconciliation results and their resolution trail. |
| `marketplace_ledger_accounts` | Chart of accounts. Ledger entries reference it by FK, and a trigger checks entity scope. |
| `shop_communities` | Communities a shop markets to. |

The main shop changes (V40 and V42):
- **Seller orders:** gain `refund_status` and `refunded_amount_minor` (refunds no longer overwrite
  the return status) and `funds_release_eligible_at` / `funds_released_at`.
- **Market policy:** per-market `payout_hold_days`, `auto_confirm_delivery_days` and
  `min_payout_amount_minor`.
- **Refunds:** `marketplace_refunds.idempotency_key` (unique), with `commission_reversal_minor` and
  `seller_share_minor`.
- **Transfers:** `seller_transfers` gains `CANCELLED`, attempt tracking, `ledger_reserved` and
  `idempotency_generation`.
- **Payments:** `marketplace_payments.provider_checkout_id` is split from the payment-intent id; the
  payment row records its collection route, provider account and method; and there is at most one
  settled payment per order.
- **Arithmetic CHECKs:** `net + commission = gross` and `transfer + adjustment = gross − commission`.
- **Currency consistency triggers:** order items, payments, refunds and transfers must match their
  parent's currency.
- **Ledger event types:** an explicit list. `MANUAL_ADJUSTMENT` requires an actor and a reason of
  at least 10 characters.
- **Indexes:** about 30 missing foreign-key indexes are added.

### 2.2 Fresh install

- **Fresh install:** `Diasporum_v10.16/Diasporum_v10_16_strict_clean_install.sql`.
- **DDL only:** `Diasporum_v10.16/Diasporum_v10_16_full_schema.sql`.

Both are generated from Flyway V1–V43 by `FreshInstallSchemaEquivalenceTest`. That test runs with
the normal suite and fails if:
- the DDL file differs from the migrations;
- the install file, once installed, yields a different schema;
- the install file, once installed, yields a different per-table row count.

The v10.13/v10.14 files are superseded; they predate V29–V43.

## 3. Routing

### 3.1 Buyer collection: `PaymentsApi.collectionOptions`

1. For each seller in the cart: if the payout country differs from the market, there must be an
   active, approved corridor (market, payee country, currency). Otherwise the result is
   `CROSS_BORDER_CORRIDOR_NOT_APPROVED`.
2. Collection routes must all hold:
   - the route is active and inside its effective window;
   - the amount is within the route limits and the capability limits;
   - the provider account is ACTIVE;
   - the provider is active, not SUSPENDED and its adapter is not NOT_IMPLEMENTED;
   - an **enabled** `COLLECT_PAYMENT` capability exists for (account merchant country, buyer
     country, currency, method);
   - the provider key is one the calling module can execute.
3. **Complete-route check.** For each candidate route, every seller must resolve a payout funded
   from that collection account (see 3.2). Otherwise the result is the payout reason.
4. Routes are deduplicated per method by priority. Each option's `optionKey` is the route id.

The quote returns `paymentMethods[]`; with none, it returns
`blockingIssues: ["PAYMENT_UNAVAILABLE:<reason>"]`. Placement re-resolves and requires the chosen
`optionKey`, so a route suspended between quote and place is never used.

### 3.2 Seller payout: `PaymentsApi.resolvePayout`

The payee's payout accounts are considered only if all of these hold:
- **The account itself:** VERIFIED and not expired, with a currency that matches (or is NULL for a
  multi-currency connected account).
- **The payout route:** an active route for the destination country, type and currency, within its
  limits.
- **The provider:** live (active, not suspended, adapter implemented).
- **The capabilities:** enabled for the route.
- **The funding:** an active funding route from the collection account.

Eligible accounts are ordered by default first, then route priority. **The seller's preference
never overrides eligibility.** The result is either a resolution or a single blocking reason:
`PAYEE_HAS_NO_VERIFIED_PAYOUT_ACCOUNT`, `NO_ELIGIBLE_PAYOUT_ROUTE` or
`NO_SETTLEMENT_FUNDING_ROUTE`.

## 4. Order, payment and payout lifecycle

```
quote ─► place (route chosen, reservations, Stripe hosted checkout, payment CREATED)
        └► verified webhook / reconcile job ─► finalizePaid
             ├─ order not awaiting payment (buyer cancelled / expired) → full refund, nothing fulfilled
             ├─ ORDER_PAYMENT + SELLER_ORDER_SPLIT (seller net → SELLER.PENDING)
             └─ confirm reservations (ACTIVE or EXPIRED) per seller order; shortage → that seller order refunded + CANCELLED
seller order DISPATCHED ─► DELIVERED by carrier tracking, buyer confirm-delivery, or the
        autoConfirmDeliveries job after auto_confirm_delivery_days (unlocks reviews and returns)
seller order DELIVERED (or dispatched + auto_confirm_delivery_days) + payout_hold_days,
        and no open buyer case on it
        └► releaseDueEarnings job ─► EARNINGS_RELEASE (PENDING → PAYABLE) ─► queuePayout
             ├─ connected account on same provider → seller_transfers PENDING + PAYOUT_RESERVATION (PAYABLE → RESERVED)
             └─ otherwise → marketplace_payouts BLOCKED (reason), retried hourly when configuration changes
processPendingTransfers job (SKIP LOCKED)
        ├─ not attempted yet: re-validate seller order (cancelled / refunded → CANCELLED, reservation
        │    released; refunds since queueing reduce it)
        ├─ success → SELLER_TRANSFER (RESERVED → out of CASH)
        ├─ uncertain (timeout, 409/429/5xx, Stripe idempotency_error) → resent unchanged with the same
        │    idempotency key inside the 20h window; never re-amounted, cancelled or re-queued
        └─ definite rejection → FAILED, reservation released; admin re-queue uses a new key generation
```

An attempted transfer whose outcome is unknown may already have been paid. Changing its amount would
make the provider refuse the key (`idempotency_error`), and a new key could pay a second time, so
only the same request is ever resent. The admin re-queue refuses any transfer whose money is still
reserved or whose failure is uncertain (`TRANSFER_NOT_REQUEUEABLE`).

**Returns** can be requested only on a DELIVERED or PARTIALLY_RETURNED seller order (otherwise
`RETURN_NOT_ELIGIBLE`; a buyer holding a dispatched order confirms delivery first). A rejected return
puts the seller order back in the status it had before the request (DELIVERED or PARTIALLY_RETURNED;
DISPATCHED for an older request made before delivery), with a status-history row.

**Placement races:**
- Placement locks the usage-limited discount codes it carries (`FOR NO KEY UPDATE`), then the stock
  rows it may draw from (`FOR UPDATE`), each in id order.
- Code usage and stock are read only after the locks are held, in new statements. Under READ
  COMMITTED, a row that another transaction only locked comes back with the locking statement's
  older snapshot, which would miss that transaction's reservations or order.
- A code's limits count settled redemptions plus `PAYMENT_PENDING` orders that carry it. An order
  stops counting when it is cancelled, fails or expires.

**Refunds** are idempotent per logical key: `so-cancel:{id}`, `return:{id}`, `allocation:{id}`,
`late-payment:{id}`, `case:{id}`. The provider idempotency key is derived from the logical key. Commission is
returned pro rata, and the total is exact for a full refund. The seller's share is taken in one of
three ways:

| State of the seller order | Where the seller share comes from |
|---|---|
| Earnings not yet released | `SELLER.PENDING` |
| Released, transfer not yet sent | The transfer is reduced or cancelled, and the reservation released |
| Released, waiting for finance on the manual rail | The `AWAITING_MANUAL_PAYMENT` payout is reduced or cancelled, and the reservation released |
| Released, transfer attempted but its outcome unknown | The transfer is left alone (it is resent unchanged). The share stays a negative `SELLER.PAYABLE` (a receivable), netted from later payouts; the reversal is recorded as FAILED so admins see it |
| Transfer already sent | Reversed from the transfer. A failed reversal leaves a negative `SELLER.PAYABLE` (a receivable) for admins to handle |

The same applies to the seller share of a lost chargeback.

**Webhooks:**
- Signature is verified before anything is stored.
- Each event row is claimed before dispatch.
- `RETRY` and stale `PROCESSING` events are reprocessed on redelivery; `PROCESSED` ones are
  acknowledged.
- Handled event types:
  - checkout completed, expired and async results;
  - `account.updated`;
  - `payout.*`, matched on the event's **connected account**;
  - `refund.updated` / `refund.failed` (a failed refund is reversed in the ledger);
  - `transfer.reversed`, which posts only the delta;
  - `charge.dispute.created` / `closed`.
- Each `charge.dispute.*` event is applied in one transaction, and each step is idempotent by its
  own key (provider dispute id, ledger key, the dispute's allocations). A retried event completes
  whatever an earlier attempt left undone: DISPUTE_OPENED and the hold while open; on close, the
  settlement of the holds and DISPUTE_WON. A `closed` event that arrives before its `created`
  event records and holds the dispute first.

**Buyer cases** (`marketplace_disputes.dispute_type='BUYER_SELLER_CASE'`, V53):
- **Opening:** the buyer opens a case on one seller order, giving a reason (NOT_RECEIVED,
  NOT_AS_DESCRIBED, DAMAGED, RETURN_REFUSED or OTHER) and a statement.
  - Allowed until the order is delivered and then for the case window after delivery
    (`diasporum.shop.fulfilment.case-window`, 30 days), whether or not the earnings were released
    meanwhile (decided 2026-12-15, V85), while something is still refundable. A case refund after
    release is taken back from the seller (transfer reversal, or a receivable netted from later payouts).
  - At most one case per seller order can be open.
  - None can be opened once a moderator has decided a case on that seller order, declined or
    refunded (`CASE_ALREADY_DECIDED`). After withdrawing a case the buyer can open one more; after
    two withdrawn cases, none (`CASE_LIMIT_REACHED`).
- **Statuses:** NEEDS_RESPONSE → UNDER_REVIEW → CLOSED.
  - The seller can answer once. The answer is due within `BuyerCaseService.SELLER_RESPONSE_DAYS`
    (3 days, stored in `evidence_due_at`), the deadline shown to the seller.
  - A late answer is still accepted until a moderator resolves the case.
  - The case is in the moderators' queue from the moment it opens, so a moderator can decide
    without the seller's answer once the deadline has passed.
- **Resolving:** a moderator for the order's market closes it in one of two ways:
  - REFUND: a full or partial refund through `refundSellerOrder` (logical key `case:{id}`).
  - DECLINE: a note to the buyer is required.
  - The buyer can also withdraw an open case.
- **Earnings:** an open case keeps the seller order's earnings held, so a case refund never has to
  claw back a payout. Chargebacks still go to the platform, as described in §7.

**Tax reversals:** after the order's tax transaction is filed, each SUCCEEDED refund, and each lost
chargeback on a platform-liable seller order, is filed with the tax provider as a partial reversal
(`tax_transaction_reversals`, V53/V92). This is Stripe `create_reversal` with `flat_amount` =
−(refund or disputed allocation), tax-inclusive, so Stripe reverses its tax share.
- **Unique reference:** `refund-{refundId}` or `chargeback-{allocationId}` (one per seller order a
  chargeback was split across); the idempotency key is `tax-reversal:` + the same id.
- **Lost chargebacks:** the allocation stores its platform-liable tax part (`tax_share_minor`, pro
  rata like a refund's). On loss it is booked DISPUTE_LOST (DR `PLATFORM.TAX_PAYABLE` / CR
  `PLATFORM.DISPUTE_LOSSES`): the platform already bore it in the dispute loss, and now owes it no
  more. Won chargebacks and seller-liable orders reverse nothing.
- **Retries:** a definite rejection is retried up to 10 attempts, then marked FAILED for manual
  filing. An uncertain outcome (timeout, 409, 429, 5xx) stays PENDING and is resent with the same
  key, reference and amount; it only becomes FAILED once the 20-hour key window has passed too.
- **Accuracy:** a flat amount is spread across the whole order's transaction. When one order holds
  several sellers' goods at different tax rates, the reversed tax is therefore an approximation.
  Line-item reversals would be exact, but need provider line-item ids we do not store.

## 5. Ledger

Double-entry, in minor units. Every transaction balances (a deferred trigger), and posted rows are
immutable. Each transaction is atomic even when its caller is not transactional. Posting is
idempotent per key (`ON CONFLICT DO NOTHING`): a repeated key returns the original transaction, also
when a concurrent transaction posted it first, without aborting the caller's transaction.

| Event | Debit | Credit |
|---|---|---|
| ORDER_PAYMENT | PLATFORM.CASH | PLATFORM.CLEARING |
| SELLER_ORDER_SPLIT | PLATFORM.CLEARING | SELLER.PENDING (net), PLATFORM.COMMISSION_REVENUE |
| EARNINGS_RELEASE | SELLER.PENDING | SELLER.PAYABLE |
| PAYOUT_RESERVATION | SELLER.PAYABLE | SELLER.RESERVED |
| PAYOUT_RESERVATION_RELEASE | SELLER.RESERVED | SELLER.PAYABLE |
| SELLER_TRANSFER | SELLER.RESERVED (pre-V42 transfers: PAYABLE) | PLATFORM.CASH |
| REFUND | SELLER.PENDING or PAYABLE (seller share), COMMISSION_REVENUE (commission share) | PLATFORM.CASH |
| REFUND_FAILED | exact reverse of the REFUND | |
| LATE_PAYMENT_REFUND | PLATFORM.CLEARING | PLATFORM.CASH |
| TRANSFER_REVERSAL | PLATFORM.CASH | SELLER.PAYABLE |
| DISPUTE_OPENED / DISPUTE_WON | DISPUTE_LOSSES / CASH | CASH / DISPUTE_LOSSES |
| DISPUTE_LOST (platform-liable tax share of a lost chargeback) | PLATFORM.TAX_PAYABLE | PLATFORM.DISPUTE_LOSSES |
| MANUAL_ADJUSTMENT | PLATFORM.ADJUSTMENTS or SELLER.PAYABLE | the other |
| REFUND / LATE_PAYMENT_REFUND, provider without a refund API (ArifPay) | as above | PLATFORM.REFUNDS_PAYABLE (instead of CASH) |
| MANUAL_REFUND_PAID (finance sent the refund) | PLATFORM.REFUNDS_PAYABLE | PLATFORM.CASH |

ArifPay orders (Ethiopia): see `arifpay.md`.

**Seller balances** are shown per currency in `GET /seller/shops/{id}/earnings` → `balances`:

| Balance | Meaning |
|---|---|
| Pending | Held: `SELLER.PENDING` |
| Available | `SELLER.PAYABLE`. A negative value is a refund or chargeback liability. |
| Reserved | In an in-flight payout: `SELLER.RESERVED` |
| Paid out | Derived from SELLER_TRANSFER minus TRANSFER_REVERSAL |

A payout can never exceed what is available, because reservations debit `PAYABLE`. The provider's
displayed balance is never used as the seller balance.

**Reconciliation** (`POST /api/v1/admin/shop/finance/reconciliation/runs`, body `{from, to,
providerStatements?}`) checks every settled payment, refund and transfer in a time window against
its ledger posting (scope `INTERNAL_LEDGER`; the response keeps `items`, `matched`, `exceptions`,
`runId`). Exceptions are recorded and resolved with a note.

Unless `providerStatements` is `false`, the same request then compares each provider's own
statement with the records (`ProviderStatementReconciliationService`, scope `PROVIDER_STATEMENT`,
one run per provider, listed under `providerStatements` in the response):

- `ProviderStatementAdapter` is the port; `StripeStatementAdapter` reads Stripe balance
  transactions for the window (100 per page, `starting_after`, `data.source` expanded, at most
  200 pages; a cut-short statement is marked `statementComplete=false` and never reports records
  missing). Amounts are compared in the source object's currency, so FX-settled charges still match.
- Records come from the window by their own timestamps; statement lines are read with a grace
  margin (`diasporum.shop.reconciliation.statement-grace`, default `PT24H`) and lines without a
  record in the window are looked up across all time, so timing differences are compared rather
  than reported missing.
- Item statuses: `MATCHED`, `AMOUNT_MISMATCH`, `CURRENCY_MISMATCH`, `MISSING_AT_PROVIDER` (a
  settled record not on the statement) and `MISSING_IN_RECORDS` (marketplace money on the
  statement with no settled record; V111). The statement line id is kept in
  `provider_transaction_id`.
- On a Stripe account shared with ticketing and subscriptions, a charge counts as marketplace
  money only when it carries a `transfer_group` (set by marketplace checkouts), a refund only when
  its charge is a marketplace payment, and every Connect transfer is marketplace money. Other lines
  are counted as `unattributed`; payouts to the platform bank, fees, disputes and transfer
  reversals are counted in `notReconciled` by type. Neither is reported as an exception.
- A provider without a statement API (ArifPay, the manual payout rail) is reported
  `STATEMENT_NOT_SUPPORTED`, an adapter without credentials `PROVIDER_NOT_CONFIGURED`, a provider
  error `FAILED` (with a FAILED run row). None of these fails the request; the internal run is
  committed before the provider is called, and no transaction is held open across provider calls.

## 6. APIs

**Buyer:**
- `POST /api/v1/shop/me/checkout/quote` → adds `paymentMethods[]`.
- `POST /api/v1/shop/me/checkout/{sessionId}/place` with body `{paymentOptionKey}`. The body is
  optional only when exactly one method is eligible. It fails with
  `PAYMENT_RETURN_URL_NOT_CONFIGURED` when the hosted-checkout return URLs are unset.
- `GET /api/v1/shop/checkout/return?orderId=&result=success|cancelled` (public, no JWT):
  - This is the hosted-checkout landing page. Stripe only redirects to HTTPS.
  - It opens the app's order screen via `diasporum.shop.app-order-url`.
  - It reads no data. Payment state still comes only from the webhook or reconciliation.
- `POST /api/v1/shop/me/seller-orders/{id}/confirm-delivery`:
  - The buyer confirms receipt of a DISPATCHED seller order. `SellerOrderView.canConfirmDelivery`
    says when this is offered.
  - It returns the order. Otherwise it fails with `DELIVERY_NOT_CONFIRMABLE`.
- `GET /api/v1/shop/me/returns`: the buyer's return requests, cursor-paginated. Each
  `ReturnRequestView` carries `orderId`.
- `POST /api/v1/shop/products/{id}/report` and `POST /api/v1/shop/shops/{id}/report` with
  `{reason, details}`:
  - They go to the shared `ModerationApi` intake.
  - Errors: `REPORT_DUPLICATE` and `CANNOT_REPORT_OWN_SHOP`.
- **Cases:**
  - `POST /api/v1/shop/me/seller-orders/{id}/cases` with `{reasonCode, statement}` → 201
    `BuyerCaseView`. `SellerOrderView.canOpenCase` and `openCaseId` drive the UI.
  - Errors: `CASE_ALREADY_OPEN`, `CASE_WINDOW_CLOSED`, `CASE_NOT_ALLOWED_FOR_ORDER`,
    `CASE_ALREADY_DECIDED`, `CASE_LIMIT_REACHED`, `INVALID_CASE_REASON`.
  - `GET /api/v1/shop/me/cases`, `GET /api/v1/shop/me/cases/{id}` and
    `POST /api/v1/shop/me/cases/{id}/withdraw`.
- `GET /api/v1/shop/products?communityId=` filters discovery to shops that market to a community.
  It is a filter only; buying is never restricted by community. `GET /api/v1/shop/shops/{id}`
  returns the shop's `communities`.
- Product reviews return their photos in `Review.media` (`product_review_media`).

**Seller**, under `/api/v1/shop/seller/shops/{shopId}`:
- `GET payout-settings` returns the available methods for the seller's verified country, the
  payout accounts with their eligibility, and the hold days.
- `POST payout-accounts` registers a bank or mobile-money destination. It returns
  `PAYOUT_METHOD_NOT_AVAILABLE` / `PAYOUT_METHOD_NOT_IMPLEMENTED` while no such rail exists.
  Connected accounts go through `POST payment-account/onboarding-link`, which is now refused with
  `PAYOUT_METHOD_NOT_AVAILABLE` where no route exists.
- `POST payout-accounts/{id}/default` (eligible accounts only).
- `DELETE payout-accounts/{id}` (refused while a payout is in flight).
- `GET earnings` adds `balances[]` and `blockedPayouts[]`, and `payoutHistory[]`: every payout to the
  seller with its `kind` (ORDER_PAYOUT: a per-order transfer or payout; BALANCE_PAYOUT: a balance
  sweep; MANUAL_PAYOUT: anything on the manual rail), seller-facing `status` (BLOCKED, PENDING,
  PROCESSING, AWAITING_MANUAL_PAYMENT, PAID, PARTIALLY_REVERSED, REVERSED, FAILED, CANCELLED), a
  `reason` code for BLOCKED/FAILED, amount, dates, and for order payouts the order breakdown
  (`orderTotal − commission − platformTaxMinor = sellerNet`, `sellerNet − deductions = amount`).
  `totals[]` carries `tax` and `platformTax`; seller order detail carries `platformTaxMinor` (tax
  collected and kept by the platform as the liable party).
- Seller-initiated payout requests are **not offered**: payouts are automatic after release.
- `GET reviews` is cursor-paginated (`Page<Review>`) and includes reviews still in moderation.
- Every shipment, label and tracking action checks that the seller order belongs to `{shopId}`, and
  that the shipment belongs to the seller order.
- A label's cost is taken from `SELLER_PAYABLE` when it is bought, once per label. Voiding an unused
  label posts the reverse at once; the platform carries the cost if the carrier later refuses the refund.
- `GET cases` lists the shop's buyer cases. `POST cases/{caseId}/response` with `{response}` is a
  single answer, allowed while the case is NEEDS_RESPONSE; it needs the ORDERS permission.
- `GET` and `PUT communities` manage the shop's community targeting, with body
  `{communityIds (≤10), homeCommunityId}`.
  - The PUT needs the SHOP_ADMIN permission.
  - The home community requires the acting seller's active membership.

**Admin, marketplace** (`/api/v1/admin/shop`):
- **Who can use it:**
  - Moderation needs PLATFORM_ADMIN or PLATFORM_MODERATOR, either global or for the target's
    country.
  - Pending queues list only the moderator's countries.
- **Queues and actions:**
  - Pending queues: `sellers`, `shops`, `products` and `reviews?type=PRODUCT|SHOP`.
  - `POST sellers|shops/{id}/moderation`.
  - `POST products/{id}/moderation`: APPROVE, REJECT or REMOVE.
  - `POST reviews/{type}/{id}/moderation`: APPROVE, REJECT, HIDE or REMOVE.
  - `GET cases/open` lists open buyer cases, oldest first.
  - `POST cases/{id}/resolution` takes `{outcome: REFUND|DECLINE, amountMinor?, note?}`. REFUND
    defaults to everything still refundable.
- **Money settings:** `PUT markets/{countryId}` and commission-rule writes require a global
  PLATFORM_ADMIN.
- **Effects:**
  - Outcomes notify the seller with the `MODERATION` notification type.
  - A review publishing notifies the seller.
  - Every action writes `moderation_actions` and `audit_logs`.

**Admin, payments** (`/api/v1/admin/payments`, PLATFORM_ADMIN):
- Providers: list and update, including the operational kill switch.
- Capabilities: list, upsert verification (with source and date), enable or disable, view history.
- Provider accounts: create, approve, set status.
- Collection and payout routes: create, activate, suspend.
- Corridors: create, approve, activate.
- Funding routes: create, approve, activate.
- Payee accounts: list, view events, set status.
- Payouts: list.

**Admin, marketplace finance** (`/api/v1/admin/shop/finance`, PLATFORM_ADMIN):
- Payout policy per market.
- Failures dashboard: failed transfers, blocked payouts, failed refunds and reversals, seller
  receivables, open disputes.
- Re-queue a definitively failed transfer.
- Early release with a reason.
- Audited manual adjustment.
- Reconciliation runs, items and resolution.

Every admin mutation writes `audit_logs`.

## 7. Security, compliance and operations

- **Secrets:** never stored in the database.
  - Provider credentials stay in Spring configuration / environment, e.g.
    `diasporum.shop.stripe.secret-key`.
  - `payment_provider_accounts.secret_reference` only names the key.
- **Financial account data:**
  - Only provider references (connected account ids, beneficiary ids) and a masked label are
    stored.
  - Bank and wallet details belong in provider-hosted onboarding.
- **PCI DSS:** card data never touches Dyaspor, because collection uses provider-hosted
  checkout. This keeps the platform in the reduced-scope (SAQ A-style) model, subject to the QSA's
  confirmation.
- **KYC/KYB and beneficiary ownership:**
  - These are the provider's onboarding (Stripe Connect) plus Dyaspor seller moderation.
  - A payout account must be `VERIFIED` to receive money.
  - The owner of a payout account cannot be changed in place (trigger).
  - Every status and details change is recorded with its actor.
- **Sanctions and prohibited countries:** enforced by not creating routes or corridors. No
  in-house screening engine exists; that would need a provider or vendor check before activating
  new corridors.
- **Regulatory position:**
  - The platform collects and later disburses funds.
  - Under separate charges and transfers, Stripe's licensing covers Connect.
  - Holding funds or using Global Payouts, Flutterwave or Paystack may require FCA safeguarding or
    payment-services authorisation, and local licences (CBN, BoG, CBK, NBE).
  - **These routes stay disabled until legal sign-off is recorded as the compliance reference.**
  - See the open questions in the capability matrix.
- **FX:**
  - Cross-currency payouts need `settlement_currency ≠ transaction_currency` on an approved
    corridor plus an enabled `FX_CONVERSION` capability.
  - **Not implemented:** routing requires currency equality today.
- **Disputes (chargebacks):**
  - Booked against the platform (`PLATFORM.DISPUTE_LOSSES`).
  - Recovering from the seller is a policy decision, done via reversal or manual adjustment. It is
    not automatic.

## 8. Implemented, mocked, unavailable

| Area | Status |
|---|---|
| Capability, route, corridor and funding model + DB guards | Implemented; tested on PostgreSQL 17 / PostGIS 3.5 |
| Routing engine (collection + payout) | Implemented; integration-tested with a provider double |
| Hold, release, reserve and transfer ledger flow | Implemented; integration-tested with a provider double |
| Stripe Connect adapter | Pre-existing; updated call sites. **Not exercised against Stripe test mode in this change.** |
| Payout rails other than Connect transfers (Flutterwave, Chapa, Paystack, Global Payouts, M-Pesa) | **Not implemented.** The `PayoutRailAdapter` port exists with no implementations; payouts become BLOCKED |
| Local payment collection adapters (Chapa, Flutterwave, Paystack, Pesapal) | **Not implemented**; their capabilities are not enabled |
| Provider-statement reconciliation | Implemented for Stripe balance transactions (V111); integration-tested with a statement double and unit-tested against a local Stripe stub, **not against Stripe test mode**. ArifPay and the manual rail report `STATEMENT_NOT_SUPPORTED` |
| FX conversion | Not implemented |
| Next.js admin UI | Not implemented: the APIs exist, but `diasporum-web` has no admin application |
| Shop ↔ community targeting | Implemented: seller `communities` endpoints, shop detail, `communityId` search filter |
| Buyer cases (buyer-facing disputes) | Implemented (V53): buyer open and withdraw, seller response, moderator refund or decline, payout hold. No admin UI |
| Product and review moderation (MANUAL mode) | Implemented: admin queues and actions, with seller notifications |
| Delivery confirmation | Implemented: buyer confirm-delivery and the auto-confirm job |
| Stripe Tax transactions | Implemented: paid orders' calculations (V51) and refund reversals (V53) are filed by a job. **Neither has been exercised against Stripe test mode** |
| Shippo webhook | Shared-secret token (Shippo does not sign). Events are claimed and retried like Stripe events |
| Unused schema | `marketplace_promotions` (and related tables), `tax_documents` (and lines) and `tax_registrations` have no code yet. Stripe Tax keeps the registrations and the filed documents, so these stay schema-only until a product decision needs them |
