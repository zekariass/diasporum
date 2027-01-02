# Deploying the v10.16 payments changes (V40–V43)

## 1. What the migrations do to an existing database

| Migration | Effect on existing data |
|---|---|
| V40 shop payment-lifecycle fixes | Additive columns and constraints. Back-fills `seller_orders.refunded_amount_minor` / `refund_status` from existing refunds. Copies Stripe Checkout ids (`cs_…`) into the new `marketplace_payments.provider_checkout_id`. Adds about 30 FK indexes. The `paid_at` CHECK is added `NOT VALID`, so historical rows are not re-validated. |
| V41 payments routing and payouts | New tables and triggers. Extends `payment_providers`. **Back-fills one `payee_payout_accounts` row per existing `seller_payment_accounts` row:** VERIFIED where `charges_enabled AND payouts_enabled`, otherwise PENDING / RESTRICTED / REJECTED. |
| V42 shop design hardening | Chart of accounts, plus an FK from ledger entries to it. Existing codes are covered. Explicit ledger event types. Fund-hold columns, defaulting to 7 hold days and 30 days to auto-confirm delivery. **Marks every already-split, non-cancelled seller order as released**, because it was paid out under the old immediate-transfer flow and its ledger lines are on `SELLER.PAYABLE`. Adds arithmetic and currency checks. |
| V43 reference seeds | Currencies, providers (FLUTTERWAVE, PAYSTACK, PESAPAL, MPESA_DARAJA), and the capability matrix from `provider-capability-matrix.md`. Countries are resolved by ISO2, and a missing country row is skipped. |

**Pre-flight check:** V40 and V42 add constraints that could fail on corrupt historical data. Run
these on a copy of production first:

```sql
-- must return 0 rows each
SELECT id FROM seller_orders WHERE seller_net_amount_minor + commission_amount_minor
  <> subtotal_amount_minor + shipping_amount_minor - discount_amount_minor + tax_amount_minor;
SELECT id FROM seller_transfers WHERE transfer_amount_minor + adjustment_amount_minor
  <> gross_amount_minor - commission_amount_minor;
SELECT order_id FROM marketplace_payments WHERE status IN ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED')
  GROUP BY order_id HAVING count(*) > 1;
SELECT DISTINCT ledger_account_code FROM marketplace_ledger_entries
  WHERE ledger_account_code NOT IN ('PLATFORM.CASH','PLATFORM.CLEARING','PLATFORM.COMMISSION_REVENUE','SELLER.PAYABLE');
SELECT DISTINCT event_type FROM marketplace_ledger_transactions
  WHERE event_type NOT IN ('ORDER_PAYMENT','SELLER_ORDER_SPLIT','REFUND','TRANSFER_REVERSAL');
```

**In-flight transfers** that were queued before the upgrade keep `ledger_reserved = false`. They
settle against `SELLER.PAYABLE`, as before.

## 2. Behaviour change at deploy time

> **After V41–V43 alone, shop checkout offers no payment method** until an admin configures routes.
> This is intentional: nothing is activated on an unverified assumption.
> Plan the configuration (section 3) into the same release window.

Other behaviour changes:
- Seller transfers no longer happen minutes after payment. They follow delivery plus
  `payout_hold_days`.
- `POST …/payment-account/onboarding-link` is refused with `PAYOUT_METHOD_NOT_AVAILABLE` for sellers
  whose verified country has no active connected-account payout route.

## 3. Activating Stripe Connect for a GB market (the only verified route today)

All calls go to `/api/v1/admin/payments` and need a GLOBAL `PLATFORM_ADMIN`. `{GB}` is the GB country
id and `{acct}` is the returned provider account id.

1. **Confirm the capabilities seeded by V43:**
   `GET /capabilities?providerKey=STRIPE&countryId={GB}`. The collection (CARD, APPLE_PAY,
   GOOGLE_PAY), onboarding, transfer and refund rows should be VERIFIED_SUPPORTED and enabled.
2. **Register the platform account:**
   `POST /provider-accounts` with
   `{"providerKey":"STRIPE","accountLabel":"Dyaspor GB","merchantCountryId":"{GB}","environment":"LIVE","secretReference":"diasporum.shop.stripe.secret-key"}`.
   The secret itself stays in configuration (`DIASPORUM_SHOP_STRIPE_SECRET_KEY` and
   `DIASPORUM_SHOP_STRIPE_WEBHOOK_SECRET`, bound explicitly in `application.yaml`). `secretReference`
   only names it.
3. **Approve it:** `POST /provider-accounts/{acct}/approve` with
   `{"complianceReference":"<contract / legal sign-off ref>"}`.
4. **Activate it:** `POST /provider-accounts/{acct}/status` with `{"status":"ACTIVE"}`.
5. **Create the collection route:** `POST /collection-routes` with
   `{"marketCountryId":"{GB}","currencyCode":"GBP","paymentMethod":"CARD","providerAccountId":"{acct}"}`.
   Then `POST /collection-routes/{id}/active` with `{"active":true}`.
6. **Create the payout route:** `POST /payout-routes` with
   `{"payeeCountryId":"{GB}","currencyCode":"GBP","destinationType":"CONNECTED_ACCOUNT","providerAccountId":"{acct}"}`.
   Then activate it.
7. **Create the funding route:** `POST /funding-routes` with
   `{"collectionAccountId":"{acct}","payoutAccountId":"{acct}","currencyCode":"GBP","fundingMechanism":"SAME_PROVIDER_BALANCE"}`.
   Then approve it, then activate it.
8. **Optional cross-border (e.g. GB market, US sellers):**
   - Add a US payout route in USD.
   - Add a USD funding route.
   - Create a corridor GB→US (USD/USD), then approve and activate it.
   - Note that a GB market priced in GBP needs a USD settlement and FX, which **is not implemented**.

Steps the database will refuse, by design:
- Activating a route whose capability is not enabled: `ROUTE_CAPABILITY_NOT_ENABLED`.
- Activating an unapproved account, corridor or funding route: `CK_…_REQUIRES_APPROVAL`.

**Kill switch:** `PUT /providers/STRIPE` with `{"operationalStatus":"SUSPENDED","note":"…"}` removes
Stripe from every checkout and payout immediately. Setting it back to `OPERATIONAL` restores it.

**Payout policy per market:** `PUT /api/v1/admin/shop/finance/markets/{GB}/payout-policy` with
`{"payoutHoldDays":7,"autoConfirmDeliveryDays":30}`.

## 4. Local development

Demo checkout has no payment method until routes exist. To exercise checkout locally against Stripe
**test mode**:
- Run steps 2–7 with `"environment":"TEST"`.
- Set `DIASPORUM_SHOP_STRIPE_SECRET_KEY` to a test key.

The local seeder deliberately does not fabricate compliance approvals.

## 5. Fresh installs

```bash
psql -v ON_ERROR_STOP=1 --single-transaction -d <empty_db> -f Diasporum_v10.16/Diasporum_v10_16_strict_clean_install.sql
```

The file is equivalent to Flyway V1 to the latest migration (V51 at the time of writing), without
`flyway_schema_history`. If Flyway will manage the database afterwards, baseline it at that version
(`spring.flyway.baseline-on-migrate=true`, `baseline-version=<latest>`) before the next migration.

`FreshInstallSchemaEquivalenceTest` fails the build when this file drifts from the migrations.

## 6. Scheduled jobs (`diasporum.shop.jobs.*`)

| Property | Default | Job |
|---|---|---|
| `expiry-interval` | PT1M | Expire lapsed inventory holds and unpaid checkout sessions |
| `payment-reconcile-interval` | PT2M | Reconcile CREATED / REQUIRES_ACTION / PROCESSING payments with the provider |
| `auto-confirm-interval` | PT1H | Mark DISPATCHED seller orders DELIVERED after the market's `auto_confirm_delivery_days` |
| `release-interval` | PT15M | Release held earnings that are due (skipping seller orders with an open buyer case), and queue payouts |
| `blocked-payout-interval` | PT1H | Re-resolve BLOCKED payouts |
| `transfer-interval` | PT5M | Send queued transfers, and retry uncertain ones with the same key |
| `tax-transaction-interval` | PT10M | File paid orders' committed Stripe Tax calculations as tax transactions, then file succeeded refunds as reversals |
| `tracking-interval` | PT15M | Poll Shippo tracking for open shipments (webhook fallback) |

How the jobs behave with several instances and on failure:
- **One instance per job.** Each job holds a PostgreSQL session advisory lock while it runs, so
  only one instance runs a given job at a time.
- **Failures stay local.** Items are claimed with row locks (`FOR UPDATE SKIP LOCKED` where
  applicable) and processed in their own transactions. A failing item is logged and retried on the
  next run without blocking the rest of the batch.
- **Provider calls are outside the reservation transaction.** Session expiry releases
  reservations first, then calls the payment provider, so a provider outage never keeps stock
  locked.
- **Switching jobs off.** Set `diasporum.shop.jobs.enabled=false` (`DIASPORUM_SHOP_JOBS_ENABLED`)
  to disable all of them, for example on API-only nodes.

## 6a. Required shop configuration

`application.yaml` binds every `diasporum.shop.*` setting to an explicit environment variable; see
`.env.example`. In every shared environment:
- **Moderation:**
  - `DIASPORUM_SHOP_MODERATION_MODE=MANUAL`. Products, shops and sellers then wait in the
    `/api/v1/admin/shop/*/pending` queues.
  - `DIASPORUM_SHOP_REVIEWS_AUTO_PUBLISH=false`. Reviews then wait in
    `/api/v1/admin/shop/reviews/pending`.
- **Tax:** `DIASPORUM_SHOP_TAX_ENVIRONMENT=LIVE` (the default). It must match a LIVE
  `tax_provider_configurations` row for each tax-enabled market, or checkout fails closed with
  `TAX_PROVIDER_NOT_CONFIGURED`.
- **Payment return pages:** `DIASPORUM_SHOP_PAYMENT_RETURN_URL` and `DIASPORUM_SHOP_PAYMENT_CANCEL_URL`.
  - Point both at this API's public page `GET /api/v1/shop/checkout/return`, using
    `result=success|cancelled` and `orderId={ORDER_ID}`.
  - That page hands the buyer back to the app through `DIASPORUM_SHOP_APP_ORDER_URL` (default
    `diasporummobile://shop/orders/{ORDER_ID}`).
  - If either URL is blank, placing an order fails with `PAYMENT_RETURN_URL_NOT_CONFIGURED`.
- **Seller set-up on the website:** `DIASPORUM_SHOP_CONNECT_WEB_URL=https://<site>/business/payouts`. Stripe sends
  sellers who started on the website back there. If it is blank, the website answers with
  `PAYMENT_ONBOARDING_RETURN_URL_NOT_CONFIGURED`, and sellers set up Stripe in the app.
- **Reference seeder:** `DIASPORUM_SHOP_SEED_REFERENCE_ENABLED=true` (`diasporum.shop.seed-reference-enabled`)
  outside the `local` profile seeds categories and the global commission rule.
  - Since this change, the launch markets are created **DISABLED** with every capability off, and
    no TEST tax configuration is added.
  - Enable each market with `PUT /api/v1/admin/shop/markets/{countryId}`.
  - Existing market rows are never modified.
- **Buyer cases:** moderators resolve them through `/api/v1/admin/shop/cases/*`. There is no admin
  UI yet, so plan who works the queue before launch. An open case holds the seller's payout.
- **Shippo webhook:** append `?token=<DIASPORUM_SHOP_SHIPPO_WEBHOOK_TOKEN>` to the URL. Failed
  events are stored as RETRY and reprocessed when Shippo redelivers them.

## 7. Rollback

The migrations are additive, and the old code ignores the new columns and tables. Rolling back the
application is safe, but it re-enables the old behaviour, including the bugs listed in the audit:
- immediate transfers, which are paid even for refunded orders;
- zero-commission orders that cannot be finalised.

Do not roll back the database; Flyway has no down-migrations here.
