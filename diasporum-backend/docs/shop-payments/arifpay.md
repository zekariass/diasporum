# ArifPay shop checkout (Ethiopia, ETB)

Ethiopian buyers pay shop orders on ArifPay's hosted checkout (telebirr, CBE Birr, cards and banks as
enabled on the merchant account). The money lands in the platform's ArifPay merchant account; sellers
are paid by finance staff on the manual payout rail (V90). Adapter:
`shopmarketplace/internal/infrastructure/arifpay/ArifPayShopPaymentProvider` (on the shared
`payments.arifpay.ArifPayClient`, also used by billing and event tickets).

**Not verified against a live or sandbox ArifPay account.** See "Before going live" below.

## How an order is paid

1. Checkout picks ArifPay only through the routing tables: an active ARIFPAY provider, a
   `COLLECT_PAYMENT` capability, an approved provider account and an active collection route for the
   market, buyer country and currency (e.g. ET / ET / ETB). Nothing in code names a country.
2. One ArifPay session covers the whole checkout: one line per seller order (several sellers are
   fine). Its `expireDate` is the order's payment window (`hostedCheckoutTtl`, at least 31 minutes);
   the stock hold outlives it by a 5-minute grace, as for Stripe. The nonce is `<orderId>.<random>`;
   the buyer's delivery phone is sent when it is an Ethiopian mobile number.
3. The app shows the page in a WebView (`/(app)/shop/pay/[orderId]`). ArifPay sends the buyer back to
   `GET /api/v1/shop/checkout/return` (success / cancel / error); the WebView closes there.
4. **Confirmation comes only from ArifPay's API** (`GET /api/checkout/session/{id}`), triggered by:
   - the unsigned notify callback `POST /api/v1/shop/webhooks/arifpay` (its body only names the
     session; unknown sessions are ignored without calling ArifPay),
   - the buyer's return (`/checkout/return?result=success` re-checks before redirecting),
   - the order view (`GET /shop/me/orders/{id}`) and the reconcile job (every 2 minutes).
   Each path runs the same `OrderLifecycleService.finalizePaid` as Stripe; it is idempotent.
5. ArifPay must report exactly the order total in ETB. A different or missing amount leaves the
   order unpaid and the payment `PROCESSING` / `AMOUNT_MISMATCH`, listed under `flaggedPayments` in
   `GET /api/v1/admin/shop/finance/failures`.
6. ArifPay never reports expiry itself and its pages cannot be closed. When the stock hold lapses and
   ArifPay still says pending, the expiry job fails the order (`CHECKOUT_EXPIRED`) and frees the
   stock. If the buyer pays anyway, the late payment is owed back (see refunds).

## Settlement and payouts

- No Stripe step runs for these orders: no Connect transfer, `source_transaction`, reversal, Stripe
  Tax filing or Stripe call of any kind.
- Seller earnings follow the usual hold/release. A released order resolves its payout through the
  routing engine; for an ET seller with a **verified MANUAL_PAYOUT bank or mobile-money account** it
  becomes an `AWAITING_MANUAL_PAYMENT` payout that finance marks paid or failed
  (`/api/v1/admin/shop/finance/manual-payouts`). This needs a `PLATFORM_TREASURY_TRANSFER` funding
  route from the ArifPay account to the manual payout account.
- A refund (return, buyer case, partial cancellation) or a lost chargeback while the payout waits takes
  the seller's share out of it: the payout is reduced, or cancelled when nothing is left, and that part
  of the reservation is released. Marking it paid re-checks it first and refuses (409) when the seller
  is not ACTIVE or the shop is suspended (`MANUAL_PAYOUT_SELLER_NOT_PAYABLE`), the payout account is
  no longer VERIFIED (`MANUAL_PAYOUT_ACCOUNT_NOT_VERIFIED`), a chargeback still holds the earnings
  (`MANUAL_PAYOUT_CHARGEBACK_OPEN`) or the amount is more than is still owed
  (`MANUAL_PAYOUT_AMOUNT_NOT_DUE`; mark it failed and the balance payout pays what is owed).
- ArifPay's processing fee is not reported by an API, so `PLATFORM.PROVIDER_FEES` is not booked for
  these payments; book it from the ArifPay statement if needed (manual adjustment).

## Refunds (no refund API)

A refund of an ArifPay order (seller refund, return, buyer case, allocation failure, late payment)
is booked when it is decided, with `marketplace_refunds.settlement_mode = 'MANUAL'`, status
`PENDING`. The seller, commission and tax shares come back exactly as for a provider refund; only
the cash side differs:

| Event | Debit | Credit |
|---|---|---|
| REFUND (manual) | SELLER.PENDING/PAYABLE, COMMISSION_REVENUE, TAX_PAYABLE | **PLATFORM.REFUNDS_PAYABLE** |
| LATE_PAYMENT_REFUND (manual) | PLATFORM.CLEARING | **PLATFORM.REFUNDS_PAYABLE** |
| MANUAL_REFUND_PAID | PLATFORM.REFUNDS_PAYABLE | PLATFORM.CASH |

`PLATFORM.REFUNDS_PAYABLE` (LIABILITY, V94) is what the platform owes buyers and has not sent yet.

Finance staff send the money (ArifPay dashboard, bank or mobile-money transfer) and record it:
- `GET /api/v1/admin/shop/finance/manual-refunds` — the queue, oldest first, with order number,
  amount, ArifPay session and transaction id and the buyer's phone.
- `POST /api/v1/admin/shop/finance/manual-refunds/{refundId}/paid` with
  `{"reference":"<bank / wallet reference>","note":"…"}` — marks it SUCCEEDED, posts
  MANUAL_REFUND_PAID under `manual-refund-<id>`, audits `SHOP_MANUAL_REFUND_PAID` and tells the
  buyer. Repeating it with the same reference is a no-op.

The buyer sees "Refund being processed" (notification, and the refund's pill in the order) until
then. The provider-refund retry job never touches manual refunds, and they are not listed as stuck
failed refunds (`awaitingManualRefunds` in `/failures` instead). Reconciliation expects the CASH
credit under `manual-refund-<id>` once a manual refund is sent.

## Chargebacks

Not applicable: ArifPay has no card-network dispute flow or dispute API for these payments, and no
dispute webhooks reach Diasporum. A buyer complaint goes through a buyer case and, if upheld, a
manual refund.

## Tax

ArifPay has no tax engine (`supportsPlatformTaxFiling() == false`):
- When the market's `tax_liable_party` is AUTO (null), an ArifPay order's tax is the **SELLER's**,
  even if the market's tax provider would otherwise file for the platform.
- A market that names PLATFORM keeps that choice, but nothing is filed in a provider tax account
  for an ArifPay order (`TaxService.recordPaidTransactions` skips it): the platform files it itself.
- The market should use a tax configuration that does not call Stripe (e.g. `NO_COLLECTION`, or
  `tax_enabled=false`); a Stripe Tax configuration would call Stripe at quote time.

## Enabling ArifPay for a market (admin calls)

Nothing is activated by the migrations. With a GLOBAL `PLATFORM_ADMIN`, under
`/api/v1/admin/payments` (`{ET}` = Ethiopia's country id):

1. Configuration: `DIASPORUM_ARIFPAY_API_KEY`, `DIASPORUM_ARIFPAY_BASE_URL` (sandbox
   `https://gateway.arifpay.org`), `DIASPORUM_SHOP_ARIFPAY_NOTIFY_URL` (public HTTPS URL of
   `POST /api/v1/shop/webhooks/arifpay`) and the shop return/cancel URLs
   (`DIASPORUM_SHOP_PAYMENT_RETURN_URL`, `DIASPORUM_SHOP_PAYMENT_CANCEL_URL`). Without the key and an
   HTTPS notify URL the adapter reports itself unavailable and ArifPay routes offer nothing.
2. `PUT /providers/ARIFPAY` — activate it (`isActive: true`, `operationalStatus: OPERATIONAL`).
3. `PUT /capabilities` — ARIFPAY `COLLECT_PAYMENT`, platform country ET, country ET, currency ETB,
   payment method `ARIFPAY`, with the source URL and date it was verified.
4. `POST /provider-accounts` (`providerKey: ARIFPAY`, `merchantCountryId: {ET}`,
   `secretReference: diasporum.arifpay.api-key`), then approve it, declare settlement currency ETB
   and set it ACTIVE.
5. `POST /collection-routes` — market ET, buyer country ET, ETB, `ARIFPAY`, the account above; then
   activate it.
6. Manual payout rail (if not already on): activate `MANUAL_PAYOUT`, add its `PAYOUT_TO_BANK` /
   `PAYOUT_TO_MOBILE_MONEY` capabilities for ET in ETB, a MANUAL_PAYOUT provider account, payout
   routes (`BANK_ACCOUNT` / `MOBILE_MONEY`, ETB) and a `PLATFORM_TREASURY_TRANSFER` funding route
   from the ArifPay account to the manual account (approve, then activate).
7. Sellers register bank / mobile-money details in the app; finance verifies them
   (`PUT /payee-accounts/{id}/status` → `VERIFIED`).
8. Market: `PUT /api/v1/admin/shop/markets/{ET}` with ETB as a supported currency, and a tax setup as
   described above.

Kill switch: `PUT /providers/ARIFPAY` with `operationalStatus: SUSPENDED`.

## Before going live (needs a real ArifPay sandbox run)

- The exact session-status values and where they sit in `GET /api/checkout/session/{id}`
  (`transaction.transactionStatus` / `paymentStatus` are read), and whether `totalAmount` is the
  collected amount in birr.
- Whether ArifPay requires `phone`, `beneficiaries` or `paymentMethods` in the create call (the
  shared client sends neither of the last two).
- The notify callback body (`sessionId` / `uuid` / `nonce` are read) and whether ArifPay retries on
  a 5xx.
- `expireDate` handling (sent as Addis Ababa local time) and what a status read returns after it.
- Whether "CANCELLED" can still turn into a payment; fees and settlement timing for the
  reconciliation of PLATFORM.CASH against the ArifPay statement.
