# Ticket payments: live verification checklist

Run this before a currency is added to `DIASPORUM_TICKET_ALLOWED_CURRENCIES`, and once for the default currencies before the
first real sale. The automated tests use fake providers; they prove our logic, not that Stripe or ArifPay behave as we assume.

Status on 2026-12-15: **nothing on this page has been run yet.** The default currencies are standard two-decimal ones, which
makes them low risk, not verified.

## How the allow-list works

`diasporum.events.ticketing.allowed-currencies` (`DIASPORUM_TICKET_ALLOWED_CURRENCIES`, comma separated). Blank means
`GBP,USD,CAD,EUR,AUD`. A value **replaces** the default, so list every currency you want, e.g. `GBP,USD,CAD,EUR,AUD,ETB`.

- An organiser can only choose a listed currency (`TICKET_CURRENCY_NOT_SUPPORTED`). This includes free-ticket events, because
  the event's currency is saved either way.
- An event that already uses a currency you remove keeps it: free tickets still work, paid quotes and new paid orders are
  refused. Orders already created can still be paid, refunded and disputed.
- Restart the backend after a change. The mobile app reads the list from the server; no app release is needed.

## Record of runs

| Currency | Provider | Environment | Date | Run by | Result / notes |
|---|---|---|---|---|---|
| GBP | Stripe | test | | | |
| USD | Stripe | test | | | |
| CAD | Stripe | test | | | |
| EUR | Stripe | test | | | |
| AUD | Stripe | test | | | |
| ETB | ArifPay | sandbox | | | |

## Part 1: Stripe

### Setup (test mode only)

- [ ] `STRIPE_SECRET_KEY` is an `sk_test_` key.
- [ ] Mobile build has `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` set to the matching `pk_test_` key and includes the Stripe native
      module. If not, checkout says card payments are unavailable in this build.
- [ ] Webhooks reach `POST /api/v1/webhooks/ticket-payments`. Locally:
      `stripe listen --forward-to localhost:8080/api/v1/webhooks/ticket-payments`, and put the printed `whsec_` value in
      `STRIPE_TICKETS_WEBHOOK_SECRET`.
- [ ] On a deployed environment the endpoint is subscribed to: `payment_intent.succeeded`, `payment_intent.payment_failed`,
      `payment_intent.canceled`, `refund.created`, `refund.updated`, `refund.failed`, `charge.refunded`,
      `charge.dispute.created`, `charge.dispute.closed`.
- [ ] `PAYOUT_DATA_ENCRYPTION_KEY` is set (base64, 32 bytes), or payout accounts cannot be saved.
- [ ] A fee rule exists for the event's country: `POST /api/v1/admin/ticketing/fee-rules`. Without one, paid checkout answers
      `TICKET_FEES_NOT_CONFIGURED`. Use the event's currency in the rule, otherwise the fixed fee is skipped.
- [ ] Three accounts: organiser, buyer, platform admin.

Test cards, from <https://docs.stripe.com/testing> (check the page, Stripe changes them). Any future expiry, any CVC.

| Purpose | Card |
|---|---|
| Succeeds | `4242 4242 4242 4242` |
| Needs 3D Secure | `4000 0000 0000 3220` |
| Declined | `4000 0000 0000 0002` |
| Insufficient funds | `4000 0000 0000 9995` |
| Refund pending, then succeeds | `4000 0000 0000 7726` |
| Refund succeeds, then fails | `4000 0000 0000 5126` |
| Paid, then disputed as fraudulent | `4000 0000 0000 0259` |

### Run for each currency

Use a price with cents, e.g. 12.34, and buy 2. Stripe's minimum charge is 0.30 GBP, or 0.50 in USD, CAD, EUR and AUD.

1. - [ ] **Amount.** App total, `ticket_orders.total_amount` and the amount in the Stripe dashboard are the same.
2. - [ ] **Purchase.** The order goes `PAYMENT_PENDING` → `PAID`, two tickets with QR codes appear in the wallet, and
         `ticket_payment_events` has the event as `PROCESSED`. `AMOUNT_MISMATCH` there is a hard fail: stop.
3. - [ ] **3D Secure.** Approve once: `PAID`. Fail it once: no ticket, and the buyer can try again.
4. - [ ] **Decline.** Clear message, no ticket, and the same order can then be paid with the good card.
5. - [ ] **Abandon.** Close the payment sheet, reopen the event, "Continue to payment" works. Leave another order until it
         expires (15 minutes by default): the tickets go back on sale.
6. - [ ] **Duplicate webhook.** Resend `payment_intent.succeeded` (`stripe events resend <id>`). No extra tickets or ledger rows.
7. - [ ] **Webhook down.** Stop forwarding, pay, start it again. The order still ends `PAID`, with exactly two tickets.
8. - [ ] **Partial refund.** Refund one ticket. Stripe shows the same amount, that ticket no longer scans, the other does, and
         the organiser balance drops once.
9. - [ ] **Full refund, pending card.** Stays processing, then completes after the webhook.
10. - [ ] **Refund that fails later.** After the `refund.failed` webhook the refund is `PROCESSING` again, the buyer is told it
          came back, and it is listed in the app under Ticketing admin → Refunds. The organiser balance does not change a
          second time and the ticket stays void. Pay the buyer by hand and record the reference: the refund is done.
11. - [ ] **Dispute.** Tickets are cancelled and the organiser is debited once. Win it in the dashboard (see Stripe's testing
          page): the debit is reversed and the tickets are valid again.
12. - [ ] **Payout.** After the event ends and the fee rule's payout delay has passed, request, approve and complete a payout.
          Payouts are bank transfers made by hand: completing one records the reference and moves no money.
          Balance = sales − refunds − disputes − payouts.

### Before the first real sale

- [ ] With live keys and the live webhook secret, buy one cheap ticket with a real card in your main currency, then refund it.

### Currencies with special rules

Source: <https://docs.stripe.com/currencies>. Do not add these without running the list above in that exact currency.

| Currency | Rule | State of the ticket code |
|---|---|---|
| ISK, UGX | No decimals, but Stripe wants them as two-decimal: 5 UGX is sent as `500` | Converted by `StripeAmounts`, shared with the shop; unit tested, never run against Stripe |
| JPY, KRW and other zero-decimal | The amount is sent as it is | Not run |
| MGA | Zero-decimal at Stripe, two decimals in ISO | Converted; an amount that is not a whole ariary is refused. Not run |
| BHD, JOD, KWD, OMR, TND | Three decimals; prices are stored with two | Converted. Not run |

For ISK and UGX check step 1 with particular care: a ticket for 5,000 UGX must show as UGX 5,000 in the dashboard, not 50 or
500,000. Also refund it, because refunds are converted separately.

## Part 2: ArifPay (Ethiopia, ETB)

Only needed if you sell paid tickets for events in Ethiopia. Two things differ from Stripe by design:

- The notify callback is **unsigned**. It only names a session; the order is settled from ArifPay's own session API.
- ArifPay has **no refund and no cancel API**. Refunds wait for an admin to pay the buyer back and record the reference.

### Setup

- [ ] `DIASPORUM_ARIFPAY_API_KEY` is a sandbox key and `DIASPORUM_ARIFPAY_BASE_URL` is `https://gateway.arifpay.org`
      (the default is production).
- [ ] `DIASPORUM_EVENTS_TICKETING_ARIFPAY_RETURN_URL` is the public HTTPS URL of
      `GET /api/v1/webhooks/ticket-payments/arifpay/return`.
- [ ] `DIASPORUM_EVENTS_TICKETING_ARIFPAY_NOTIFY_URL` is the public HTTPS URL of
      `POST /api/v1/webhooks/ticket-payments/arifpay`. Both need a tunnel when run locally.
- [ ] `DIASPORUM_TICKET_ALLOWED_CURRENCIES` includes `ETB` **in this test environment only**.
- [ ] `ticket_payment_routes` has an active ARIFPAY row for Ethiopia, and the provider is not `SUSPENDED` in the payments console.
- [ ] A fee rule exists for Ethiopia in ETB, and the test event's country is Ethiopia.

### Run

1. - [ ] **Routing.** The order's `payment_provider` is `ARIFPAY`. If ArifPay is not configured, routing falls back to Stripe.
2. - [ ] **Amount.** ArifPay's page shows the same birr total as the app.
3. - [ ] **Purchase.** Pay with telebirr and with one other method. The order becomes `PAID` and tickets are issued.
4. - [ ] **Raw responses.** Save the session JSON before payment, after payment, after a failure and after expiry. ArifPay does
         not document its status values: confirm the paid one is recognised by `ArifPayClient`.
5. - [ ] **`totalAmount`.** Confirm ArifPay reports it and that it is the collected amount. If it is missing, the order is
         accepted **without** an amount check, so decide whether that is acceptable.
6. - [ ] **Forged callback.** POST an unpaid session id to the notify URL. The order must stay unpaid.
7. - [ ] **No callback.** Block the notify URL and pay. The order is still confirmed on return to the app, or by the expiry job.
8. - [ ] **Cancel, then pay.** Cancel in the app, then pay on the page that is still open. No ticket is issued, and a refund
         shows up for the admin.
9. - [ ] **Expiry.** The payment page stops working when the order expires (the time is sent as Addis Ababa local time).
10. - [ ] **Manual refund.** The refund is listed in the app under Ticketing admin → Refunds, with the buyer's name and email.
          Pay the buyer back, then mark it as paid with the reference. The buyer is notified, the ticket stops scanning and
          the organiser balance drops once.

`docs/shop-payments/arifpay.md` lists further open questions about ArifPay that apply here too.

## Enabling a currency

1. Every step above passes in that currency, and the run is recorded in the table.
2. Publish the live fee rule for the market.
3. Add the code to `DIASPORUM_TICKET_ALLOWED_CURRENCIES` together with the ones already in use, and restart.
4. Make one small real purchase and refund it.

To stop paid sales in a currency, set the list without it and restart.
