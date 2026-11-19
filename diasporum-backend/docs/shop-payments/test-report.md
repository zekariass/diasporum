# Test report: shop payments v10.16 (2026-11-17)

## Results

**Backend.** `./mvnw clean verify` ran on Windows 11 with Docker 28.0.4 and Testcontainers
`postgis/postgis:17-3.5`.

| | Count |
|---|---|
| Tests | 516 |
| Failures | 0 |
| Errors | 0 |
| Skipped | 0 |

The build result was **BUILD SUCCESS**. It includes:
- `ModuleBoundaryTest` (28): the new `payments` module is in the list, internals are private, and
  there are no cycles.
- `ShopPaymentLifecycleIntegrationTest` (26, new).
- `ShopMarketplaceIntegrationTest` (8; one assertion updated, see below).
- `FreshInstallSchemaEquivalenceTest` (1, new).
- The unchanged billing, events/ticketing and other module suites.

An earlier full run in the same session reported errors. Their causes:
- Container "connection refused", from Docker contention with concurrent test runs.
- A real FK regression: V41 capability rows blocked the existing `DELETE FROM countries` test
  cleanup. It was fixed by following the V35 country-config `ON DELETE CASCADE` convention.

The run above is the clean re-run after that fix.

**Mobile** (`diasporum-mobile`):
- `npx tsc --noEmit`: clean.
- `npx expo lint`: 0 errors, 23 warnings. All the warnings are pre-existing and none are in changed
  files.
- `npx jest src/__tests__/features/shop`: 4/4 passed.
- Full `npx jest`: 657 passed and 32 failed, in 6 suites (feed polls and reels, events-ui,
  jobs-ui, vehicles-ui).
  - None of the 6 failing suites imports shop code.
  - The working tree also holds concurrent, unrelated changes to navigation, feed, events and jobs
    files. The failures were not investigated as part of this work.

## What the new backend tests cover

`ShopPaymentLifecycleIntegrationTest` runs against real migrated PostgreSQL. The payment provider
is **`RecordingPaymentProvider`, a test double**: these are tests of Diasporum's state machine,
ledger and routing, **not Stripe integration tests**.

| Area | Tests |
|---|---|
| Hold, release, transfer | Earnings held until delivery + 7 days (3 days: not released; 8 days: released), reserved, transferred once; ledger buckets balance to 0 |
| Refunds | Before release (from held earnings, never paid); after transfer (reverses only the seller share: 4050 of 4500 at 10% commission); reserved-but-unsent transfer reduced and reservation released; idempotent per logical key |
| Late or edge payments | Payment after buyer cancel → full refund, no fulfilment; payment after the reservation expired → stock still decremented; stock sold out → that seller order refunded and cancelled, no transfer |
| Webhooks | Failed dispatch → RETRY → reprocessed on redelivery → acknowledged; payout matched on the connected account, not the bank destination; dispute booked and reversed when won |
| Transfers | Uncertain outcome retried with the same idempotency key, posted once |
| Commission | Category rule applies only to its category |
| Routing | Only configured methods offered; no route, suspended provider, disabled capability, unverified payee or missing funding route → blocked with reason; cross-border needs an approved corridor; blocked payout visible, then resolved on retry after the route is re-enabled |
| DB guards | Unverified capability cannot be enabled; route activation without capability rejected; unapproved ACTIVE account rejected; payout-account owner immutable; history rows written |
| Admin | Finance APIs require PLATFORM_ADMIN; adjustment needs a reason, is idempotent and is audited once |
| Reconciliation | Payment, refund and transfer all match their ledger postings |

`FreshInstallSchemaEquivalenceTest` checks that:
- the Flyway dump restores into a new database with an equivalent schema and identical per-table
  row counts;
- the committed `Diasporum_v10_16_full_schema.sql` is byte-identical to the migrated DDL;
- installing the committed `Diasporum_v10_16_strict_clean_install.sql` yields an equivalent schema
  and the same row counts.

"Equivalent" here means identical apart from PostgreSQL's non-idempotent deparse of
`IN (...)`-on-varchar CHECKs and partial-index predicates, which the test normalises.

The changed test is `ShopMarketplaceIntegrationTest.shippingZoneAndFlatRateMethodQuoteCheckout`.
With no provider configured, the quote is now **not** placeable and reports
`PAYMENT_UNAVAILABLE:NO_COLLECTION_ROUTE` (previously `canPlaceOrder` was true and placement then
failed). Placement still fails closed.

## Not tested

- Stripe test-mode (sandbox) calls. No sandbox credentials were used, and no automated test talks
  to Stripe.
- Flutterwave, Chapa, Paystack, Pesapal and M-Pesa: no adapters exist.
- Mobile screens on a device or simulator: only types, lint and unit tests.
- Provider-statement reconciliation, and FX: not implemented.
