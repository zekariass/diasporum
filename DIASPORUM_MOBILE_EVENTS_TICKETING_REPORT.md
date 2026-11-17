# Mobile Events Redesign + Buyer Ticketing — Implementation Report

**Scope.** This change covers `diasporum-mobile` only. The backend is unchanged: ticketing on main is 90f587f, and 0f7254b did not change the buyer endpoints.

**What it does.**
- The events screens are restyled toward `screen-designs/event-list-screen.jpeg`. The design was used as direction inside the existing design system, not copied pixel for pixel.
- The full buyer ticket flow is added, ending in a Stripe PaymentSheet.

## 1. Screens

### Redesigned (existing)

| Screen / component | Change |
|---|---|
| `components/event-card.tsx` | **New default `hero` layout:** full-width 16:9 rounded cover with the urgency badge ("Few spots left") or "Country-wide"; bold 2-line title with share + heart; "date · time · place" meta line; attendance line; status tags. The old horizontal layout is kept as `variant="compact"` (used on Profile). **The hard-coded "Free" is removed** (see §4). |
| `screens/events-screen.tsx` (Discover) | Soft page background, a larger white pill search ("Find things to do" / bold "in {community}") with a bigger filter button, hero cards. Data logic unchanged. |
| `screens/event-detail-screen.tsx` | Heart replaces bookmark (matches the cards). The hard-coded "Free" chip is replaced by a **real price chip** from ticket-types. New **Tickets** section (type, price, availability). A **"You have N tickets"** banner linking to the wallet. A **sticky "Get tickets" bar**, disabled for cancelled, draft or sold-out events. Non-ticketed events keep RSVP exactly as before. |
| `screens/saved-events-screen.tsx` | Shared large-title header (`EventsHeader`), soft background, hero cards. |
| `screens/my-events-screen.tsx` | Shared header with a "My tickets" action, a pill segmented control (Organizing / Attending), hero cards. The bottom nav shows no active tab, because Tickets now opens the wallet. |
| `screens/create-event-screen.tsx`, `screens/edit-event-screen.tsx`, `components/event-form.tsx` | Light touch only: larger header title, bordered round back button, `EventsHeader` on edit, form sections use the `BorderRadius.lg` token. Forms and logic are untouched. |
| `components/events-bottom-nav.tsx` | The **Tickets** tab now opens `/(app)/events/tickets` (previously My events). `active` is optional. The navigator structure is unchanged. |
| `features/profile/screens/profile-screen.tsx` | Uses `EventCard variant="compact"`. |

### New

| Route | Screen |
|---|---|
| — (sheet on the detail screen) | `components/ticket-picker-sheet.tsx`: type radio cards (price, availability, sales window; unavailable types disabled), quantity stepper capped at `min(maxPerOrder, quantityAvailable)`, optional promo field, then reserve. |
| `/(app)/events/checkout/[reservationId]` | `screens/ticket-checkout-screen.tsx`: hold countdown → order summary → payment, or straight to success for free orders. |
| `/(app)/events/tickets` | `screens/ticket-wallet-screen.tsx`: `/me/tickets` grouped by event; QR per ticket, `ticketCode` fallback, status chip; tap opens a large QR. Header links to Orders and My events. |
| `/(app)/events/orders` | `screens/ticket-orders-screen.tsx`: cursor-paged orders with status, server total and a live expiry countdown while awaiting payment. |
| `/(app)/events/orders/[id]` | `screens/ticket-order-detail-screen.tsx`: server totals, tickets, **Cancel** (RESERVED / PAYMENT_PENDING) and **Request a refund** (a sheet with a required reason). |

**Shared UI.**
- `components/events-header.tsx`: large-title header used by every events sub-screen.
- `components/ticket-ui.tsx`: `StatusChip`, `SummaryRow`, `CountdownPill`, `TicketCard`.

## 2. Payment: option (a), Stripe PaymentSheet

**Why.** The backend creates a PaymentIntent on the platform account and returns `clientSecret`. The only way to confirm it on-device with 3DS/SCA is the Stripe SDK; there is no hosted-checkout URL to redirect to (unlike the shop).

**How it works (`utils/stripe-payment.ts`).**
1. `initStripe({ publishableKey, urlScheme })` runs first. `urlScheme` follows the Expo SDK 58 Stripe guide: `/--/` in Expo Go, the app scheme otherwise.
2. Then `initPaymentSheet({ paymentIntentClientSecret, merchantDisplayName: "Diasporum", returnURL })` and `presentPaymentSheet()`.
3. The module is `require`d lazily. A dev client built before this dependency was added degrades to "Card payments need the latest app build" instead of crashing.

**The client never fakes success.**
- After the sheet reports `succeeded`, checkout polls `GET /ticket-orders/{id}` (every 2 s, 15 attempts) and shows "You're going!" **only once the server returns `status: "PAID"`**. The webhook settles the order.
- If the poll times out, checkout shows "Payment received — we're still confirming…" and links to the order.
- `canceled` keeps the order as PAYMENT_PENDING (still held). `failed` shows the Stripe message inline.
- The checkout test covers sheet success with a PAYMENT_PENDING fetch, then PAID; a cancelled sheet; and a build without Stripe.

**Configuration.**
- Optional env var `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`, added to `src/core/config/env.ts` and `.env.example`. If it's empty, paid checkout is disabled with an explanation; free tickets still work.
- The `app.json` plugin is `["@stripe/stripe-react-native", { "enableGooglePay": false }]`. `npx expo install` added the plugin as a bare string, which **crashed `expo config`** (`Cannot read properties of undefined (reading 'merchantIdentifier')`); this options form fixes it.

## 3. Wire field names used (verbatim from the backend records)

**Endpoints** (`ticket-api.ts`, `createTicketApi`, all authenticated):
- `GET /api/v1/events/{eventId}/ticket-types`
- `POST …/tickets/reserve` with body `{ticketTypeId, quantity}`
- `DELETE /api/v1/ticket-reservations/{id}`
- `POST /api/v1/ticket-orders` with body `{reservationId, promoCode?, idempotencyKey}`
- `GET /api/v1/ticket-orders/{id}`
- `POST …/cancel`
- `POST …/refund-requests` with body `{ticketIds?, reason}`
- `GET /api/v1/me/ticket-orders?cursor&limit`
- `GET /api/v1/me/tickets?eventId&status`

**Response fields:**
- `TicketType`: `id, eventId, name, description, priceAmount, currencyCode, quantityTotal, quantitySold, quantityReserved, quantityAvailable, maxPerOrder, salesStartAt, salesEndAt, sortOrder, active`
- `Reservation`: `id, eventId, ticketTypeId, quantity, status, expiresAt`
- `TicketOrder` (OrderView): `id, eventId, orderNumber, status, currencyCode, subtotalAmount, discountAmount, platformFeeAmount, totalAmount, feePaidBy, quantity, ticketTypeId, paymentProvider, createdAt, paidAt, expiresAt, clientSecret, tickets`
- `IssuedTicket` (TicketView): `id, eventId, eventTitle, eventStartsAt, ticketTypeId, ticketTypeName, ticketCode, qrPayload, status, checkedInAt, holderName, orderId`
- `TicketRefund` (RefundView): `id, orderId, issuedTicketId, refundAmount, platformFeeRefund, currencyCode, refundType, status, reason, providerRefundId, requestedBy, approvedBy, createdAt, approvedAt, processedAt`
- `TicketOrderPage`: `items, nextCursor`

**Money handling.** The summary shows subtotal, discount, service fee and total **exactly as returned**; nothing is computed on the client. Amounts are formatted with the existing billing `formatAmount`.

**Idempotency.** `idempotencyKey` is generated client-side with `Crypto.randomUUID()`. It is kept in a ref per attempt, reused on retries and regenerated when the promo code changes, following the billing checkout pattern. It travels in the JSON body because the shared `ApiClient` has no custom headers.

**Errors.** `utils/ticket-errors.ts` maps `ApiError.backendCode` to friendly inline copy. This follows the feed `friendlyTargetModeMessage` and billing `friendlyBillingMessage` pattern, and covers 34 codes, including:
- `TICKETS_SOLD_OUT`, `REFUND_NOT_ALLOWED`, `REFUND_WINDOW_CLOSED`
- `RESERVATION_EXPIRED`
- the `PROMO_*` codes
- `PAYMENT_PROVIDER_*`
- `ORDER_ALREADY_PAID`

## 4. Facts that differed from the brief

- **The event APIs carry no ticketing data.** There is no `isTicketed`, price, currency or refund policy on `EventRow`/`EventItem`/`EventDetail`, and the settings endpoint is manager-only.
  - "Ticketed" therefore means `GET /ticket-types` returned a non-empty list.
  - List cards show **no price line** (decision 4). The hard-coded "Free" was wrong for paid events.
- **Promo codes apply at `POST /ticket-orders`, not at reserve.** The picker collects the code and checkout sends it.
- **Error codes:** the backend uses `TICKETS_SOLD_OUT`, not `SOLD_OUT`. `REFUND_WINDOW_CLOSED` does exist.
- **Order statuses:** orders start as `RESERVED` (`PENDING` is never set). The countdown and cancel rules cover `PENDING | RESERVED | PAYMENT_PENDING`.
- **`react-native-svg` was not installed.** It's a required peer of `react-native-qrcode-svg`, and was added with your approval.
- **`clientSecret` is only returned by `POST /ticket-orders`.**

## 5. Expo Go vs development build

Per the Expo SDK 58 docs (`docs.expo.dev/versions/v58.0.0/sdk/stripe/` and `/sdk/svg/`):
- `react-native-svg` 15.16.0 and `@stripe/stripe-react-native` 0.81.0, the versions installed here, are both "Included in Expo Go".
- Google Pay and Apple Pay are not available in Expo Go; neither is enabled here.

| Feature | Expo Go | Dev build |
|---|---|---|
| Discovery, detail, picker, reserve, free orders, wallet QR, orders, cancel, refund | ✅ | ✅ |
| Card PaymentSheet (needs `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`) | ✅ per the Expo docs (not device-tested here) | ✅. **A dev client built before this change must be rebuilt** (`npx expo run:android\|ios`; there is no `eas.json`) for the new native modules and the plugin. |
| Google Pay / Apple Pay | ❌ | Not enabled (deferred) |

**Not run on a device.** I could not run the app on a device or simulator here, so neither the PaymentSheet nor the QR rendering was exercised end to end. They are covered by unit and UI tests with the native modules mocked.

## 6. Verification (actual output)

**`npx expo lint`**: exit 0, `✖ 23 problems (0 errors, 23 warnings)`.
- All 23 warnings are in files this change does not touch (shop, messaging, feed voice-recorder, auth, env/profile tests).
- One lint error found during the work, `react/no-unescaped-entities` in checkout, was fixed.

**`npx tsc --noEmit`**: exit 0, no output.

**`npx expo-doctor`**: 19/20 checks pass.
- The failing check is "22 packages out of date": existing `expo-*` patch versions, none of them the new dependencies.
- `npx expo config` succeeds after the plugin fix.

**Jest, new suites (all pass):**

| Suite | Tests |
|---|---|
| `ticket-api.test.ts` | 8 |
| `ticket-errors.test.ts` | 39 (34 mapped codes plus behaviour cases) |
| `ticket-order-state.test.ts` | 28 |
| `ticket-checkout.test.tsx` | 7 |

The `ticket-checkout.test.tsx` cases cover: server totals rendered verbatim; idempotency key and promo sent; a free order with no payment; PAID shown only after sheet success **and** a server PAID fetch; a cancelled sheet; no Stripe in the build; promo error inline; releasing the hold on cancel.

**`events-ui.test.tsx`:**
- Updated: Tickets opens `/(app)/events/tickets`; a list card renders no "Free".
- Added three detail-ticketing tests: non-ticketed shows no price and no bar; real price → picker → reserve body → checkout route with promo; `TICKETS_SOLD_OUT` shows friendly copy.
- Result: **14 pass, 3 fail.** The 3 failures are the existing "Create event screen" tests ("Unable to find … Ethiopians in Berlin"). **They fail identically with the untouched HEAD create screen and form**, so they predate this change.

**Full `npx jest`**: `Tests: 31 failed, 644 passed, 675 total` (51 suites).
- Run on an untouched HEAD worktree, the baseline was `46 failed, 544 passed, 590 total` (47 suites).
- **Every one of the 31 failures also fails on the baseline.** None is new.
- They are in feed polls/reels, profile and the create-event tests above. They are timing-sensitive under full-suite load; for example `profile-screen.test.tsx` passes 5/5 when run alone.

## 7. Deferred

- **Resuming payment for an older PAYMENT_PENDING order from My orders.** `GET` doesn't return `clientSecret`. The detail screen tells the user to wait or cancel and re-buy.
- **Prices on list cards:** there is no list-level data.
- **Showing the refund policy before a refund request:** the policy is not exposed to buyers. Policy errors are mapped to friendly copy instead.
- **Releasing the hold on the system back gesture.** The header back and Cancel buttons release it; the system back gesture leaves the hold to expire on the server (reservation TTL), so inventory is never stuck.
- **Google Pay / Apple Pay**, **multi-type carts** (the backend allows one type per order), **ticket transfers**, the **check-in scanner**, **organiser, payout and admin screens**: out of scope.
- **`isTicketed` or price hints on the event APIs**: a backend change, out of scope.
