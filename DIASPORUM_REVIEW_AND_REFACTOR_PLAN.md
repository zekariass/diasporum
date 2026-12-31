# Diasporum — Review and Refactor Plan

**Status:** Phase 2 complete (audit + plan). Phase 3 (Figma) complete. Phase 4: all seven P0 fixes implemented (uncommitted); see §21.
**Date:** 2026-12-04 · **Branch audited:** `feat/social-layer` @ `f577e34` · **Migrations audited:** V1–V64

This is the single source of truth for the 2026-12 review and refactor. It replaces the
dated phase and status reports at the repository root (see §19 for the clean-up list).

**How to read it.** §1–§3 summarise. §4–§6 list the findings that matter most. §7–§17 give the
target design per area. §20 is the work order and §21 the live progress log. Appendices A–F
hold the six full audit reports; every finding there has its location (`path:line`), failure
scenario, recommended fix, dependencies and tests. Finding IDs are prefixed by appendix:

| Prefix | Appendix | Area |
|---|---|---|
| `SEC-` | A | Security and authentication |
| `CF-` | B | Communities, feed, social, billing entitlements |
| `PAY-` | C | Payments, billing, events ticketing, shop |
| `ADS-` / `DAT-` | D | Advertising / dating |
| `DB-` | E | Database, technical debt, documentation inventory |
| `UI-` | F | Mobile and web clients |

**Verification level.** All findings were made by reading code; none were reproduced against a
running system. Findings marked ✔ were re-checked line by line by the lead reviewer.

---

## 1. Executive summary

Diasporum is far along: 29 backend modules, a large Expo app, and a careful money core (shop
double-entry ledger, signed and deduplicated Stripe webhooks, idempotent refunds, ticket
oversell and double check-in protection, no flow that trusts the client to say a payment
completed). Authentication fundamentals are good (RS256 JWTs, refresh rotation with replay
detection, Argon2, explicit CORS allowlist, no SQL injection found, no committed secrets).

The problems are concentrated in four places:

1. **Core business rules don't match the product.** Posting outside the default community is
   free by default and most post types are never charged (CF-F-1 ✔, CF-F-2 ✔). Users can only
   join communities of their own origin country (CF-F-3). Premium is a per-post credit model,
   not a subscription (CF-F-4).
2. **Revenue paths are forgeable or missing.** Ad impressions and clicks are self-reported by
   the client and billable (ADS-01 ✔). Advertisers cannot pay (PAY-P1-9). Subscriptions can only
   be bought by bank transfer — no RevenueCat / store billing (PAY-P1-8). Ethiopian rails
   (ArifPay, Chapa) don't exist (PAY-P1-7). Shippo labels are bought on the platform's account
   with a client-chosen rate and never charged to the seller (PAY-P0-1 ✔).
3. **Privacy and account security gaps.** Dating's "hide name / blur photos" is undone by the real
   user id in every discovery card (DAT-01 ✔). Accounts can be pre-hijacked because sign-up skips
   email verification and Google/Apple sign-in links to the attacker's account (SEC-P1-1 ✔).
   A deployment without an explicit Spring profile runs with local dev shortcuts — fake ad
   deposits, auto-approved moderation, throwaway signing keys (DB-A-1 ✔). No rate limiting on any
   endpoint (SEC-P1-2). No account deletion (UI-P1-8 ✔, DB-A-3) — a store-approval blocker.
4. **Product surface is inconsistent.** Moderation reports are written but never reviewed
   (DB-A-4). The retired marketplaces' backends (≈16.6k LOC, 199 endpoints) are still live and
   writable (DB-B-1). Dark mode is partial (411 hard-coded colours, a light-only second palette);
   web has no dark mode. The redesigned post components exist but aren't wired in (UI-P1-7).

**Totals across the six audits:** 7 P0 · 43 P1 · 84 P2 · 75 P3 (≈210 findings; some overlap
between audits is cross-referenced in §4).

**Recommendation.** Do not add features until the P0 list (§4.1) is closed. Then fix the
community and premium model (it underpins feed, dating and billing), then consolidate payments
behind one abstraction before adding RevenueCat, Stripe-for-ads and the Ethiopian providers.
Redesign the UI last, from the Figma file, so logic fixes don't churn it.

---

## 2. Existing architecture overview

| Part | Stack | Notes |
|---|---|---|
| `diasporum-backend/` | Spring Boot 4.1, Java 21, PostgreSQL 17 + PostGIS, Flyway V1–V64, JdbcTemplate (no JPA) | Modular monolith, 29 modules, public `{Module}Api` interfaces, ArchUnit boundary tests. 67 test files / 612 test methods; Testcontainers |
| `diasporum-mobile/` | Expo ~58, React Native 0.88, Expo Router | Main product. 922 Jest tests |
| `diasporum-web/` | Next.js 16, React 19, Tailwind 4 | Landing page, public event pages (mock data), admin console (ads, ad pricing, billing) |
| `Diasporum_v10.16/` | Generated schema SQL | Current with V64, verified by `FreshInstallSchemaEquivalenceTest` |

**Integrations present:** Cloudflare R2 (media), Ably (realtime via transactional outbox), Stripe
(tickets; shop with Connect), Stripe Tax, Shippo, SMTP. **Absent:** RevenueCat, Apple IAP /
Google Play Billing, ArifPay, Chapa, push-notification provider review (not audited).

**Architectural weaknesses**
- ArchUnit checks Java imports only. Raw SQL crosses module boundaries widely (ads reads 29
  foreign tables, messaging 24, matchmaking 14) — DB-A-5.
- Three payment ports (`TicketPaymentGateway`, shop `PaymentProvider`, empty `PayoutRailAdapter`),
  two provider-capability tables, duplicated Stripe HTTP client and webhook verifier — PAY-P1-6,
  DB-A-2, DB-B-3.
- Money stored three ways (`numeric(12,2)` major units vs `bigint` minor units; three
  currency-exponent sources) — DB-A-7.
- No retention job for any growing table (outbox, notifications, sessions, tokens, views) — DB-A-9.

---

## 3. Current feature implementation status

| Area | Status | Main gaps |
|---|---|---|
| Registration and default community | Partial | Membership created at onboarding, not registration; single default only; users can be left with none (CF-F-12) |
| Join/browse any community | **Not met** | Origin-country restriction in four places (CF-F-3) |
| Premium posting rule | **Not met** | Free by default; most post types uncharged; credit model (CF-F-1/2/4/5) |
| Feed (posts, replies, reactions, polls, media) | Implemented | Reposts/quotes, ranking, saved posts and combined multi-community feed missing |
| Events in feed (by reference) | Implemented | Unstable merge order, only newest 50 merged (CF-F-15) |
| Moderation | Partial | Reports never reviewed; nothing sets HIDDEN/REMOVED; mutes never written (CF-F-9, DB-A-4) |
| Events and ticketing | Implemented | Cancel → no refunds, no payout block; disputes ignored; Stripe hard-wired (PAY-P1-3/5/11) |
| Shop marketplace | Implemented | Chargebacks don't hold seller funds; Shippo cost leak; provider routing ignored downstream (PAY-P0-1, P1-4, P1-10) |
| Subscriptions | Partial | Manual bank transfer only; no RevenueCat/IAP; no webhooks (PAY-P1-8) |
| Advertising | Partial | Forgeable metrics; no payment; 3 of 9 placements render; video/carousel can't serve (ADS-01/03/10) |
| Dating | Implemented with privacy defects | Identity leak, non-member community browsing, one-way visibility (DAT-01/02/03) |
| Country-specific payments | Partial | DB-configured routing exists for shop only; ArifPay/Chapa absent |
| Theme (dark/light) | Partial | System-only; no user setting; light-only palette; web light-only (UI-P1-3/4) |
| Account deletion | **Missing** | No endpoint, no screen (UI-P1-8, DB-A-3) |
| Web public events | Mock data | Fabricated events in sitemap, dead CTAs (UI-P1-9) |

---

## 4. Critical findings and bugs

### 4.1 P0 — fix before anything else

| # | Finding | Where | Verified | Fix (summary) |
|---|---|---|---|---|
| 1 | Production silently runs local dev settings if no profile is set: fake ad deposits into the immutable ledger, auto-approved moderation, ephemeral JWT keys, reset tokens logged | `application.yaml:23` (`spring.profiles.default: local`) — DB-A-1, SEC-P1-3, PAY-P2-12, ADS-08 | ✔ | Remove the default profile; fail startup if AUTO_FUND / AUTO_APPROVE / ephemeral keys / log-only mail are enabled without `local` explicitly active |
| 2 | Account pre-hijacking: sign-up activates without email verification; later Google/Apple sign-in links to that account while the attacker's password and sessions stay valid | `AuthService.java:53-59`, `ExternalIdentityService.java:96-102` — SEC-P1-1 | ✔ | When linking a provider identity to an account whose email was never verified: delete its password credential and revoke all sessions. Re-enable email verification before launch |
| 3 | Non-default-community posting is free by default and stays free after a plan is configured | `V24__default_extended_community_access.sql:45-54`, `CommunityAccessPolicyService.java:186-205` — CF-F-1 | ✔ | New migration removes the `unconfiguredFree` rules; access policy no longer falls back to free |
| 4 | Only GENERAL and REEL posts are checked; polls, help offers, announcements, recommendations, etc. publish to any community free | `FeedService.java:307-317` — CF-F-2 | ✔ | One premium check in `FeedService` covering every create path (posts, polls, help, reels, edits that re-target) |
| 5 | Ad impressions and clicks are client-reported with no proof of serving; any user in the audience can drain budgets; response reveals `billable` | `AdDeliveryController.java:39-49`, `AdDeliveryService.java:101-149` — ADS-01 | ✔ | Server-issued signed serve token per ad slot (campaign, creative, placement, viewer, expiry, nonce); count at most one impression and one click per token; exclude advertiser/business-member traffic; drop `billable` from responses |
| 6 | Dating discovery returns the candidate's real `userId`, which unlocks real name, unblurred avatar and posts via social endpoints, and enables pre-match DMs | `MatchmakingModels.java:105`, `RecordSwipeService.java:108-111`, `SocialController.java:116-143` — DAT-01, SEC-P1-4 | ✔ | Replace `userId` with an opaque per-viewer candidate handle; resolve to user id only server-side; reveal identity only on match |
| 7 | Shippo labels bought on the platform account with a client-supplied rate id that is never validated; cost never recorded or charged to seller | `SellerOrderService.java:375-403`, `ShippoShippingProvider.java:117-140` — PAY-P0-1 | ✔ | Accept only a rate previously quoted for that shipment; record label cost; debit the seller's ledger (or net it from the shipping fee) |

### 4.2 P1 — high

Grouped; full detail in the appendices.

**Security and privacy**
- SEC-P1-2 No rate limiting or brute-force protection anywhere (login, register, reset, discovery, swipes, ad events). Client IP recorded is the load balancer's.
- SEC-P1-5 Listing owners can open pre-accepted chats with any user, bypassing DM privacy.
- DAT-02/03/04/05 Dating browses non-member communities (also bypasses premium); own community selection doesn't limit own visibility; report endpoint is an existence oracle; scrapeable.
- CF-F-7 `visibilityScope=COUNTRY` (client-controlled) bypasses every community read gate.
- CF-F-8 / ADS-02 / SEC-P2-5 Sponsored posts go live before review and remain editable after approval.

**Business rules**
- CF-F-3 Join/view restricted to same-origin communities.
- CF-F-4 Premium is per-post credits with FREE-plan fallback, not an active subscription.
- CF-F-5 PAUSED / PAST_DUE subscriptions count as premium.
- CF-F-6 Changing current country re-assigns the free default community, no cooldown.
- CF-F-9 / DB-A-4 Moderation queue missing: reports never reviewed, no takedown, mutes never written.
- DB-A-3 / UI-P1-8 No account deletion or data erasure (App Store 5.1.1(v), Google Play, GDPR).

**Money**
- PAY-P1-1 Client picks billing country → other country's prices (also SEC-P2-14).
- PAY-P1-2 Plan switch carries paid time over 1:1 (cheap year + one premium month ≈ 13 premium months).
- PAY-P1-3 Event cancel refunds nothing and doesn't block payouts; events with paid tickets can be deleted.
- PAY-P1-4 Shop chargebacks don't hold seller earnings. PAY-P1-5 Ticket chargebacks ignored.
- PAY-P1-6 No central payment abstraction (also DB-A-2, DB-B-3).
- PAY-P1-7 ArifPay/Chapa not implemented. PAY-P1-8 No RevenueCat/IAP. PAY-P1-9 / ADS-03 Ads can't be paid for; unrendered placements sold.
- PAY-P1-10 Shop refunds/transfers/webhooks use the first available adapter, not the collecting provider.
- PAY-P1-11 Tickets hard-wired to Stripe.
- ADS-04 App re-reports impressions on every refresh → CPM over-billing.

**Platform and clients**
- DB-B-1 Retired marketplaces' backends live, writable, unmoderated, five expiry workers running.
- DB-B-2 Payments admin API (29 endpoints controlling money routing) has zero tests.
- UI-P1-1 Every token refresh (15 min) reloads the session and resets the feed.
- UI-P1-2 ✔ Any refresh error (offline, 5xx) logs the user out.
- UI-P1-3/4 Theme: no user setting, no navigation theme, light-only palette breaks dark mode.
- UI-P1-5/6 Feed: per-row follow-state request (N+1), re-renders all rows on scroll.
- UI-P1-7 Spec-compliant post components built but unused; legacy 1,268-line `PostItem` still live.
- UI-P1-9 Web public events pages show fabricated events and are in the sitemap.

### 4.3 Cross-audit duplicates

| Issue | IDs |
|---|---|
| Default profile `local` | DB-A-1, SEC-P1-3, PAY-P2-12, ADS-08 |
| Dating identity leak | DAT-01, SEC-P1-4, DAT-10, SEC-P2-3 |
| Sponsored post editable after review | CF-F-8, ADS-02, SEC-P2-5 |
| Account deletion missing | DB-A-3, UI-P1-8 |
| Billing country trusted from client | PAY-P1-1, SEC-P2-14 |
| Moderator edits others' posts | CF-F-10, SEC-P2-6, UI-P2-18 |
| Duplicated payment stacks | PAY-P1-6, DB-A-2, DB-A-8, DB-B-3 |
| Retired marketplaces still surfaced | DB-B-1, DB-B-11, UI-P2-4, ADS-16 |
| No rate limiting | SEC-P1-2, DAT-05 |

---

## 5. Security audit

Full report: Appendix A (0 P0 as rated by the security pass; the lead reviewer raised SEC-P1-1 to
P0 because it is a full account takeover). 5 P1 · 17 P2 · 22 P3.

**Sound:** JWT validation with per-request session revocation; refresh rotation with replay
detection; Argon2 passwords; both Stripe webhooks verify signatures before storing, deduplicate
and re-fetch objects; Shippo token compared in constant time; every admin endpoint checks
`PLATFORM_ADMIN`; no SQL injection; explicit CORS allowlist; web console keeps tokens in httpOnly
cookies and calls the API server-side only; mobile uses SecureStore; no secrets in git history.

**Must fix:** §4.1 items 1, 2, 5, 6; SEC-P1-2 (rate limiting); SEC-P1-5 (pre-accepted chats);
SEC-P2-1 (suspended/deleted users keep API access — check account status on refresh and in the
filter's session lookup); SEC-P2-2 (admin MFA, shorter admin sessions); SEC-P2-15/16 (upload size
limits at storage, orphan clean-up, decompression-bomb guard).

**Rate limiting design.** No limiter exists and AGENTS.md forbids unreviewed dependencies.
Recommended: a small Postgres-backed fixed-window limiter in `platform` (one table keyed by
`(bucket, subject, window_start)`, `INSERT … ON CONFLICT DO UPDATE … RETURNING count`), applied by
an annotation/filter to auth, discovery, swipe, report and ad-event endpoints, keyed by user id
when authenticated and by real client IP (trusted `X-Forwarded-For` from the configured proxy)
otherwise. Revisit Bucket4j or a gateway limiter if traffic warrants.

---

## 6. Database and data consistency findings

Full report: Appendix E §A. 1 P0 (shared with §4.1 #1) · 3 P1 · 7 P2 · 6 P3 in the DB section.

| Problem | IDs | Recommendation |
|---|---|---|
| Two provider-capability tables and two country-settings tables, both modules flip `payment_providers.is_active` | DB-A-2 | Make `payments` the sole owner; billing reads through `PaymentsApi`; migrate `payment_provider_country_capabilities` into `payment_provider_capabilities` with a `transaction_type` column |
| Money stored as major-unit numeric and minor-unit bigint; three exponent sources | DB-A-7 | Standardise on minor units + `currencies.minor_unit` for new tables; convert ticketing/billing at the API boundary; no in-place rewrite until payments consolidation |
| Ticketing outside `payments` (own Stripe, payout accounts with raw bank details, free-text provider) | DB-A-8, PAY-P2-15 | Move ticket collection and payouts onto the central abstraction (§14) |
| Raw SQL across modules | DB-A-5 | Add a SQL-level boundary check (table-ownership manifest + test that greps repositories); fix the worst offenders (ads, messaging) via `{Module}Api` |
| No retention | DB-A-9 | Scheduled purge jobs: published outbox > 7 days, read notifications > 90 days, expired sessions/tokens/idempotency keys, views > 180 days |
| Seat limits bypass `BillingApi` with a count-then-insert race | DB-A-10 | Use `BillingApi.consume*` with idempotency |
| `out-of-order` Flyway + whole-list CHECK redefinitions | DB-A-11 | Keep `out-of-order` local-only (it is), document it, never redefine CHECK lists without listing all prior values |
| 209 unindexed FK columns, 9 redundant indexes (incl. V63 duplicate of a PK) | DB-A-14/15 | One index migration covering FKs used in deletes/joins; drop redundant indexes |
| 56 tables never referenced by Java | DB-A-12 | Review with owner; drop only after confirming no planned use |

Transaction boundaries are generally correct (DB-A-16).

---

## 7. Backend improvement plan

1. **P0 closure** (§4.1) with tests for each.
2. **Community and premium model** (§9): open joins, one premium gate, subscription-only.
3. **Moderation**: report review queue (admin API + web console page), takedown sets HIDDEN/REMOVED,
   mutes enforced; all modules report through `ModerationApi` (DB-A-4).
4. **Account lifecycle**: `DELETE /api/v1/me` → `DELETION_PENDING` with 30-day grace, session
   revocation, scheduled erasure/anonymisation job; status checked on refresh and in the JWT filter.
5. **Rate limiting** (§5).
6. **Retired marketplaces** (DB-B-1): disable write endpoints and expiry workers behind a
   per-module switch defaulting to off; keep read-only access for historical data and the ads
   "promote existing content" pickers until those are removed (decision needed — §20 Q1).
7. **Payments consolidation** (§14) before any new provider.
8. **Retention jobs, index migration, SQL boundary test** (§6).
9. **Error envelope**: keep `fieldErrors`; fix the mobile parser instead (UI-P2-1).

---

## 8. Frontend and UX/UI improvement plan

**Mobile**
1. **Session/auth reliability**: keep the API client stable across token refreshes (read tokens
   from a ref); only sign out on 401/`REFRESH_TOKEN_INVALID`; add a timeout and retry with backoff
   to refresh (UI-P1-1/2).
2. **Theme system** (§8.1).
3. **Feed**: wire the spec-compliant components (`ActionBar`, `PostBody` with 8-line clamp,
   `PostMedia`, `IdentityLine`, `PostContextLine`, `ComposerBar`) and retire the legacy `PostItem`;
   batch follow-state; stable `renderItem` and callbacks; evaluate FlashList (UI-P1-5/6/7).
4. **Create sheet from taxonomy** (v10.17 §5.4 — still hard-coded, CF finding).
5. **Account deletion screen**, theme setting, and profile/settings refresh.
6. **Error parser** reads `fieldErrors` and backend messages; specific copy for 409/429.
7. **Remove retired marketplace leftovers** (ads pickers, capability labels) once Q1 is decided.
8. **Fix the 17 failing Jest tests** (stale mocks and copy).
9. Accessibility pass (labels, roles, 44 pt targets, dynamic type), shared UI kit to replace
   per-feature copies, `expo-image` everywhere, notification deep links.

**Web**
1. Replace mock event pages with real public event API data or remove them from routes and sitemap.
2. Add Privacy Policy and Terms pages (also required for store listings).
3. Remove retired marketplaces from landing page and footer.
4. Dark mode via CSS variables in `globals.css`; replace inline `[#…]` colours with tokens.
5. Admin console: creative review, ad deposits, moderation queue (supports §7.3).

### 8.1 Theme system target

- One source: `src/constants/theme.ts` semantic tokens (background, surface, surfaceRaised, text,
  textMuted, border, brand, brandOnSurface, success, warning, danger, overlay) for light and dark.
- Remove `BrandColors` (413 uses / 78 files) by mapping each use to a semantic token.
- Theme preference stored per user (System / Light / Dark) in SecureStore and applied through a
  `ThemeProvider` that also feeds React Navigation's theme.
- Lint rule forbidding colour literals outside theme files; burn down the 411 literals starting
  with `bootstrap-screen.tsx`, `swipe-deck.tsx`, `reels-screen.tsx`, `candidate-profile.tsx`.
- Contrast targets: 4.5:1 body text, 3:1 large text and icons, checked for both themes; brand
  purple needs a lighter dark-mode variant (currently ≈3.3:1).

---

## 9. Community and feed architecture

**Target community model** (meets brief §1.1):

| Concept | Storage | Rule |
|---|---|---|
| Origin country, residence country | `user_profiles` | Changed only by the user in profile; never by joining |
| Default community(ies) | `community_memberships` with `membership_type='DEFAULT'` | Assigned server-side at registration completion from origin + residence; re-evaluated on country change with a cooldown (e.g. once per 30 days) and without granting retroactive free posting |
| Joined communities | `community_memberships` with `membership_type='EXTENDED'` | Any active community, any origin; no cap; join/leave free |
| Browsing context | `user_community_settings.active_community_id` | Any joined community; read access free |
| Premium posting | `BillingApi.hasActivePremium(userId)` | Required to post into any non-default community; subscription statuses `ACTIVE`/`TRIALING` only (not `PAUSED`/`PAST_DUE`); no per-post purchase |

**Enforcement**: a single `requirePostingRight(author, targetCommunities)` in `FeedService`, called
from every create path and from edits that change audience; multi-target posts require premium if
any target is non-default. `CommunityApi` exposes `isDefaultMembership`. Remove the
`unconfiguredFree` fallback (new migration) and the credit path for posting features. Keep
`BillingApi` quotas for features that are genuinely metered.

**Ordering constraint**: ship the premium gate before opening cross-origin joins, otherwise opening
joins widens the free-posting hole (CF §5).

**Feed**: fix the `COUNTRY` visibility bypass (CF-F-7); stable cursor for EVENT_REFERENCE merge
using `published_at` not `updated_at`, remove the 50-item cap (CF-F-15); ordered-index-friendly
query for the community feed (CF-F-16); cache per-request access context to cut ≈20 queries per
call (CF-F-17); bound `/feed/authors?ids=` (CF-F-18). Add reposts/quotes and a combined
"joined communities" feed after the rule fixes.

**Categories vs modules**: keep the v10.17 decision — Jobs, Property, Vehicles, Services, Spare Bag,
Questions, Help, Polls are feed **categories** on `feed_posts` (`category_code`), with no duplicate
listing records. Events and shop products are **dedicated modules** surfaced in the feed **by
reference** (EVENT_REFERENCE today; a PRODUCT_REFERENCE would follow the same pattern).

---

## 10. Events architecture

Implemented and solid: reservations, inventory, promo codes, fee models, Stripe checkout, webhook
re-fetch, expiry worker, check-in with offline scans, refunds, organiser ledger, manual payouts.

**Gaps and plan**
1. Event cancellation → mass refund (platform-initiated, fee policy explicit), payout hold,
   block deletion of events with paid orders (PAY-P1-3, P2-13).
2. Ticket disputes: handle `charge.dispute.*`, hold organiser balance, mark tickets (PAY-P1-5).
3. Ticket becomes `REFUND_PENDING` (not VALID) when a refund starts; refund cannot finalise after
   check-in (PAY-P2-2).
4. Refund policy frozen once tickets are sold (PAY-P2-8).
5. Move collection and payouts to the central payment abstraction with country routing (PAY-P1-11,
   DB-A-8); replace raw bank details with provider references (PAY-P2-15).
6. Public web event pages on real data (UI-P1-9).

---

## 11. Advertising architecture

**Keep:** campaign model, rate cards (V64), community-aware targeting evaluated against the
viewer's browsing community, budget ledger.

**Change**
1. **Delivery proof** (§4.1 #5): `GET /ads/slots` returns a signed serve token per slot; impression
   = token presented after ≥50% visible for ≥1 s (client) and accepted once per token (server);
   click = token presented once. Tokens expire (e.g. 30 min). Exclude advertiser and business
   members. Rate-limit per viewer.
2. **Impression definition** (ADS-04): no re-report on refresh — dedupe by token, not by request.
3. **Pricing models**: FIXED_DAILY bills per delivered day from approval (not elapsed days), with a
   delivery floor or pro-rated credit; CPM and CPC debit the ledger per accepted event; add pacing
   (even spend across remaining days) (ADS-06/07).
4. **Payment**: Stripe Checkout / PaymentIntent for deposits (global), ArifPay/Chapa (Ethiopia) via
   the central abstraction; refunds of unspent balance (PAY-P1-9).
5. **Review**: sponsored backing posts stay DRAFT until approval; edits create a new creative
   version requiring re-review (ADS-02).
6. **Placements**: only sell placements that render; add renderers for video before selling it
   (ADS-03/10).
7. **Console**: creative review, deposits, refunds in `diasporum-web/app/admin-console`.

---

## 12. Dating architecture

1. Opaque candidate handles; identity revealed only after a match (DAT-01).
2. Selectable communities limited to the user's joined communities; module gate checked on each
   selected community (DAT-02/06).
3. Symmetric visibility: A sees B only if B's selected communities include a community A selected
   and both are members (DAT-03).
4. Report endpoint returns 202 regardless of target existence (DAT-04).
5. Rate limits on discovery, swipes, reports (DAT-05).
6. Location: coarsen to a ≥5 km grid and apply a minimum distance bucket (DAT-07).
7. Verification: selfie or ID verification provider TBD; until then hide "verified only" (DAT-08).
8. Dating moderation actions in the admin console (DAT-09). Honour `show_city` (DAT-10).
9. Premium features gated in backend; PASS does not consume quota (DAT-11).

---

## 13. Shopping marketplace architecture

Implemented: catalogue, variants, inventory, cart, checkout, DB-configured routing, Stripe Connect
transfers (untested against Stripe), double-entry ledger, refunds/returns/buyer cases, Stripe Tax,
reviews and moderation.

**Gaps and plan**
1. Shippo P0 (§4.1 #7); move provider calls out of DB transactions to avoid duplicate label
   purchases (PAY-P2-4); tracking status must not regress (PAY-P2-17).
2. Chargebacks hold seller earnings (PAY-P1-4).
3. Downstream operations use the provider that collected the payment; read the provider account's
   secret reference (PAY-P1-10).
4. Compare collected amount and currency with the order before finalising (PAY-P2-5).
5. Separate webhook secrets for platform and Connect events (PAY-P2-6).
6. Treat Stripe 409/429/5xx as retryable-unknown, with idempotency keys on transfers (PAY-P2-1).
7. Proof of delivery before auto-confirm for manual carriers (PAY-P2-16).
8. Checkout hold expiry and per-user active-checkout cap (PAY-P2-7).
9. Contract tests for the real Stripe adapter and Shippo adapter using recorded fixtures.

**Listing and community rules (`fix/shop-community`, 2026-12-14, no migration).** The community "Shop" module gate now matches the real routes: `CommunityModuleWebConfig` blocks `/api/v1/shop/products/**`, `/shop/shops/**` and `/shop/me/{cart,wishlist,checkout}/**` with `COMMUNITY_MODULE_NOT_AVAILABLE` when the active community has `SHOP_MARKETPLACE` off (it pointed at `/api/v1/shops`, which does not exist). Markets and categories, orders, returns, cases, addresses, every seller route, the webhooks and the hosted-checkout return are deliberately not gated, so in-flight money and fulfilment never depend on the active community. Editing the moderated content of an approved product (name, description, brand, category, condition/attributes, tags, images) or shop (name, description, logo, cover, gallery) sends it back to `PENDING_REVIEW` under MANUAL moderation and hides it from discovery until a moderator approves it (one content version exists, so the old text cannot stay live); price, stock, shipping and `showOriginTown` edits do not. A paused approved product or shop edited while paused loses its approval marker (`published_at` set to NULL), so publishing or resubmitting it goes to review; `moderateShop` APPROVE now sets `shops.published_at` (existing paused shops with a NULL marker need one review on resume). Linking a shop to communities needs an ACTIVE membership of the acting seller for every newly added or changed-home community, plus an active premium subscription for any non-default (non-PRIMARY) one, as for feed posting (`NOT_A_MEMBER`, `PREMIUM_REQUIRED`); existing links are kept without re-checks. Shops whose owner account is suspended, pending deletion or deleted, or whose Business Account is not ACTIVE, drop out of search, product and shop detail, wishlist and messaging endpoints, show cart lines as `PRODUCT_UNAVAILABLE`, and refuse add-to-cart and checkout placement with `SELLER_UNAVAILABLE` (`CatalogQueryService.SELLER_ACCOUNT_ACTIVE`). Erasure is not implemented: a deletion listener would need to clear seller legal/display names, shop and product text and media, shop dispatch/location addresses, review text and seller responses, and keep order snapshots only as the retention policy allows. Sellers and any accepted member of their Business Account cannot add their own shop's items to a cart, quote or place them (`CANNOT_BUY_OWN_PRODUCT`) or review it (`CANNOT_REVIEW_OWN_SHOP`). Setting, changing or withdrawing a variant price and creating or changing discount codes now need `SHOP_ADMIN` (individual seller, Business OWNER or ADMINISTRATOR); EDITOR and LISTING_MANAGER may still resubmit unchanged prices but get `SELLER_PERMISSION_REQUIRED` otherwise (so an EDITOR-created draft has no price until an administrator adds one). Shop dispatch and location addresses can no longer be updated or deleted through `/shop/me/addresses/{id}` (`ADDRESS_MANAGED_BY_SHOP`); the seller shipping-profile route (policy-checked, writes a fresh address) is the only way. Not covered: shop policy text (returns etc.) and variant labels are not re-moderated. Tests: `ShopReReviewIntegrationTest` (5), `ShopMarketplaceIntegrationTest` (+2), `ShopPaymentLifecycleIntegrationTest` (+3, one updated), `CommunityModuleIntegrationTest` (+1).

---

## 14. Country-specific payment architecture

**Target:** one `payments` module owns providers, capabilities, routing, webhooks, idempotency and
reconciliation. Domains (billing, events, ads, shop) call `PaymentsApi` with a transaction type and
country; they never talk to a provider directly.

```
PaymentsApi
  route(country, transactionType)        -> ProviderRoute (provider, account, capabilities)
  createCollection(cmd)                  -> Collection (redirect/client secret/instructions)
  verify(collectionId)                   -> server-side status from provider
  refund(collectionId, amount, key)
  payout(beneficiary, amount, key)       -> only if route.capabilities has PAYOUT
  webhook(provider, headers, body)       -> verified, deduplicated, dispatched as domain events
```

| Transaction | Global | Ethiopia |
|---|---|---|
| Mobile subscription | RevenueCat (Apple IAP / Google Play) → backend entitlement via RevenueCat webhook | Configurable ArifPay or Chapa (web checkout), entitlement granted on verified webhook |
| Event tickets | Stripe | Configurable ArifPay or Chapa |
| Ad deposits | Stripe | Configurable ArifPay or Chapa |
| Shop | Stripe Connect (destination charges + transfers) | Configurable ArifPay or Chapa collection into the platform account; seller settlement by **scheduled manual/bank payout** recorded in the ledger, unless the provider is verified to support split settlement |

**Rules**
- Capability matrix per (provider, country, transaction type): COLLECT, REFUND, PAYOUT, SPLIT,
  RECURRING. Routing refuses a transaction whose route lacks a required capability.
- RevenueCat is the store-integration layer only; `billing_subscriptions` stays the source of truth,
  updated from verified RevenueCat webhooks.
- **Store policy:** iOS and Android apps must not offer bank transfer or web checkout for digital
  subscriptions in regions where store billing is required. The Ethiopian flow must be gated by
  storefront/region and reviewed against current Apple and Google rules before release
  (PAY-P1-8). **Not yet verified — needs a policy review.**
- **ArifPay / Chapa capabilities are not yet verified.** Before implementation, confirm from their
  current API documentation: hosted checkout, webhook signing method, refund API, payout/transfer
  API, split settlement, recurring billing, sandbox availability. The table above assumes collection
  + refund only; anything more is added after verification.
- Secrets referenced by name (`provider_accounts.secret_ref`) and resolved from environment or a
  secrets manager; never stored in plain columns.

**Migration path**
1. Extract the shared Stripe HTTP client and webhook verifier into `payments` (DB-B-3).
2. Merge the two capability tables (DB-A-2).
3. Move shop onto `PaymentsApi` (closest fit already), then tickets, then billing.
4. Add Stripe for ads, then RevenueCat, then ArifPay/Chapa adapters behind the same interface.

---

## 15. External integrations

| Integration | State | Credentials available here | Next step |
|---|---|---|---|
| Stripe (tickets, shop, Connect, Tax) | Implemented | No | Contract tests with fixtures; test-mode run by owner |
| Shippo | Implemented with P0 | No | Fix P0; fixtures; test-mode run by owner |
| RevenueCat / IAP / Play Billing | Missing | No | Design in §14; implement adapter + webhook |
| ArifPay / Chapa | Missing | No | Verify capabilities (§14), then adapter |
| Cloudflare R2 | Implemented | No | Size limits and orphan clean-up (SEC-P2-15) |
| Ably | Implemented (outbox) | No | Retention of published outbox rows |
| Figma | **Not connected** | No | See §18 |

No live integration has been verified in this review.

---

## 16. Performance and scalability

- Community feed query forces a full sort per page (CF-F-16) — rewrite for index-ordered scan.
- ≈20 queries per access-context resolution, plus an advisory lock taken on reads (CF-F-17).
- Discovery query scaling (DAT-12).
- Mobile feed: N+1 follow-state requests and full re-render on scroll (UI-P1-5/6).
- Unbounded tables (DB-A-9); 209 unindexed FKs (DB-A-14).
- Provider HTTP calls inside DB transactions holding row locks (PAY-P2-4).

---

## 17. Testing strategy

**Baseline (2026-12-04)**
- Backend `./mvnw verify`: *running — result to be recorded in §21.*
- Mobile: `tsc` pass; `expo lint` 0 errors / 17 warnings; Jest **17 of 922 failing** (9 suites).
- Web: `tsc` and `eslint` pass; no tests.

**Gaps to close (each P0/P1 fix ships with tests)**
- Premium posting across every create path and every subscription status.
- Cross-origin join and read; country-change cooldown.
- Ad serve-token replay, expiry, advertiser self-traffic, budget concurrency.
- Dating handle opacity; symmetric visibility; report non-oracle.
- Account pre-hijack linking; suspended-user access; rate limits.
- Shippo rate validation and cost capture; chargebacks; event cancellation refunds.
- `payments` admin API (zero tests today, DB-B-2); real Stripe and Shippo adapters via fixtures.
- Mobile: auth refresh behaviour, error parser, theme preference.

---

## 18. Figma design deliverables

**File:** https://www.figma.com/design/MNDAv3uo34z9pkwLFe1y3h (drafts of the owner's Starter team).
Created 2026-12-04 through the Figma MCP connection.

**Pages** (the Starter plan allows 3; content is organised with Sections):

| Page | Contents |
|---|---|
| Foundations & Components | Colour tokens, type styles, spacing/radius, elevation, 65 Ionicons-outline icon components, ~45 auto-layout components with variants and properties |
| Screens — Light | 9 screen groups, 21 frames at 393×852 |
| Screens — Dark | The same 21 frames on the dark token collection |

**Screens:** 01 Home Feed (+ sponsored post and event reference) · 02 Community Discovery (+ switcher
sheet) · 03 Community Feed (premium posting banner) · 04 Create Post (category + multi-community
picker, premium-required sheet, poll composer) · 05 Events (discovery, detail with ticket types) ·
06 Shop (grid, product, cart) · 07 Dating (community picker, anonymous blurred card, privacy and
preferences; discovery and privacy since replaced by the 2026-12-15 redesign) · 08 Ads (campaigns and wallet, Fixed/CPM/CPC pricing step, creatives, performance) ·
09 Profile & Settings (subscription, memberships, System/Light/Dark theme, Delete account).

**10 Splash & Onboarding** (added 2026-12-05, light and dark): launch screen, splash, app icon,
welcome, sign up, email verification, log in, the three onboarding steps, country picker, community
sheet, no-community state and completion. Welcome shows fixed example communities (nothing is listed
before sign-in); three alternative welcome designs are kept beside it. Implemented in the app on
`feat/onboarding-redesign`: sign-up no longer asks for a name, the four profile questions became two
screens, and the Expo placeholder icon and launch image were replaced (native projects need
`npx expo prebuild`). Still open: Terms of Service and Privacy Policy text is not linked anywhere,
and the slow-boot loading screen was not redesigned.

**11 New post** (added 2026-12-06, light): empty composer, writing with formatting, Post to sheet,
category sheet, add sheet and poll. Implemented on `feat/new-post-redesign`: category, audience,
attachments, hashtags and the button link moved into bottom sheets; the text field styles formatting
as the author types (stored text is unchanged markdown-lite). Not yet tried on a device.

**12 Discover** (added 2026-12-06, light): default, search results and no results. Implemented on
`feat/discover-redesign`: Explore shortcuts (Events, Shop, Dating, Businesses, People, Clips) moved to the
top; "Suggested for you" shows at most three communities of the member's own origin; every other community
(including ones already joined) is found by search. Mobile-only, no backend change. Not yet tried on a device.

**13 Ads** (added 2026-12-06, light; Figma section "13 · Ads"): Ads Manager home and empty state, campaign steps 1-4, performance and the submitted screen. Implemented on `feat/ads-redesign`: step 1 is now name, goal chips with a one-line explanation, advertise-as and type, with notes hidden until asked for; pricing options read in plain words (per 1,000 views, per click); review is a total-cost card plus tappable summary rows instead of a long list of internal values; the submitted screen explains what happens next; Ads Manager lists a Campaigns heading with a count. Mobile only, no pricing or billing rules changed. Not tried on a device; creatives and performance screens were only lightly touched.

**14 Translate** (added 2026-12-06, light; Figma section "14 · Translate", 6 frames): feed post with the Translate action, translating, translated, couldn't translate, language sheet and already-in-this-language. Implemented on `feat/translation-ux`: one tap on the language icon translates into the member's language (last pick, else the preferred language from Settings) and a long-press or the status line chooses another; a status line under the post says "Translating to French...", "Translated from Amharic · Show original" or "This post is already in French" and failures show a short reason with Retry in the row instead of a dialog (no Retry for too-long posts or the hourly limit); the language sheet uses the composer sheet look with search, your language first and a check on the current one; a title is translated along with the body; polls no longer show a Translate action that did nothing; the last pick and preferred language are forgotten when another account signs in. Mobile only, no REST change. Not tried on a device or against a live provider; the Figma icon is an approximation of the Ionicons language glyph.

**15 Business directory** (added 2026-12-06, light; Figma section "15 · Business directory", 8 frames): directory home, filters sheet, "Your business" sheet, no results, no businesses yet, location access off, business detail and saved list. Implemented on `feat/business-directory-ux`: the header hamburger is gone (back chevron stays) and the right-edge drawer now only carries the directory menu, since its sort/community/verified/category options duplicated the sort and filter sheets; Saved and "Your business" (create, my profiles, saved) sit in the header instead. The home keeps one search row with a Filters button that shows the active count, a category chip row, and a location and sort line; Open now, Verified and Near me moved into the filters sheet, whose "Listing type" radio-in-checkboxes became an "Only show" checklist. A refused location permission now offers Open Settings and the city field first (typed coordinates stay opt-in) and the first fetch waits briefly for the quiet location fix instead of fetching twice. Business detail has one Save action (the cover heart, the "Follow" button and a Website tile were duplicates), four tabs (the About tab repeated Overview) and a phone number that is dialled without spaces; saved lists can unsave in place; business and branch forms ask before discarding edits; touch targets under 44pt were raised; fixed-offset time zones are rejected and the new limit codes (30 photos, 50 branches, minimum rating) have friendly messages. Mobile only, no REST change. Not tried on a device or against live data.

**16 Messages** (added 2026-12-06, light; Figma section "16 · Messages" is only partly drawn: the section, six frame shells and the Source chip / Inbox tab components exist, the screen content was not drawn because the Figma tool limit was reached). Implemented on `feat/messages-polish`: the personal inbox has two tabs under the large title, Social (member chats, message requests, community help chats) and Marketplace (shop, product, order, event, business and service enquiries), each tab with its own unread count; dating chats keep their own inbox and stay out of both tabs, so the two counts add up to the tab-bar Messages badge. Every marketplace row carries a source chip (Shop, Events, Business, Services; Property, Vehicles, Jobs and Spare bag for old threads) plus the product, event, business or order name, and the thread shows the same chip on its context card. The header hamburger is gone from Messages (the drawer is still reachable from Home, Discover and the edge swipe; the business inbox header is unchanged). Pending message requests are one "Message requests" card at the top of Social that opens a bottom sheet with Accept and Decline. The backend classifies each conversation in one place (`ConversationSections`: context type to mailbox to section) and adds `section`, `marketplaceKind`, `contextTitle` and `contextSubtitle` to the conversation response plus an optional `section` filter on the list, unread-count and message-requests endpoints (all additive; older app builds ignore them). Fixes found in review: archived chats no longer count toward the unread badge, the order-thread context card no longer fails (missing shop join), the list resolves profiles, media and context cards once per page instead of per row, revalidation after realtime/focus keeps already-scrolled pages, the inbox refreshes when you return from a thread, bubble times show the clock time, and small touch targets and screen-reader labels were fixed. No migration. Not tried on a device.

**17 Notifications** (added 2026-12-06, light; Figma section "17 · Notifications" started: only the Notification Row component set was written before the Figma tool limit was reached, the screen frames are missing). Implemented on `feat/notifications-polish`: the header hamburger is gone (back chevron stays); the inbox is grouped Today / Yesterday / This week / Earlier, has an All / Unread filter (server side), a header "Mark all read" with the real unread count, a tinted unread row with a dot, a coloured typed icon per notification family, long-press for Mark as read / Open, and a live refresh that merges new rows on top instead of resetting the scroll position. `notification-route.ts` now maps every (type, target) pair the backend produces; before, shop orders, billing, dating likes and the seller side did nothing when tapped, and a removed post opened a dead page. Backend: shop notifications used `SHOP_ORDER` with either the buyer's order id or a seller order id, so the target is now the parent order id for buyers and a new `SELLER_ORDER` target for sellers; the inbox and unread count also hide notifications from suspended or closed actors; a retention job deletes read notifications after 90 days and any after 365 (`diasporum.notifications.read-retention` / `max-retention`). REST is unchanged apart from the new `SELLER_ORDER` target value. Open: `notification_preferences` is enforced on insert but nothing can edit it; there is no push delivery pipeline (the insert trigger queues `PUSH` outbox rows nobody consumes, and the app has no `expo-notifications`); an index on `notifications(created_at)` would make the retention scan cheaper (needs a migration). Not tried on a device or against live data.

**Design system decisions the mobile implementation should follow**
- Brand violet #7C3AED (light, 5.7:1) / #A78BFA (dark, 7.2:1); text on brand is white in light and
  #160B33 in dark. Warm neutrals (#F6F5F2 / #E3E0DB); dark background #0D0C11 with surfaces
  #17161C / #1F1E25. Muted text #6B6873 / #8E8B97 (both ≥4.5:1). Separate amber for Premium.
  11 category accents, each with a solid `-subtle` tint, all ≥4.5:1 in both themes.
- Selected chips invert to ink; violet is reserved for primary actions, links and indicators.
- Inter type scale: Display 28/34, Title 22/28, Headline 17/22, Body Large 17/25, Body 15/22,
  Label 15/20, Secondary 14/20, Caption 13/18, Micro 11/14, plus Badge and Overline.
- 4-pt spacing; pill buttons; radii 12 (cards), 16 (large cards), 24 (sheets).
- Feed: flat rows with hairline dividers, 40 pt avatars, 8-line clamp, one attachment per post,
  category badge above the body for non-General posts.
- Inter has no Ethiopic glyphs: bundle Noto Sans Ethiopic as fallback and add 2 pt line height for
  Ethiopic/Arabic text.

**Limitations:** Starter plan allows one variable mode, so light and dark are two collections
(`Color — Light`, `Color — Dark`) with identical token names, and the dark screens are copies
re-bound to the dark collection (changes to a light screen must be repeated). Images are
placeholders. Dark screens other than Home, Dating and Ads were generated by the same step but
not individually screenshot-checked.

**Open product decision (Q6):** the designs use the tab bar Home · Discover · Create · Inbox ·
Profile, with Events, Shop and Dating under Discover and Ads reached from Profile. The app today
uses Home · Rooms · Create · Messages · Profile with a Market tab. Confirm before the redesign.

**Translation backend review (fix/translation-backend):** `POST /api/v1/translations` no longer runs inside a transaction, so the provider call (up to 30 s) holds no DB connection; identical concurrent misses share one provider call. The endpoint is limited to 100 requests per user per hour (`RateLimitFilter`, bucket `translate`, standard 429 `RATE_LIMITED`) and text over `diasporum.translation.max-chars` (default 5000; posts may be 20000) is refused with 400 `TEXT_TOO_LONG` before any provider call. OpenAI prompt hardening: instructions only in the system message, the post is sent as a JSON string value (so it cannot break out of a delimiter), `max_completion_tokens` follows input length, and a reply that was truncated, refused, non-string, implausibly long or that echoes the system prompt is a 502 and is not cached. Provider failures map to 504 `TRANSLATION_TIMEOUT`, 503 `TRANSLATION_BUSY` (provider 429) and 503 `TRANSLATION_UNAVAILABLE` (provider 401/403); provider bodies, URLs and keys are never logged. Posts already in the target language, or detected in a language outside the taxonomy, are remembered in a bounded in-memory cache (24 h, per instance) instead of paying the provider on every request, since the table cannot hold them without a migration. Target codes such as `pt-BR` resolve to `pt`; `iw`, `in`, `ji`, `jw`, `mo` and `fil` map to current codes; case folding uses `Locale.ROOT` (the Turkish-locale bug). Google keeps `format=text` (correct for plain text, no entity unescaping needed). Not fixed: markdown markers and links can still be mangled by Google (no robust protection without live verification), orphaned cache rows for deleted posts, and nothing here was checked against the real Google or OpenAI APIs.

**Business directory backend review (fix/business-directory-backend):** profiles owned by a business account are now public only while that account is ACTIVE (a closed or suspended workspace previously stayed in discovery, detail, saved lists, reviews and contact with nobody able to manage it). Any accepted member of the owning account, whatever the role, is barred from reviewing its business (`BUSINESS_MANAGER_CANNOT_REVIEW`; LISTING_MANAGER and BILLING_MANAGER could rate their own employer because the DB trigger only checks `owner_user_id`). Review create, edit, delete and owner response lock the listing row first: the rating-summary trigger recomputes from a snapshot taken before it waits for the row lock, and 8 concurrent reviews left `review_count=1` (reproduced). Editing a profile no longer fails when its category was deactivated (the category trigger fires on `UPDATE OF category_id`, so the column is left out of the SET when unchanged) or when the manager has left the profile's community (membership is re-checked only when the audience changes). Branch timezones must be IANA region ids known to Postgres (`+05:00` and `GMT+3` pass `ZoneId.of` but Postgres reads them with the sign inverted, and an unknown zone would break every open-now query); `NaN` latitude, longitude and `minRating` are rejected; a concurrent duplicate report is 409 `REPORT_DUPLICATE` and a duplicate category slug 409 `CATEGORY_SLUG_EXISTS` instead of 500; at most 30 media (`BUSINESS_MEDIA_LIMIT`) and 50 active branches (`BRANCH_LIMIT_REACHED`) per business; erasing an account soft-deletes its personal profiles and deletes its reviews and saves; detail, saved and managed reads now carry `openNow` and friends like discovery does. No migration. Not fixed: reports still have no reviewer (A-4); community-scoped moderators can verify any opted-in business (item 15); verification survives a rename; reviews from users the viewer blocked are still listed and muted users can still review (no mute scope); the `openNow` filter matches any active branch while the card reflects the primary branch; assets detached by a manager other than their uploader stay in storage; soft-deleted profiles keep their media; ads `ad_promoted_source_visible` does not check account status; no index on `business_listings(community_id)` or `(owner_user_id)`. Nothing was checked against real R2, and no live app was started.

---

## 19. Technical debt and unnecessary code

**Code**
- Retired marketplaces' backends (DB-B-1) — see §20 Q1.
- Duplicated Stripe client and verifier (DB-B-3); ≈15 cursor codecs (DB-B-4); repeated helpers (DB-B-5).
- Shell modules `appconfiguration`, `communitychat`, `voice` (DB-B-6); Voice Rooms "Coming soon" in the menu.
- Keycloak remnants: `keycloak/`, `security/package-info.java:2`, `compose.yaml:15` (DB-B-8).
- Stray root files: two debugging screenshots, four `seed_*.sql` (DB-B-9).
- Unused spec components vs legacy `PostItem` (UI-P1-7); per-feature UI kits (UI-P2-7).

**Documentation clean-up (proposed — awaiting owner approval before deletion)**

Of 101 tracked Markdown files: 32 KEEP, 22 CONSOLIDATE (facts folded into this document), 47
REMOVE. The full per-file list with inbound references is Appendix E §C. Summary:

- **KEEP:** all `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, `README.md` (to be
  corrected), migration README (to be corrected), `diasporum-backend/docs/ads/*`,
  `docs/shop-payments/*` except test-report, `authentication-operations.md`,
  `business-directory/spec.md`, `docs/design/social/*`, `screen-designs/*.md`,
  `diasporum-mobile/DIASPORUM_COMMUNITY_SELECTION_REPORT.md`.
- **CONSOLIDATE then remove:** root module reports for business accounts, business directory,
  events, event ticketing, jobs, matchmaking, messaging, nav drawers, polls, property, spare-bag
  redesign, service marketplace; the two migration proposals; v10.17 system design; v10.13 design
  docs; v10.14 v10.15 design update; `LOCAL_DATABASE_SETUP.md`; shop-payments test report; mobile
  media reliability report.
- **REMOVE:** 25 root phase/milestone/status reports (auth milestone, backend structure v1/v2,
  community module, onboarding, database validation, DB baseline health, feed module, feed
  readiness, identity module/persistence, implementation plan/status, initial assessment, Keycloak
  realm, media module, mobile events ticketing, phase 1 setup, profile milestone, social module,
  taxonomy module, v10.17 DB migration design and implementation plan, local Keycloak setup,
  service marketplace plan); v10.13 implementation report and SQL README; v10.14 combined model and
  README; backend phase 1 reports; 14 mobile phase/verification reports; boilerplate mobile/web
  READMEs replaced by short pointers.
- **One code reference to update first:** `diasporum-backend/src/test/resources/application-test.yml:3`
  (comment pointing at `DIASPORUM_IMPLEMENTATION_PLAN.md`).
- **Contradictions to fix in kept docs** (Appendix E §C.6): AGENTS.md says V1–V48 (actual V1–V64)
  and 26 modules (actual 29); README says v10.14 is canonical (actual v10.16) and uses `next lint`;
  migration README rule 6 references a non-existent setting; v10.17 docs say "awaiting
  implementation" though shipped; retired marketplaces still advertised.

---

## 20. Prioritised implementation roadmap

| Stage | Scope | Priority | Depends on |
|---|---|---|---|
| **S1** | §4.1 P0 #1 profile guard, #2 pre-hijack, #3–#4 premium gate, #5 ad serve tokens, #6 dating handles, #7 Shippo rate/cost | P0 | — |
| **S2** | Rate limiting; suspended-user access; account deletion (API + mobile); mobile auth refresh fixes; mobile error parser; failing Jest tests | P1 | S1 |
| **S3** | Community model: open joins, subscription-only premium, PAUSED/PAST_DUE, country-change cooldown, COUNTRY visibility bypass, default assignment at registration | P1 | S1 premium gate |
| **S4** | Moderation queue (API + console); sponsored post review; moderator edit limits; retired marketplace write lockdown | P1 | Q1 |
| **S5** | Money correctness: event cancel refunds and payout hold, disputes (shop + tickets), plan-switch carry-over, billing country, shop provider routing, Stripe error handling, amount checks | P1 | — |
| **S6** | Payments consolidation (§14 steps 1–3) | P1 | S5 |
| **S7** | New providers: Stripe for ads, RevenueCat, ArifPay/Chapa (after capability and policy verification) | P1 | S6, credentials, Q3 |
| **S8** | Theme system + dark mode; feed component swap; create sheet from taxonomy; web real events, legal pages, dark mode | P1–P2 | Figma (for redesign), not for theme plumbing |
| **S9** | Performance (feed query, access context, retention jobs, indexes); SQL boundary test | P2 | — |
| **S10** | Docs clean-up (after approval), Keycloak/stray files, duplicated helpers | P3 | Q2 |

**Owner decisions (2026-12-04)**
- **Q1** Delete the retired marketplace backends (jobs, property, vehicles, spare bag, services). Tables are kept for history; code, endpoints, workers and client references go.
- **Q2** Remove unnecessary old documents (Appendix E §C classification).
- **Q3** Ethiopia uses **ArifPay**, presented as ArifPay's hosted checkout inside a WebView. Store-policy risk for in-app digital subscriptions is noted (Apple 3.1.1); a per-platform switch can hide in-app subscription purchase without a release.
- **Q4** One default community per user. Other joined communities can be browsed; posting to them requires premium **and** is limited by a configurable per-plan quota.
- **Q5** Re-enable mandatory email verification; deliver email through **ZeptoMail**.
- **Q6** Adopt the Figma tab bar: Home · Discover · Create · Inbox · Profile.
- **Shop chargebacks** Follow common marketplace practice: the seller is liable for the disputed amount; if earnings were already released it becomes a seller receivable netted from future payouts (with a transfer reversal where possible); a won dispute returns it.

---

## 21. Implementation progress and remaining work

| Date | Item | Status | Tests |
|---|---|---|---|
| 2026-12-04 | Phase 1 audit (six areas) | Done | — |
| 2026-12-04 | Phase 2 plan (this document) | Done | — |
| 2026-12-04 | Phase 3 Figma | Done — design system + 21 screens in light and dark (§18) | Screenshot review of light groups and 3 dark groups |
| 2026-12-04 | Backend baseline `./mvnw verify` | Not completed — the run was interrupted when the session restarted | — |
| 2026-12-04 | **P0 #1** Fail-closed profile: removed `spring.profiles.default: local`; new `platform` `DevShortcutGuard` refuses to start when AUTO_FUND, AUTO_APPROVE, demo seed, ephemeral JWT keys, log-only mail or the local dating handle secret are enabled outside `local`. Surefire sets the local default for tests only (`pom.xml`). | Done | `DevShortcutGuardTest` (4) |
| 2026-12-04 | **P0 #2** Account pre-hijack: provider sign-in on an account whose email was never verified removes its password, other linked identities and all sessions, then marks the email verified (`ExternalIdentityService.claimUnverifiedAccount`). Re-enabling mandatory email verification is still open (Q5). | Done | `ExternalIdentityIntegrationTest` +2 |
| 2026-12-04 | **P0 #3/#4** Premium posting: one gate `FeedService.requirePostingRight` on every create path and on audience edits (author only); `BillingApi.hasActivePremium` = ACTIVE/TRIALING paid personal plan within period (PAUSED/PAST_DUE excluded, credits never count); no per-post charge; V65 turns the `unconfiguredFree` posting rules into `PREMIUM`. | Done | `FeedModuleIntegrationTest` +3, `CommunityModuleIntegrationTest` rewritten |
| 2026-12-04 | **P0 #5** Ad serve tokens: V66 `ad_serves`; every served slot carries a single-use token bound to the viewer, valid 30 min; impressions/clicks count only with it, once each; advertiser and business-member traffic never counts; eligibility checked before the campaign lock; `billable` no longer returned to clients. Mobile sends the token. | Done | `AdsModuleIntegrationTest` updated (+replay, cross-viewer, forged, missing, expired) |
| 2026-12-04 | **P0 #6** Dating identity: `CandidateHandles` turns every candidate id on the matchmaking API into a per-viewer, UUID-shaped handle (AES over the id, tweaked per viewer); live matches still reveal the member. Like notifications carry the handle. Dating blocks go through `/matchmaking/blocks/{handle}` and are hidden from the named social block list, so blocking cannot unmask anyone. New required secret `DIASPORUM_MATCHMAKING_HANDLE_SECRET`. | Done | `MatchmakingModuleIntegrationTest` updated + `candidateHandlesHideIdentityFromEveryOtherEndpoint` |
| 2026-12-04 | **P0 #7** Shippo labels: V67 `shipment_label_rate_offers`; `labelRates` records what was offered; `buyLabel` accepts only an unexpired offered rate in the order currency, stores the cost and debits the seller (`SHIPPING_LABEL` ledger event: SELLER.PAYABLE debit / PLATFORM.CASH credit). | Done | `ShopPaymentLifecycleIntegrationTest.shippoLabelsOnlyUseOfferedRatesAndChargeTheSeller` (fake Shippo) |
| 2026-12-04 | Mobile: token refresh signs out only on a rejected refresh token (not offline/5xx); auth calls time out after 15 s; error parser reads backend `fieldErrors`; 409/429 get their own codes and messages. | Done | `auth-service.test.ts` +2, new `api-error.test.ts` (4) |
| 2026-12-04 | Mobile test baseline | 5 failing tests in `matchmaking-ui.test.tsx` (setup wizard, preview, preferences sheet) predate this work (UI-P2-5) | ads/core/matchmaking: 234/239 pass |

| 2026-12-04 | P0 work committed on `feat/social-layer` (`a202911`…`85d91f0`, 9 commits). Re-runs found and fixed: dating like notifications were dropped (notification gate used the handle as the liker; new `NotificationsApi.notifyMatchmakingLike`), and the Shippo label insert had 8 placeholders for 7 values, so label purchase had never worked. | Done | 261 backend tests across affected suites, then failing suites re-run green |
| 2026-12-04 | **S2** Rate limiting: Postgres fixed-window limiter (V68 `rate_limit_counters`, unlogged) applied in the security chain after JWT auth — per IP on login/register/recovery/provider/refresh, per user on dating discovery/profiles/swipes, reports, ad events, profile lookups and account deletion; 429 with `Retry-After` and the standard error envelope; fails open on DB errors. `server.forward-headers-strategy` must be `framework` behind a trusted proxy. | Done | `AccountSafetyIntegrationTest.loginIsRateLimitedPerClientAddress` |
| 2026-12-04 | **S2** Account status on every request: `SessionService.isActive` also requires a non-deleted account in ACTIVE/PENDING_VERIFICATION (the users trigger already revoked sessions on suspension; SEC-P2-1 is now defence in depth). | Done | `suspendedAccountLosesAccessEvenIfItsSessionWasNotRevoked` |
| 2026-12-04 | **S2** Account deletion: `POST /api/v1/me/account-deletion` (`{"confirmation":"DELETE"}`) → DELETION_PENDING + DELETE_ACCOUNT privacy request, all sessions revoked; signing in (password, Google, Apple) during the 30-day grace period cancels; hourly job anonymises identity data and publishes `AccountErasedEvent`, handled by feed (posts, comments, saves), dating (profile, photos, matches), social (follows, friendships, own blocks) and community (memberships). Mobile: "Delete my account" in Account & Security. **Not yet erased by other modules:** messages, media objects, shop/events/business records (kept anonymised where retention is required) — follow-up. | Done | `deletionSignsOutEverywhereAndSigningInAgainCancelsIt`, `accountIsErasedWhenTheGracePeriodEnds` |
| 2026-12-04 | **S2** Mobile session stability: the API client and session load are keyed on the session (user + session id), not the access token, so a refresh no longer reloads five endpoints or resets the feed (UI-P1-1). | Done | Full mobile suite 913/928; the 15 failures are the pre-existing UI-P2-5 suites |

| 2026-12-04 | S2 committed (`a5eb08b`, `038db7d`, `a2bbe52`, `04bc8d8`). | Done | 198 backend tests + slice tests green |
| 2026-12-04 | **S5** Cancelled events: worker refunds every valid ticket (EVENT_CANCELLED, fee included, idempotent); buyer requests on cancelled events auto-refund with fee; payouts blocked at request/approve/complete while unsettled; owed refunds subtracted from available balance; events with sold or in-flight tickets cannot be deleted (`5d5ca3f`). | Done | `cancelledEventRefundsEveryBuyerAndHoldsPayoutsUntilSettled` |
| 2026-12-04 | **S5** Billing: plan-switch time converted by daily-price ratio (same plan still 1:1; incomparable prices → nothing carried, audited); billing country must equal the profile country (`1a69d33`). Profile country is still self-declared (CF-F-6) — a verified source remains future work. | Done | `switchingToADearerPlanConvertsRemainingTimeByValue`, `billingCountryCannotBeChosenByTheClient` |
| 2026-12-04 | **S5** Stripe shop transfers/reversals: 409/429/5xx/IO → PROVIDER_UNCERTAIN, retried with the same key (`0185939`). Refund calls in shop and tickets still treat these as failures — follow-up. | Done | `StripeTransferFailureCodeTest` |
| 2026-12-04 | **S5** Ticket chargebacks: V69 `ticket_disputes`; dispute cancels the order's tickets, debits the organiser (DISPUTE), blocks payouts; won → tickets restored and credit (DISPUTE_REVERSAL) (`7966cf4`). Shop chargebacks (PAY-P1-4) still need the market policy decision for post-transfer recovery. | Done | `chargebackCancelsTicketsDebitsTheOrganiserAndHoldsPayouts` |
| 2026-12-04 | Mobile stale tests fixed by a Sonnet agent in a separate worktree, reviewed and cherry-picked (`bc2882a`): all 15 were stale tests (mocks, copy, a mock that re-rendered forever), no product bugs. | Done | Mobile suite 927/928; the remaining one passes with a longer timeout (machine under load) |

| 2026-12-04 | **S5** Check-in refuses tickets with an open refund (V70 `REFUND_PENDING`, scanner message) (`e9c710b`); collected amount must match on every ticket confirmation path and shop finalisation (mismatch → AMOUNT_MISMATCH, nothing fulfilled) (`42ff487`); shop chargebacks hold every seller order the payment funded (`8c9ef3e`); refund policy locked after the first paid order; shipment status forward-only (`2b419b8`). | Done | Ticketing 19/19, shop payments 44/44, events 25/25 |
| 2026-12-04 | **S8 (in review)** Theme system on branch `feat/theme-system` (worktree `C:\PROJECT\DIASPORUM-wt-theme`, 4 commits + merge of `feat/social-layer`): Figma light/dark tokens, System/Light/Dark preference (SecureStore), React Navigation theme, Appearance control in Account & Security, `BrandColors` removed from 78 files, hex/rgb literals outside the token file 356 → 0 with a guard test. Merged into `feat/social-layer` (`458364d`). | Done | Merged branch: tsc clean, lint 0 errors, jest 939/939 |
| 2026-12-04 | **Q2** Superseded docs and the v10.13/v10.14 schema folders removed; history consolidated in `docs/HISTORY_AND_DECISIONS.md` (`d49113e`, `6acd326`, `f0a4cc5`). | Done | — |
| 2026-12-04 | **Q4** One default community; any active community can be joined and browsed as secondary; posting to a non-default community needs premium and consumes a monthly quota (V71: SILVER 30 posts / 10 reels, GOLD 100 / 30) (`b9ced50`). | Done | Community, feed suites |
| 2026-12-04 | **Q5** Mandatory email verification (password login → `EMAIL_NOT_VERIFIED`) and ZeptoMail delivery (`diasporum.mail.provider=zeptomail`) (`893264c`). Not verified against a live ZeptoMail account. | Done | `ZeptoMailEmailServiceTest`, auth suites |
| 2026-12-04 | **Q1** Retired marketplace backends deleted: jobs, property, vehicle, spare-bag, service marketplace (code + tests); V72 archives ad creatives that promoted them and disables their community module flags; tables kept for history (`4124fb8`). | Done | 12 affected suites green |
| 2026-12-04 | **PAY-P1-4** Shop chargebacks, seller liable (hold on open, charge on loss, return on win): V73 `marketplace_chargeback_allocations`; disputed amount split across the payment's seller orders, seller share (minus pro-rata commission) held from pending/available earnings, unsent transfers paused; lost → unsent transfer reduced or sent transfer reversed; failed reversal → receivable netted from the next transfer and listed in finance failures; refunds refused on a disputed payment (`3935d57`). | Done | `ShopPaymentLifecycleIntegrationTest` 50/50 (+6) |
| 2026-12-04 | **Q3 / PAY-P1-7** ArifPay hosted checkout for Ethiopian subscriptions: `ArifPayPaymentProvider` (create session, read session), settled only from ArifPay's API via `BillingPaymentConfirmationService` (app confirm call, unsigned notify callback used only to find the payment, 5-minute reconcile job); open checkout page reused on replay; amount mismatch never activates; refunds manual; V74 (`0efcb6d`). Mobile: `react-native-webview` checkout screen, wallet links handed to the OS, per-platform switch for store policy (`589cbf5`). **Not verified against ArifPay** (no credentials); session status values are undocumented and parsed leniently. Tickets, shop and ad deposits via ArifPay need the S6 provider registry first. | Done (unverified live) | `ArifPayBillingIntegrationTest` (7, local ArifPay stub), mobile billing 23/23, full mobile 939/939 |
| 2026-12-04 | **S5 / S6 step 1** Shared `payments.stripe` (StripeErrors: 409/429/5xx/transport = uncertain; StripeSignatures: several secrets) used by shop and tickets. Uncertain shop refunds booked PENDING and resent with the same key within 20 h; uncertain ticket refunds resent only inside that window. Shop webhooks accept the platform and Connect secrets (PAY-P2-1, PAY-P2-6) (`ac2ba1c`). | Done | Shop payments, ticketing, Stripe adapter + shared helper tests |
| 2026-12-04 | **PAY-P2-9** Paid tickets refused without a fee configuration (`TICKET_FEES_NOT_CONFIGURED`) (`c133efd`). Processing fees are still not booked in the ledger and the refund fee policy is still implicit. | Done (partly) | `paidTicketsAreNotSoldInAMarketWithoutFeeConfiguration` |
| 2026-12-04 | **PAY-P2-16** Untracked (manual carrier) dispatches auto-confirm after `untracked_auto_confirm_days` (V75, default 45) instead of the tracked window (`d179ddc`). | Done | `untrackedDispatchesWaitTheLongerWindowBeforeFundsAreReleased` |
| 2026-12-04 | **PAY-P2-7** Ticket holds per type capped at max_per_order including holds in checkout; ≤2 unpaid ticket orders per event, ≤3 unpaid shop orders per buyer; rate limits on reserve/order/place (`e7ba27c`). | Done | Ticketing + shop hoarding tests |
| 2026-12-04 | **PAY-P2-4** Shippo labels bought outside the DB transaction with a committed intent (V76) and a deterministic key; an unknown outcome is looked up at Shippo before buying again (`3b165e7`). Stripe Checkout creation and refunds still run inside transactions (lower risk: idempotent keys, unseen orphan sessions expire). | Done (labels) | `aLabelPurchaseWithALostAnswerIsFoundAtShippoNotBoughtAgain` |
| 2026-12-04 | **PAY-P1-10** Shop webhooks, reconciliation, expiry, refunds, transfers and reversals go to the provider that collected the payment (`ShopPaymentProviders`) (`95a54e2`). Per-account credentials via `secret_reference` not done. | Done | `downstreamOperationsGoToTheProviderThatCollectedThePayment` |
| 2026-12-04 | **DB-A-2 (step)** `PaymentsApi.providerOperational/providerSuspended`: a provider suspended in the payments console disappears from billing and ticket checkout too (`3ec9358`). The two capability tables are not merged yet. | Done (partly) | `aProviderSuspendedInThePaymentsConsoleIsNotOfferedForSubscriptions` |
| 2026-12-04 | **PAY-P1-11** Ticket payments routed per country (V77 `ticket_payment_routes`, global STRIPE row), order keeps its provider for every later call; `PROVIDER_KEY` constant removed (`d92bea5`). | Done | `paidOrdersAreRoutedByCountryAndASuspendedProviderSellsNothing` |
| 2026-12-04 | **PAY-P2-9 (tickets)** Admin API for ticket fee rules: `GET/POST /api/v1/admin/ticketing/fee-rules`, `POST …/{id}/deactivate`. Publishing replaces the scope's active rule in one transaction (history kept), validated like the table constraints, audited in `audit_logs` (`29ce3b6`). | Done | `adminPublishesAFeeRuleThatReplacesTheMarketsActiveRule` |
| 2026-12-04 | **DB-A-2 (step 2)** Payments is the only writer of `payment_providers`: billing's `PUT /api/v1/admin/billing/providers/{key}` removed; the payments console (`PUT /api/v1/admin/payments/providers/{key}`) now also takes the adapter `config` (bank-transfer details), kept out of the audit log; billing reads registration and config through `PaymentsApi` (`2dfa130`). The capability tables are **not merged**: billing's rows are product switches with no source or verification date, and `payment_provider_capabilities` requires both for an enabled row; moving them would mean inventing that evidence. | Done (partly) | `bankDetailsSetInThePaymentsConsoleAreWhatBillingShowsAndAreNotAudited` |
| 2026-12-04 | **PAY-P2-4 (checkout)** Shop hosted checkout created after the order commits, outside any transaction (V78 claim columns); a failed call leaves the order pending without a link, placing again retries with a new key, the expiry job fails it (`CHECKOUT_NOT_CREATED`) when the hold lapses (`ed41f6f`). Ticket checkout already worked this way. Shop refunds still call the provider inside their transaction: they lock one payment row (not stock), and uncertain outcomes are already retried with the same key. | Done | `theHostedCheckoutIsCreatedAfterTheOrderCommitsNotWhileItHoldsLocks`, `aFailedCheckoutCreationKeepsTheOrderAndPlacingAgainOpensTheCheckout`, `anOrderWhoseCheckoutWasNeverCreatedFailsWhenItsHoldLapses` |
| 2026-12-04 | **PAY-P2-9 (fees)** Provider processing fees recorded by a job (Stripe: the charge's balance transaction) as `PROCESSING_FEE` payment transactions with currency and exchange rate; posted as `PROVIDER_FEE` (DR PLATFORM.PROVIDER_FEES, CR PLATFORM.CASH) when in the payment currency. Refund-fee policy made explicit: the platform bears processing fees, including on refunds (`42b0827`). Not verified against live Stripe. | Done | `theProvidersProcessingFeeIsBookedOnceAsAPlatformExpense`, `StripeProcessingFeeTest` |
| 2026-12-04 | **S7 (tickets)** ArifPay hosted checkout for Ethiopian ETB ticket orders: shared `payments.arifpay.ArifPayClient` (billing now uses it too), `ArifPayTicketPaymentGateway`, V79 (order keeps the payment page; ET route row), confirmation only from ArifPay's API (buyer re-opens the order, unsigned notify `POST /api/v1/webhooks/ticket-payments/arifpay`, expiry job); failed session closes the order; closed orders swept 3 h for late payments (refund queued); refunds manual: `GET /api/v1/admin/ticketing/ticket-refunds/manual`, `POST …/{id}/complete-manually` (audited) (`e0f7452`). Mobile: hosted payment screen for ticket orders (`b69cce0`). **Not verified against ArifPay.** | Done (unverified live) | `ArifPayTicketingIntegrationTest` (6, local ArifPay stub), mobile events+billing 225/225 |
| 2026-12-04 | **S8 (Figma restyle)** Feed rows and category badge, Discover, community switcher sheet, premium posting banner, Create Post chips + premium-required sheet + poll composer, events, shop, dating, ads and profile restyled from the Figma tokens in light and dark (`3b1621c`…`af3157c`), merged with the theme branch (`458364d`). Checked against dark Figma screenshots only; **not yet seen on a device**. Design elements without app data or screens were left out (community page, Post-to checklist, event prices, cart totals, ads wallet/charts, settings list). | Done (visual check pending) | Full mobile suite 969/969, tsc clean |
| 2026-12-04 | **S4 (backend)** Moderation queue API (`/api/v1/moderation/reports`, actions dismiss/remove/mute/ban, audited), comment reports, moderators can no longer edit others' posts, sponsored backing posts public only while their creative is approved. Retired marketplace write lockdown already covered by Q1. Web console moderation page added (admin console `/moderation`; build, tsc and lint pass, not tried against a running backend). **Open:** moderator-delete audit; dating moderation actions; (Next.js upgraded to 16.5.0 and `npm audit` clean.) | Done (backend) | feed 58/58, ads 23/23, module boundaries 25/25 |
| 2026-12-05 | **Community home and joining** (branch `fix/community-home`). **F-20** home community cannot be left; leaving the viewed community falls back to home (it used to send the app to onboarding; V81 repairs affected accounts); changing origin keeps every membership. **F-6 / CF-F-6** a country change that moves the home is allowed once per 30 days (`diasporum.community.country-change-cooldown`), audited support waiver `POST /api/v1/admin/community-access/users/{userId}/country-change-waiver` (V82). Pairs with no community start by reading others and can be told when theirs opens. `GET /api/v1/feed/all-communities` merges every joined community. Mobile: Home / Viewing wording, join step, move confirmation, all-communities view. Communities sharing neither the member's origin nor residence country stay open to join, read and (with Premium) post in, but have no dating and no member list (moderators excepted) and are suggested only through search (owner decision). The `COMMUNITY_MEMBERS` direct-message permission likewise counts a shared community only if it shares a country with both people. | Done | `CommunityModuleIntegrationTest`, `FeedModuleIntegrationTest.allCommunitiesFeedMergesMembershipsAndNamesEachSource`, mobile `community-home.test.tsx` |
| 2026-12-14 | **Shop money fixes** (branch `fix/shop-overhaul`). (1) A seller order is DELIVERED only when every item is in a live shipment and each was delivered per carrier tracking; FAILED / RETURNED_TO_SENDER / LOST parcels put their items back to unshipped, the order back to PROCESSING / PARTIALLY_DISPATCHED with the dispatch clock cleared (no release), and the seller can reship or cancel and refund; Shippo `FAILURE` now maps to FAILED. (2) A seller-reported DELIVERED on an untracked shipment marks the parcel only: the order stays DISPATCHED until the buyer confirms or the untracked window passes (PAY-P2-16). (3) Release, payout queueing and transfers wait while the seller is not ACTIVE or the shop is SUSPENDED (BLOCKED payout `SELLER_NOT_ACTIVE`) and transfers also wait while their payout account is not VERIFIED; nothing is cancelled, the normal jobs resume them. (4) Shipping tax was filed but not charged: the shipping line now uses the `ship:<shopId>` reference the tax adapter returns it under. (5) Shop notifications are sent after commit in their own transaction; a failing one is only logged. (6) A network error on a transfer reversal no longer rolls back a refund already made: the reversal stays PENDING with its amount (V84) and is resent with the same key by the transfers job, or settled by the `transfer.reversed` webhook (PAY-P2-14, uncertain outcomes only); refund call errors are kept PENDING and the refund webhook matches a refund with no provider id by payment intent and amount. (7) Stripe Checkout lives at least 31 minutes and stock stays reserved until the page closes plus 5 minutes. | Done | `ShopPaymentLifecycleIntegrationTest` (+10), `StripeTaxProviderTest`, `StripeTransferFailureCodeTest` (+1) |
| 2026-12-15 | **Shop order lifecycle fixes** (branch `fix/shop-overhaul`, V85). (1) Every paid seller order gets `ship_by_at` = paid time + the shop's `handling_time_max_days` (default 3 when it has no profile) + 1 day grace (`diasporum.shop.fulfilment.*`). Past it the buyer can cancel what was not dispatched (`POST /api/v1/shop/me/seller-orders/{id}/cancel`, `canCancelUnshipped`); 7 days past it a job does it. Nothing dispatched = whole seller order cancelled and fully refunded; otherwise the undispatched units (`order_items.cancelled_quantity`) are refunded at their line totals and the rest carries on. Committed stock is not put back (same as a seller cancel). A failed/returned/lost parcel gives the seller a fresh handling window. (2) Only a purchased label, or a seller-managed shipment recorded with its carrier, dispatches items: a LABEL_PENDING Shippo shipment (abandoned rate lookup) no longer makes the order DISPATCHED; voiding a label undoes the dispatch; `POST /api/v1/shop/seller/shops/{shopId}/orders/{id}/shipments/{shipmentId}/cancel` cancels an undispatched shipment. (3) LOST covered by a test (never auto-confirmed or paid; reshippable). (4) A partly delivered order whose other parcel failed is resolved by cancelling the undelivered units (buyer after the deadline, or the job); the delivered part then becomes DELIVERED and its earnings releasable. (5) Open return requests hold earnings like cases; the case window is 30 days from delivery (`case-window`), no longer closed by release. (6) Refunds only set `refund_status`; the fulfilment status is kept (V85 restores existing rows from their history), a partly refunded order can still ship, a full refund of an unshipped order cancels it. Seller order filters PARTIALLY_REFUNDED/REFUNDED read `refund_status`. (7) EXTERNAL_CARRIER methods need a rate (0 = free) and a method without a rate is not offered; payment success and failure lock the parent order before the payment, as a buyer cancel does. | Done | `ShopPaymentLifecycleIntegrationTest` (84, +13 new), `ShopMarketplaceIntegrationTest`, `FreshInstallSchemaEquivalenceTest`, `ModuleBoundaryTest` |
| 2026-12-15 | **Shop tax liability and balance payouts** (branch `fix/shop-overhaul`, V86-V88). (1) Tax liability is per market: `marketplace_country_settings.tax_liable_party` PLATFORM / SELLER, NULL = automatic (PLATFORM when the tax provider records transactions, i.e. Stripe Tax files them; otherwise SELLER). It is frozen on each seller order (`seller_orders.tax_liable_party`; orders before V86 are SELLER). Platform-liable tax is credited to the new `PLATFORM.TAX_PAYABLE` account, never to the seller: it is left out of `seller_net_amount_minor` and of the per-order transfer; refunds take their tax share back from `TAX_PAYABLE` pro rata (`marketplace_refunds.tax_share_minor`), a failed refund gives it back, and a chargeback never charges the seller the tax. Seller-liable tax stays in the seller net and is no longer filed in the platform's Stripe Tax account. Commission is computed on the pre-tax amount (lines after discount + shipping). DB checks: net + commission + platform tax = gross; refund shares add up including tax. Admin: `MarketSetting.taxLiableParty`, `MarketUpdate.taxLiableParty` (`PLATFORM` / `SELLER` / `AUTO`, else `INVALID_TAX_LIABLE_PARTY`). (2) `BalanceSweepService` (hourly, `diasporum.shop.jobs.balance-sweep-interval`) pays a seller's positive `SELLER.PAYABLE` minus earmarks (BLOCKED order payouts, failed unreserved transfers) once it reaches the market's `min_payout_amount_minor` (markets whose default currency is the balance currency; the largest wins), with the same gating as per-order transfers (seller ACTIVE, no suspended shop, verified connected payee). One sweep in flight per seller and currency (V87 `marketplace_payouts.payout_type` BALANCE_SWEEP + partial unique index), idempotent provider key `sweep-<id>`, uncertain results retried for 20 h / 5 attempts, a definite rejection releases the reservation and backs off 24 h; provider `transfer.reversed` is booked. Netting in `queuePayout` runs under a per-seller advisory lock; a transfer insert that loses `ON CONFLICT` leaves the money to the sweep and cancels the superseded BLOCKED payout instead of stranding it. Chargeback double charge fixed: when a hold was already netted from a later order, a lost dispute reverses only the part not covered by the negative balance (less pending reversals); a won dispute after netting returns the hold and the sweep pays it. Finance admin: `failedBalancePayouts`, reconciliation `balancePayouts` / item type `PAYOUT`. (3) Admin early release is refused while a chargeback, buyer case or return is open (`EARNINGS_HELD_CHARGEBACK_OPEN`, `EARNINGS_HELD_CASE_OPEN`, `EARNINGS_HELD_RETURN_OPEN`). (4) A commission fixed fee applies only to orders in its rule's currency; legacy currency-less fees are no longer applied; V88 check (NOT VALID, INACTIVE rules exempt) requires a currency on new or changed active fee rules; `createCommissionRule` no longer fails binding its timestamps. (5) Chargeback (dispute) fees from the provider's balance transactions are booked to `PLATFORM.DISPUTE_FEES` (V88, event `DISPUTE_FEE`), net of any fee given back, idempotent per amount; never charged to the seller; a fee in another currency is stored on the dispute (`provider_fee_minor`, `provider_fee_currency_code`, shown in finance `openDisputes`) but not booked. Follow-ups: Stripe Tax reversals for chargebacks of platform-liable orders; sweeps in the seller Earnings view; FX for foreign-currency dispute fees. | Done | `ShopPaymentLifecycleIntegrationTest` (103, +16 new), `ShopMarketplaceIntegrationTest`, `FreshInstallSchemaEquivalenceTest`, `ModuleBoundaryTest` |
| 2026-12-15 | **Shop country coverage** (branch `fix/shop-overhaul`, V89-V91). (1) **Payer country separate from the delivery market**: quote and place take an optional `payerCountry` (ISO2, else `INVALID_PAYER_COUNTRY`); default = the buyer's profile country, then the delivery country (the first with a payment option wins; when neither has one the delivery country's reasons are shown). It only picks the COLLECT_PAYMENT route: the delivery address must still be in the market and prices stay in the market currency. Stored on `checkout_sessions.payer_country_id` (V89); place uses the quoted payer (a different explicit one = `CHECKOUT_PAYER_COUNTRY_CHANGED`). No route = `PAYMENT_UNAVAILABLE:NO_COLLECTION_ROUTE_FOR_PAYER_COUNTRY`. (2) **Per-shop payout readiness**: a seller is payable when it has a VERIFIED, unrevoked payee account on a live payout route with an active provider account and payout capability (no funding/corridor check; checkout still checks the full funds flow). Not payable = `ProductCard`/`ShopDetail`/product detail `purchasable=false`, `unavailableReason=SELLER_NOT_PAYABLE`; the shop stays visible and its items can be carted, the cart line has issue `SELLER_NOT_PAYABLE` (still priced, cart `hasIssues`), and checkout blocks with `SELLER_NOT_PAYABLE:<shop name>` (payment methods hidden; re-checked at place time). One batched query per page/cart/quote (`PaymentsApi.payableSellers`), no provider call. (3) **MANUAL payout rail** (V90, provider `MANUAL_PAYOUT`, inactive until an admin routes it): sellers register bank or mobile-money details (`POST /shops/{shopId}/payout-accounts` with `providerKey=MANUAL_PAYOUT`, `bankName`, `accountHolderName`, `accountNumber` or `mobileMoneyNumber`); numbers are AES-256-GCM encrypted with the existing payout-data key (`PAYOUT_DATA_ENCRYPTION_KEY`, shared cipher moved to `platform.crypto.FieldCipher`), only the last 4 are shown, details are immutable (new details = new account) and never logged. "Verified" = a PLATFORM_ADMIN checked them out of band (bank letter, test deposit) and set the account VERIFIED with the existing payee status endpoint; only then do readiness and payouts count it. Per-order release and the balance sweep create a reserved payout in `AWAITING_MANUAL_PAYMENT` (reserve = PAYOUT_RESERVATION); finance lists them (`GET /api/v1/admin/shop/finance/manual-payouts`), reads the full details (audited `PAYMENTS_MANUAL_PAYOUT_DETAILS_VIEWED`), pays them at the bank and marks PAID with the bank reference (PAYOUT_COMPLETED, audited, replay-safe) or FAILED (PAYOUT_RESERVATION_RELEASE, money back to PAYABLE for the next sweep; optional `rejectAccount` stops further payouts to those details). (4) **Several shop payment providers**: `SellerService` no longer injects one `PaymentProvider`; onboarding uses the first CONNECTED_ACCOUNT payout method routed for the seller's country whose adapter is installed, status refresh and webhooks sync through the adapter that holds the account. No live provider added. ArifPay for the shop would need: a shop `PaymentProvider` adapter over the existing `payments.arifpay.ArifPayClient` (hosted checkout and session lookup, as the ticketing gateway does); a confirm-by-API path, because ArifPay's notify callback is unsigned and the shop webhook pipeline expects signed events; a manual-refund state, because ArifPay has no refund or cancel API (the shop has none yet; ticketing uses `MANUAL_REFUND_REQUIRED`); a sweep for late payments on expired sessions; and COLLECT_PAYMENT capability rows plus an ET-contracted provider account settling ETB. It has no connected accounts or transfers, so its sellers would be paid by the MANUAL rail from a PLATFORM_TREASURY_TRANSFER funding route. (5) **Stripe amounts**: `payments.stripe.StripeAmounts` converts every amount sent to or read from Stripe (checkout lines, transfers, refunds, reversals, webhook amounts, payout/dispute amounts and fees): zero-decimal currencies, three-decimal ones (BHD/JOD/KWD/OMR/TND, Stripe amount must end in 0), ISK (x100), MGA (ISO 2, Stripe 0). Prices, shipping rates and fixed discounts are refused at save time unless chargeable (400 `AMOUNT_PRECISION_NOT_SUPPORTED`; KWD in whole 10 fils); percentage discounts round down to a chargeable amount; a quote whose shop total cannot be charged blocks with `AMOUNT_PRECISION_NOT_SUPPORTED:<shop>`; refund requests must be chargeable; per-order transfers, sweeps and reversals send only whole provider steps (the remainder stays in PAYABLE, or a receivable). (6) **Settlement-currency guard** (V91): `payment_provider_accounts.settlement_currencies` (NULL = undeclared, unchecked); `POST /api/v1/admin/payments/provider-accounts/{id}/settlement-currencies` (refused while an active collection route uses a currency left out: `SETTLEMENT_CURRENCY_IN_USE:<cur>`); the DB refuses to activate a collection route in an undeclared currency (`ROUTE_SETTLEMENT_CURRENCY_NOT_SUPPORTED`) and an active corridor whose settlement currency differs from its transaction currency (`ck_corridor_no_fx`, API `CORRIDOR_REQUIRES_FX`, or `CURRENCY_NOT_SETTLEABLE:<cur>`); a market cannot newly offer a currency no active account settles (`MARKET_CURRENCY_NOT_SETTLEABLE:<cur>`). No FX anywhere. Follow-ups: awaiting manual payouts in the seller Earnings view; admin web screens for manual payouts and settlement currencies; the events ticketing Stripe gateway still sends raw minor units (events only sell in two-decimal currencies today); HUF/TWD Stripe payouts must be whole units (documented, not enforced). | Done | `ShopCountryCoverageIntegrationTest` (15, new), `ShopPaymentLifecycleIntegrationTest` (103), `ShopMarketplaceIntegrationTest` (14), `StripeAmountsTest`, `StripeAmountConversionTest`, `AmountPrecisionTest`, `PayoutDataCipherTest`, `FreshInstallSchemaEquivalenceTest`, `ModuleBoundaryTest` |
| 2026-12-15 | **Shop finance web admin** (branch `fix/shop-admin-web`, web only). New console sections: Manual payouts (queue, mark paid / failed, bank and mobile-money details fetched only on an explicit "Reveal details" click, held in component state, auto-hidden after 60 s), Payee accounts (verify / reject manual accounts), Shop finance (failures incl. `failedManualPayouts`, `failedBalancePayouts`, dispute provider fees; early release with `EARNINGS_HELD_*` messages), Reconciliation (runs, `PAYOUT` items, resolve), Shop markets (status, currencies, `taxLiableParty` PLATFORM / SELLER / AUTO) and Provider accounts (settlement currencies). Web now has a unit-test runner (`npm test`, Node's built-in, no new dependency). Open: `GET /admin/payments/provider-accounts` returns `SELECT a.*`, whose `settlement_currencies` is a `char(3)[]` — verify it serialises as a JSON array (the page also accepts a Postgres literal). | Done | `lib/shop-finance/*.test.ts` (17) |
| 2026-12-15 | **Shop home pickers** (branch `feat/shop-home-pickers`, mobile). Country and community cards at the top of the shop home: country = saved choice → residence country → first active market; community = saved choice (if still a member) → home community → active community → "All communities"; the choice is kept on the device (`dsp_shop_community`). Category chips and the "My community" toggle removed (filters stay in the right drawer; active ones show as removable chips). Skeleton first load, photo-less product placeholder, "the" before country names in sentences (`countryInSentence`). **MGA fix**: mobile took currency exponents from `Intl` (CLDR: MGA 0) while the backend uses ISO 4217 (MGA 2) — a typed 5000 ariary was read as 50.00; now an explicit ISO table (`shared/utils/currency-exponent.ts`) shared by shop and ads. `keyboardShouldPersistTaps="handled"` on create-event and event-sales (the other 7 listed screens render their sheets outside the ScrollView). | Done | `shop-home-pickers.test.tsx`, `currency-exponent`, `country-grammar` |
| 2026-12-15 | **Chargeback tax and seller earnings** (branch `fix/shop-earnings-tax`, V92). Lost chargebacks on PLATFORM-liable seller orders reverse Stripe Tax for the disputed amount (`chargeback-<allocationId>` reference, retried on uncertain outcomes); the tax share is stored on the allocation and released from `PLATFORM.TAX_PAYABLE` at loss (`DISPUTE_LOST`, DR TAX_PAYABLE / CR DISPUTE_LOSSES). Definite Stripe Tax 4xx now fail fast (`ReversalRejected`); uncertain ones stay pending past the key window. Seller earnings gain `payoutHistory` (order / balance / manual payouts with status and breakdown) and `platformTaxMinor`; mobile shows the history and "Tax collected and paid by Diasporum". Fixed swapped `refunds` / `sellerNet` in `EarningsTotals`. | Done | `ShopPaymentLifecycleIntegrationTest` (+5), `StripeTaxProviderTest`, `shop-earnings-screens.test.tsx` |
| 2026-12-15 | **Account erasure for shop and payments** (branch `fix/shop-erasure`, V93). Deleting an account is refused (409) while the user, as an individual seller, has open seller orders, a positive seller balance, a payout in flight or an open return / dispute / refund (`ACCOUNT_DELETION_*`; the app explains each). On erasure: carts, wishlists, reviews erased; private addresses, seller / shop names, policies, tax IDs anonymised; shop closed, products archived; manual payout details deleted once settled (V93 allows DELETE only inside erasure); order addresses anonymised once the order is finished and 120 days old (`diasporum.shop.erasure.order-retention`). Orders, payments, refunds, payouts, chargebacks, tax records and the ledger are kept. Identity now also scrubs the profile's current address. | Done | `ShopAccountErasureIntegrationTest` (8), `AccountSafetyIntegrationTest` |
| 2026-12-15 | **S7 (shop) ArifPay checkout** (branch `feat/shop-arifpay`, V94). ETB shop orders collected into the platform ArifPay account through the payment routes (no country hard-coded); confirmation only from ArifPay's API (notify `POST /api/v1/shop/webhooks/arifpay`, buyer return, reconcile job); exact amount and currency or flagged `AMOUNT_MISMATCH`; sellers paid on the MANUAL_PAYOUT rail; no Stripe or Stripe Tax calls (AUTO tax liability resolves to SELLER); refunds booked as owed (`PLATFORM.REFUNDS_PAYABLE`) in an admin queue (`/api/v1/admin/shop/finance/manual-refunds`, mark sent). Mobile pays in an in-app payment page and polls the order. Setup: `diasporum-backend/docs/shop-payments/arifpay.md`. | Done (needs a sandbox run) | `ShopArifPayIntegrationTest` (12), `shop-arifpay-payment.test.tsx` |
| 2026-12-15 | **Payment routes and corridors console** (branch `feat/admin-payment-routes`, web only). New sections for collection and payout routes (filters, create inactive, activate / deactivate with an impact sentence and a reason) and corridors (create without FX, compliance approval, activate). Backend has no edit endpoints for routes or corridors, so changing priority or limits means a new route. | Done | `lib/payment-routes/*.test.ts` (22) |
| 2026-12-15 | **Events backend core review** (branch `review/events-backend-core`, V95-V96). (1) Public read-only API `GET /api/v1/public/events[/{id}[/cover]]` (IP rate-limited, cacheable, no identities; only PUBLISHED, non-cancelled COUNTRY-scope events the organiser opted in with `events.public_listing`; there is no PUBLIC visibility scope, a real one is a product decision). (2) Participant list no longer leaks bio, or city unless `show_city`; NOT_GOING is visible to the organising team only. (3) Business events no longer expose the staff member's profile or ids to ordinary viewers. (4) Suspended business accounts can no longer manage events (P2-13, events side). (5) Stale drafts can be rescheduled and published; saved events keep ORIGIN and SELECTED_COMMUNITIES events. (6) `EventReminderWorker` claims each event in its own transaction (`events.reminder_sent_for`), one recipient query per batch of 100, reminds again after a reschedule. | Done | `PublicEventsIntegrationTest`, `EventsReviewFixesIntegrationTest`, `PublicEventsRateLimitRuleTest` |
| 2026-12-15 | **Events ticketing review** (branch `review/events-backend-ticketing`, V97). (1) PAY-P2-2: refund creation and check-in lock the ticket rows, so a scan and a refund request cannot both win. (2) PAY-P2-8: changing the refund policy needs finance access and is locked while an order is in checkout or paid. (3) P2-13: `TicketingAccess` treats SUSPENDED business members as having no role. (4) P3-9: the check-in code lookup is scoped by event; a foreign code answers INVALID. (5) Offline scan batches are idempotent when resent, and one unreadable scan no longer fails the batch. (6) Chargebacks debit only what the order still holds for the organiser; payout completion reserves owed refunds. (7) Free tickets: hand-back any time before the event, per-account cap; nothing sells once an event has ended (`EVENT_ENDED`). (8) Stripe amounts for zero-decimal currencies (ISK, UGX) converted both ways (not verified against live Stripe). (9) Additive read models: quote with `promoCode`, discount and refund terms; `OrderView.nextAction`; `GET /events/{id}/ticketing/sales-breakdown`. (10) V97 `ticket_payment_events.claimed_at` for stale webhook claims. | Done | `TicketingIntegrationTest` (39), `ArifPayTicketingIntegrationTest`, `TicketMoneyTest` |
| 2026-12-15 | **Events mobile review** (branches `review/events-mobile-discover`, `-detail`, `-organiser`). Discover: paged-list hook that drops stale responses, quiet refresh on refocus, community picker, quick date and category chips, specific empty/error states, card states (ended, cancelled, zone note), Saved and My events regrouped. Detail and tickets: one sticky action bar for every event state, report and cancel sheets that work on Android, resumable payment, double-tap guard on pay, wallet QR only for valid tickets with an offline cache, refund explanations. Organiser: inline form validation, unsaved-changes guard, cover upload retry, currency-aware prices, fee preview, refund policy lock, payout blockers explained, masked bank inputs, encrypted offline scan queue (SecureStore), sync report and forgiving scanner, sales breakdown. Organisers can opt a COUNTRY event into the public website (`publicListing` switch). | Done (not seen on a device: the emulator could not run on this machine) | jest events, feed, communities, shop: 985 tests |
| 2026-12-15 | **Events public web pages** (branch `review/events-web`). The fabricated events, dead CTAs and Eventbrite colours are gone (UI-P1-9). `/events` and `/events/[id]` read the public API with URL-param filters, per-event metadata and JSON-LD, a real sitemap, an app deep link, and honest empty and unavailable states (noindex when empty). Depends on the public API above and on organisers opting events in. | Done | web `npm test` 79, tsc, `next build` |
| 2026-12-15 | **Dating redesign** (branch `feat/dating-redesign`, V99). (1) Platform avatars (24) and a nickname stand in for photo and real name; a photo is no longer needed to activate. (2) Two reveal levels: public (`photos_public`) and per match (ask, accept, both see; locked for `DIASPORUM_MATCHMAKING_REVEAL_LOCK`, default 24 h). (3) Swipe deck and grid replaced by one list of people with photo and video tiles, like / take back, not interested with undo, report and block in place. (4) Country and community pickers (`GET /matchmaking/discovery-options`, `countryId` / `communityId` on discover). (5) Short profile videos. (6) A separate chat thread per match that never carries the account's identity. Decisions: `docs/HISTORY_AND_DECISIONS.md` §7. |
| 2026-12-31 | **Realtime: Ably → self-hosted Centrifugo** (branch `feat/realtime-centrifugo`, V114–V115). Ably's pricing changed, so live events now go through our own Centrifugo v6 server (`centrifugo/config.json`, compose profile `realtime`, image `centrifugo/centrifugo:v6.11.0`). Still transport only through the outbox; REST stays the source of truth. `POST /api/v1/realtime/token` returns `{token, url, expiresAt}`: a connection JWT whose `channels` claim subscribes the user to `user:{id}` on the server side, so clients never subscribe or publish. The `user` namespace has no presence or join/leave, and keeps 50 messages / 120 s of history with forced recovery for short drops. Outbox destination `REALTIME`, with `ABLY` kept as a legacy label. Mobile: `centrifuge` JS SDK 5.9 (JSON) replaces `ably`; same `messagingRealtime` API and behaviour (eventId dedupe, 10-minute back-off on 503 `REALTIME_UNAVAILABLE`, also on 401/403 now; reconnect → REST reload), plus a retry of the first token while the backend can't be reached. The apps' websocket sends an `Origin`, so each deployment must list the realtime host's own origin in `CENTRIFUGO_CLIENT_ALLOWED_ORIGINS` (`centrifugo/README.md`). | Done | Mobile: `messaging-realtime.test.tsx` rewritten (24 tests), full Jest 178 suites / 1988 tests green |
| 2026-12-31 | **Shop review fixes** (branch `fix/shop-review`, no migration). (1) A transfer that may already have been sent is never re-amounted or cancelled by a refund or lost chargeback: the seller share becomes a receivable; Stripe `idempotency_error` is uncertain, and the admin re-queue refuses uncertain or still-reserved transfers (`TRANSFER_NOT_REQUEUEABLE`). (2) Refunds and lost chargebacks reduce or cancel an `AWAITING_MANUAL_PAYMENT` payout; `markPaid` refuses an unpayable seller, unverified account, open chargeback or amount no longer due. (3) Chargeback webhooks run in one transaction and each step is idempotent, so a retry completes a half-done dispute; `LedgerService.post` uses `ON CONFLICT DO NOTHING`. (4) Pausing a listing in re-review clears its approval, so publishing sends it back to review. (5) Returns only from DELIVERED/PARTIALLY_RETURNED; a rejected return restores the prior status with a history row; no new case after a moderator decision, one more after a withdrawal (`CASE_ALREADY_DECIDED`, `CASE_LIMIT_REACHED`). The case window after release is unchanged (decided 2026-12-15); the design doc line was corrected. (6) Placement locks stock rows and usage-limited codes first, then reads in new statements; code limits count unpaid orders; codes are normalised to upper case. (7) Mobile: payment pages, transfer instructions and ticket holds come from the server or an in-memory hand-off, never from route params; WebViews are https only; checkout Pay acts only on a current quote. |

**Still open:** per-account provider credentials via `secret_reference` (PAY-P1-10; only needed once a second contracting entity per provider exists); organiser payouts on `payee_payout_accounts` (P1-11 second half; data migration of encrypted organiser bank details); ArifPay adapter for ad deposits (S7: tickets and shop done; shop needs a sandbox run, an admin web page for the manual refund queue and a way to cancel a manual refund); edit endpoints for payment routes and corridors, and console screens for provider-account approval; erasure of events organiser payout accounts, shop-context conversations and the user's media objects; deactivating an erased seller's Stripe connected account; merging the two capability tables (needs verified provider facts for billing's rows); a refund-fee policy other than "platform bears it" is an owner decision.

**Deployment notes for S5/S6**
- Set `DIASPORUM_SHOP_STRIPE_CONNECT_WEBHOOK_SECRET` to the Connect endpoint's signing secret (payout.* and account.updated events).
- Paid tickets now require an active `ticket_fee_configurations` row for the event's country (or a global row); without it checkout answers `TICKET_FEES_NOT_CONFIGURED`.
- Review `untracked_auto_confirm_days` per market (default 45 days).
- Paid ticket markets need a fee rule: `POST /api/v1/admin/ticketing/fee-rules` (global rule: omit `countryId`).
- Bank-transfer account details are now set in the payments console: `PUT /api/v1/admin/payments/providers/BANK_TRANSFER` with `{"config":{"accounts":{"ET":{...}}}}`. The billing provider endpoint is gone.
- Migration V78 (shop checkout claim columns). Shop orders whose payment page could not be created now fail with `CHECKOUT_NOT_CREATED` when their stock hold lapses.

**Deployment notes for ArifPay**
- Set `DIASPORUM_ARIFPAY_API_KEY`, `DIASPORUM_ARIFPAY_RETURN_URL` (public URL of `GET /api/v1/billing/checkout/return`) and `DIASPORUM_ARIFPAY_NOTIFY_URL` (public URL of `POST /api/v1/billing/webhooks/arifpay`); both must be HTTPS. Sandbox: `DIASPORUM_ARIFPAY_BASE_URL=https://gateway.arifpay.org` (confirm the sandbox session path with ArifPay).
- Activate the provider in the payments console (`PUT /api/v1/admin/payments/providers/ARIFPAY` with `{"active":true}`) and, on databases where countries were seeded after migrations, add the ET capability (`PUT /api/v1/admin/billing/countries/{ET}/providers/ARIFPAY`, one-time, ETB, not manual) and ETB plan prices.
- Run one sandbox purchase end to end and check the session status values ArifPay returns before going live.
- Store policy: Apple and Google restrict selling digital subscriptions outside in-app purchase. `EXPO_PUBLIC_EXTERNAL_SUBSCRIPTION_CHECKOUT_PLATFORMS` hides ArifPay per platform if a review requires it.
- New mobile native dependency (`react-native-webview`): a new dev/production build is required.
- ArifPay tickets: set `DIASPORUM_EVENTS_TICKETING_ARIFPAY_RETURN_URL` (public URL of `GET /api/v1/webhooks/ticket-payments/arifpay/return`) and `DIASPORUM_EVENTS_TICKETING_ARIFPAY_NOTIFY_URL` (public URL of `POST /api/v1/webhooks/ticket-payments/arifpay`), both HTTPS; the merchant key and base URL are the ones already set for subscriptions (`DIASPORUM_ARIFPAY_API_KEY`, `DIASPORUM_ARIFPAY_BASE_URL`). Ethiopian events must be priced in ETB and need an ETB fee rule. Where countries were seeded after migrations, add the route: `INSERT INTO ticket_payment_routes(country_id,provider_key,priority) SELECT id,'ARIFPAY',10 FROM countries WHERE iso2='ET'`. Refunds of ArifPay orders are paid out by hand and recorded in the admin API.

**Deployment notes for the 2026-12-15 shop batch (V92-V94)**
- Shop ArifPay: set `DIASPORUM_SHOP_ARIFPAY_NOTIFY_URL` (public HTTPS URL of `POST /api/v1/shop/webhooks/arifpay`) plus the existing `DIASPORUM_ARIFPAY_API_KEY` / `DIASPORUM_ARIFPAY_BASE_URL` and shop return / cancel URLs; then follow `diasporum-backend/docs/shop-payments/arifpay.md` (provider, ET capability, provider account, collection route, MANUAL_PAYOUT routes, ETB market with a non-Stripe tax setup). Nothing is activated by the migration.
- Review the 120-day order-address retention (`diasporum.shop.erasure.order-retention`) against the card dispute window you rely on.

**Deployment notes for the 2026-12-15 events batch (V95-V97)**
- Public web pages: set the web app's `API_BASE_URL` and `NEXT_PUBLIC_API_BASE_URL` (the public API origin; cover images are resolved against it). Until organisers switch on "Show on the Diasporum website" for a COUNTRY-scope event, `/events` shows "coming soon" and is noindex.
- A refund policy can no longer be changed by an EDITOR, or after the first sale; members of a suspended business account lose events and ticketing access.
- Scanners must send `eventId` with every scan (the mobile app does); without it a non-manager gets INVALID instead of 403.
- Tickets can only be sold in the currencies in `DIASPORUM_TICKET_ALLOWED_CURRENCIES` (blank = GBP, USD, CAD, EUR, AUD; a value replaces the default). Run `diasporum-backend/docs/events/ticketing-live-verification.md` before the first real sale and before adding a currency (ISK, UGX, ETB through ArifPay). Nothing on that checklist has been run yet.
- Shop UGX amounts (fixed on `fix/shop-stripe-ugx-amount`): `StripeAmounts` treated UGX as zero-decimal, but Stripe wants two decimals (5 UGX = `500`), so a UGX order would have been charged 1/100 of its price. Checkout, refunds, transfers, reversals and amounts read back now convert like ISK. Not run against live Stripe. `StripeTaxProvider` (calculations and reversals) and the ticket gateway now use the same converter.
- V98 adds `ticket_refunds.provider_failed_at` / `provider_failure_code`. A ticket refund that Stripe reports as paid and later as failed is reopened for an admin to pay by hand (app: Ticketing admin → Refunds, which also lists ArifPay refunds). Subscribe the Stripe webhook endpoint to `refund.failed` and `refund.updated`.
- An event can no longer be cancelled once it is over (`EVENT_ENDED`; a day after the start when it has no end time); single orders can still be refunded.

**Events: still open.** Processing fees are not booked in a ticket ledger (P2-10); pricing snapshot still lives in the first order status-history row (P3-7); refunds made in the Stripe dashboard are not booked (P3-10); ticket transfer has no feature behind the TRANSFERRED status; organiser payout accounts still not on `payee_payout_accounts`.

**Deployment notes for the dating redesign (V99)**
- Existing members get an avatar suited to their gender. Photos that were blurred stay private, photos that were not blurred stay public, and a name that was hidden stays hidden. Existing matches start without a photo swap, so matches who could see each other's photos have to ask once.
- Deploy backend and app together: older app builds send and read the removed fields `blurPhotosUntilMatch` and `hideNameUntilMatch`.
- Optional settings, all with defaults: `DIASPORUM_MATCHMAKING_REVEAL_LOCK`, `DIASPORUM_MATCHMAKING_REVEAL_REQUEST_COOLDOWN`, `DIASPORUM_MATCHMAKING_MAX_PROFILE_VIDEOS`, `DIASPORUM_MATCHMAKING_MAX_VIDEO_DURATION`.
- Media object keys no longer contain the owner's user id. Files uploaded earlier keep their keys, so the URL of an old dating photo still contains it.
- The blurred-image code in `media` is no longer used by Dating and can be removed separately.

**Deployment notes for the P0 changes**
- Set `SPRING_PROFILES_ACTIVE` explicitly in every environment; without it the app no longer starts with local settings (it fails on missing datasource/JWT/mail configuration instead).
- Set `DIASPORUM_MATCHMAKING_HANDLE_SECRET` (e.g. `openssl rand -base64 32`). Rotating it only invalidates handles cached by clients.
- Mobile builds older than this change report ad events without a serve token; those events are no longer counted.
- Users who posted to non-default communities on the free plan will now see `PREMIUM_REQUIRED`.
- Behind a load balancer set `DIASPORUM_FORWARD_HEADERS_STRATEGY=framework`, otherwise every client shares the proxy's rate-limit budget.

---

# Appendices — full audit reports

The appendices are the audit reports as produced on 2026-12-04, unedited. `BE/` in them means
`diasporum-backend/src/main/java/com/diasporum/backend/`.


## Appendix A — Security audit (SEC-)

### Diasporum security audit (read-only)

Scope: first-party JWT auth (security + identity), SecurityConfig and public endpoints, CORS, rate limiting, admin access control (backend + `diasporum-web` console), object-level authorization across controllers, media, SQL injection, sensitive data, webhooks (ticket Stripe, shop Stripe, Shippo), secrets/config, mobile token storage.

Method: code read on branch `feat/social-layer` (HEAD `f577e34`). Every finding below was checked against the source. Object-level authorization in the commerce and social modules, and admin role-check coverage (~100 admin handlers), were swept by three parallel read-only passes; their P1 findings were then re-verified by hand (see notes on each).

**Counts: P0: 0 · P1: 5 · P2: 17 · P3: 22**

Paths are relative to the repo root. `BE` = `diasporum-backend/src/main/java/com/diasporum/backend`.

---

#### P1

##### P1-1: Account pre-hijacking: unverified sign-up plus automatic linking on Google/Apple sign-in
- **Where:**
  - `BE/identity/internal/application/AuthService.java:53-59`: `register` inserts `account_status='ACTIVE'` with no email verification.
  - `BE/identity/internal/application/ExternalIdentityService.java:89-107`: Google/Apple sign-in looks up `users.email_normalized` and links the provider identity to any existing account with that email.
- **Problem:** Registration proves nothing about owning the email address. When someone later signs in with Google or Apple using that email, the backend links the provider identity to the attacker-created account. It leaves that account's password in place and does not revoke its existing sessions.
- **Exploit:**
  1. The attacker registers `victim@gmail.com` with a password the attacker chooses. The account is ACTIVE immediately.
  2. Later, the victim taps "Continue with Google". Google reports `email_verified=true`, so the backend links the victim's Google identity to the attacker's account and logs the victim in. The victim builds a profile, chats, adds payout accounts and so on.
  3. The attacker still holds the password (and any open session), so they can log in at any time and read or act on everything.
- **Fix:**
  - Re-enable email verification. New password accounts start as `PENDING_VERIFICATION` and cannot log in, or are heavily restricted, until verified.
  - On the external-login linking path:
    - If the existing account's `email_verified_at IS NULL`, do not link silently. Either refuse with `ACCOUNT_EXISTS_LINK_REQUIRED`, or take over: delete the `user_credentials` row and call `sessionService.revokeAllForUser`, so the provider-verified owner becomes the only one with access.
    - If the email is verified, require the user to sign in with the existing method first (explicit linking via `/auth/link/*`).
- **Tests:**
  - Register (unverified), then Google login with the same email. Expect either a refusal, or the old password failing with INVALID_CREDENTIALS and the old sessions revoked.
  - Login is refused for an account that is still `PENDING_VERIFICATION`.

##### P1-2: No rate limiting or brute-force protection on any public auth endpoint
- **Where:** `BE/security/internal/config/SecurityConfig.java:54-59`. The endpoints are register, login, google, apple, refresh, verify-email, resend-verification, forgot-password and reset-password. There is no filter, interceptor or counter anywhere: grep finds no rate-limit library in `pom.xml` and no throttling in `identity`.
- **Code involved:**
  - `AuthService.login` (`AuthService.java:65-82`) has no failed-attempt counter or lockout.
  - `requestPasswordReset` (`:148-160`) and `resendVerification` (`:133-144`) send an email on every call.
  - `register` has no CAPTCHA or limit.
  - The client IP is `req.getRemoteAddr()` (`AuthController.java:91`). Behind a load balancer that is the LB's address, so even an IP-based limit added later would bucket every user together.
- **Exploit:**
  - Online password guessing or credential stuffing against any account, including PLATFORM_ADMIN accounts, which use the same `/auth/login` (see P2-2).
  - Email bombing a victim through forgot-password or resend-verification, which also burns SMTP reputation and cost.
  - Mass fake registrations.
  - CPU exhaustion: each login of an existing user runs Argon2, and `LoginRequest.password` has no maximum size (`AuthController.java:45`).
- **Fix:**
  - Add per-IP and per-account (normalized email) token buckets on the public auth endpoints, returning 429 `RATE_LIMITED`. The web console already handles 429 (`diasporum-web/app/admin-console/actions.ts:55`).
  - Add progressive delay or lockout after N failed logins per account.
  - Allow one reset or verification email per address per few minutes.
  - Configure `server.forward-headers-strategy` (or `RemoteIpValve`) with trusted proxies so `getRemoteAddr` is the real client.
  - Consider CAPTCHA on register and forgot-password.
- **Tests:**
  - The (N+1)th failed login within the window returns 429.
  - The second forgot-password for the same email within the window sends no email.
  - Limits key on the real client IP behind `X-Forwarded-For` from a trusted proxy.

##### P1-3: Fail-open default profile: a deployment without `SPRING_PROFILES_ACTIVE` runs with local or dev behaviour
- **Where:**
  - `diasporum-backend/src/main/resources/application.yaml:20-23` sets `spring.profiles.default: local`.
  - `application-local.yml:38-72` holds the local overrides.
  - No `application-prod.yml` exists, and the datasource URL is defined only in `application-local.yml:7-10`. So `local` is the only profile that boots out of the box, which makes it likely to end up in a real deployment.
- **What the local profile turns on:**
  - `allow-ephemeral-keys: true`. Every restart or replica gets its own signing key, so tokens from one replica are rejected by another, and the "fail fast without keys" safety net in `JwtService.java:66-72` is bypassed.
  - `mail.provider: local`. Password-reset and verification tokens are written to the application log at INFO and never emailed (`BE/identity/internal/application/EmailService.java:26-31`). Anyone with log access can take over any account through forgot-password.
  - `ads.funding-mode: AUTO_FUND` and `moderation-mode: AUTO_APPROVE`: free, unreviewed paid ads.
  - Shop `AUTO_APPROVE`, reviews auto-publish, and `demo-seed-enabled: true` (a demo seller and products seeded on boot).
  - Spare-bag `AUTO_APPROVE`.
  - `tax-environment: TEST`.
- **Why it matters:** forgetting one environment variable silently turns off payment, moderation and auth safeguards. The startup checks in `JwtService` and in `EmailService` (no bean, so startup fails) were designed to fail closed, but the default profile switches them off.
- **Fix:**
  - Remove `spring.profiles.default: local` and require an explicit profile.
  - Or invert it: make the base `application.yaml` the hardened production config, and add a startup guard that refuses to boot `local` when it detects a non-local environment (for example a non-localhost DB URL or `APP_ENV=production`).
  - Add an `application-prod.yml` that pins MANUAL modes, `allow-ephemeral-keys=false` and `mail.provider=smtp`.
- **Tests:** booting with no profile fails, or yields the MANUAL/SMTP/no-ephemeral configuration; booting `local` with a production marker fails.

##### P1-4: Matchmaking "hide name and blur photos until match" can be undone through the platform user id
- **Where:**
  - `BE/matchmaking/internal/domain/MatchmakingModels.java:105`: `PublicProfileView` carries `userId`.
  - `BE/matchmaking/internal/application/MatchmakingProfileVisibilityService.java:113` returns `row.userId()` even when the name is hidden and the photos are blurred.
  - The real profile and avatar are then reachable by that id:
    - `BE/social/internal/api/rest/SocialController.java:117-121` and `:138-143`
    - `BE/social/internal/application/SocialService.java:305-318` and `:373-383`
    - `BE/feed/internal/api/rest/FeedController.java:301-317`
- **Problem:** the matchmaking privacy controls apply only inside matchmaking responses. The id they hand out is the global profile id, and the social and feed endpoints return the real display name, username, bio, city, the unblurred avatar (presigned URL) and the user's posts for any id.
- **Exploit:** an eligible dater calls `GET /api/v1/matchmaking/discover` or `/likes/received`, reads `userId`, then calls `GET /api/v1/social/profiles/{userId}`, `/social/profiles/{userId}/avatar/download-url` and `/feed/authors/{userId}/posts`. This de-anonymizes every candidate, and everyone who liked them, without a match. It is a serious privacy problem for a dating feature in diaspora communities.
- **Fix:**
  - Before an ACTIVE_MATCH (or SELF), return an opaque per-viewer candidate handle: a random token mapped server-side, or an HMAC of (viewer, candidate).
  - Accept that handle in swipe, report and candidate-profile calls.
  - Expose the real `userId` only after a match.
- **Tests:**
  - With `hideNameUntilMatch` on, discover and received-likes responses contain no profile id.
  - Swipe and report work with the handle.
  - The id appears after a match.

##### P1-5: Listing owners can open pre-accepted chats with any user, bypassing DM privacy
- **Where:**
  - `BE/messaging/internal/application/MessagingService.java:273-286`: for PROPERTY_LISTING, VEHICLE_LISTING, BUSINESS_PROFILE, EVENT and JOB_LISTING contexts the recipient comes from the client body.
  - `:772-781`: context conversations are forced `accepted = true`. `context-respects-dm-permission` defaults to false (`application.yaml:114`).
  - DB trigger `db/migration/V1__baseline_v10_12.sql:5580-5586` only requires the resource owner to be one of the two participants.
- **Exploit:** user A publishes any event, job or listing, then calls `POST /api/v1/conversations {contextType:"EVENT", contextId:<A's event>, recipientUserId:<victim>}`. The owner (A) is a participant, so the trigger passes. The chat lands in the victim's inbox already accepted, even if the victim set `dm_permission=NONE` or disabled message requests. Only an explicit block stops it. This is a harassment and spam vector.
- **Fix:**
  - For owner-checked contexts, derive the recipient as the resource owner, as COMMUNITY_HELP_POST and the shop contexts already do.
  - When the actor is the owner (or a business member of the owner), reject the request unless the other party opened the thread first.
  - Mirror this rule in the trigger.
- **Tests:**
  - An owner who targets a third party through their own listing gets 400/403.
  - An enquirer who contacts the owner still gets an ACCEPTED chat.
  - A victim with `dm_permission=NONE` cannot be reached this way.

---

#### P2

##### P2-1: Suspended or deleted accounts keep API access, including admin access
- **Where:**
  - `BE/security/internal/authentication/JwtAuthenticationFilter.java:44-57` checks only that the session is active. It loads the user without filtering on `account_status` or `deleted_at` (`BE/identity/internal/application/SessionService.java:95-110`).
  - `AuthService.refresh` (`AuthService.java:97-108`) ignores account status as well. Only `login` (`:73`) checks it.
  - No code path suspends a user and also revokes their sessions.
- **Impact:** a user suspended in the database (fraudster, abusive user, or an admin being offboarded) keeps full access for up to the 90-day session lifetime.
- **Fix:**
  - Filter on `account_status IN ('ACTIVE','PENDING_VERIFICATION') AND deleted_at IS NULL` in the filter's user lookup, and in `refresh`.
  - Make suspension and deletion call `revokeAllForUser`.
- **Tests:**
  - After suspension, an existing access token returns 401 and refresh returns 401.
  - A suspended PLATFORM_ADMIN gets 401 on `/admin/access`.

##### P2-2: Admin access depends on a password alone: no MFA or step-up, normal 90-day sessions, unthrottled login
- **Where:**
  - `diasporum-web/app/admin-console/actions.ts:17-43` uses the same `/auth/login` as consumers.
  - Sessions are created with the standard 30-day refresh and 90-day absolute lifetime (`AuthService.java:86-93`).
  - There is no MFA code in the backend.
  - `AdminAccessService.java:36-44` only checks the role.
- **Impact:** one phished or guessed admin password (see P1-2) grants payout approval, refunds, payment-proof verification, commission and market config, and moderation, for up to 90 days.
- **Fix:**
  - Require TOTP or WebAuthn for accounts holding GLOBAL roles, and require step-up for money-moving admin actions.
  - Give admin-console sessions a short absolute lifetime (for example 8-12 h) and an idle timeout.
  - Alert on new admin sessions.
- **Tests:**
  - An admin endpoint without a fresh MFA claim returns 403 `MFA_REQUIRED`.
  - An admin session expires after the configured absolute lifetime.

##### P2-3: Privacy-controlled profile fields are always exposed, and `/feed/authors` allows bulk scraping
- **Where:**
  - `BE/identity/internal/application/IdentityApiImpl.java:42-57`: `ProfileSummary` always carries `city`, `bio`, `origin_country_id`, `current_country_id`, `account_status` and `profile_completed`.
  - `user_privacy_settings.show_city` defaults to false (V1:429) but is read only by matchmaking (`MatchmakingRepository.java:674`).
  - `BE/feed/internal/api/rest/FeedController.java:301-307` (`GET /feed/authors?ids=`) takes an unbounded id list, with no block filtering, and returns suspended users too.
  - The same summaries are embedded in the event participants list and the organiser block (`BE/events/internal/api/rest/EventController.java:253-262, 324, 334`; `EventService.java:114, 1246-1281`).
- **Exploit:**
  - Call `/feed/authors?ids=<thousands of UUIDs>` (ids harvested from feeds, members or events). It returns the city and origin/current country for every user, including people who chose not to show their city and people who blocked the caller.
  - Page `GET /events/{id}/participants` on a country-wide event to collect the same fields.
  - Very large id lists can also hit the PostgreSQL bind-parameter limit and cause 500 errors.
- **Fix:**
  - Add a viewer-aware `publicProfileSummaries(viewer, ids)` that nulls `city` unless `show_city` (or self), drops pairs blocked in either direction, and omits `accountStatus` and `profileCompleted`.
  - Cap `ids` at 100.
  - Use it from every cross-user surface.
- **Tests:**
  - With `show_city=false`, no city appears in `/feed/authors`, `/social/profiles`, event participants, community members or job applicants.
  - A blocked user is excluded.
  - More than 100 ids returns 400.

##### P2-4: `show_online_status` is ignored
- **Where:**
  - `BE/messaging/internal/application/PresenceService.java:60-76, 149-169` broadcasts online/offline events to all accepted chat partners, with no block filtering.
  - `:95-134` returns live presence.
  - Neither reads `show_online_status` (default false).
- **Fix:**
  - Suppress publishing and report offline when the setting is false.
  - Filter out blocked partners.
- **Tests:** with the setting off there is no presence event and the endpoint returns false; a blocked partner receives no events.

##### P2-5: Advertisers can edit an approved sponsored post through the feed API, bypassing ad review
- **Where:** `BE/feed/internal/application/FeedService.java:545-566` (`updatePost`) and `:593-603` (`deletePost`) never check `is_sponsored`. The backing post is authored by the advertiser (`FeedService.java:335-377`, `AdCampaignService.java:348`), and its id is delivered to clients in ad slots (`AdDeliveryService.java:209-211`).
- **Exploit:**
  1. Get a harmless creative approved.
  2. Read `feedPostId` from a delivered slot.
  3. Call `PATCH /api/v1/feed/posts/{id}` with a phishing `linkUrl`, `ctaUrl` or body text.
  The paid, country-wide ad now serves unreviewed content.
- **Fix:** in FeedService, reject update and delete on sponsored posts with 403 `SPONSORED_POST_MANAGED_BY_ADS`. Only the ads module may change them, and every change goes back through review.
- **Tests:** PATCH and DELETE on a sponsored post by its author return 403.

##### P2-6: Moderators can rewrite other users' posts and spend the author's billing credits
- **Where:**
  - `FeedService.java:545-548`: `isModeratorOrAbove` may edit title, body, link, CTA, tags and target mode.
  - `:586-587`: `applyTargeting(p.authorId(), …)` then calls `billing.consume` against the author.
- **Fix:**
  - Allow content edits by the author only. Moderators get hide, delete and lock.
  - Never charge billing when the actor is not the author.
- **Test:** a moderator PATCH on another user's post returns 403 and triggers no billing call.

##### P2-7: People-suggestion and discoverability settings are ignored
- **Where:** `allow_people_suggestions`, `profile_discoverable` and `show_profile_to_community` are only read and written in `SettingsService`. They are not applied in:
  - `SocialService.suggestions` (`:332-367`)
  - `CommunityPulseService` (`:99-103, :153`)
  - community member lists (`CommunityService.java:291-294`)
- **Fix:** filter on these flags in SQL.
- **Test:** an opted-out user is absent from suggestions, pulse and member lists.

##### P2-8: A community admin's removal of a member does not stick
- **Where:** `BE/community/internal/application/CommunityService.java:336-338` (removal sets the status to LEFT) and `:208-213` (`join` reactivates LEFT memberships).
- **Effect:** a removed abuser rejoins immediately.
- **Fix:** add a REMOVED or BANNED status, or a restriction, that `join` refuses.
- **Test:** joining after removal returns 403.

##### P2-9: A country-scoped moderator can act outside their country, or on global-only targets, through a mismatched `reportId`
- **Where:** `BE/servicemarketplace/internal/application/ServiceModerationService.java:68-78`.
- **Problem:** the scope check uses the *report's* target country (`:70`), but the action is applied to the body's `targetType` and `targetId` (`:75, :77`).
- **Exploit:** a moderator for country A submits a report for country A together with `targetType=SERVICE_PROVIDER` and `action=SUSPEND_PROVIDER` or `RESTORE`. Provider actions are meant to be global-only (`targetCountry` returns null at `:88-89`). The same trick lets them remove requests or reviews in country B.
- **Fix:** when `reportId` is present, require the report target to equal the body target, and derive the scope from the target actually being changed.
- **Test:** a mismatched report and target returns 400/403.

##### P2-10: Moderators can refund their own marketplace purchases
- **Where:** `BE/shopmarketplace/internal/application/BuyerCaseService.java:197-228`. PLATFORM_MODERATOR (GLOBAL or COUNTRY scope) can resolve a case with REFUND, with no check that the actor is not the buyer or a member of the seller.
- **Fix:**
  - Reject the action when the actor is a party to the case.
  - Above a threshold, require PLATFORM_ADMIN or a second approver.
- **Test:** a moderator who is the buyer gets 403.

##### P2-11: Seller order detail exposes buyer address and phone to shop members without the ORDERS capability
- **Where:**
  - `BE/shopmarketplace/internal/api/rest/ShopSellerController.java:394-397`.
  - `BE/shopmarketplace/internal/application/SellerOrderService.java:136` calls `requireShop(actor, shopId, null)`.
  - `:152-156` returns the `order_addresses` row: name, address lines, postal code and `phone_e164`.
  - The order ids leak to the same members through the dashboard activity feed (`SellerService.java:488, 511-517`).
- **Exploit:** an EDITOR (catalog-only) or BILLING_MANAGER reads the order ids from the dashboard, then opens each order and collects buyer PII.
- **Fix:**
  - Use `requireShop(actor, shopId, ORDERS)` in `detail`.
  - Strip order ids from the dashboard for callers without ORDERS.
- **Tests:** EDITOR and BILLING_MANAGER get 403; OWNER and LISTING_MANAGER get 200.

##### P2-12: Competing providers can read another provider's service engagement
- **Where:** `BE/servicemarketplace/internal/api/rest/ServiceMarketplaceController.java:305-308` → `ServiceQuoteService.java:125-129` (gated only by `requireRequestVisible`) → `ServiceQuoteRepository.java:100-103`, which has no provider filter.
- **Exploit:** a losing but eligible provider reads the winner's engagement: accepted quote, status timeline, dispute reason, and both sides' completion notes.
- **Fix:** allow only the customer or `canManage(actor, engagement.serviceProviderId)`; otherwise return 404.
- **Test:** another eligible provider gets 404.

##### P2-13: Members of a SUSPENDED business account keep events management and finance rights
- **Where:**
  - `BE/events/internal/application/ticketing/TicketingAccess.java:129-132` and `BE/events/internal/application/EventService.java:243-245, 399-400` use `businessAccounts.membership(...)`.
  - That method includes SUSPENDED accounts (`BusinessAccountsApiImpl.java:28-33`).
  - Every other module requires `ACTIVE`: `SellerAccessPolicy:81`, `ServiceMarketplaceSupport:62`, `DirectoryAuthorization:17`, `AdAccess:38`.
- **Exploit:** after a business is suspended for fraud, its owner can still change the payout account and request payouts, create and publish events, and approve refunds. Admin payout approval still gates the movement of money.
- **Fix:** require `m.status()=="ACTIVE"` for mutations.
- **Test:** with a SUSPENDED account, create event, request payout and update payout account all return 403.

##### P2-14: Billing checkout trusts a client-chosen billing country (regional price arbitrage)
- **Where:** `BE/billing/internal/api/rest/BillingCheckoutController.java:84` passes `countryId` from the request body to `BillingCheckoutService.java:245-256` (`resolveBillingCountry` accepts any active country) and `:270-301` (prices by that country). The ads module uses the profile country instead (`AdRateCardService.java:82-87`).
- **Exploit:** a user in a high-price market sends the cheapest market's `countryId` and `priceId`.
- **Fix:** derive the billing country server-side from the profile or a verified billing country; reject a mismatched `countryId`.
- **Test:** a mismatched `countryId` returns 409/422.

##### P2-15: Media uploads have no enforced size limit at storage, and rejected or abandoned objects are never deleted
- **Where:**
  - `BE/media/internal/infrastructure/integration/storage/R2StorageAdapter.java:31-40`: the presigned PUT signs only the bucket, key and content type. There is no content-length constraint.
  - `BE/media/internal/application/MediaService.java:151` checks only the client-declared size.
  - `:201-206` marks the row REJECTED but leaves the object in R2.
  - `media_processing_jobs` rows (`:364-366`) have no consumer, and there is no sweeper for PENDING_UPLOAD rows or objects (grep finds no references outside `MediaService`).
- **Exploit:** any authenticated user requests upload URLs in a loop and PUTs multi-GB objects (up to the S3 single-PUT maximum of 5 GB). The objects stay forever, so storage cost grows without bound.
- **Fix:**
  - Use a presigned POST policy with `content-length-range`, or sign `Content-Length` with the declared size and require the declared size.
  - Delete the object when `complete` rejects it.
  - Add a scheduled job that purges PENDING_UPLOAD objects older than `sessionTtl` and drains `media_processing_jobs`.
  - Rate-limit `initiate` per user.
- **Tests:** an oversize object is rejected and deleted; a stale pending upload is purged.

##### P2-16: Image decompression bomb in the matchmaking blur derivative (out-of-memory, retried on every view)
- **Where:**
  - `BE/media/internal/application/ImageDerivatives.java:33` calls `ImageIO.read` on user-supplied bytes with no dimension check, then allocates a full-size `BufferedImage` (`:54`).
  - Callers: `MediaService.java:318-328` catches only `RuntimeException`, and `OutOfMemoryError` is an `Error`.
  - It runs eagerly on photo attach (`MatchmakingPhotoService.java:78`) and lazily on every restricted view (`MatchmakingProfileVisibilityService.java:131-133`), with no negative caching on failure.
- **Exploit:** upload a small, highly compressed PNG declaring 40000x40000 pixels as a matchmaking photo. Each discovery view by any viewer tries to decode about 6.4 GB of pixels, causing out-of-memory errors and degrading the whole JVM.
- **Fix:**
  - Read the dimensions first with an `ImageReader`, without decoding, and reject anything above about 40 MP.
  - Use `ImageReadParam` subsampling to decode straight to the small mosaic.
  - Record failed derivatives so they are not retried on every view.
  - Generate derivatives asynchronously.
- **Tests:** a crafted large-dimension PNG is rejected quickly; a repeat view does not re-decode.

##### P2-17: Matchmaking and social privacy follow-ups (lower-impact parts of P1-4/P2-3)
Checked, but merged here to avoid double counting:
- Typing and presence use `conversationParticipantUserIds` rather than `requireSide`, so they skip the match-accessibility and block checks (`TypingService.java:46-96`, `PresenceService.java:95-134`). Blocked or unmatched users still exchange typing events.
- **Fix:** call `requireSide(requireConversation(id), actor)` plus a block check.
- **Test:** typing on an inaccessible match chat returns 404.

---

#### P3

1. **Login and registration reveal whether an account exists.**
   - `AuthService.java:72-79`: unknown email returns fast with no Argon2 (a timing oracle), and `ACCOUNT_RESTRICTED` is returned *before* the password check, revealing status without credentials.
   - `:49-50`: register returns `EMAIL_TAKEN`. This contradicts the anti-enumeration intent of forgot-password.
   - **Fix:** run a dummy Argon2 verify for unknown users, check status after the password, and use a generic register response.
2. **`LoginRequest.password` has no `@Size(max)`** (`AuthController.java:45`). Add `max=128` like the other DTOs.
3. **Refresh-token replay revokes the token family but not the session** (`TokenService.java:74-77`), so a stolen access token lives out its 15 minutes and the session row stays active. **Fix:** revoke the session (`sessionService.revoke`) on replay.
4. **Outstanding password-reset tokens survive a successful reset or a password change** (`AuthService.java:162-187`). **Fix:** revoke all other unconsumed reset tokens for the user.
5. **The external-login path hard-codes 90-day and 30-day lifetimes** (`ExternalIdentityService.java:126-127`) instead of the configured `refresh-token-ttl` and `absolute-session-ttl`, so configuration changes do not apply to Google and Apple sessions.
6. **Apple and Google ID tokens: no `nonce` check and no `iat` freshness check** (`ExternalIdentityService.java:167-198`). A leaked ID token can be replayed until it expires. **Fix:** have clients send a nonce and verify it.
7. **Client IP is the proxy's address** (`AuthController.java:91`, no forward-headers strategy), and the web console does not forward the browser IP (`diasporum-web/app/admin-console/actions.ts:24-26`). Session audit data and any future IP limits are wrong.
8. **The Shippo webhook authenticates with a shared secret in the query string** (`TrackingWebhookService.java:38-46`, `ShopWebhookController.java:44-48`). Such URLs end up in access, proxy and CDN logs. **Fix:** rotate the token if logs are shared, keep the endpoint path secret too, or verify by re-fetching tracking from Shippo before applying updates.
9. **Shop Stripe settlement does not cross-check amount and currency.** `PaymentService.onCheckoutSettled` → `OrderLifecycleService.finalizePaid` (`OrderLifecycleService.java:147-176`) marks the payment SUCCEEDED using the stored amount without comparing it to the provider's amount; the ticket path does compare (`TicketPaymentWebhookService.java:130-135`). This is defence in depth.
10. **Media content is not sniffed.** `detected_mime_type` is the client-declared, signed `Content-Type` (`MediaService.java:216-219`). Documents and images are served by presigned GET with no `Content-Disposition: attachment` (`R2StorageAdapter.java:43-50`). **Fix:** check magic bytes on `complete`, and set `ResponseContentDisposition` and `ResponseContentType` on presigned GETs.
11. **Seller-supplied `tracking_url` is stored without scheme validation** (`SellerOrderService.java:309-311`), and the mobile app opens it with `Linking.openURL` (`diasporum-mobile/src/features/shop/components/order-seller-card.tsx:147`, `seller-order-detail-screen.tsx:331`). **Fix:** allow only `https?://`, as is already done for feed and ad CTAs.
12. **Admin console browser hardening.**
    - No CSP or `frame-ancestors` / X-Frame-Options on console responses (`diasporum-web/proxy.ts:86-88`; `next.config.ts` has no `headers()`), so admin actions could be clickjacked if the slug leaks.
    - Cookies lack the `__Host-` prefix (`lib/auth/cookies.ts:6-7`).
    - `lib/auth/refresh.ts:24-37` returns freshly rotated tokens to anyone presenting the *old* refresh token for 30 s, which locally neutralises the backend's replay detection.
    - **Fix:** add `Content-Security-Policy: frame-ancestors 'none'` and a CSP, use `__Host-dsp_*` names, and shorten the share window to a few seconds.
13. **Offline check-in scans (QR payloads) are stored in plaintext AsyncStorage** (`diasporum-mobile/src/features/events/utils/offline-scan-store.ts:8-41`). They are low value once the ticket is checked in, but they are bearer codes until the scans sync. Consider SecureStore or encrypting the queue, and clear it on logout.
14. **No separation of duties for admins acting on their own records:**
    - `OrganiserPayoutService.approve/complete` (:218/:248)
    - `PayoutAccountService.adminVerify` (:189)
    - `BillingCountryAdminService.verifyPaymentProof` (:203)
    - `AdReviewService.deposit/approve` (:102/:55)
    - `MarketplaceAdminService.moderateShop/Seller/Product` (:204/:270/:341)

    **Fix:** follow the existing pattern `BusinessDirectoryAdminService.java:53-55` (`CANNOT_VERIFY_OWN_BUSINESS`).
15. **A COMMUNITY-scoped PLATFORM_MODERATOR can verify any business that opted into their community** (`BusinessDirectoryAdminService.java:94-104`). The owner controls the opt-in. **Fix:** limit verification to GLOBAL or COUNTRY scope, or to the listing's primary community.
16. **Role-check hygiene.**
    - `SellerAccessPolicy.java:145-155` has an unused `requirePlatformAdmin` that accepts PLATFORM_MODERATOR at any scope (a trap for reuse).
    - `TaxonomyAdminService.list` (:103) has no check of its own; it relies on the controller (`TaxonomyAdminController.java:51`).
    - There are about nine copies of the role SQL. **Fix:** centralise them in one platform-roles API enforced in services.
17. **Several moderation services read the target before the role check, revealing whether an id exists (404 vs 403), and some take `FOR UPDATE` locks for unprivileged callers:**
    - `ServiceModerationService:56`
    - `MarketplaceAdminService:212/278/349/436`
    - `BuyerCaseService:198`
    - `SenderRequestService:301`
    - `TravellerJourneyService:254`
    - `BusinessDirectoryAdminService:51`
18. **Global roles can only be granted by direct SQL.** No audited grant or revoke endpoint exists for `global_user_roles`. Add one, with audit_logs entries.
19. **Commerce minor issues:**
    - Checkout accepts non-offered prices (business or free) (`CountryBillingRepository.java:151-166`).
    - Service requests in DRAFT, REMOVED or deleted status stay readable by eligible providers (`ServiceMarketplaceSupport.java:87-96`).
    - Quotes and responses can come from a provider outside the request radius (`ServiceQuoteService.java:50-57`, `ServiceResponseService.java:73-79`).
    - Spare Bag traveller profile detail ignores blocks (`TravellerProfileService.java:67-75`).
    - Editing a PUBLISHED product skips re-moderation (`ProductService.java:203-219`).
20. **Social minor issues:**
    - Comments by blocked users are not hidden (`FeedService.java:1720-1753`).
    - Vehicle discovery coordinates are stored exactly, and exact distances from a caller-chosen origin are returned, which allows trilateration (`VehicleRepository.java:191-200, 361-387`). This is latent: the mobile app does not send the coordinates today.
21. **Email addresses are logged at INFO on every send** (`SmtpEmailService.java:55, 67, 73`). This is PII in logs; log the user id or a hash instead.
22. **`MediaController.me()` is dead code** (`BE/media/internal/api/rest/MediaController.java:32-37`). It resolves the profile through a Google external id, which is misleading next to the real owner checks. Remove it.

---

#### Checked and found sound

- **JWT handling** (`BE/security/JwtService.java`):
  - RS256 only, through `RSASSAVerifier`, so there is no `alg` confusion.
  - Issuer, audience and expiry are all checked.
  - Configured key pairs are validated at startup; missing keys fail closed unless ephemeral keys are explicitly allowed.
  - The JWKS endpoint exposes the public key only.
- **Sessions:** every request checks `user_sessions` for revocation and the absolute expiry (`JwtAuthenticationFilter.java:44-49`). Logout, logout-all, password change and password reset revoke sessions.
- **Refresh tokens:**
  - 256-bit random, stored as a SHA-256 hash.
  - Rotation is atomic, guarded by `consumed_at IS NULL`, with family revocation on replay and a single-active-per-family index (`TokenService.java`).
  - Revoking a session also revokes its tokens.
- **Passwords:** hashed with Argon2 (`SecurityConfig.java:96-99`).
- **Reset and verification tokens:** 122-bit random, stored hashed, 1 h and 24 h lifetimes, single use. Verification never resurrects a SUSPENDED account (`AuthService.java:126-129`).
- **Google and Apple tokens:** JWKS signature, issuer, audience (any configured client id; fails closed when unset) and expiry are verified, and `email_verified` is required before email-based linking. Restricted linked accounts are refused.
- **Session and identity endpoints:** `revokeSession` and `unlink` are owner-scoped, and the last sign-in method cannot be removed.
- **SecurityConfig:**
  - Deny by default (`anyRequest().authenticated()`).
  - The public list matches the documentation, with method-restricted matchers.
  - CORS uses an explicit environment allowlist, `allowCredentials(false)`, and rejects `*`.
  - The 401 and 403 entry points return a JSON envelope with escaped fields.
- **Webhooks:**
  - Both Stripe endpoints verify `Stripe-Signature` (HMAC-SHA256 over `t.payload`, constant-time compare, 300 s tolerance) *before* storing anything (`StripeWebhookVerifier.java`, `StripePaymentProvider.java:224-267`).
  - Events are deduplicated with UNIQUE(provider, event_id) and claimed with a PROCESSING lease and RETRY.
  - Provider objects are always re-fetched rather than trusting the payload, and the ticket path checks amount and currency.
  - The Shippo token is compared in constant time and fails closed when unset.
- **Admin authorization:**
  - All about 100 `/api/v1/admin/**` handlers enforce PLATFORM_ADMIN (`scope_type='GLOBAL' AND revoked_at IS NULL`) as the first statement of the service method. A DB constraint forbids a scoped PLATFORM_ADMIN.
  - No API path writes to `global_user_roles`.
  - Admin mutations are audited.
  - Money-moving configuration is restricted to GLOBAL admins.
- **Object-level authorization:**
  - The actor always comes from the principal, never the body.
  - Shared helpers enforce it (`requireManaged`, `requireViewable`, `requireSide`, `SellerAccessPolicy`, `TicketingAccess`, `Membership`, `AdAccess`).
  - Child ids are constrained by the parent in SQL (`WHERE id=? AND shop_id=?`).
  - Not-found and forbidden both return 404 where that hides existence.
  - Money is computed server-side (quote snapshots, ticket fee calculator, ad rate cards), with idempotency keys and row locks.
  - Payout details are AES-GCM encrypted and masked.
  - Ticket codes are 60-bit or 256-bit random, and check-in is scoped to the ticket's event.
- **Realtime:** Ably tokens grant subscribe on `user:{self}` only, and the API key stays server-side.
- **SQL injection:** none found. All values are bound with `?`. Dynamic SQL fragments (`ORDER BY` columns, `IN (?,?…)` placeholders, privacy column names, mute interval from a validated `Integer`, messaging side filters built from typed UUIDs) come from server-side constants or validated types (for example `PropertyDiscoveryService.java:63-97`, `SettingsService.java:109-114`, `MessagingService.java:2174-2195`).
- **Errors:** `ApiExceptionHandler` never echoes exception text, and 500 responses are generic.
- **Media:**
  - Purpose-specific MIME allowlist.
  - The presigned PUT pins the content type.
  - Owner checks on complete, cancel, delete, metadata and download.
  - Cross-user access only through parent-authorized `authorizedDownloadUrl`.
  - 2-minute download URLs.
  - The blur derivative is a pixel mosaic and never falls back to the original.
- **Web console:**
  - Tokens are kept only in httpOnly, SameSite=Lax cookies, Secure in production, and all API calls are server-only.
  - Server actions validate ids against a UUID regex and `encodeURIComponent` every path segment.
  - The post-login redirect is restricted to the console's own paths (`safeConsoleRedirect`).
  - The slug check fails closed, and direct `/admin-console` requests return 404.
  - Pages are marked noindex, no-store and no-referrer.
  - Next.js server actions carry built-in Origin checks, plus SameSite=Lax, so CSRF exposure is low.
- **Mobile:**
  - Tokens are in expo-secure-store (Keychain/Keystore), with sessionStorage on web only and never AsyncStorage.
  - The bearer token is attached only when the target host equals the configured API host.
  - Feed and ad CTA URLs are restricted to `https?://` on the backend.
- **Secrets:**
  - `.env` files are gitignored, and the example files hold placeholders only.
  - No keys were found in git history (scanned for PEM private keys, `sk_live`/`sk_test`, `whsec`, AWS keys).
  - Crash logs (`hs_err_pid*.log`) are ignored and contain no secret values.

## Appendix B — Communities, feed, billing entitlements (CF-)

### Diasporum audit: community membership, feed/social, billing entitlements

Scope: backend modules community, identity (community selection), taxonomy, feed, social, communitychat, billing, moderation, notifications; migrations V1–V64; mobile features feed, communities, rooms, billing, notifications, and shared/create-sheet.
Branch: feat/social-layer (HEAD f577e34). Read-only audit; every finding below was checked against the code.

Paths are relative to `c:\PROJECT\DIASPORUM\`. `FS` = `diasporum-backend/src/main/java/com/diasporum/backend/feed/internal/application/FeedService.java`. `CAPS` = `diasporum-backend/src/main/java/com/diasporum/backend/community/internal/application/CommunityAccessPolicyService.java`. `CS` = `.../community/internal/application/CommunityService.java`. `BS` = `.../billing/internal/application/BillingService.java`. `MIG` = `diasporum-backend/src/main/resources/db/migration`.

---

#### 1. Required product rules: verdicts

| # | Rule | Verdict | Evidence |
|---|---|---|---|
| 1 | Users auto-assigned to default community(ies) from origin + residence at registration | **PARTIAL** | `AuthService.register` (identity/.../AuthService.java:46-61) creates only `users` + `user_credentials`. The assignment happens later, when the client calls `POST /me/onboarding/complete` (CS:142-151), which joins the single origin+current pair community as PRIMARY and sets default and active community. The server never does it by itself: `ProfileService.updateProfile` publishes `CountriesChangedEvent` only when `previous.profileCompleted()` (ProfileService.java:142), so the *first* country set does not trigger it. Only **one** default (the exact pair) is supported. If no catalogue community exists for the pair, onboarding returns 404 and the user has no community at all. |
| 2 | Users may post to their default community for free | **MET** | `consumeExtendedAction` returns early when `context.isDefault()` (CAPS:190-193). `isDefault` comes from the stored `membership_type='PRIMARY'` (CAPS:90-91). No posting path charges a PRIMARY membership. |
| 3 | Users can discover, join and view ANY community; no arbitrary cap | **NOT MET** | Users can see the catalogue (`GET /taxonomy/communities`), but `join()` rejects any community whose origin differs from the user's origin (`COMMUNITY_ORIGIN_MISMATCH`, CS:171-175). `availableCommunities` lists only same-origin communities (CS:97-110). Viewing requires ACTIVE membership plus an origin match (CAPS:81-87, CS:259-262), so a user cannot preview a community without joining it. The mobile Discover list reads `/me/communities/available` (app/(app)/(tabs)/communities.tsx:44-49, 75), and its empty state says "No communities found for your origin country". The DB trigger (V31:90-125) would allow it; the application blocks it. There is no numeric cap on joins (that part is met). |
| 4 | Belong to many communities at once and switch which one's content to browse | **MET (with caveat)** | There are no membership limits, and `PUT /me/active-community` switches the active community (CommunityController.java:93-108). The feed is per community (`GET /feed/communities?communityId=`). Caveat: switching to or reading a non-default community is gated by the `VIEW_SAME_ORIGIN_COMMUNITY_CONTENT` entitlement (CAPS:170-184). It is free today only through a launch-default `unconfiguredFree` rule (V34), so an admin could make browsing paid (see F-13). There is no aggregated "all my communities" feed. |
| 5 | Posting to a NON-default community requires an ACTIVE PREMIUM SUBSCRIPTION; no one-time/per-post path; enforced in backend | **NOT MET** | (a) Free by default and fail-open (F-1). (b) POLL, help OFFER, RECOMMENDATION, RESOURCE, WARNING, OPPORTUNITY, EVENT_NOTICE and ANNOUNCEMENT are never charged (F-2). (c) The model is per-post quota/credit consumption with credit grants taken first, plus a FREE-plan fallback; it is not a subscription check (F-4). (d) PAUSED and PAST_DUE subscriptions count as live (F-5). (e) Changing country makes any same-origin community the free default (F-6). Enforcement points that do exist: `FS:307-317` (GENERAL and REEL only), `FS:1816-1820` (help REQUEST only), `FS:443-481` (SELECTED/ALL_* targeting, which fails closed). Comments, reactions and votes are not charged anywhere (consistent with "posting" only). |
| 6 | Joining a community never changes origin/residence country | **MET** | `join()` and `setActiveCommunity()` only touch `community_memberships` and `user_settings` (CS:160-268). The coupling runs the other way: changing *countries* auto-leaves other-origin memberships and re-assigns PRIMARY (CommunityCountryChangeListener.java:22-36). That is expected, but it feeds F-6. |

---

#### 2. Findings

##### P0: security / data corruption / payment

###### F-1 Non-default-community posting is free by default and fails open even after a premium plan is configured
- **Location:** `CAPS:186-205` (consumeExtendedAction), `CAPS:150-165` (actionEligibility), `CAPS:228-239` (unconfiguredFree); `MIG/V24__default_extended_community_access.sql:45-54`; `BS:543-582` (resolveAllowance).
- **Problem:** V24 seeds a `feature_access_rules` row with `access_type='FREE'` and `config.unconfiguredFree=true` for `EXTENDED_FEED_POST_PUBLISH`, `EXTENDED_REEL_PUBLISH` and `EXTENDED_COMMUNITY_HELP_REQUEST_PUBLISH`. `consumeExtendedAction` catches `ENTITLEMENT_NOT_CONFIGURED` and returns success when that rule exists. Whether a feature counts as "not configured" is decided **per user's plan** (`resolveAllowance`). A user with no subscription resolves to the FREE plan. FREE has no enabled row for the feature, so the result is NOT_CONFIGURED and the post is free. Configuring the entitlement only on the PREMIUM plan therefore does **not** close the free path. An admin must also disable the `feature_access_rules` row, and nothing documents or enforces that. The integration test enshrines the free behaviour (`CommunityModuleIntegrationTest.java:306-307` expects `UNCONFIGURED_FREE`).
- **Failure scenario:** Production launches with a PREMIUM plan that has an `EXTENDED_FEED_POST_PUBLISH` entitlement. Free users still post into every secondary community at no cost.
- **Fix:** Replace the generic entitlement fallback with an explicit rule: `requireActivePremium(userId)` = a `billing_subscriptions` row with `status IN ('ACTIVE','TRIALING')`, `current_period_end > now()`, and a plan flagged `is_premium` (or one that carries a `CROSS_COMMUNITY_POSTING` BOOLEAN feature). Delete the `unconfiguredFree` rows for the posting features in a new migration (V65). Make any missing configuration fail **closed** for posting.
- **Dependencies:** product decision on which plan(s) count as premium; billing plan schema (`billing_plans`); F-2, F-4, F-5.
- **Tests:** free user posting GENERAL to a SECONDARY community gets 403; a PREMIUM-active user succeeds; PREMIUM configured with no access rule still gets 403 for free users; a PRIMARY community stays free.

###### F-2 Most post types bypass the extended-community charge entirely
- **Location:** `FS:307-318` (only `REEL` and `GENERAL` call `consumeExtendedAction`); `FS:1974-1975` and `FS:1960-1990` (createPoll: no consumption); `FS:1816-1820` (help: only `REQUEST` charged, `OFFER` free); `FS:42-44` (POST_TYPES).
- **Problem:** `POST /feed/posts` accepts `RECOMMENDATION`, `RESOURCE`, `WARNING`, `OPPORTUNITY`, `EVENT_NOTICE` and `ANNOUNCEMENT` (the last for moderators). All of them are published into a SECONDARY community with no billing call. Polls (`POST /feed/polls`) and Community Help OFFER posts are also free.
- **Failure scenario:** A client sends `postType:"RECOMMENDATION"` (or creates a poll, or a help OFFER) with `communityId=<secondary>`. The post is published free, even if F-1 is fixed.
- **Fix:** Move the charge into a single `enforcePostingEntitlement(author, communityId)` call. It runs inside the private `createPost` before the INSERT, for **every** type (including POLL, COMMUNITY_HELP of any kind, and REEL), and checks the premium rule from F-1. Consider restricting `POST_TYPES` accepted over REST to the set the product actually uses (GENERAL/REEL; ANNOUNCEMENT for moderators).
- **Dependencies:** F-1.
- **Tests:** one parameterised test per post type plus poll and help OFFER: SECONDARY community without premium gets 403, with premium it succeeds; PRIMARY community is free.

##### P1

###### F-3 Rule 3 violated: users cannot join or view communities of a different origin
- **Location:** `CS:171-175` (join), `CS:97-110` (availableCommunities), `CS:259-262` (setActiveCommunity), `CAPS:84-87` (context), `CAPS:130-136` (myAccess drops other-origin contexts); mobile `app/(app)/(tabs)/communities.tsx:44-49,75,253`, `features/communities/services/community-api.ts:26-32`.
- **Problem:** Origin equality is enforced in four places. A read-only preview is impossible because every read goes through `context()`, which requires ACTIVE membership. `POST_IN_DIFF_ORIGIN_COMMUNITY` / `VIEW_DIFF_ORIGIN_*` billing features exist (V32) but are unreachable.
- **Failure scenario:** An Ethiopian-origin user in the UK cannot join "Eritreans in UK", "Somalis in UK" or a pan-African community, and cannot open its feed.
- **Fix:** Drop the origin checks from `join`/`setActiveCommunity`/`context` and keep only `community.active`. Return all active communities (searchable, paged) from a discovery endpoint. Add a **non-member read path**: `requireReadableModule` allows public read of FEED for any active community (or a membership-free "preview" gate). Gate *posting* only by the premium rule.
- **Dependencies:** F-1/F-2 must land first, otherwise opening joins widens the free-posting hole. Matchmaking and other modules call `context()`; check their assumptions.
- **Tests:** join a different-origin community gives SECONDARY; its feed is readable; posting there without premium gets 403; origin is unchanged after join.

###### F-4 Entitlement model is per-post quota/credits with a FREE-plan fallback, not an active premium subscription
- **Location:** `BS:477-528` (consume: grants first, then subscription, then FREE plan), `BS:543-608` (resolveAllowance), `BS:568-569` (FREE plan fallback); `MIG/V24:31-33` (`EXTENDED_FEED_POST_PUBLISH` is `QUOTA`/`MONTH`/`PER_TARGET`); `MIG/V35:189-190` (`source_type` includes `PURCHASE`); `MIG/V32:304-310` (add-on packages); mobile `core/session/community-actions.ts:37-46` ("This uses 1 credit…").
- **Problem:** Cross-community posting is a consumable counted per post and per target community. Credit grants, including `source_type='PURCHASE'` grants and add-on packages, take precedence over subscriptions. That is exactly the one-time / per-post purchase path the rule forbids. No Java code inserts grants today, so the path is only reachable through admin/DB inserts. The schema, the resolver and the mobile UX are all built for it.
- **Failure scenario:** Ops sells a "10 extra posts" add-on, or grants credits. Users without a subscription post cross-community.
- **Fix:** For posting features, ignore grants and the FREE-plan fallback, and require an active premium subscription (F-1). Keep quotas only as an optional anti-spam cap *within* premium. Change the mobile copy from "credits" to "Premium required" and add an upgrade CTA that links to billing/plan-picker.
- **Dependencies:** F-1; billing product decision.
- **Tests:** a user holding an active grant but no subscription is denied; a premium user is allowed; a premium user's quota cap (if any) is enforced.

###### F-5 PAUSED and PAST_DUE subscriptions are treated as entitled
- **Location:** `BS:560-563` (resolveAllowance), `BS:47-50` (consumePersonalFeature), `BS:339-340` (isConfigured). Compare `BS:198` (consumePersonalQuota uses only TRIALING/ACTIVE).
- **Problem:** Live statuses include `PAUSED` and `PAST_DUE`. A paused or unpaid subscription keeps its premium entitlements. The behaviour is also inconsistent across resolver methods.
- **Fix:** Use one status set `('ACTIVE','TRIALING')` (optionally a short PAST_DUE grace period with an explicit `grace_until`) and check `current_period_end > now()`.
- **Dependencies:** BillingSubscriptionJobs / provider webhooks.
- **Tests:** a PAUSED subscriber is denied; a PAST_DUE subscriber is denied after grace; an ACTIVE subscriber is allowed.

###### F-6 Country hopping turns any same-origin community into a free "default"
- **Status:** fixed 2026-12-05 (see the decision log).
- **Location:** `identity/.../ProfileService.java:129-146` (current country editable at any time, no cooldown); `community/.../CommunityCountryChangeListener.java:22-36` → `CS:142-151, 176-189` (re-assigns PRIMARY to the new pair and demotes the old one).
- **Problem:** `PATCH /me/profile {currentCountryId:X}` immediately makes the community "origin to X" PRIMARY, so posting there is free. The user posts, then switches back. Origin can also be changed freely, which flips the user into another origin's communities.
- **Fix:** Rate-limit or cool down country changes (e.g. once per 30 days). Keep an audit row (`profile_country_changes`). Optionally require admin or verification for changes inside the window. Evaluate "default" at publish time against a stable `default_community_id` that only moves on a validated relocation.
- **Dependencies:** identity module; product policy on relocation.
- **Tests:** a second country change inside the cooldown gets 409/429; after a change, posting into the previous default community requires premium.

###### F-7 `visibilityScope=COUNTRY` bypasses every community read gate
- **Location:** `FS:45` (`VISIBILITIES` includes COUNTRY), `feed/internal/api/rest/FeedController.java:86` (client-controlled `visibilityScope`), `FS:772-774` (eligible returns true), `FS:1566` (requireViewable skips the membership/entitlement check). Sponsored posts are also COUNTRY (`FS:371`).
- **Problem:** Any authenticated user, whatever their origin or membership, can open, react to, save, share, vote on and **comment** on a COUNTRY-scoped post by id. Such posts also leak into `followingFeed` and `authorFeed` for every follower. There is no country check, despite the name. The mobile composer never sends COUNTRY, so this is an API-only path that a modified client can use.
- **Failure scenario:** A member posts with COUNTRY scope. Non-members (other origins, users the community suspended) read and comment through the post id or the following feed.
- **Fix:** Either remove COUNTRY from accepted scopes for organic posts, or give it real semantics: the viewer's `current_country_id = post.country_id`, plus readable membership in some community of that country. Keep the sponsored exception explicit (`is_sponsored`) rather than piggy-backing on COUNTRY.
- **Dependencies:** ads module (sponsored engagement relies on this bypass).
- **Tests:** a non-member trying to read or comment on a COUNTRY post gets 403 (or 200 only when the country matches); a sponsored post is still engageable.

###### F-8 Sponsored (ad) backing posts can be edited through the ordinary feed PATCH, bypassing ad review
- **Location:** `FS:541-590` (updatePost; `requirePost` at `FS:166-172` does not exclude `is_sponsored`); `FeedController.java:99-107`.
- **Problem:** The advertiser is the author of the hidden backing post. `PATCH /feed/posts/{id}` lets them rewrite its title, body, link, CTA, category and targeting after the creative passed review. The ads module's review workflow is never re-run.
- **Failure scenario:** An approved benign ad is edited into a scam link or prohibited content, and it keeps being served as a paid placement.
- **Fix:** In `updatePost`/`deletePost`, reject `is_sponsored` posts with 409 `SPONSORED_POST_MANAGED_BY_ADS`. Edits must go through `AdsApi`, which re-submits for review.
- **Dependencies:** ads module.
- **Tests:** PATCH on a sponsored post gets 409; an ads creative edit syncs the post and resets review.

###### F-9 Moderation/removal workflow is largely missing
- **Location:** `moderation/internal/application/ModerationService.java` (only `isRestricted` reads `user_mutes`, `report`, `createReport`); the moderation module has no REST controller; no code writes `user_mutes` (grep: no `INSERT INTO user_mutes`); no code sets `content_status` `HIDDEN`/`REMOVED` on feed posts; `FeedController.java` exposes reports for posts only, not comments; moderator delete reuses the author soft-delete (`FS:592-604`, `FS:1767-1777`).
- **Problem:** Reports go into `reports` and nothing triages them (no queue, no status transitions, no actions or audit). `POSTING_RESTRICTED` (`FS:414-418`) is dead code because no mute or ban can be issued. Comments cannot be reported. A moderator delete leaves no `moderation_actions` audit and sends no author notification. Platform admins have no takedown tool for feed content.
- **Fix:** Add a moderation REST surface: a community-moderator and platform-admin report queue scoped by community/country; actions to hide/remove a post or comment (status `REMOVED` + `moderation_actions` row + author notification); mute/ban issuance into `user_mutes` with scope and expiry; `POST /feed/comments/{id}/reports`.
- **Dependencies:** administration module, notifications.
- **Tests:** report → moderator removes → post disappears from feeds and detail returns 404/403 for others; a muted user cannot post or comment; comment report creates a `FEED_COMMENT` report.

##### P2

###### F-10 A moderator editing someone else's post can re-target it and consume the author's entitlements
- **Location:** `FS:546-548` (author OR moderator), `FS:571-588` (targeting applied with `p.authorId()`).
- **Problem:** A community moderator can change another member's post to `ALL_SAME_ORIGIN`/`SELECTED_COMMUNITIES`. That charges the *author's* billing and broadcasts their content without consent. Moderators can also rewrite the body, which is unusual and has no audit trail.
- **Fix:** Allow moderators only to hide/remove (F-9). Only the author may edit content or targeting.
- **Tests:** a moderator PATCH with `targetMode` gets 403; author edits still work.

###### F-11 SELECTED_COMMUNITIES charging and audience are inconsistent; targets skip module/restriction checks
- **Location:** `FS:305-317` (home community charged `EXTENDED_FEED_POST_PUBLISH` for GENERAL), `FS:443-470` (per-target charge; checks only `isActiveMember`), `FS:1066-1069` (a SELECTED post appears only in `feed_post_communities` targets, not its home community).
- **Problem:** (a) The home community is charged but the post does not appear in its feed unless it is also listed as a target. If it is listed, the user is charged twice (EXTENDED plus POST_IN_SAME_ORIGIN). (b) Targets are not checked for `requireModule(FEED)`, rollout flags, community active state, or `POSTING` restrictions in that community. A user muted in B can still post into B through targeting from A.
- **Fix:** Always include the home community in the audience (or make it implicit). Charge once per non-PRIMARY community in the final audience set. Run `requireModule` + `requireNotPostingRestricted` for each target.
- **Tests:** SELECTED post with home=secondary shows in home and targets with one charge per secondary; a muted-in-target user gets 403.

###### F-12 Default-community assignment is client-driven and can strand users
- **Location:** `identity/.../AuthService.java:46-61`; `ProfileService.java:142`; `CS:122-151`; mobile `app/(onboarding)/complete.tsx:46`.
- **Problem:** Registration creates no membership. A client that skips `/me/onboarding/complete` (old app, web, API) leaves a user with a completed profile and no default community. A missing pair community makes onboarding 404, and on later country changes it aborts the whole profile update (the listener throws inside the profile transaction).
- **Fix:** Assign server-side when the profile first becomes complete (publish the event on first completion too). Define a fallback when no pair community exists (create it, or assign an origin-wide/"Global" community).
- **Tests:** completing a profile through PATCH alone yields a PRIMARY membership; a missing pair community gives a defined fallback, not 404.

###### F-13 Read/switch is gated by an entitlement that can be made paid; gates are inconsistent
- **Location:** `CAPS:120-126, 170-184`; `CommunityController.java:93-108`; `MIG/V34` (launch-default free rule); `community/.../CommunityPulseService.java:83`, `CS:281-289` (members/pulse check only `isActiveMember`).
- **Problem:** Rule 3/4 say viewing any community is free, yet `VIEW_SAME_ORIGIN_COMMUNITY_CONTENT` controls feed read and switching. It is free only because of a config row. Pulse and member list skip the gate altogether.
- **Fix:** Remove the view entitlement from read paths, or hard-code read as free. Use one read gate everywhere.
- **Tests:** a secondary-community feed stays readable with every billing configuration.

###### F-14 Comments: blocked authors not filtered; edit lacks validation/restrictions
- **Location:** `FS:1720-1753` (comments list: no `social.blockedWith` filter), `FS:1755-1765` (updateComment: no null/length check, so null gives an NPE/500; no posting-restriction, viewability or comments-enabled check), `FS:1664-1683` (a reply-to-reply hits trigger 23514 from `V1:3465-3482` and surfaces as a generic error).
- **Fix:** Filter blocked authors. Validate the body as on create. Check `requireNotPostingRestricted` + `requireViewable` on edit. Map the one-level reply violation to 400 `REPLY_DEPTH_EXCEEDED`.
- **Tests:** a blocked user's comments are hidden; PATCH with a null body gives 400; a muted user cannot edit.

###### F-15 EVENT_REFERENCE merge: unstable sort key, silent truncation, missing module gate
- **Location:** `events/internal/application/EventsApiImpl.java:102-105` (`sort_ts = GREATEST(published_at|created_at, updated_at)`); `FS:1096-1097, 1184` (scan cap 50); `FS:1087-1119`.
- **Problem:** (a) Every event edit bumps `updated_at`, which resurfaces the event at the top and moves it across the keyset between pages, so it shows twice or is skipped. (b) Only the 50 newest eligible events are ever merged. `ORIGIN`-scope events from every same-origin community worldwide count toward that cap, so older events within the 7-day window silently never appear. (c) The EVENTS module rollout/extended gating is not applied, so event refs show in extended communities where EVENTS is disabled.
- **Positive:** events are referenced, not duplicated (no `feed_posts` rows; hydrated through `EventsApi.eventSummaries`), as the design requires.
- **Fix:** Sort by immutable `published_at`. Push the cursor into the events query (`WHERE (sort_ts,id) < (?,?) LIMIT page+1`) instead of a fixed 50. Check `context.moduleEnabled("EVENTS")`.
- **Tests:** editing an event does not reorder or duplicate it; 60 eligible events all appear across pages; EVENTS disabled means no refs.

###### F-16 Community feed query cannot use an ordered index scan
- **Location:** `FS:1060-1076`; `MIG/V63:20-22`.
- **Problem:** FOR_YOU orders by a computed `flag` from a LEFT JOIN on views. The audience predicate is a 4-way OR (SINGLE, SELECTED EXISTS, ALL_SAME_ORIGIN, ALL_SAME_CURRENT_COUNTRY). Postgres must gather every matching post in the community's audience and sort it for each page, so cost grows linearly with community size. The keyset predicate on `flag` is also non-sargable.
- **Fix:** Use a two-phase query: keyset-scan `ix_feed_posts_community_published` (UNION ALL per audience branch, each with its own index and LIMIT), then apply the unseen-first ordering only within a bounded window. Or materialise a `feed_post_audience(community_id, published_at, post_id)` fan-out table populated on publish and targeting changes.
- **Tests:** EXPLAIN-based test or benchmark at 100k posts showing an index scan and bounded rows.

###### F-17 Authorization fan-out: about 20 queries per `context()`, plus an advisory lock in a write transaction on reads
- **Location:** `CAPS:207-226` (one `feature_flags` query per module, 15 modules); `CAPS:70-95`; `BS:388-398` (`previewPersonalFeature` is `@Transactional` and takes `pg_advisory_xact_lock` on every read gate for SECONDARY communities).
- **Problem:** Every feed page, post detail, reaction and comment re-runs this. `ReadGate` memoises within one request only. `myAccess` multiplies it by the number of memberships.
- **Fix:** One query for all module flags (`WHERE flag_key = ANY(?)`), a short-TTL cache of `CommunityContext`, and a read-only preview without the advisory lock.
- **Tests:** a query-count assertion on `communityFeed`.

###### F-18 `GET /feed/authors?ids=` leaks profile data for arbitrary users, unbounded
- **Location:** `FeedController.java:302-308`; `identity/.../IdentityApiImpl.java:37-58`.
- **Problem:** Returns origin country, current country, city, bio and account status for any id list, with no size cap, no block filter and no privacy-setting check. Enables enumeration and a large `IN` list DoS. `FeedItem.author` embeds the same summary.
- **Fix:** Cap the list (e.g. 100). Return a minimal public author view (id, username, displayName, avatar). Filter blocked pairs and respect privacy settings.
- **Tests:** more than 100 ids gives 400; a blocked user is omitted; no country, city or status fields in the response.

###### F-19 Following/author feeds: follow cap and short/empty pages
- **Location:** `social/.../SocialService.java:227-229` (newest 1000 follows only), `FS:1285-1286` (then capped to 500); `FS:1299-1306, 1329-1337` (SQL pages by author; audience filtering happens afterwards in `toItems`).
- **Problem:** Users following more than 500 accounts never see the older-followed ones. Pages can come back short or empty while `nextCursor` is still set (the reels path already had this bug and was fixed in SQL), and clients may stop paginating.
- **Fix:** Join `user_follows` in SQL instead of an `IN` list. Push audience eligibility into SQL (readable community set), or loop until `limit` eligible items are found.
- **Tests:** following 600 accounts includes posts from the 600th; ineligible posts do not cause empty pages.

###### F-20 Users can leave their default community
- **Status:** fixed 2026-12-05 (see the decision log).
- **Location:** `CS:225-243` (no `requireNotDefault`), compared with `CS:320-323, 373-378` (removeMember guards it).
- **Problem:** Leaving clears `default_community_id`. The user then has no free posting community and may have no active community. This is inconsistent with the admin-removal guard and with rule 1/2.
- **Fix:** Reject leaving the PRIMARY membership with 409 `DEFAULT_COMMUNITY_REQUIRED`. The default changes only through a country change.
- **Tests:** leaving the default gets 409; leaving a secondary community works.

##### P3

- **F-21 Redundant indexes.** `MIG/V63:32-33` `ix_user_content_views_user_type_content` duplicates the PK `(user_id,content_type,content_id)` (`MIG/V1:883`). `ix_feed_posts_community_created` (`V1:759`) is now largely redundant with `ix_feed_posts_community_published`. Both add write amplification. Fix: drop them in a new migration after checking `pg_stat_user_indexes`.
- **F-22 View tracking accepts unvalidated content.** `FS:1458-1469` validates only `FEED_POST`. Any other `content_type` (e.g. `EVENT`, which the mobile client sends from `home-feed-screen.tsx:420`) with any UUID is upserted. Fix: validate per type through the owning module API, or allowlist `FEED_POST`/`EVENT` and check existence.
- **F-23 Legacy/v10.17 publishing guards.** `POST /feed/posts` with `postType=COMMUNITY_HELP` inserts a DRAFT (`FS:289-299`) with no `community_help_posts` row and never publishes it, leaving orphan drafts. The §3.4/§6.2 guard (HELP category must be `post_type=GENERAL`; reject COMMUNITY_HELP for new HELP posts) is not implemented. Fix: reject COMMUNITY_HELP/POLL on `/posts`; validate the category-code to post-type mapping.
- **F-24 Share counter inflatable.** `FS:1540-1552` inserts a `post_shares` row per call with no dedupe or rate limit. Fix: dedupe per (user, post, target, day) or rate-limit.
- **F-25 Features absent.** Repost/quote is not implemented; "share" only increments a counter. There is no saved-posts listing (only save/unsave). There is no ranking (FOR_YOU = unseen-first then chronological) and no aggregated multi-community feed. See the status table.
- **F-26 CreateSheet not taxonomy-driven (design §5.4 deviation).** `diasporum-mobile/src/shared/components/create-sheet.tsx:43-83` is hardcoded (Post, Event, Business, Ad) and has no Reel entry. Categories are chosen inside the composer (`create-post-screen.tsx:155-283` honours `categoryCode`). This is a documented design change; mark the design as superseded or implement it.
- **F-27 Mobile broadcast hint is wrong.** `create-post-screen.tsx:216-231` says ALL_SAME_ORIGIN posts go to "every community you've joined". The backend broadcasts to **all** communities of that origin (`FS:1070-1073`), so users over-share unknowingly. Fix the copy.
- **F-28 use-feed community-switch race.** `diasporum-mobile/src/features/feed/hooks/use-feed.ts:237-254`: both the "community changed" and "initial load" effects fire on a switch (double fetch). An in-flight *append* from the old community appends its items and cursor into the reset state (`:111-126`) until the queued refresh replaces them. Fix: tag requests with communityId and drop stale responses.
- **F-29 FOR_YOU keyset repeats.** A post viewed after page N moves to the `flag=1` segment and is served again later (`FS:1024-1076`). The client dedupes by `sourceId` (`use-feed.ts:116-118`), so the effect is mostly cosmetic. Fix: snapshot the view set or encode a "session start" timestamp in the cursor.
- **F-30 myPosts total mismatch.** `FS:1365-1392`: `total` counts every PUBLISHED post the author wrote, but items pass the audience gate (`toItems(...,null)`). Posts in communities the author left are counted but not shown.
- **F-31 Dead/misleading helper.** `CommunityController.java:54-59` `me()` resolves the actor through a Google external identity and is unused. Remove it.

---

#### 3. Feature implementation status (area)

| Feature | Status | Notes |
|---|---|---|
| Auto-assign default community | Partial | Pair community only; triggered by client `/onboarding/complete`, not registration (F-12) |
| Join any community / discover | Partial | Catalogue browseable; join/view limited to same origin (F-3) |
| Multiple memberships, no cap | Implemented | |
| Active-community switching | Implemented | Entitlement-gated for secondary (free by config) (F-13) |
| Premium-only posting to non-default | Missing | Free by default, many bypasses (F-1, F-2, F-4–F-6) |
| Community feed (per community) | Implemented | Perf concerns (F-16, F-17) |
| Aggregated feed across joined communities | Missing | Only per-community + following |
| Following feed | Partial | 500-follow cap, short pages (F-19) |
| Cursor pagination | Implemented | Keyset; FOR_YOU repeats (F-29); event key unstable (F-15) |
| Multi-community targeting (SELECTED/ALL_*) | Partial | Charging/audience inconsistencies (F-11) |
| Threaded replies | Implemented (1 level) | DB-enforced depth; block filtering missing (F-14) |
| Reactions | Implemented | 5 keys, trigger-maintained counts, deduped notifications |
| Reposts / quotes | Missing | Share = counter only |
| Polls (vote integrity, double voting) | Implemented | PK + trigger + advisory locks; change/withdraw always allowed while open (V59, deliberate). Creation not billed (F-2) |
| Questions | Partial | Only as `QUESTIONS` category; no Q&A semantics (accepted answer etc.) |
| Community Help | Implemented (legacy) | OFFER unbilled (F-2) |
| Hashtags | Implemented | |
| Visibility/audience controls | Partial | COUNTRY scope bypass (F-7) |
| Reporting | Partial | Posts only; no triage queue |
| Moderation / removal / mutes | Missing | No queue, no HIDDEN/REMOVED, no mute writes (F-9) |
| Notifications (comment/reply/reaction/follow) | Implemented | Block-aware, deduped, preference-aware, outbox realtime |
| Ranking | Missing | Unseen-first chronological only |
| category_code taxonomy (V62) | Implemented | Column, seeds, `findCategoryByCode`, admin immutability, mobile filter bar |
| EVENT_REFERENCE in feed | Implemented | By reference via `EventsApi`; no duplication; issues F-15 |
| Jobs/Property/etc. in feed | Implemented as categories | Feed posts with JOB/PROPERTY/… category; no references to legacy listing tables (per design) |
| CreateSheet from taxonomy | Not as designed | Hardcoded; categories chosen in composer (F-26) |
| Community chat / Rooms | Missing | `communitychat` module is a shell; mobile Rooms screen is a placeholder |
| Billing subscriptions (prepaid/manual) | Partial | Manual bank-transfer only; PAUSED/PAST_DUE entitled (F-5) |

#### 4. Severity counts

- P0: 2 (F-1, F-2)
- P1: 7 (F-3 … F-9)
- P2: 11 (F-10 … F-20)
- P3: 11 (F-21 … F-31)
- Total: 31

#### 5. Suggested order of work

1. F-1, F-2, F-4, F-5: one "premium posting gate" change in `FeedService.createPost` (all types) plus a billing premium check and a V65 migration that removes the `unconfiguredFree` posting rules.
2. F-6 (country-change cooldown), F-7 (COUNTRY scope), F-8 (sponsored edit lock).
3. F-3 (open joins/reads across origins), only after step 1.
4. F-9 moderation surface; then the P2 performance work (F-16, F-17) before launch-scale data.

## Appendix C — Payments, billing, events, shop (PAY-)

### Diasporum money audit: payments, billing, ticketing, shop, ads

- **Scope:** backend modules `payments`, `billing`, `events` (ticketing), `shopmarketplace`, `ads` (ad payment path only); mobile `src/features/{events,shop,billing,business}`.
- **Audited:** branch `feat/social-layer` @ f577e34, 2026-12-04. Read-only.
- **Method:** every finding below was checked by reading the cited code. Line numbers refer to that commit.
- **Paths:** `B` = `diasporum-backend/src/main/java/com/diasporum/backend`, `M` = `diasporum-backend/src/main/resources/db/migration`, `T` = `diasporum-backend/src/test/java/com/diasporum/backend`.

---

#### 1. Executive summary

The shop marketplace payment core is the most mature part of the money code:
- double-entry ledger;
- hold, release, reserve and transfer flow;
- signed and deduplicated webhooks;
- idempotent refunds per logical key;
- DB-configured routing in the `payments` module.

Ticketing is careful too:
- guarded inventory updates;
- re-entrant fulfilment;
- webhooks that are verified and then re-fetched from Stripe.

The money layer is still **three separate, incompatible payment stacks**, plus a manual ledger for ads:

| Domain | Port | Provider selection | Capability table | Ledger |
|---|---|---|---|---|
| Subscriptions (billing) | `billing/.../PaymentProvider` | DB (`payment_provider_country_capabilities`, V35) | V35 | none (orders/payments rows only) |
| Tickets (events) | `TicketPaymentGateway` | **hard-coded `"STRIPE"`** | none | `ticket_organiser_ledger` (single-entry, organiser side only) |
| Shop (shopmarketplace + payments) | shop `PaymentProvider` + payments `PayoutRailAdapter` (empty marker) | DB routes (V41), but downstream refund/transfer/webhook code uses "first available adapter" | `payment_provider_capabilities` (V41) | `marketplace_ledger_entries` (double-entry) |
| Ads | none | none: admin records manual deposits | none | `ad_campaign_budget_ledger` |

Against the owner's target architecture:

| Target | Status |
|---|---|
| RevenueCat | Absent |
| Apple IAP / Google Play | Seeded as config rows only |
| ArifPay / Chapa | Seeded as config rows only; no adapter |
| Ticket payments | Stripe-only and hard-coded |
| Ad payments | No payment integration |
| Shippo | Integrated, but label costs are paid by the platform and never recovered |
| Subscriptions | Purchasable only by manual bank transfer with admin proof verification |

**Counts:** P0 = 1, P1 = 11, P2 = 17, P3 = 11 (40 findings).

---

#### 2. Findings

##### P0

###### P0-1 Shippo labels are bought on the platform account with no cost capture, and the client chooses the rate
- **Location:**
  - `B/shopmarketplace/internal/application/SellerOrderService.java:375-403` (`buyLabel`)
  - `B/shopmarketplace/internal/infrastructure/shippo/ShippoShippingProvider.java:117-140` (`purchaseLabel`)
  - `ShopProperties.Shippo(apiToken, ...)`: one platform-wide token.
- **Problem:**
  - Every label is purchased with the platform's Shippo token.
  - `purchaseLabel` returns `costMinor=null` and `currency=null` (line 131). `shipping_labels.label_cost_minor` is therefore always NULL.
  - No ledger entry is posted, and nothing is deducted from the seller's earnings.
  - The buyer's shipping fee (`seller_orders.shipping_amount_minor`) goes entirely to the seller inside `seller_net_amount_minor`, less commission.
  - `rateId` is a raw client value. It is never checked against the rates returned by `labelRates` for that shipment, so any Shippo rate object id the platform account created is accepted.
  - Shipment parcels (weight and dimensions) and the shop origin address are both seller-controlled.
- **Failure scenarios:**
  1. Every Shippo-labelled order loses the label cost to the platform. Sellers also keep the buyer-paid shipping.
  2. Abuse: a seller makes a cheap self-purchase from a second account. They then buy the most expensive express or international rate, or a rate id from a heavier parcel or another shipment, and ship personal goods on the platform's account. Their only cost is the commission on the cheap item.
- **Recommended fix:**
  1. Persist the rate amount and currency from the Shippo transaction (`rate.amount`, `rate.currency`).
  2. Validate that `rateId` belongs to a Shippo shipment the backend created for this `shipment_id` (store the rates returned by `labelRates`, with a TTL).
  3. Post a ledger entry `LABEL_PURCHASE`: DR `SELLER.PENDING`/`PAYABLE`, CR `PLATFORM.CASH`. Alternatively, charge the label against the shipping fee collected.
  4. Cap the label rate at the shipping fee the buyer paid unless the seller has a positive balance.
  5. Reverse the entry when a void is confirmed.
  6. Optionally support per-seller Shippo accounts.
- **Dependencies:** a new ledger event type (DB CHECK list in V42); a `shipping_rate_quotes` table, or reuse of `shipping_rate_snapshots` if one exists.
- **Tests needed:**
  - a label with a foreign rate id is rejected;
  - the label cost is debited from seller earnings;
  - a void reverses the debit;
  - an over-cap rate is rejected;
  - a Shippo adapter unit test with a stubbed HTTP server (none exists today).

##### P1

###### P1-1 A user can pick any billing country, getting another country's price and payment rails
- **Location:**
  - `B/billing/internal/application/BillingCheckoutService.java:245-256` (`resolveBillingCountry`)
  - `B/billing/internal/api/rest/BillingCheckoutController.java:268-272`, `:310`
- **Problem:**
  - `countryId` comes from the request. It overrides the profile's current country; the only check is that the country is active.
  - Prices, currency and providers then resolve for that country.
  - The mobile client sends back the server-resolved `view.countryId` (`diasporum-mobile/src/features/billing/screens/checkout-screen.tsx:115`), but the API accepts any id.
- **Failure scenario:** a UK resident requests options and checkout with Ethiopia's `countryId`, buys the ETB-priced plan through ET bank transfer, and gets identical entitlements (by design they are "identical whichever channel paid"). This is direct revenue loss through price arbitrage.
- **Recommended fix:**
  1. Derive the billing country server-side from a verified source (profile country locked after KYC, or app-store storefront country / RevenueCat `store_country` for IAP).
  2. Allow an override only for admins, or when it equals the profile country.
  3. Record the billing country on the subscription.
  4. Have entitlement checks or a periodic job flag mismatches.
- **Dependencies:** identity's verified-country source; the RevenueCat integration (P1-9).
- **Tests needed:** a checkout with a foreign `countryId` → 403 / `BILLING_COUNTRY_MISMATCH`; options ignore the override.

###### P1-2 A cross-plan switch carries the remaining paid time over 1:1 (buy a cheap year, upgrade for one month)
- **Location:**
  - `B/billing/internal/application/BillingCheckoutService.java:338-355` (any different plan → new INCOMPLETE row)
  - `B/billing/internal/application/BillingSubscriptionService.java:98-120` (`anchor = previous.currentPeriodEnd()`)
  - `B/billing/internal/infrastructure/persistence/BillingPurchaseRepository.java:224-232` (`current_period_end = GREATEST(anchor, now) + term`)
- **Problem:** when a prepaid subscriber buys a *different plan*, the new plan's term is stacked on top of the unexpired time of the old plan. No proration or value conversion happens.
- **Failure scenario:** buy Basic yearly (cheap), then buy Premium monthly. The result is Premium for about 13 months. Revenue loss, repeatable by any user.
- **Recommended fix:**
  - Carry over time only for the same plan (arrangement switch).
  - For a plan change, convert the remaining value pro rata (remaining days × old daily price ÷ new daily price), or start the new term at `now` and refund or credit the old plan's remaining value.
- **Dependencies:** price-per-day data on `billing_plan_prices`.
- **Tests needed:** upgrade and downgrade carry-over math; a same-plan arrangement switch keeps its time.

###### P1-3 Cancelling an event triggers no refunds and does not block organiser payouts; deleting an event with paid tickets is allowed
- **Location:**
  - `B/events/internal/application/EventService.java:806-827` (`cancel`: sets `cancelled_at` and notifies, nothing else)
  - `B/events/internal/application/EventService.java:831-846` (`delete` counts only RSVPs; ticket purchases create no RSVP)
  - `B/events/internal/application/ticketing/OrganiserPayoutService.java:103-117` (`eligibility` ignores `cancelled()`)
  - `B/events/internal/application/ticketing/OrganiserPayoutService.java:145-202` (`request`)
  - `B/events/internal/application/ticketing/TicketRefundService.java:86-97` (a buyer request on a cancelled event is `BUYER_REQUESTED` → PENDING → the organiser must approve)
  - `TicketRefundService.java:47` (`FEE_RETURNING` excludes `BUYER_REQUESTED`)
- **Problem:**
  - Paid tickets on a cancelled event stay VALID. Refunds happen only if the organiser refunds order by order (`createByOrganiser` takes a single orderId).
  - Buyer self-service requests on a cancelled event wait for the organiser's approval, and the buyer loses the service fee.
  - Payout eligibility still opens at `ends_at + payout_delay_days`.
  - Pending refunds are not subtracted from the available balance.
  - An event with sold tickets can be soft-deleted before it starts (no ticket check), which orphans the tickets.
- **Failure scenario:** an organiser sells tickets, cancels the event, ignores the refund requests and requests a payout of the full balance. Only the manual admin approval stands between the organiser and the buyers' money. Chargebacks then land on the platform (see P1-5).
- **Recommended fix:**
  1. On cancel, enqueue `EVENT_CANCELLED` refunds for every paid order: a job that batches and is idempotent per ticket.
  2. Block payouts (`PAYOUT_BLOCKED_EVENT_CANCELLED`) while the event is cancelled and unrefunded tickets remain.
  3. Subtract open refunds (PENDING/APPROVED/PROCESSING) from `availableBalance`.
  4. Block `delete` while `issued_tickets` or unpaid orders exist.
  5. Auto-approve buyer requests on cancelled events and return the fee.
- **Dependencies:** none.
- **Tests needed:**
  - cancel → refunds queued and processed;
  - payout refused on a cancelled event;
  - delete refused with sold tickets;
  - available balance net of pending refunds.

###### P1-4 Shop chargebacks do not hold seller earnings; the platform absorbs them
- **Location:**
  - `B/shopmarketplace/internal/application/PaymentService.java:205-228` (`onDispute` inserts `marketplace_disputes` with no `seller_order_id`)
  - `B/shopmarketplace/internal/application/OrderLifecycleService.java:330-332` (the release query only blocks on disputes `WHERE d.seller_order_id = seller_orders.id`)
- **Problem:**
  - A Stripe chargeback opened during the hold window does not stop `releaseDueEarnings`. The seller is paid out while the platform is debited (`DISPUTE_LOSSES`).
  - Recovery is "policy, not automatic" (system-design §7). There is no automatic reversal, no receivable, and no freeze on the seller's further payouts.
- **Failure scenario:** a fraudulent seller and buyer pair (or friendly fraud) charges back after delivery but inside the hold. Earnings are released and transferred, and the platform loses the order value plus the dispute fee.
- **Recommended fix:**
  1. On `charge.dispute.created`, link the dispute to every seller order of the payment (or pro-rate it).
  2. Freeze release of those seller orders.
  3. If already transferred, post a seller receivable and either attempt a transfer reversal or net it from future payouts. Make the policy configurable per market.
  4. Handle `charge.dispute.funds_withdrawn` / `funds_reinstated`.
- **Dependencies:** a policy decision (market setting).
- **Tests needed:** a dispute during the hold blocks release; a dispute after transfer creates a receivable or reversal; a won dispute releases the hold.

###### P1-5 Ticket payments have no dispute or chargeback handling at all
- **Location:** `B/events/internal/application/ticketing/TicketPaymentWebhookService.java:108-119`. `charge.dispute.*` events fall through to `IGNORED`.
- **Problem:**
  - Disputes on ticket charges are never recorded.
  - Organiser payouts are not held, the organiser ledger is never debited, and the ticket stays VALID, so a disputed buyer can still attend.
- **Failure scenario:** a buyer charges back after the event (or after the organiser's manual payout). The platform loses the ticket price plus Stripe's dispute fee with no trace in the ticket ledger.
- **Recommended fix:**
  - Handle `charge.dispute.created` and `charge.dispute.closed`: create `ticket_disputes`, invalidate the tickets, debit `DISPUTE` against the organiser ledger, and hold payouts while disputes are open.
  - Credit the ledger back when the dispute is won.
- **Dependencies:** a new table and entry type (DB CHECK on `ticket_organiser_ledger.entry_type`).
- **Tests needed:** signed dispute webhook → ledger debit, ticket invalidated, payout blocked; won → reversed.

###### P1-6 No central payment abstraction: three ports, two capability models, duplicated Stripe client and webhook code
- **Location:**
  - **Events:**
    - `B/events/internal/application/ticketing/TicketPaymentGateway.java:13` (`PROVIDER_KEY = "STRIPE"`)
    - `B/events/internal/infrastructure/stripe/StripeHttp.java:72-77` (its Javadoc says it "Mirrors the shop's provider client (which is module-internal and cannot be imported)")
    - `B/events/internal/infrastructure/stripe/StripeWebhookVerifier.java:216-260`
  - **Shop:**
    - `B/shopmarketplace/internal/infrastructure/ProviderHttp.java`
    - `B/shopmarketplace/internal/infrastructure/stripe/StripePaymentProvider.java:224-267` (a second copy of the v1 signature verification)
  - **Billing:** `B/billing/internal/infrastructure/integration/PaymentProvider.java` with its own `payment_provider_country_capabilities` (`M/V35`).
  - **Payments module:**
    - `payment_provider_capabilities` (`M/V41`)
    - `PayoutRailAdapter` (`B/payments/internal/application/PayoutRailAdapter.java:134-142`) has no payout method at all; it is a marker.
    - `PaymentsService.requireSellerPayee` (`PaymentsService.java:229-233`) only supports `MARKETPLACE_SELLER`.
- **Problem:**
  - Provider choice is DB-driven for billing and shop, but **hard-coded for tickets** and **absent for ads**.
  - There is no "transaction type" dimension (subscription / ticket / ad / shop) in any routing table.
  - Stripe HTTP, error mapping and signature verification are duplicated. Each copy has subtly different failure classification (P2-1).
  - Two webhook endpoints and secrets serve the same Stripe account.
  - Two capability tables model the same `payment_providers` registry with different semantics.
- **Failure scenario:**
  - Ethiopian tickets, ads or shop payments via ArifPay/Chapa cannot be added without writing a third or fourth integration per module.
  - Fixes to Stripe handling (for example, 5xx classification) must be applied three times and drift.
- **Recommended fix:** promote `payments` to the single money module.
  - Add a `PaymentsApi.collect(...)` / `refund(...)` / `webhook` surface with adapters (Stripe, Stripe Connect, ArifPay, Chapa, RevenueCat as an entitlement source).
  - Make routing `(transaction_type, market country, buyer country, currency, method) → provider account`.
  - Keep one webhook ingress per provider that dispatches by object type to the owning module through events.
  - Migrate billing's V35 capabilities into V41 `payment_provider_capabilities` with a `transaction_type` column.
  - Retire `events/.../StripeHttp`.
- **Dependencies:** an ADR update (ADR-001 already anticipates "billing and events may adopt the same model later"); ArchUnit-allowed dependencies events/billing/ads → payments.
- **Tests needed:**
  - a routing matrix test per transaction type and country;
  - a contract test suite every adapter must pass (signature, idempotency, uncertain vs definite failures).

###### P1-7 Ethiopia rails (ArifPay, Chapa) are not implemented in any domain
- **Location:**
  - `M/V36__country_billing_seeds.sql:35-38`, `:151-158` (CHAPA and ARIFPAY rows `is_active=false`, `"adapter":null`)
  - `diasporum-backend/docs/shop-payments/provider-capability-matrix.md` §"Implementation status": Chapa adapter "none".
  - No Java code references ArifPay or Chapa (grep).
- **Problem:**
  - ET users can buy subscriptions only by manual bank transfer.
  - ET tickets would go through Stripe (if the organiser chooses ETB, Stripe collection from Ethiopian methods such as telebirr or CBE is not offered).
  - ET shop sellers are refused (no payout route).
  - ET ads have no payment path.
- **Recommended fix:**
  - Implement collection adapters for Chapa and ArifPay behind the central abstraction (P1-6): initialize, verify via re-query, refund, and HMAC webhooks (`x-chapa-signature`; ArifPay's notify URL + verify API).
  - **Do not assume split or payout capability**: model ET seller and organiser payouts as manual or treasury payouts (the `marketplace_payouts` BLOCKED → manual-completed flow) until verified.
- **Dependencies:** P1-6; commercial and compliance confirmation (capability matrix open questions 7–8).
- **Tests needed:** adapter contract tests with a stub server; routing: ET buyer + ETB → Chapa/ArifPay, never Stripe.

###### P1-8 Subscriptions: no RevenueCat or app-store billing; bank transfer is the only purchasable channel (App Store and Play policy risk)
- **Location:**
  - `B/billing/internal/infrastructure/integration/ManualPaymentProvider.java` (the only adapter)
  - `M/V36__country_billing_seeds.sql:101-117` (APPLE_IAP and GOOGLE_PLAY "Configuration only — no receipt-validation adapter")
  - `diasporum-mobile/package.json` (no `react-native-purchases`)
  - `diasporum-mobile/src/features/billing/screens/{checkout,payment-instructions}-screen.tsx`
- **Problem:**
  - Digital subscriptions sold inside the iOS and Android apps must use IAP / Play Billing (App Store Guideline 3.1.1; Play Payments policy), apart from regional exceptions.
  - Today the app shows bank details and collects transfer proofs for a digital subscription.
  - There is no webhook ingestion for billing: `billing_webhook_events` (V1) is unused, and no billing controller accepts provider callbacks.
  - Recurring subscriptions would never expire, because `expireElapsedPrepaidTerms` only touches PREPAID (`BillingPurchaseRepository.java:265-269`).
- **Failure scenario:** app review rejection or removal. Alternatively, the subscription revenue model cannot launch globally.
- **Recommended fix:**
  1. Integrate RevenueCat. The mobile SDK purchases.
  2. The backend receives RevenueCat webhooks (Authorization header secret) and re-fetches `GET /subscribers/{app_user_id}` as the source of truth.
  3. Map RevenueCat entitlements to `billing_subscriptions` rows (`provider_key=REVENUECAT`, `provider_billing_id=original_transaction_id`), with event-id dedup and out-of-order protection (`event_timestamp_ms`).
  4. Keep the backend `BillingApi` as the entitlement authority.
  5. Gate manual or Chapa channels to web or where policy allows.
- **Dependencies:** P1-6, P1-1 (storefront country).
- **Tests needed:**
  - RevenueCat webhook replay and out-of-order (EXPIRATION before RENEWAL);
  - re-fetch overrides the payload;
  - entitlement identical across channels.

###### P1-9 Ads have no payment integration; activation depends on admin-recorded manual deposits
- **Location:**
  - `B/ads/internal/application/AdReviewService.java:~100-115` (admin `DEPOSIT` with a free-text reference)
  - `B/ads/internal/application/AdAccess.java:71-95` (`activateOrAwaitPayment`)
  - `B/ads/internal/application/AdCampaignService.java:177-180`, `:203-208`
- **Problem:**
  - The owner wants Stripe (global) and ArifPay/Chapa (ET) for ads. Today an advertiser cannot pay at all.
  - The campaign sits in `PENDING_PAYMENT` until an admin types a deposit amount.
  - There is no reconciliation against real money, and no refund of unspent budget (the comment at line 248: "stays on the ledger for an admin refund").
- **Recommended fix:**
  - Add a Stripe PaymentIntent / Checkout flow (and ET adapters) via the central abstraction.
  - Post `DEPOSIT` from a verified webhook with the provider id as the idempotency key.
  - Automate refund of the unspent balance on cancel or end.
- **Dependencies:** P1-6.
- **Tests needed:** signed webhook → deposit posted once; cancel → unspent refund.

###### P1-10 The shop's downstream money operations ignore the routed provider
- **Location:**
  - `B/shopmarketplace/internal/application/PaymentService.java:42-43`
  - `B/shopmarketplace/internal/application/OrderLifecycleService.java:84-85`
  - (`providers.stream().filter(available).findFirst()`)
- **Problem:**
  - Checkout picks the adapter by the route's `providerKey` (`CheckoutService.java:94-97`).
  - Webhook verification, refunds (`refundSellerOrder`, `refundLatePayment`), transfers, reversals and reconciliation all use whichever adapter happens to be first and available.
  - `payment_provider_accounts.secret_reference` is never read (no Java reference), so every DB provider account maps to the single env-configured Stripe key.
- **Failure scenario:** once a second shop collection adapter exists (for example Chapa for ET), refunds and reconciliation for those payments are sent to Stripe with a Chapa id. Webhooks from the second provider fail verification.
- **Recommended fix:**
  - Resolve the adapter per payment from `marketplace_payments.provider_key` / `provider_account_id`.
  - Resolve credentials per provider account through `secret_reference`.
  - Use one webhook endpoint per provider (path `/webhooks/{providerKey}`).
- **Dependencies:** P1-6.
- **Tests needed:** a two-provider test double; a refund goes to the collecting provider.

###### P1-11 Tickets are hard-wired to Stripe on the platform account; no country or provider routing
- **Location:**
  - `TicketPaymentGateway.java:13`
  - `B/events/internal/application/ticketing/TicketOrderStore.java:219-223` (`byPaymentIntent` filters on the constant)
  - `TicketOrderService.java:156-159`, `:244-246`
- **Problem:**
  - The owner's target is "Stripe for tickets globally, ArifPay/Chapa in Ethiopia, configurable in DB".
  - Today the provider is a compile-time constant. `ticket_fee_configurations` is per country, but provider selection is not.
  - Organiser payouts are entirely manual, with their own `event_organiser_payout_accounts` (raw encrypted bank details). This duplicates the `payee_payout_accounts` model that ADR-001 §8 says events should move to.
- **Recommended fix:**
  - Route ticket collection through the central `PaymentsApi` with `transaction_type=TICKET`.
  - Migrate organiser payees to `payee_payout_accounts` (`payee_type=EVENT_ORGANISER`).
- **Dependencies:** P1-6.
- **Tests needed:** ET event + ETB → local adapter; GB → Stripe.

##### P2

###### P2-1 Stripe 429, 409, and 5xx responses that carry an error code are treated as definite failures; a re-queue can transfer twice
- **Location:**
  - `B/shopmarketplace/internal/infrastructure/stripe/StripePaymentProvider.java:174-188` (`transfer`), `:191-204` (`refund`), `:218-222` (`errorCode`)
  - `B/shopmarketplace/internal/application/OrderLifecycleService.java:1056-1083`, `:1093-1114`
  - Same pattern in `B/events/internal/infrastructure/stripe/StripeTicketPaymentGateway.java:380-383` (refund → FAILED)
- **Problem:**
  - Any `ProviderException` becomes `FAILED` with the Stripe `error.code`.
  - Only a failure code starting with `provider_error_5` is reclassified as uncertain. That covers only 5xx responses *without* an error code.
  - Responses classed as definite include:
    - 429 `rate_limit`;
    - 409 `idempotency_key_in_use` (a concurrent in-flight request);
    - 5xx with a `code`, such as `api_error`.
  - A definite failure releases the reservation. An admin re-queue then bumps the idempotency generation and sends a new key.
- **Failure scenario:** the transfer is executing at Stripe when a retry gets 409 `idempotency_key_in_use`. It is marked definitively failed and the reservation released. The admin re-queues with key `-g1`, and the seller is paid twice.
- **Recommended fix:**
  - Classify by HTTP status: 4xx except 409 and 429 = definite; 409, 429, 5xx and IO errors = uncertain.
  - Before an admin re-queue, look the transfer up at Stripe by `transfer_group` + metadata.
  - Share one classifier across modules (P1-6).
- **Tests needed:** adapter tests with stubbed 409, 429 and 500-with-code responses → uncertain; re-queue refused while the provider shows a transfer.

###### P2-2 A ticket stays VALID while its refund is pending, and finalizing the refund accepts CHECKED_IN (attend, then get refunded)
- **Location:**
  - `B/events/internal/application/ticketing/TicketRefundService.java:150` (only VALID is eligible at request time, but the ticket is not locked)
  - `TicketRefundService.java:324-327` (`finalizeProcessed` sets REFUNDED from `VALID` or `CHECKED_IN` and clears `checked_in_at`)
  - `B/events/internal/application/ticketing/TicketCheckInService.java:276-277` (no check for open refunds)
- **Failure scenario:** the buyer requests a refund (ORGANISER_DISCRETION policy), is scanned in at the door, and the organiser later bulk-approves. The buyer attended and was refunded.
- **Recommended fix:**
  - Put the ticket in `REFUND_PENDING` on request; check-in returns `REFUND_PENDING`. Restore VALID on reject or fail.
  - In `finalizeProcessed`, refuse CHECKED_IN unless `ADMIN_OVERRIDE`.
- **Tests needed:** check-in during a pending refund is refused; an approve after check-in is refused.

###### P2-3 A refund that moves from succeeded to failed is ignored (both modules)
- **Location:**
  - `B/shopmarketplace/internal/application/OrderLifecycleService.java:875` (only REQUESTED or PENDING refunds react)
  - `B/events/internal/application/ticketing/TicketRefundService.java:304-305` (`fail` is guarded by `status='PROCESSING'`)
  - The shop's `PaymentService.onRefund` (`:108-119`) also trusts the payload status instead of re-fetching, unlike every other handler.
- **Problem:** Stripe documents that refunds can go from `succeeded` to `failed` (for example, a closed card account). The ledger shows the money refunded, the buyer never received it, and the ticket or order is marked refunded.
- **Recommended fix:**
  - Accept `FAILED` from `SUCCEEDED` / `PROCESSED`, post `REFUND_FAILED` and flag the case for admin.
  - Re-fetch the refund in the shop handler.
- **Tests needed:** a succeeded→failed webhook reverses the ledger and raises an alert.

###### P2-4 Provider HTTP calls run inside DB transactions that hold row locks
- **Location:**
  - `B/shopmarketplace/internal/application/CheckoutService.java:451-506` → `createOrder` `:662` (Stripe Checkout create inside `@Transactional place`, with `FOR UPDATE` on `checkout_sessions` and `inventory_items`)
  - `OrderLifecycleService.java:688-736` (refund inside `@Transactional refundSellerOrder`, with the seller order locked; also invoked inside `finalizePaid` via `confirmReservations`)
  - `OrderLifecycleService.java:811` (transfer reversal)
  - `SellerOrderService.java:375-394` (Shippo label purchase under `FOR UPDATE`)
- **Problem:**
  - Calls with a 20 s timeout hold hot-row locks (inventory of popular variants), so contention builds.
  - If the transaction rolls back after a provider success, the provider side effect remains:
    - an orphan payable Checkout session;
    - a refund executed but not recorded until a retry inside the 24 h key window;
    - **a Shippo label bought with no record, and a retry buys a second one** (random key `label-{id}-{uuid}`, line 394; Shippo ignores `metadata` for idempotency).
- **Recommended fix:**
  - Use an outbox / two-phase pattern: commit an intent row (REQUESTED), call the provider outside the transaction, then finalize in a new one.
  - Use a deterministic label key and look up an existing transaction before buying.
- **Tests needed:** fault injection, failing after the provider succeeds → no duplicate on retry.

###### P2-5 Shop payment finalization never compares the amount or currency collected with the order; the ticket expiry and cancel paths skip the amount check
- **Location:**
  - `B/shopmarketplace/internal/application/OrderLifecycleService.java:146-175` (posts `ORDER_PAYMENT` with the DB `amount_minor`; `CheckoutStatus` carries no amount)
  - `CheckoutService.java:655-671` (Stripe line items = per-seller-order totals; the stored amount = `session.total_amount_minor`; equality is never asserted)
  - Ticket webhook checks the amount (`TicketPaymentWebhookService.java:130-135`), but `TicketingJobs.java:107-108` and `TicketOrderService.java:289-291` call `confirmPaid` without it.
- **Failure scenario:** a rounding difference between the session-level and per-seller tax or discount leaves the Stripe charge different from the ledger amount. `PLATFORM.CLEARING` silently carries a residual. An idempotency-key reuse with different parameters is caught by Stripe, but there is no defence in depth.
- **Recommended fix:**
  - Return `amount_total` and `currency` in `CheckoutStatus` and refuse (alert) on mismatch.
  - Assert `sum(lines) == total` before creating the session.
  - Move the ticket amount check into `confirmPaid`.
- **Tests needed:** a mismatched amount → payment flagged, not fulfilled.

###### P2-6 A single shop Stripe webhook secret cannot receive both platform and Connect events
- **Location:**
  - `B/shopmarketplace/internal/application/ShopProperties.java:72`
  - `diasporum-backend/src/main/resources/application.yaml:234`
  - `PaymentService.java:97` (`payout.*` from connected accounts), `:96` (`account.updated`)
- **Problem:**
  - Stripe sends connected-account events only to a *Connect* endpoint, which has its own signing secret.
  - With one secret, either the platform events (checkout, refunds, disputes) or the Connect events fail verification. Stripe retries and eventually disables the endpoint.
  - `account.updated` has a pull fallback (`SellerService.java:549`). `payout.*` records do not.
- **Recommended fix:** two secrets or two endpoints (`/stripe` and `/stripe-connect`); the verifier tries each configured secret.
- **Tests needed:** both event kinds are verified.

###### P2-7 Unpaid checkouts can hoard tickets and stock without limit
- **Location:**
  - `B/events/internal/application/ticketing/TicketReservationService.java:87-96` (only holds *not* in checkout are replaced)
  - `TicketOrderService.java:160-170` (the hold extends to the payment TTL)
  - `B/shopmarketplace/internal/application/CheckoutService.java:558-585` (`reserve` per place)
- **Failure scenario:** a script reserves `max_per_order`, creates an order, and repeats. The whole inventory is locked in RESERVED or PAYMENT_PENDING orders for the TTL, rolling, which denies sales (scalping or competitor sabotage).
- **Recommended fix:**
  - Cap live unpaid orders and held quantity per buyer per event or variant.
  - Rate-limit reserve and place.
  - Use a shorter TTL until the PaymentIntent is confirmed.
- **Tests needed:** a second concurrent unpaid order beyond the cap → 409.

###### P2-8 The organiser can change the refund policy after tickets are sold
- **Location:** `B/events/internal/application/ticketing/EventTicketingSetupService.java:122-145`. It needs only `requireManager`, not finance access, and there is no sales check.
- **Failure scenario:** an event is sold as `REFUND_UNTIL_EVENT`, then switched to `NO_REFUNDS` before problems surface. Buyers lose the refund rights they bought under, which is a consumer-law exposure.
- **Recommended fix:**
  - Snapshot the policy onto `ticket_orders` at purchase and evaluate the order's own policy.
  - Or forbid tightening once any ticket is sold.
- **Tests needed:** a policy change after sale does not affect existing orders.

###### P2-9 Fee configuration fails open at zero; refunds and processing fees are absorbed by the platform
- **Location:**
  - `B/events/internal/application/ticketing/TicketFeeConfigs.java:152-156` (no config → zero commission, only a WARN log)
  - `TicketRefundService.java:337-338` (`FEE_REFUND` returns the organiser fee on every refund type, including buyer-requested)
  - `B/shopmarketplace/internal/application/CommissionService.java:43-51` (commission ignores the Stripe processing fee; separate charges and transfers make the platform pay it)
- **Problem:** in an unconfigured country, every ticket sale costs the platform the Stripe fee. Every refund also loses the original processing fee, which Stripe does not return.
- **Recommended fix:**
  - Fail closed (`TICKET_FEES_NOT_CONFIGURED`) for paid tickets.
  - Record provider fees (`balance_transaction.fee`) in the ledger.
  - Make the refund fee policy explicit per market.
- **Tests needed:** unconfigured country → paid ticket checkout blocked.

###### P2-10 There is no platform-side ticket ledger and no provider-statement reconciliation
- **Location:**
  - `B/events/internal/application/ticketing/TicketLedger.java` (organiser-only, single-entry)
  - system-design §5: "Reconciliation against provider statements ... is not implemented"
- **Problem:** cash, Stripe fees, disputes and refunds funded by the platform are invisible. The money in Stripe cannot be reconciled with the obligations to organisers and sellers.
- **Recommended fix:**
  - Extend the double-entry ledger (shop V42 model) to tickets, ads and subscriptions under a shared chart of accounts.
  - Import Stripe balance transactions daily for reconciliation.
- **Tests needed:** a reconciliation run flags an unmatched balance transaction.

###### P2-11 Billing idempotent replay with a different option hands out new-price instructions for the old order
- **Location:** `B/billing/internal/application/BillingCheckoutService.java:145-149`, `:370-395`.
- **Problem:**
  - `reinitiate` reuses the replayed `orderId` and `paymentId` but passes the *new request's* `price` into `initiate`.
  - `ManualPaymentProvider.initiate` prints `command.amount()`, which is the new price, while the order's `total_amount` is the old one.
  - The request is not compared with the stored order (unlike tickets' `IDEMPOTENCY_KEY_REUSED`).
- **Failure scenario:** the customer transfers an amount that differs from the order. The admin verifies the proof (there is no amount check, see P3-6) and activates the old plan's term.
- **Recommended fix:** when the key is replayed, compare `price.id` with `order.plan_price_id` and return `IDEMPOTENCY_KEY_REUSED` on mismatch; always rebuild the instructions from the stored order.
- **Tests needed:** a replay with a different `priceId` → 409.

###### P2-12 The `AUTO_FUND` and `AUTO_APPROVE` dev shortcuts can be enabled in any profile through environment variables
- **Location:**
  - `B/ads/internal/application/AdsProperties.java:28-34`
  - `AdCampaignService.java:186-208`
  - `application-local.yml:72`
  - The shop's `moderation-mode` is similar.
- **Problem:** `DIASPORUM_ADS_FUNDING_MODE=AUTO_FUND` in production posts free `DEPOSIT` ledger rows and serves ads without payment. Nothing ties the flag to the `local` profile.
- **Recommended fix:** refuse startup when `AUTO_FUND` or `AUTO_APPROVE` is set without the `local` or `test` profile.
- **Tests needed:** a context test where prod profile + AUTO_FUND → startup failure.

###### P2-13 Event cancellation refunds go through the buyer flow, without the fee and with organiser approval
This is covered in P1-3. It is listed separately because the fix is independent:
- `requestByBuyer` on a cancelled event should create `EVENT_CANCELLED` refunds, auto-approved, with the fee returned (`TicketRefundService.java:92-96`, `:47`).

###### P2-14 A failed transfer reversal leaves a receivable with no retry or recovery job
- **Location:** `B/shopmarketplace/internal/application/OrderLifecycleService.java:822-827`.
- **Problem:** when a refund succeeds but the reversal fails (for example, insufficient connected-account balance), the record is only marked FAILED and the seller's PAYABLE goes negative. Nothing nets future payouts against it automatically: `queuePayout` computes `due` per seller order, not per seller balance.
- **Recommended fix:**
  - Net negative `SELLER.PAYABLE` from the next payouts (per seller and currency).
  - Retry reversals with backoff.
- **Tests needed:** a negative balance reduces the next transfer.

###### P2-15 Events keep raw bank details encrypted in their own table, contradicting the shop model of provider references only
- **Location:**
  - `B/events/internal/application/ticketing/PayoutAccountService.java:28-36`
  - `B/events/internal/infrastructure/crypto/PayoutDataCipher.java`
  - Contrast system-design §7: "Only provider references ... are stored".
- **Problem:**
  - Two payee models.
  - Raw IBANs and phone numbers sit at rest (AES-GCM with a single env key, no rotation or versioning beyond `v1:`).
  - Admins see clear values in the API.
- **Recommended fix:** migrate to `payee_payout_accounts` with provider-hosted beneficiary onboarding where available. For manual ET payouts, keep the encryption but add key rotation, an audit log on clear-text reads, and dual control on payout completion.
- **Tests needed:** a clear-text read is audited.

###### P2-16 The seller can mark an order dispatched (manual carrier) and auto-confirm then releases funds without proof of delivery
- **Location:**
  - `OrderLifecycleService.java:403-414` (`autoConfirmDeliveries`)
  - `:322-328` (eligible = `dispatched_at + auto_confirm + hold`)
- **Problem:** for MANUAL shipments the tracking number is free text. A seller who never ships is paid after `auto_confirm_delivery_days + payout_hold_days` unless the buyer opens a case in time.
- **Recommended fix:** for untracked shipments, require the buyer's confirmation or a longer window; validate tracking numbers via a carrier or Shippo tracking lookup (`fetchTracking` exists).
- **Tests needed:** an untracked dispatch is not auto-released before the extended window.

###### P2-17 Tracking webhook status can regress out of order (DELIVERED → IN_TRANSIT)
- **Location:** `B/shopmarketplace/internal/application/SellerOrderService.java:576-581`.
- **Problem:** the `UPDATE shipments SET status=?` is guarded only by `status<>'CANCELLED'`. A late TRANSIT event overwrites DELIVERED (`delivered_at` is kept) and `refreshDispatchState` recomputes from it.
- **Recommended fix:** use a status rank and only allow forward transitions, or order by `occurred_at`.
- **Tests needed:** a TRANSIT after DELIVERED does not change the status.

##### P3

| # | Title | Location | Problem / fix |
|---|---|---|---|
| P3-1 | A dispute inquiry is booked as a loss | `PaymentService.java:220-227`, `:241-248` | `charge.dispute.created` posts `DISPUTE_OPENED` even for inquiries (`warning_needs_response`, no funds withdrawn); `warning_closed` → LOST, so the loss is never reversed. Book on `funds_withdrawn` / `funds_reinstated`. |
| P3-2 | Ticket webhook stale reclaim uses `received_at` | `TicketPaymentWebhookService.java:86-88` | A redelivery 10+ minutes after the first receipt can claim a row that is still PROCESSING, so two dispatches run concurrently. Add a `claimed_at` column as the shop does. |
| P3-3 | Shippo webhook token in the query string | `ShopWebhookController.java:126-131` | The secret lands in access and proxy logs. Prefer a path secret plus IP allowlist, or HMAC if Shippo adds signing; redact it in logs. |
| P3-4 | Seller cancel or refund does not restock | `SellerOrderService.java:217-247` | `confirmReservations` decremented `quantity_on_hand`, and cancel never adds a RETURN_RESTOCK movement. Restock on cancel before dispatch. |
| P3-5 | Entitlements are checked by status only | `B/billing/internal/application/BillingService.java:49`, `:198` | No `current_period_end > now()` check, so a prepaid term lapses only when the 15-minute job runs. Add the period predicate. |
| P3-6 | Proof verification has no amount or reference matching | `BillingCountryAdminService.java:203-223` | An admin approves without the system checking the amount, currency or `DSP-xxxx` reference. Add fields to the proof and a mismatch warning. |
| P3-7 | Pricing snapshot stored in the status-history JSON | `TicketFulfilmentService.java:204-206`, `:323-333`; `TicketOrderService.java:165-167` | Refund and fulfilment math depends on the metadata of the first history row. Promote it to `ticket_orders` columns. |
| P3-8 | Missing ticket type → NPE | `TicketOrderService.java:135-138` | `type[0]` is read without a null check, giving a 500. Throw `TICKET_TYPE_NOT_FOUND`. |
| P3-9 | Check-in existence oracle | `TicketCheckInService.java:324-337` | Any event manager can probe codes: a foreign ticket returns 403 and an unknown code INVALID. Scope the lookup by `event_id`. |
| P3-10 | Dashboard-initiated refunds are not reconciled | `PaymentService.java:108-119`; `TicketPaymentWebhookService.java:167-177` | Refunds created in the Stripe dashboard are ignored, so the ledger diverges. Ingest unknown refunds as admin refunds, or alert. |
| P3-11 | Recurring subscriptions never expire and stale orders are never cleaned up | `BillingPurchaseRepository.java:265-269` | Latent: recurring has no adapter yet. INCOMPLETE subscriptions and PENDING orders accumulate. Add expiry and cleanup jobs with RevenueCat (P1-8). |

---

#### 3. Specific questions answered

**One central payment abstraction?** No. There are three ports:
- events `TicketPaymentGateway`;
- shop `PaymentProvider`;
- billing `PaymentProvider`.

There is also a payments `PayoutRailAdapter` marker with no methods. The Stripe HTTP client and v1 webhook verification are duplicated between `events/.../StripeHttp` + `StripeWebhookVerifier` and `shopmarketplace/.../ProviderHttp` + `StripePaymentProvider.verifyWebhook`. See P1-6.

**Ticket or payment records duplicated across modules?** Tickets are not: only events owns `ticket_*`. Payment records are fragmented per domain:

| Domain | Payment records | Webhook events |
|---|---|---|
| Tickets | `ticket_orders` (provider id inline) | `ticket_payment_events` |
| Shop | `marketplace_payments` + `marketplace_payment_transactions` | `marketplace_webhook_events` |
| Billing | `billing_orders` + `billing_payments` | `billing_webhook_events` (unused) |
| Ads | `ad_campaign_budget_ledger` | none |

There are three ledgers with different models.

**Webhook verification and idempotency:**
- **Stripe (both modules):** HMAC-SHA256 `v1`, constant-time compare, 300 s tolerance, verification before persistence, a unique `(provider, event_id)` with claim semantics, and a retry path. Objects are re-fetched, except shop `onRefund` and `onDispute`, which trust the signed payload.
- **Out-of-order delivery:** mostly safe through state guards. The gaps are refund succeeded→failed (P2-3) and tracking regression (P2-17).
- **Shippo:** shared token in the query string (P3-3).
- **Billing:** no webhook ingestion at all.

**Payment completion trusted from the client?** No. The mobile ticket checkout polls until the server says PAID (`events/utils/stripe-payment.ts`, `ticket-checkout-screen.tsx:201-223`). The shop uses hosted checkout with server reconciliation (`order-detail-screen.tsx:23`). The return page reads no data. Billing is completed only by admin proof verification.

**Amounts:**
- Tickets use `BigDecimal` with HALF_UP to currency precision (`TicketMoney`), with `toMinor` set to `UNNECESSARY`. They are correct, though stored at numeric(12,2), so 3-decimal currencies cannot carry sub-units.
- The shop uses `long` minor units with integer truncation (in the seller's favour) and an exact cumulative pro-rata commission give-back.
- No FX.
- Fees: see P2-9.

**Race conditions:**

| Area | Status | Where |
|---|---|---|
| Ticket oversell | Safe: guarded UPDATE | `TicketReservationService.java:26-28`; tested at `T/events/TicketingIntegrationTest.java:249` |
| Shop oversell | Safe: `FOR UPDATE` + available calculation; allocation re-checked at payment | not concurrency-tested |
| Double check-in | Safe: conditional UPDATE | — |
| Concurrent refunds | Serialized by order or seller-order row locks | — |
| Payout double-spend (tickets) | Advisory lock | tested |
| Payout double-spend (shop) | SKIP LOCKED + reservations | — |
| Remaining risks | P2-1 (re-queue double transfer), P2-4 (side effects inside transactions), P2-7 (hoarding) | — |

**State machines:**
- Ticket orders: conditional transitions + history.
- Ticket refunds: PENDING → APPROVED → PROCESSING → PROCESSED / FAILED / REJECTED.
- Organiser payouts: PENDING ⇄ ON_HOLD → PROCESSING → COMPLETED / FAILED / CANCELLED, with DB CHECKs.
- Shop: an order → seller orders → transfers state machine with idempotent transitions.
- Gaps: ticket VALID during a pending refund (P2-2); no ticket dispute state (P1-5).

**Refunds and disputes:** shop refunds are good; shop disputes do not gate payouts (P1-4). Tickets have refunds but no disputes (P1-5). Billing has no refunds (manual returns "UNSUPPORTED").

**Payout gating:**
- **Shop:** hold until delivery + N days. A buyer case holds earnings; a chargeback does not. Payouts need a verified payee and an active, funded route, otherwise they are BLOCKED.
- **Tickets:** event end + delay, a minimum, and manual admin approval with the balance re-checked. Cancellation, disputes and pending refunds are not gated.

**RevenueCat:** missing. **How subscriptions are paid today:** prepaid terms through `BANK_TRANSFER` (`ManualPaymentProvider`). The customer transfers the money and uploads a proof, and a global admin verifies it, which activates or extends the term.

**ArifPay / Chapa:** `payment_providers` rows only (inactive, no adapter); none in shop, ticket or ad code.

**Shippo coverage:**

| Capability | Status | Location |
|---|---|---|
| Rates | Implemented | `ShippoShippingProvider.java:82-115` |
| Label purchase, URL refresh, void | Implemented | — |
| Tracking webhook | Implemented (token auth) | — |
| Tracking poll | Implemented (`fetchTracking`) | — |
| Label cost accounting | Missing | P0-1 |
| Rate validation | Missing | P0-1 |
| Tests | None | — |

The provider abstraction exists (`ShippingProvider`, with `MANUAL` and `SHIPPO`).

**Ad campaigns:** paid by admin-recorded manual deposits, after the advertiser consumes the `AD_CAMPAIGN_CREATE` entitlement (P1-9).

---

#### 4. Test coverage of money flows

| Area | Covered | Missing |
|---|---|---|
| Tickets (`T/events/TicketingIntegrationTest.java`, 16 tests; `StripeTicketAdapterTest`, 5) | concurrent last-ticket reserve; signed webhook per fee model; duplicate delivery IGNORED; bad signatures persist nothing; promo validation; refund ledger immutability; refund policy; payout eligibility, concurrency and re-check; payout account encryption; check-in idempotency; expiry worker reconciling a missed webhook | event cancellation → refunds; disputes; check-in during a pending refund; concurrent refunds; refund succeeded→failed; amount-mismatch path; offline batch conflicts across devices |
| Shop (`ShopPaymentLifecycleIntegrationTest`, 40; `ShopMarketplaceIntegrationTest`, 9) | hold, release and transfer; refunds before and after transfer; idempotent refunds; late payments; allocation failure; webhook retry; uncertain transfer retry; dispute booking; routing guards; DB guards; buyer cases; tax reversal | **real `StripePaymentProvider` (signature, error classification): untested, only `RecordingPaymentProvider`**; concurrent checkouts on the last unit; chargeback holding release; Shippo adapter and label accounting; tracking webhook ordering; Connect webhook secret |
| Billing (`CountryBillingIntegrationTest`, 11; `BillingAdminIntegrationTest`, 2) | options by country; prepaid activation and renewal; recurring blocked; proof verify and reject; repricing keeps terms; idempotent checkout | country spoofing; cross-plan carry-over; replay with a different price; entitlement expiry predicate |
| Payments module | through the shop lifecycle tests (routing, capability, corridor, funding) | non-seller payee types; transaction-type routing (does not exist) |
| Ads | `AdsModuleIntegrationTest`, `AdsPromotedSourcesIntegrationTest` (delivery and targeting) | deposit and funding lifecycle; AUTO_FUND guard |
| Provider sandbox | none: no automated test talks to Stripe or Shippo test mode (`docs/shop-payments/test-report.md` §"Not tested") | contract tests against Stripe test mode in CI (nightly) |

---

#### 5. Feature implementation status

| Domain | Feature | Status | Notes |
|---|---|---|---|
| **Events / tickets** | Ticket types, inventory, holds | Implemented | Guarded UPDATE; tested for concurrency |
| | Promo codes | Implemented | Per-user limits; use returned on expiry |
| | Fee models (buyer, organiser, split) per country | Implemented | Fails open at zero fee (P2-9) |
| | Stripe PaymentIntent checkout + PaymentSheet | Implemented | Hard-coded Stripe (P1-11) |
| | Webhooks (verify, dedup, re-fetch) | Implemented | No disputes (P1-5) |
| | Expiry / reconciliation worker | Implemented | — |
| | Issued tickets + QR | Implemented | — |
| | Check-in (online + offline batch) | Implemented | Pending-refund gap (P2-2) |
| | Refunds (buyer, organiser, admin, late payment) | Implemented | succeeded→failed gap (P2-3) |
| | Event cancellation → mass refund | Missing | P1-3 |
| | Disputes / chargebacks | Missing | P1-5 |
| | Organiser ledger | Partial | Organiser-only, single-entry (P2-10) |
| | Organiser payouts | Partial | Manual admin transfer only; no rails; no cancel or dispute gating |
| | Country / provider routing for tickets | Missing | P1-11 |
| **Shop** | Sellers, shops, products, variants, inventory | Implemented | — |
| | Cart, quote, place, hosted Stripe Checkout | Implemented | HTTP inside transaction (P2-4) |
| | DB-driven collection routing (payments module) | Implemented | Downstream ignores the routed provider (P1-10) |
| | Stripe Connect onboarding + transfers + reversals | Implemented (untested against Stripe) | Error classification (P2-1) |
| | Hold / release / reserve ledger (double-entry) | Implemented | — |
| | Refunds / returns / buyer cases | Implemented | — |
| | Chargebacks | Partial | Booked against the platform; no seller hold or recovery (P1-4) |
| | Non-Connect payout rails (bank, mobile money) | Missing | `PayoutRailAdapter` is an empty marker; payouts BLOCKED |
| | Shippo rates, labels, void, tracking | Partial | No label cost accounting or rate validation (P0-1); no tests |
| | Tax (Stripe Tax calc, filing, reversals) | Implemented (untested against Stripe) | — |
| | Reviews / moderation | Implemented | — |
| | Provider-statement reconciliation | Missing | Internal ledger reconciliation only |
| | FX | Missing | — |
| **Subscriptions** | Plans, prices, country settings, entitlement resolver | Implemented | — |
| | Prepaid terms via manual bank transfer + proof | Implemented | Country spoofing (P1-1); plan carry-over (P1-2) |
| | RevenueCat / Apple IAP / Google Play | Missing | P1-8 |
| | Recurring billing / provider webhooks | Missing | `billing_webhook_events` unused |
| | Refunds | Missing | Manual "out of band" |
| | Business-account subscriptions | Missing | Mobile: "available when business billing launches" |
| **Payment providers** | Stripe (tickets) | Implemented | Separate client copy |
| | Stripe + Connect (shop) | Implemented | Single webhook secret (P2-6) |
| | Stripe (ads) | Missing | P1-9 |
| | ArifPay | Missing | Seed row only |
| | Chapa | Missing | Seed row only |
| | Flutterwave, Paystack, Pesapal, M-Pesa | Missing | Documented as not implemented |
| | Manual bank transfer | Implemented | Billing only |
| | Central provider abstraction / transaction-type routing | Missing | P1-6 |
| | Ads funding | Partial | Admin manual deposits; AUTO_FUND dev flag (P2-12) |

---

#### 6. Suggested order of work

1. **P0-1:** label cost capture and rate validation, before Shippo is enabled anywhere.
2. **P1-1, P1-2:** billing revenue leaks. Both are small, local fixes.
3. **P1-3, P1-4, P1-5:** cancellation, refund and dispute gating of payouts.
4. **P2-1, P2-3, P2-4:** provider failure classification and side effects outside transactions. Do these as part of the shared adapter base.
5. **P1-6:** central payments abstraction with `transaction_type` routing. Then build on it:
   - P1-10 (shop per-payment adapter);
   - P1-11 (tickets);
   - P1-9 (ads via Stripe);
   - P1-7 (Chapa and ArifPay collection; manual payouts in ET);
   - P1-8 (RevenueCat as the subscription source, with the backend as entitlement authority).
6. P2-10: ledger unification and Stripe balance reconciliation.

## Appendix D — Advertising and dating (ADS-, DAT-)

### Diasporum audit: Advertising and Dating (read-only)

Branch `feat/social-layer` (HEAD f577e34), 2026-12-04. I read the code for every finding below. Paths are relative to `c:\PROJECT\DIASPORUM`. Backend Java root is `diasporum-backend/src/main/java/com/diasporum/backend/` and is shortened to `BE/` below.

Priority scale: P0 = security/privacy breach, billing manipulation or money loss. P1 = serious correctness, safety or revenue gap. P2 = significant weakness. P3 = minor.

---

#### 1. Feature implementation status

##### 1.1 Advertising

| Requirement | Status | Evidence / gap |
|---|---|---|
| Campaign name, description | Implemented | `AdCampaignService.normalize` (`AdCampaignService.java:381-443`) |
| Campaign dates (start/end, tz) | Implemented | Schedule validated. Serving enforces `starts_at<=now()<ends_at` (`AdsRepository.java:619`). `AdsJobs.endSchedules` completes ended campaigns |
| Target countries / communities | Implemented | `ad_campaign_targets` + `ad_campaign_targets_viewer()` (V48:124-139), evaluated against the viewer's browsing community (`AdDeliveryService.viewer`, `AdDeliveryService.java:178-188`) |
| Audience (beyond geo) | Partial | Only INTEREST, and only for viewers who opted in. No age, gender or language targeting |
| Budget | Implemented (prepaid) | `budget_limit_minor`, `daily_budget_limit_minor`, served only while funded (`AdsRepository.java:628-633`) |
| Objective | Partial | Stored and validated, but no effect on delivery, optimisation or reporting |
| Status lifecycle | Implemented | DB-enforced transitions + history trigger (V48:221-263) |
| Reporting | Partial | Daily rows per creative/placement/community (`AdsRepository.metrics`). No reach/uniques, no server CTR, no invalid-impression accounting |
| Creative: image | Implemented | NATIVE_CARD/BANNER with assets. Mobile renders the best still image |
| Creative: video | Missing (effectively) | Backend accepts the VIDEO format, but no VIDEO placement exists (V32:98-108 seeds only NATIVE_CARD + one BANNER), so submit fails with `AD_CREATIVE_FORMAT_NOT_PLACEABLE`. Mobile does not render video |
| Creative: carousel / interstitial | Missing (effectively) | Same as video: no placement exists and nothing renders |
| Creative: sponsored feed post | Implemented (with defects) | DEDICATED creatives get a hidden backing post (V54). PROMOTED_CONTENT can boost a FEED_POST (V50). See ADS-02 |
| Extensible creative model | Implemented | `attributes` jsonb + `format` catalogue |
| Pricing: FIXED daily fee | Implemented (with defects) | Rate card FLAT × billable days, snapshotted (`AdCampaignService.java:413-419`). No delivery guarantee. See ADS-06/07 |
| Pricing: CPM | Implemented (with defects) | Cumulative-unit flooring (`AdDeliveryService.spendFor`). Impressions can be forged by clients (ADS-01) |
| Pricing: CPC | Implemented (with defects) | One billable click per viewer per window (`AdDeliveryService.java:121-124`). Can be forged by clients (ADS-01) |
| Delivery rules | Partial | Frequency cap, daily cap, end date. No pacing, no weighting, rotation is `random()` |
| Payment collection (Stripe etc.) | Missing | Funding is only an admin-recorded deposit via REST (`AdReviewService.deposit`). The web console has no deposit UI. No refunds |
| Admin moderation / approval | Partial | REST API complete. Web console approves/rejects whole campaigns only. There is no UI for creative-level review or for deposits/adjustments |
| Advertiser ownership checks | Implemented | `AdAccess.requireOwnCampaign` on every advertiser path (`AdAccess.java:47-53`), with 404 masking |
| Community-aware targeting | Implemented | Uses the viewer's browsing community and `canAccess` (`AdDeliveryService.java:178-188`) |
| Placement rendering on clients | Partial | Mobile renders FEED_NATIVE, EVENTS_NATIVE and MARKETPLACE_NATIVE. FEED_BANNER, JOBS, PROPERTY, VEHICLE, SPARE_BAG and SERVICE are sold but never rendered (ADS-03). Web renders nothing |

##### 1.2 Dating (matchmaking)

| Requirement | Status | Evidence / gap |
|---|---|---|
| Choose one or more communities to discover in | Implemented, but over-broad | The member can pick any same-origin community, membership not required (`PreferenceService.java:68-89`). DAT-02 |
| Community membership does not make a profile visible | Implemented | `matchmaking_user_is_eligible` requires `allow_matchmaking_discovery` (default false), an ACTIVE dating profile and preferences (V23:11-18) |
| Selection controls where the member's own profile is visible | Missing / contradicts V60 | The pool includes all ACTIVE members of a community regardless of their own selection (`MatchmakingRepository.java:247-274`). DAT-03 |
| Location / distance prefs | Implemented | Quantised 0.02° location (`ProfileService.java:199-214`), bilateral `max_distance_km`. Works as a location oracle (DAT-07) |
| Likes / matches | Implemented | Pair advisory locks, mutual-match transaction (`RecordSwipeService.java:39-106`) |
| Messaging only after match | Partial | The match chat opens on match and closes on unmatch/block (V23:67-101). Because discovery exposes `users.id`, the general DM/message-request path is open before any match (DAT-01) |
| Blocking (both directions) | Implemented | Discovery, likes, sent likes, matches, detail and swipe all check `user_blocks` both ways. The block trigger closes the match |
| Reporting | Implemented (with defect) | Match and profile reports go to the shared moderation queue. The profile-report endpoint reveals whether a profile exists (DAT-04) |
| Privacy of discovery projection | Broken | hide-name and blur-photos can be bypassed through the social profile API (DAT-01). Exact age is shown (by design); city follows `show_city` here but leaks through social (DAT-10) |
| Premium restrictions enforced in backend | Partial | The backend consumes billing per swipe (`RecordSwipeService.java:79-89`), but V61 makes MATCHMAKING_INTERACT unlimited. Not-joined communities skip the extended charge (DAT-02). Who-liked-you and rewind are not gated (DAT-11) |
| Verification | Missing | No code path sets `matchmaking_profiles.verification_status='VERIFIED'`, so `show_verified_only` matches nobody (DAT-08) |
| Moderation of dating profiles | Partial | Reports are queued. No dating-specific admin actions (suspend profile, review photos, revoke verification) (DAT-09) |

---

#### 2. Advertising findings

##### ADS-01: Impressions and clicks are reported by the client and can be forged; budgets can be drained by any user in the target audience. P0
- **Location:** `BE/ads/internal/api/rest/AdDeliveryController.java:39-49`; `BE/ads/internal/application/AdDeliveryService.java:34,101-149` (esp. 121-127); `BE/ads/internal/infrastructure/persistence/AdsRepository.java:672-686`; no rate limiter anywhere in `diasporum-backend/src/main/java` (grep for RateLimit/Bucket4j finds nothing).
- **Problem:** `POST /api/v1/ads/impressions|clicks` takes `{campaignId, creativeId, placementCode, communityId}` and counts it if the viewer could *currently* be eligible. Nothing proves the ad was served or rendered: no signed serve token, nonce, serve log or time-on-screen. Eligibility is the only gate, and every member of a targeted community passes it. Specifically:
  - Impressions count up to the campaign's frequency cap, or **50 per viewer per 24h** when no cap is set (`DEFAULT_COUNTED_IMPRESSIONS_PER_DAY`).
  - A click is billable once per window if any impression exists in the bucket (`counter[0]==1 && counter[1]>0`). The window is the advertiser's `frequency_cap_window_hours`, which can be **1h**, giving 24 billable clicks per day per account.
  - Nothing excludes the advertiser, business-account members or brand-new accounts. Nothing detects invalid traffic (IP/device/velocity).
  - `DeliveryResult.billable` tells the fraudster which calls were billed.
- **Failure scenario:** A competitor registers N accounts with origin=ET and current=GB, so they are auto-assigned to "Ethiopians in UK". The script calls `GET /ads/serve` to learn the ids, then for each account posts 50 impressions and 1 click per window. With the V64 default rates ($5 CPM, $0.50 CPC) and N=100: $25/day in CPM charges plus $50–$1,200/day in CPC charges against the victim's prepaid budget. Real users never see the ad, and the reports show fake engagement. The fraudster can also replay the same request without ever calling serve.
- **Recommended fix:**
  1. `serve` should issue a short-lived, single-use HMAC serve token per slot, bound to (viewer, campaign, creative, placement, community, issuedAt). Store its hash in a `ad_serve_events` table with TTL.
  2. Impressions and clicks must present an unconsumed token. Allow one impression per token, and one click per token, only after its impression and a minimum dwell time.
  3. Exclude the advertiser's own user and all business-account members from billing.
  4. Add per-user and per-IP rate limits on `/ads/impressions|clicks`, plus account-age and velocity heuristics that mark traffic invalid instead of billable.
  5. Bill CPC clicks through an invalid-click filter with a delayed posting window, so admins can credit invalid traffic before spend posts.
  6. Stop returning `billable`.
- **Dependencies:** a rate-limiting component (none exists; needs a pom dependency check), a migration for the serve-token table, and a mobile change to send the token (`diasporum-mobile/src/features/ads/services/ads-api.ts`).
- **Tests needed:** impression without token → not counted; replayed token → not counted; click before impression or without token → not billable; advertiser self-impression → not billable; rate limit returns 429; integration test that N forged posts do not move `total_spend_minor`.

##### ADS-02: Sponsored backing posts are published before review, and edits go live with no re-review. P1
- **Location:** `BE/ads/internal/application/AdCampaignService.java:277-291,293-313,333-353`; `BE/feed/internal/application/FeedService.java:334-378` (INSERT `status='PUBLISHED'`, `visibility_scope='COUNTRY'`), `:382-399` (update in place), `:1554-1578` (`requireViewable`: COUNTRY scope skips every community check).
- **Problem:** A DEDICATED creative creates a PUBLISHED `feed_posts` row the moment it is added, while the creative is still DRAFT. Editing an approved creative moves the creative back to PENDING_REVIEW but rewrites the backing post immediately. The feed code comments say posting restrictions, module gates and publication billing "deliberately do not apply". Anyone who has the post id can view it, react, comment, share and save. That includes viewers who were shown the ad (`engagementPostId`), people who saved it, and notification deep links, from any country or community.
- **Failure scenario:**
  - A user muted or banned from posting creates a draft campaign and a DEDICATED creative. They now have a live, unmoderated, unbilled post whose id they can share in DMs or comments.
  - Bait-and-switch: an advertiser gets a benign creative approved and served (viewers receive the post id and save it), then edits it to scam or explicit content. Saved posts, comment threads and shares show the new content at once, while the ad itself is merely "pending".
- **Recommended fix:** Create the backing post as `status='DRAFT'` (or hidden) and publish it only when the creative is APPROVED (`AdReviewService.approve`/`reviewCreative`). On edit, keep serving the last approved snapshot: either version the post (a new post per approved revision) or store pending content on the creative and copy it into the post only on approval. Apply `requireNotPostingRestricted` to the actor at creative save. In `requireViewable`, sponsored posts should be reachable only while their creative is APPROVED and the campaign is not CANCELLED (or open to the author and admins).
- **Dependencies:** FeedApi contract change (publish/unpublish), AdReviewService hooks.
- **Tests needed:** a draft creative's post returns 403/404 to other users; after an approved-creative edit, the old content is still what others see until re-approval; a muted user cannot create a DEDICATED creative.

##### ADS-03: Placements that never render are sold (and FLAT fees charged in full); there is no payment collection and no ops UI for funding or creative review. P1
- **Location:** placements seeded in `diasporum-backend/src/main/resources/db/migration/V32__v10_15_seed_data.sql:98-108`, all `is_active`; offered unfiltered in `diasporum-mobile/src/features/ads/components/placement-selector.tsx:36`; only FEED_NATIVE, EVENTS_NATIVE and MARKETPLACE_NATIVE are rendered (`features/feed/screens/home-feed-screen.tsx:227`, `features/events/screens/events-screen.tsx:377`, `features/shop/screens/browse-screen.tsx:58`). Funding: `BE/ads/internal/application/AdReviewService.java:101-134` (REST only); web console `diasporum-web/app/admin-console/(dashboard)/ads/[campaignId]/page.tsx:72` (approve/reject only when the campaign is PENDING_REVIEW; no deposit, adjustment or creative-review action; `lib/ads/api.ts` has no deposit/adjust/creative calls). FLAT fee is recognised as spend at activation (`BE/ads/internal/application/AdAccess.java:94-96`). Cancel never refunds (`AdCampaignService.java:244-252`).
- **Problem:**
  - (a) An advertiser can buy JOBS/PROPERTY/VEHICLE/SPARE_BAG/SERVICE/FEED_BANNER only. A FLAT campaign then pays the full fee for zero delivery.
  - (b) There is no way to pay. In production a campaign stays PENDING_PAYMENT until someone calls the admin REST API by hand, and `AdsJobs.endSchedules` auto-cancels it at `ends_at` (`AdsJobs.java:44-45`).
  - (c) A creative added to, or edited on, a live campaign goes to PENDING_REVIEW and appears in the review queue (`AdsRepository.java:347-351`), but the console cannot act on it, so it stays pending forever.
  - (d) No refund path for unspent prepaid funds or cancelled FLAT campaigns.
- **Failure scenario:** An advertiser buys a 30-day FLAT JOBS_NATIVE campaign and an admin records a deposit. Spend of 30× the daily rate is recognised and posted to the ledger, with zero impressions.
- **Recommended fix:**
  - Add `is_rendered`/`is_sellable` to `ad_placement_types` (or deactivate unrendered rows via migration). Filter `/ads/placements` and validate on save and submit.
  - Integrate card checkout through `BillingApi`/payments (Stripe, as other modules do), with a webhook that posts DEPOSIT idempotently.
  - Add console screens for deposits, adjustments and creative review.
  - Define and implement refund semantics: prorated FLAT refund for undelivered days, and prepaid remainder on cancel or complete.
- **Dependencies:** payments module capability config (V41-V43), web console work.
- **Tests needed:** submitting with only unrendered placements is rejected; a checkout webhook funds the campaign exactly once; refund ledger entries on cancel.

##### ADS-04: The impression definition is too loose, so normal use over-bills CPM. P1
- **Location:** `diasporum-mobile/src/features/ads/hooks/use-sponsored-slots.ts:39-42,58-70` (the `reported` set is reset on every load and pull-to-refresh); `BE/ads/internal/application/AdDeliveryService.java:126`.
- **Problem:** The client reports an impression "once per slot per load", and every refresh is a new load. The server counts up to 50 per viewer per day per campaign when no cap is set. Industry practice is one impression per served ad instance. The 50/day ceiling turns refresh habits into billable impressions.
- **Failure scenario:** A user pulls to refresh the home feed 40 times a day and the same ad is billed 40 times to one person.
- **Recommended fix:** Tie impressions to serve tokens (ADS-01). Default to a conservative counted cap (e.g. 3–5 per 24h) and a minimum interval between counted impressions for the same viewer/campaign.
- **Tests needed:** a repeated impression in the same serve is not counted; the default cap is enforced.

##### ADS-05: The campaign row lock is taken before eligibility, so any user can lock any campaign. P2
- **Location:** `BE/ads/internal/application/AdDeliveryService.java:109-113`.
- **Problem:** `repository.campaign(id, true)` (`SELECT … FOR UPDATE`) runs for any campaign id a client sends, including other advertisers' DRAFT campaigns, before the eligibility check. The heavy eligibility query (promoted-source visibility, ledger sums) then runs inside the lock. All counting for a campaign is serialised.
- **Failure scenario:** A script posts impressions for a hot campaign in a loop, holding row locks. Legitimate counting queues up, and the advertiser's own edit, submit or pause (which lock the row) stall.
- **Recommended fix:** Run eligibility without the lock first, then lock and re-check only the money columns. Alternatively keep spend in a separate counter row updated with an atomic `UPDATE … WHERE total_spend < limit RETURNING`. Rate-limit first (ADS-01).
- **Tests needed:** concurrency test showing ineligible refs never take the lock.

##### ADS-06: No pacing; FLAT campaigns have no delivery rules; objective is ignored. P2
- **Location:** `BE/ads/internal/infrastructure/persistence/AdsRepository.java:653` (`ORDER BY random()`); `AdCampaignService.java:417-419` (FLAT nulls budget and daily cap).
- **Problem:** Selection is uniform random among eligible campaigns. A prepaid campaign can burn its whole budget in the first hour (no even pacing), and FLAT campaigns get no share-of-voice or impression guarantee for their fee. `objective` does nothing.
- **Recommended fix:** Add even pacing (target spend per hour of remaining schedule). Give FLAT campaigns a guaranteed share or impression goal and report delivery against it. Use weights by remaining budget or pacing deficit.
- **Tests needed:** a paced campaign stays under its hourly target; the FLAT delivery report shows actual vs promised.

##### ADS-07: The fixed fee bills elapsed or unapproved days; PENDING_REVIEW campaigns never expire. P2
- **Location:** `BE/ads/internal/application/AdCampaignService.java:404-416,446-449`; `AdReviewService.java:55-65` (approve does not check `ends_at`); `AdsJobs.java:37-47` (ends only ACTIVE/PAUSED/BUDGET_EXHAUSTED/PENDING_PAYMENT).
- **Problem:** `starts_at` may be in the past (only `ends_at > now` is checked), and the fee counts from `starts_at`. Days spent in review or awaiting payment are billed. A campaign left in PENDING_REVIEW past its end date is never closed, and an admin can still approve it.
- **Recommended fix:** Require `starts_at >= now - small skew` at save and submit. On activation, compute the FLAT fee over `max(starts_at, activation) .. ends_at`, or refund the difference. Have the job move ended PENDING_REVIEW/REJECTED/DRAFT campaigns to CANCELLED, and have approve reject campaigns that have already ended.
- **Tests needed:** approve after `ends_at` returns 409; fee recomputed when activation happens late.

##### ADS-08: AUTO_APPROVE / AUTO_FUND have no production guard. P2
- **Location:** `BE/ads/internal/application/AdsProperties.java:19-34`; `AdCampaignService.java:177-188,198-211`; `application.yaml:257-269` (env-driven).
- **Problem:** `DIASPORUM_ADS_FUNDING_MODE=AUTO_FUND` together with AUTO_APPROVE in any environment gives free, unreviewed ads. It also skips the `AD_CAMPAIGN_CREATE` entitlement. Only a YAML comment warns against it.
- **Recommended fix:** Fail startup when AUTO_* is set outside the `local`/`test` profiles, as the JWT ephemeral-key guard does.
- **Tests needed:** a context test showing a prod profile with AUTO_FUND fails to start.

##### ADS-09: Advertiser-country pricing relies on the self-declared profile country. P2 (documented and accepted in `rate-card-pricing.md`)
- **Location:** `BE/ads/internal/application/AdRateCardService.java:83-87`.
- **Problem:** Changing `profiles.current_country_id` to the cheapest market before saving a campaign re-prices it. Business campaigns use the acting manager's country.
- **Recommended fix:** Price on the business's registered country or the payment-instrument country once checkout exists. Snapshot the pricing country on the campaign, and flag country changes in the last N days.
- **Tests needed:** a pricing-country snapshot exists; business campaigns use the business country.

##### ADS-10: VIDEO, CAROUSEL and INTERSTITIAL creatives are accepted but cannot serve or render. P2
- **Location:** `AdCampaignService.java:55,538-555`; V32 placement seeds; `diasporum-mobile/src/features/ads/components/sponsored-card.tsx` (no video or carousel rendering).
- **Problem:** The advertiser can author these formats, but submit fails unless a placement of that format exists (none does), and the client could not render them anyway.
- **Recommended fix:** Hide these formats until a placement and a renderer exist, or build both.
- **Tests needed:** rejecting unsupported formats at creative save.

##### ADS-11: Budget and daily cap can be overspent by one unit. P3
- **Location:** `AdDeliveryService.java:133-138`; eligibility check `AdsRepository.java:628-633`.
- **Problem:** The check is `total_spend < limit`, followed by adding a whole CPC bid, with no clamp. A CPC campaign with 1 minor unit left is charged a full click.
- **Recommended fix:** Clamp the marginal cost to the remaining budget, or require `remaining >= unit cost` before counting.

##### ADS-12: `DeliveryResult.billable` is returned to clients. P3
- **Location:** `BE/ads/AdsApi.java:38`; `AdDeliveryController.java:40-49`.
- **Problem:** It gives a fraud oracle. Return 204 instead.

##### ADS-13: A deposit or adjustment idempotency-key collision across campaigns is silently dropped. P3
- **Location:** `AdReviewService.java:108-117,128-131`; `AdsRepository.java:721-728` (`ON CONFLICT DO NOTHING`, result ignored).
- **Problem:** Two concurrent deposits on different campaigns with the same key each pass `replayed()` under their own campaign lock. One insert is dropped silently, yet it is audited and reported as successful.
- **Recommended fix:** Check `insertLedger(...).isPresent()` and re-run `replayed()` on empty, or scope the key per campaign.

##### ADS-14: Timezone is validated in Java but used by PostgreSQL. P3 (verify)
- **Location:** `AdCampaignService.java:425-430`; `AdsRepository.java:633,698`.
- **Problem:** Java accepts offset IDs such as `+03:00`/`UTC+03:00`, which PostgreSQL `AT TIME ZONE` reads as POSIX offsets with the sign inverted, shifting daily-budget day boundaries. A Java-valid zone missing from the server's tzdata would make `eligible()` error for every viewer, breaking all ad serving in that placement.
- **Recommended fix:** Accept only region IDs present in `pg_timezone_names` (validate via SQL).

##### ADS-15: Business-account roles and attribution. P3
- **Location:** `AdAccess.java:21` (EDITOR and LISTING_MANAGER may create, submit and cancel campaigns that spend business money); `FeedService.java:335-375` (the backing post's author is the individual manager, not the business); `AdsRepository.java:645-649` (blocks are checked only for individual advertisers).
- **Recommended fix:** Restrict spend actions to OWNER/ADMINISTRATOR (or a dedicated ADS_MANAGER role). Attribute backing posts to the business identity. Apply blocks against business owners and admins too.

##### ADS-16: Tapping promoted property/vehicle/job/service/spare-bag ads may go nowhere. P3
- **Location:** `diasporum-mobile/src/features/ads/utils/ad-destination.ts:18-23,36-46`.
- **Problem:** Those source types have no route. PROMOTED_CONTENT has no required CTA URL, so `kind:'none'`, yet the click is still recorded (and billed under CPC).
- **Recommended fix:** Add routes, require a CTA URL for unrouted source types, and do not record a click when there is no destination.

---

#### 3. Dating findings

##### DAT-01: Discovery leaks real identity; anonymous mode and photo blur can be bypassed in one API call. P0
- **Location:**
  - `BE/matchmaking/internal/domain/MatchmakingModels.java:105` (`PublicProfileView.userId` = real `users.id`), returned by `/discover`, `/likes/received`, `/likes/sent`, `/profiles/{id}` (`MatchmakingController.java:221-272`).
  - `BE/matchmaking/internal/application/RecordSwipeService.java:108-111` (the LIKE notification's `targetId` is the liker's user id).
  - `BE/social/internal/api/rest/SocialController.java:116-120,138-143` with `BE/social/internal/application/SocialService.java:305-318,373-383`.
- **Problem:** `hide_name_until_match` and `blur_photos_until_match` (both default true) are enforced only inside the matchmaking projection. That projection returns the target's platform user id. `GET /api/v1/social/profiles/{userId}` returns `ProfileSummary` (username, displayName, avatarMediaId, bio, city) for any active user, failing only when the target has blocked the viewer. `GET /api/v1/social/profiles/{userId}/avatar/download-url` returns the original avatar. The LIKE notification hands the recipient the liker's id before any match. With that id the viewer can also follow the target or send a general message request (default `dm_permission=INTERACTED_USERS` still allows requests), which bypasses "messaging only after match".
- **Failure scenario:** A user enables dating with a hidden name and blurred photos to stay discreet in a conservative diaspora community. Any other dater, or a script paging `/discover` (no rate limit), collects user ids and resolves each through `/social/profiles/{id}`, getting real name, @username, unblurred avatar and city. The mapping "this named person is on the dating app, age X, religion Y, wants children Z" is then exposed. A LIKE recipient can identify the liker without liking back.
- **Recommended fix:**
  1. Never expose `users.id` in dating DTOs before ACTIVE_MATCH. Use an opaque dating handle, e.g. a random `matchmaking_profiles.public_id` rotated on profile delete, or a per-viewer HMAC token. All dating endpoints (swipe, profile, report, cancel like) should take that handle and resolve it server-side.
  2. Make LIKE notifications reference a like id or that handle, not the user id.
  3. Optionally, make the social profile/avatar/DM endpoints treat people the viewer only knows through dating as strangers.
  4. Add an integration test asserting no dating response for a non-matched viewer contains the target `users.id`.
- **Dependencies:** mobile changes to `swipe-deck.tsx:236`, `browse-grid.tsx:43`, `candidate-profile.tsx:50`, `matchmaking-api.ts` (block uses `/social/blocks/{userId}`, so blocking needs a dating-handle variant), `match-detail-screen.tsx:163`.
- **Tests needed:** discovery, likes and notification payloads contain no user ids; block/report by handle work; after a match the id is revealed.

##### DAT-02: Members can browse dating pools of communities they are not in, which also bypasses extended-community premium. P1
- **Location:** `BE/matchmaking/internal/application/PreferenceService.java:68-89` (any active same-origin community, "Membership is not required"); `MatchmakingAccess.java:31-37`; `MatchmakingRepository.java:146-167,247-274`; billing branch `RecordSwipeService.java:75-89`; V60 header; mobile picker loads the full same-origin catalogue (`diasporum-mobile/src/features/matchmaking/screens/preferences-screen.tsx:289-330`).
- **Problem:** The requirement is to choose "which of *their* communities" to discover in. The platform rule (root AGENTS.md) says content is community-scoped and cross-community access needs the appropriate entitlement (EXTENDED membership is premium). The implementation instead:
  - lets a member select any same-origin community without joining it;
  - shows them its full member pool;
  - bills swipes there to the personal `MATCHMAKING_INTERACT` quota, which V61 makes unlimited.

  A paying SECONDARY (extended) member is charged `EXTENDED_MATCHMAKING_LIKE` per like, so not joining is cheaper than joining.
- **Failure scenario:** A free user in "Ethiopians in UK" selects "Ethiopians in USA", "…in Canada" and "…in UAE" and browses and likes their members without joining or paying for any extended community. Members of those communities are exposed to non-members they never chose to be visible to.
- **Recommended fix:** Limit selection to communities where the actor has an ACTIVE membership (PRIMARY or SECONDARY) and where the MATCHMAKING module is enabled. Drop "selectors" from the pool definition, or allow them only when the selector holds the extended entitlement. Re-validate the selection at discovery and swipe time, so a lapsed membership removes the community. Charge the extended action consistently.
- **Dependencies:** `CommunityApi.membershipsOf` / module policy, migration to clean existing non-member selections, mobile picker restricted to joined communities.
- **Tests needed:** selecting a non-member community → 403; after leaving a community, its pool disappears from discovery; billing for extended pools.

##### DAT-03: A member's own community selection does not limit where their profile is visible. P1 (privacy)
- **Location:** `BE/matchmaking/internal/infrastructure/persistence/MatchmakingRepository.java:247-274` (pool = ACTIVE members ∪ selectors); `sharedPoolCommunity` `:146-167`; V60 comment lines 6-8 ("the selection decides … where their own profile is visible").
- **Problem:** Target T is a PRIMARY member of community X and selects only community Y. T is still in pool(X) through membership, so everyone browsing X sees T. Visibility is also asymmetric: a viewer can see and like T while T can never see that viewer in discovery. This contradicts the documented semantics and the user's evident intent.
- **Failure scenario:** A user who wants to date only in the US diaspora (not where family lives) still appears to everyone dating in their local default community.
- **Recommended fix:** Define `pool(c)` for a target as `c ∈ target.effectiveSelection`, where effectiveSelection is the explicit selection or, if empty, the active/default community. Apply this to both directions in `discover`, `sharedPoolCommunity` and `/profiles/{id}`.
- **Tests needed:** T selects Y only → invisible to viewers browsing X; reciprocity test (A sees B iff B can see A, given compatible prefs).

##### DAT-04: Profile-report endpoint reveals whether any user id has a dating profile. P1
- **Location:** `BE/matchmaking/internal/application/MatchService.java:112-121`; `MatchmakingController.java:234-240`.
- **Problem:** Any adult (even without a dating profile) can `POST /matchmaking/profiles/{anyUserId}/report`. The response is 404 when no `matchmaking_profiles` row exists and 201 (or duplicate 409) when one does, in any status: DRAFT, PAUSED, SUSPENDED, or the DELETED tombstone. User ids are easy to get from social, feed or community member lists. Each probe also files a real moderation report.
- **Failure scenario:** Someone takes a community member list and probes each id to learn who has, or ever had, a dating profile, including paused or deleted ones. This outs people and floods the moderation queue.
- **Recommended fix:** Allow profile reports only for targets the reporter has actually encountered (discovery impression, swipe, incoming like or match). Identify the target by dating handle (DAT-01). Return a uniform 202 regardless. Rate-limit reports.
- **Tests needed:** a report for a non-encountered or non-existent profile gives the same response as a valid one and creates no report.

##### DAT-05: No rate limiting on discovery, swipes, profile lookups or reports (cross-cutting; also feeds ADS-01). P1
- **Location:** whole backend (no limiter); `DiscoveryService.java:35-44`; `MatchmakingSupport.limit`.
- **Problem:** Cursor pagination lets a script enumerate every eligible profile across all selected pools (DAT-02 widens this to every same-origin community), combined with DAT-01 de-anonymisation, location probing (DAT-07) and report probing (DAT-04).
- **Recommended fix:** Per-user and per-IP token buckets on `/matchmaking/discover|profiles|swipes|…/report`, daily discovery-view caps, and anomaly alerts.
- **Tests needed:** 429 after the threshold.

##### DAT-06: The MATCHMAKING module gate is checked only for the active community, not the selected ones. P2
- **Location:** `DiscoveryService.java:37,71`; `RecordSwipeService.java:45`.
- **Problem:** `community.requireActiveModule(actor, "MATCHMAKING")` checks the actor's active community. Discovery then queries the selected communities, which may have the module disabled.
- **Recommended fix:** Filter `discoveryCommunities` by module availability, for the viewer and for each pool community.
- **Tests needed:** a community with matchmaking disabled contributes no candidates.

##### DAT-07: Location oracle from a self-set location plus a 1 km distance filter. P2
- **Location:** `BE/identity/internal/application/ProfileService.java:199-214` (arbitrary lat/lng accepted, quantised to 0.02°); `PreferenceService.java:96-98` (`maxDistanceKm` ≥ 1); `V26__matchmaking_photos_privacy_gender.sql:206-208`.
- **Problem:** An attacker can move their discovery point anywhere, with no device attestation and no change-rate limit, set `maxDistanceKm=1`, and check whether the target appears in `/discover` or `/profiles/{id}`. Grid cells are about 2.2 × 1.4 km at mid-latitudes, so this finds the target's home cell (about a 1–1.5 km radius). Distance is never displayed, but this oracle gives the same result.
- **Recommended fix:** Enforce a minimum distance granularity (e.g. ≥ 5 km steps), add random per-pair jitter that stays stable per pair, limit location changes (e.g. 3 per day) and distance-preference changes, and ignore the distance filter when the result set is tiny.
- **Tests needed:** a location-change limit; `max_distance` values rounded to buckets.

##### DAT-08: Verification does not exist, so `show_verified_only` matches nobody. P2
- **Location:** no Java code writes `matchmaking_profiles.verification_status` (grep); `matchmaking_users_compatible` (`V26:204-205`); `PreferenceService.java:93`.
- **Recommended fix:** Build a verification flow (selfie/liveness or ID via a provider, plus admin review) that sets VERIFIED/REJECTED/REVOKED with audit. Hide the filter until it exists.
- **Tests needed:** state transitions; the filter returns only verified profiles.

##### DAT-09: No dating-specific moderation tooling. P2
- **Location:** `MatchService.java:94-121` (reports only); `matchmaking_system_suspend` (V44:86-104) is called only by eligibility triggers; nothing in the admin or web console handles dating.
- **Problem:** Moderators cannot suspend a dating profile, remove a photo, revoke verification or see dating-report context (photos, alias, match chat with consent). They can only act at account level.
- **Recommended fix:** Admin endpoints and a console to review MATCHMAKING_PROFILE/MATCH reports, suspend or restore (wrapping `matchmaking_system_suspend`/`restore`), remove media, and act on underage reports with priority.

##### DAT-10: The social profile card exposes `city` even when `show_city=false` (cross-module; makes DAT-01 worse). P2
- **Location:** `BE/social/internal/application/SocialService.java:305-318` returns the full `IdentityApi.ProfileSummary` including `city`. The dating projection respects `show_city` (`MatchmakingRepository.java:674`).
- **Recommended fix:** Project a public view that honours privacy settings (`show_city`, etc.).

##### DAT-11: Premium features are not gated, and PASS eats quota. P3
- **Location:** `RecordSwipeService.java:86-89` (PASS consumes `MATCHMAKING_INTERACT`); `RewindSwipeService.java:22-34` (ungated); `DiscoveryService.java:47-53` (who-liked-you, with the liker's revealed primary photo, ungated); V61 sets the quota to unlimited.
- **Recommended fix:** Decide the premium matrix (likes per day, rewinds, see-who-liked-you, extended pools), enforce it through `BillingApi.preview/consume`, and do not charge PASS against a like quota.

##### DAT-12: Discovery query does not scale. P3
- **Location:** `MatchmakingRepository.java:247-274`.
- **Problem:** For each row in the pool it calls `matchmaking_user_is_eligible` and `matchmaking_users_compatible` (which re-evaluates eligibility for both users and the distance), in `ORDER BY user_id` over the whole pool.
- **Recommended fix:** Precompute an eligible-profile materialisation, push simple filters (gender, age range) into indexed predicates before calling the function, and use a bounding-box prefilter for distance.

##### DAT-13: Anonymous mode still shows the main-profile bio and interests. P3
- **Location:** `MatchmakingRepository.java:673-678` (`p.bio`, the `user_interests` and `user_languages` arrays).
- **Problem:** A bio often contains the person's name or handles, which defeats the hidden name even without DAT-01.
- **Recommended fix:** Use a dating-specific bio, or suppress the main bio while `hide_name_until_match` is set.

##### DAT-14: The matchmaking report no longer matches the code. P3
- **Location:** `DIASPORUM_MATCHMAKING_REPORT.md` §2.4/§2.5/§5. It says a match creates a friendship and that unmatch keeps the chat open. In the code, `RecordSwipeService` no longer calls `establishMatchmakingFriendship`, and the V23 `close_chat_for_match` trigger closes the chat on unmatch.
- **Recommended fix:** Update the report.

---

#### 4. Counts

| Severity | Ads | Dating | Total |
|---|---|---|---|
| P0 | 1 (ADS-01) | 1 (DAT-01) | 2 |
| P1 | 3 (ADS-02, 03, 04) | 4 (DAT-02, 03, 04, 05) | 7 |
| P2 | 6 (ADS-05..10) | 5 (DAT-06..10) | 11 |
| P3 | 6 (ADS-11..16) | 4 (DAT-11..14) | 10 |
| **Total** | **16** | **14** | **30** |

#### 5. What was verified as correct (no finding)
- **Advertiser ownership:** every advertiser endpoint goes through `requireOwnCampaign`, with 404 masking. Admin endpoints call `requireAdmin` (PLATFORM_ADMIN, GLOBAL, not revoked) and audit mutations.
- **Rate cards:** client-supplied bid, fee and currency are ignored. The rate is snapshotted. Rate-card currency consistency is enforced in both the application and a trigger.
- **Budget concurrency:** the per-campaign `FOR UPDATE` serialises spend arithmetic. Spend posting is advisory-locked and idempotent (key includes the monotonic accrued total). The ledger is append-only.
- **End dates:** enforced in the serving SQL, plus the completion job.
- **Targeting:** evaluated against the viewer's browsing community, which the viewer must be able to access. Promoted sources are re-checked for visibility per viewer.
- **Dating visibility:** requires explicit opt-in (`allow_matchmaking_discovery` default false), an ACTIVE profile, preferences and adult confirmation. Community membership alone is not enough.
- **Dating blocks:** respected in both directions on every read and write path. The block trigger closes the match.
- **Mutual match:** creation is serialised by pair advisory locks. Billing denial rolls back the swipe.
- **Exposed fields:** no raw coordinates, DOB, original media ids or object keys are exposed in dating DTOs. Blurred derivatives are generated server-side.

## Appendix E — Database, technical debt, documentation (DB-)

### Diasporum audit: database consistency, technical debt, documentation inventory

- Date: 2026-12-04
- Branch: `feat/social-layer` @ `f577e34`
- Mode: read-only. No project file was changed.
- Method: I parsed the generated `Diasporum_v10.16/Diasporum_v10_16_full_schema.sql` (327 tables, 773 FKs, 646 indexes) with scripts and cross-referenced it against every SQL string in `diasporum-backend/src/main/java`. Then I read the flagged code paths by hand. The helper scripts and raw outputs were temporary and are not committed: `schema_analyze.py`, `sql_xref.py`, `tx_scan.py`, `schema_report.txt`, `xref.txt` and `md_refs.txt`.

---

#### 0. Headline answers

| Question | Answer |
|---|---|
| Is `Diasporum_v10.16` current with V64? | **Yes.** `ad_rate_cards`, `validate_ad_rate_card_currency()` and `ux_ad_rate_cards_country_model` (from V64) are in both generated files, which were last regenerated in `f577e34`, the same commit that added V64. |
| Does `FreshInstallSchemaEquivalenceTest` exist? | **Yes.** It is at `diasporum-backend/src/test/java/com/diasporum/backend/schema/FreshInstallSchemaEquivalenceTest.java`. It migrates a fresh PostGIS 17-3.5 database, dumps it, restores the dump, compares schema and per-table row counts, and asserts byte-equality with both committed files (lines 112-160). Any drift therefore fails `./mvnw test`. |
| Backend modules | 29 packages, not the 26 the docs claim. |
| Backend tests | 67 files and 612 test methods. Zero tests: `payments`, `notifications`, `moderation`, `appconfiguration`, `communitychat`, `voice`. |
| Retired marketplaces | Still fully live: jobs, propertylistings, vehiclelistings, sparebag (v1 and v2) and servicemarketplace. That is about 16.6k LOC and 199 endpoints, all authenticated, with no module gating. Mobile screens are deleted and web never used them. The only remaining client calls are the ads "promote existing content" pickers. |
| Tracked Markdown | 101 files: 32 KEEP, 22 CONSOLIDATE, 47 REMOVE (§C). |

##### Priority counts (Tasks A + B)

| Priority | Count |
|---|---|
| P0 | 1 (A-1) |
| P1 | 5 (A-2, A-3, A-4, B-1, B-2) |
| P2 | 10 (A-5 to A-11, B-3, B-6, B-10) |
| P3 | 12 (A-12 to A-17, B-4, B-5, B-7, B-8, B-9, B-11) |
| **Total** | **28** |

---

#### A. Database and data consistency

##### A-1 [P0] An unpinned profile silently runs production with local dev shortcuts, including fake ad deposits

- **Location**
  - `diasporum-backend/src/main/resources/application.yaml:23` sets `spring.profiles.default: local`.
  - `diasporum-backend/src/main/resources/application-local.yml:43,53,58,71,72`.
- **Problem.** Any deployment started without `SPRING_PROFILES_ACTIVE` loads `application-local.yml`. That file turns on:
  - `ads.funding-mode=AUTO_FUND`. Per `application.yaml:265-267`, this "skips the entitlement consume and posts a DEPOSIT covering the campaign's own fee/budget". In other words, it fabricates rows in the immutable `ad_campaign_budget_ledger`.
  - `AUTO_APPROVE` moderation for ads, shop and spare-bag.
  - `allow-ephemeral-keys=true`. The JWT key pair regenerates on restart, so every session dies.
  - Log-only mail.
  - The local datasource URL as the default.
- **Mitigations that do not help.** `JwtService` only checks the property, not the profile, so its fail-fast is bypassed. The shop demo seeder does check `env.getActiveProfiles()` (`ShopMarketplaceStartupSeeder.java:87`), so default profiles do not trigger it. Ads funding, however, has no such guard.
- **Impact.** Fabricated financial ledger entries, unmoderated UGC and broken sessions. This is data corruption that is hard to unwind, because the ledger is append-only.
- **Fix**
  - Remove `spring.profiles.default`. Require `-Dspring-boot.run.profiles=local`, which the docs already instruct.
  - Alternatively, add a startup guard that fails when the `AUTO_FUND` or `AUTO_APPROVE` modes are active and the `local` profile is not explicitly active.
- **Tests.** A context test with no profile asserts that `diasporum.ads.funding-mode` resolves to `MANUAL`. A second test asserts that startup fails when `AUTO_FUND` is set without `local` active.

##### A-2 [P1] Two independent provider-capability matrices and two country-settings tables for payments

- **Location**
  - `V35__country_billing_subscriptions.sql:51` creates `payment_provider_country_capabilities`. It is read and written by `billing` (`CountryBillingRepository.java:34,102`).
  - `V41__payments_routing_and_payouts.sql:64` creates `payment_provider_capabilities`, read by `payments`.
  - Both modules update the same `payment_providers.is_active` row: `CountryBillingRepository.java:102` and `PaymentsAdminService.java:124`.
  - The same split exists for country settings: `country_billing_settings` versus `marketplace_country_settings`.
- **Problem.** "Can provider P collect in country C, in currency X?" is stored twice, with different shapes. One uses array columns `supported_currencies` and `supported_methods`. The other stores one verified fact per row. Two admin consoles can flip the same provider's `is_active` for different reasons.
- **Impact.** Configuration drift means a provider can be offered for subscriptions where it was disabled for checkout, or the other way round. This contradicts the AGENTS rule "never hard-code provider/country availability": the availability source differs by module.
- **Fix**
  - Make `payments` (`PaymentsApi`) the single owner of provider availability.
  - Migrate the billing rows into `payment_provider_capabilities` with `capability='COLLECT_SUBSCRIPTION'`, or similar.
  - Have billing call `PaymentsApi`, then drop `payment_provider_country_capabilities`.
  - Make billing read-only on `payment_providers`.
- **Tests.** An integration test in which disabling a provider in the payments admin removes it from the billing checkout options.

##### A-3 [P1] No account-deletion or erasure path; privacy tables are unused

- **Location**
  - Identity has no delete-account endpoint. The `@DeleteMapping`s in identity cover only sessions, external links and the discovery location.
  - `users.deleted_at` is never set by Java.
  - `privacy_data_requests`, `policy_documents` and `policy_acceptances` are never referenced (§A-12).
  - Only matchmaking has erasure (V44).
- **Impact**
  - App Store guideline 5.1.1(v) requires in-app account deletion.
  - GDPR Art. 17 and Art. 15 requests cannot be served.
  - Hard-deleting a user today would cascade through roughly 100 FKs, many of them unindexed (§A-14).
- **Fix.** Design an erasure workflow driven by `privacy_data_requests`: soft-delete plus anonymisation per module through each `{Module}Api`, with a scheduled hard purge. Add the FK indexes from §A-14 first.
- **Tests.** One erasure integration test per module, asserting no PII remains and no FK violations occur.

##### A-4 [P1] User reports are written by six code paths but never reviewed

- **Location.** `reports` is inserted by:
  - `moderation/internal/application/ModerationService.java:46,78`
  - `jobs/.../JobService.java:758`
  - `businessdirectory/.../BusinessEngagementService.java:301`
  - `matchmaking/.../MatchmakingRepository.java:465`
  - `sparebag/.../SpareBagListingRepository.java:359`

  Only `count(*)` and `EXISTS` reads exist. No code ever runs `UPDATE reports`. `moderation_queue`, `moderation_appeals` and `moderation_policy_rules` are unreferenced. Neither web nor mobile has a reports queue.
- **Impact.**
  - Feed, event, user and job reports pile up with no resolution, which is an App Store guideline 1.2 (UGC) compliance risk.
  - Four modules bypass `ModerationApi` and write the table directly, so duplicate-report and rate-limit rules diverge.
- **Fix**
  - Route every report through `ModerationApi.createReport`.
  - Add admin endpoints to list, assign and resolve reports, plus a web console section.
- **Tests.** One test per module that its report goes through `ModerationApi`. An admin resolve-flow test.

##### A-5 [P2] Raw SQL leaks across module boundaries; ArchUnit only checks Java imports

- **Location.** `ModuleBoundaryTest` (lines 42-57) checks `internal.*` imports and cycles only. `xref.txt` shows a module reading tables it never writes, owned by another module:

  | Module | Foreign tables read | Files |
  |---|---|---|
  | ads | 29 (feed_posts, events, products, shops, property_listings, vehicle_listings, job_listings, spare_bag_*, service_providers, user_blocks, user_interests, ...) | `AdsRepository.java` |
  | messaging | 24 (business_*, events, feed_posts, job_listings, matchmaking_*, products, seller_orders, service_*, shops, vehicle_*, property_*) | `ConversationIdentityResolver.java`, `MessagingService.java`, `OutboxDispatcher.java` |
  | matchmaking | 14 (profiles, users, community_memberships, user_* identity tables, user_blocks) | `MatchmakingRepository.java` |
  | businessaccounts | 11 (billing_subscriptions, billing_plan_entitlements, billing_orders, listings of five modules, user_content_views) | `BusinessBillingService.java`, `BusinessListingService.java`, `BusinessTeamService.java` |
  | propertylistings | 9 | `PropertyQueryService.java`, `PropertyRepository.java` |
  | community | 8 (events, feed_posts, community_help_posts, user_follows, user_blocks, ...) | `CommunityPulseService.java` |

  Shared tables written by several modules:
  - `audit_logs`: 8 modules.
  - `reports`: 5.
  - `addresses`: 5.
  - `moderation_actions`: 3.
  - `outbox_events`: 3 (matchmaking, messaging, notifications), plus DB trigger functions.
  - `payment_providers`: 2.
  - `idempotency_keys`: 2.
  - `users`, `profiles` and `media_objects`: also written by `ShopMarketplaceStartupSeeder` (demo seed only).
- **Impact.** Schema changes in an owning module silently break other modules. Business rules embedded in SQL are duplicated; for example, the sponsored-post exclusion `NOT is_sponsored` must be repeated in every foreign `feed_posts` reader (it is present in `CommunityPulseService.java:125`). Retiring a module (§B-1) is blocked by these hidden readers.
- **Fix**
  - Add an ArchUnit-style test that extracts table names from string constants per module and checks them against a table-ownership map, with an explicit allowlist for shared reference tables (`countries`, `currencies`, `languages`, `communities`).
  - Move cross-module reads behind `{Module}Api` batch methods. `EventsApi.eventSummaries()` already shows the pattern.
  - Introduce `AuditApi` and `AddressApi` in `platform`.
- **Tests.** The new SQL ownership test, failing on new leaks, with today's leaks recorded as a baseline allowlist.

##### A-6 [P2] Retired-marketplace listings duplicated by the new feed categories (V62)

- **Location**
  - `V62__feed_category_taxonomy_refactor.sql` adds the feed categories JOB, PROPERTY, VEHICLE, SPARE_BAG and SERVICE.
  - The structured tables `job_listings`, `property_listings`, `vehicle_listings`, `spare_bag_listings` and v2 `spare_bag_traveller_journeys` / `spare_bag_sender_requests`, plus `service_requests` / `service_providers`, are all still writable (§B-1).
- **Problem.** The same business object (a job, a flat, a car, a spare bag) now has two homes: a structured listing and a free-text feed post. Ads (`AdsRepository`), messaging contexts (`direct_conversations.context_type IN ('PROPERTY_LISTING','VEHICLE_LISTING','JOB_LISTING','SPARE_BAG_*','SERVICE_REQUEST')`), business profiles (`BusinessListingService`) and the business directory (`BusinessDirectoryService` reads property and vehicle listings) still surface the structured listings. Mobile only creates feed posts.
- **Impact.**
  - Listings become stale with no edit UI.
  - Ads can promote listings whose detail screens no longer exist (mobile `advertiser-api.ts:195-296`).
  - Counts and engagement split across two models.
- **Fix.** Decide on retirement (§B-1). If structured data is retained, freeze writes: return 410 on POST/PUT and keep reads for history. Remove the retired source types from `ad_creative_sources` and the advertiser pickers.
- **Tests.** Assert that retired write endpoints return 410. Assert that the ads source-type allowlist excludes retired types.

##### A-7 [P2] Payment and ticket money stored three ways; three currency-exponent sources

- **Location**
  - `ticket_orders.*_amount numeric(12,2)`, `billing_payments.amount numeric(12,2)` and `service_quotes.amount numeric(14,2)` store major units.
  - `marketplace_payments.amount_minor bigint` and `ad_campaigns.*_minor bigint` store minor units.
  - Currency exponent sources:
    - `currencies.minor_unit` (the DB comment says every `*_amount_minor` is scaled by it).
    - `events/.../ticketing/TicketMoney.java:15-48`: `java.util.Currency`, capped at 2 decimals, throws on unknown codes.
    - `shopmarketplace/internal/domain/ShopModels.java:20-27`: `java.util.Currency`, defaults to 2 on unknown codes.
- **Impact**
  - Three-decimal currencies (KWD, BHD, OMR) cannot be represented in ticketing or billing.
  - The JDK and ISO tables differ from Stripe's special cases (ISK, HUF, TWD, UGX), so conversions to provider minor units can disagree between modules.
  - Reconciliation across shop, tickets and billing needs per-module conversion rules.
- **Fix.** Put a single `Money` helper in `platform` that reads `currencies.minor_unit`. Store new money columns as `bigint` minor units. Plan migrations for ticketing and billing.
- **Tests.** Property tests across all seeded currencies (`toMinor(fromMinor(x)) == x`), including JPY and KWD fixtures for ticket checkout.

##### A-8 [P2] Ticketing has its own Stripe stack, payout accounts and provider column, outside `payments`

- **Location**
  - `events/internal/infrastructure/stripe/*`
  - `event_organiser_payout_accounts` (encrypted, V38) versus `payee_payout_accounts` / `seller_payment_accounts`
  - `ticket_organiser_payouts` versus `marketplace_payouts`
  - `ticket_orders.payment_provider text` has no FK to `payment_providers` and no CHECK.
- **Problem.** There are three payout-account models and two payout ledgers. A user who is both an organiser and a seller registers bank details twice, in differently encrypted stores.
- **Impact.** Drift of KYC and verification status, duplicated PII, and inconsistent provider availability (see A-2).
- **Fix.**
  - Short term: add an FK from `ticket_orders.payment_provider` to `payment_providers(provider_key)`.
  - Medium term: route ticket collection through `PaymentsApi` collection routes and payee accounts with `payee_type='EVENT_ORGANISER'`.
- **Tests.** An FK migration test, and a ticket checkout test resolving a provider via `PaymentsApi`.

##### A-9 [P2] Unbounded tables with no retention job

- **Location.** Only three purges exist in Java:
  - `ad_viewer_counters` (`AdsRepository.java:779`)
  - expired `idempotency_keys` for one key at a time in feed (`FeedPublicationService.java:48`)
  - `media_objects` per id

  Nothing deletes any of the following:

  | Table | Growth driver | Note |
  |---|---|---|
  | `outbox_events` | every message, typing and presence event | Published rows are only stamped `published_at` (`OutboxDispatcher.java:228`). `event_dedupe_key` UNIQUE grows forever. |
  | `notifications` | every like, reply or follow | inbox index `(recipient, is_read, created_at)` |
  | `user_sessions`, `user_refresh_tokens` | every login and refresh rotation | expired or revoked rows stay |
  | `email_verification_tokens`, `password_reset_tokens` | every request | |
  | `idempotency_keys` | feed and spare-bag | `ix_idempotency_expiry` exists but no sweeper. Spare-bag `INSERT ... ON CONFLICT DO NOTHING` (`MatchRequestRepository.java:170`, `SpareBagContactRepository.java:172`) never replaces an expired row. |
  | `user_content_views` | users × posts viewed | now carries three indexes (A-15) |
  | `ad_conversion_events`, `marketplace_webhook_events`, `ticket_payment_events`, `billing_audit_events`, `audit_logs` | append-only | need archival policy |
  | `media_objects` (PENDING_UPLOAD orphans), `addresses` (orphans from jobs and vehicle edits) | abandoned uploads and edits | |
- **Impact.** Index bloat on hot paths (the outbox partial index stays small, but the table and its unique index do not). Storage cost. Personal data retained indefinitely (GDPR storage limitation).
- **Fix.** Add one `RetentionJobs` component per module, using the existing `MarketplaceJobs.exclusive` advisory-lock pattern, with configurable windows: outbox 7 days after publish, notifications 180 days, sessions and tokens 30 days after expiry, idempotency keys after `expires_at`. Consider monthly partitioning of `outbox_events` and `notifications`.
- **Tests.** Integration tests that seed aged rows, run the job, and assert only eligible rows are deleted.

##### A-10 [P2] Business seat entitlement re-implemented with raw SQL outside `BillingApi`

- **Location.** `businessaccounts/.../BusinessBillingService.java:55-64` and `BusinessTeamService.java:312-330` query `billing_subscriptions JOIN billing_plan_entitlements JOIN billing_features` directly.
- **Problem**
  - The query ignores `billing_entitlement_grants`, add-on packages and the period end.
  - No subscription means unlimited seats.
  - The check is count-then-insert without a lock, so concurrent invites can exceed the limit.
- **Fix.** Add `BillingApi.quantityLimit(subject, featureKey)`. Lock the `business_accounts` row (`FOR UPDATE`) before counting members.
- **Tests.** Concurrent-invite test. Seat limit from an add-on grant.

##### A-11 [P2] Flyway `out-of-order` combined with whole-list CHECK redefinitions

- **Location**
  - `application-local.yml` has `out-of-order: true`.
  - `media_objects_purpose_check` is dropped and re-created with a full value list in V6, V9, V10, V11, V13, V14, V28 and V31. Ten migrations follow this "drop CHECK, re-add list" pattern.
- **Problem.** When branches merge out of order, an older migration applied late re-creates a narrower list. For example, V11's list lacks V13's `SERVICE_REQUEST`. The result is either a failed migration or a silently narrowed constraint on one environment only.
- **Fix**
  - Prefer lookup tables or enums with `ADD VALUE` for growing vocabularies.
  - Otherwise, make each migration compute `existing ∪ new` dynamically.
  - Disable `out-of-order` outside throwaway local databases. Keep `FreshInstallSchemaEquivalenceTest` as the guard.
- **Tests.** A schema test comparing `pg_get_constraintdef` of the purpose check against the expected union.

##### A-12 [P3] 56 tables never referenced by any Java SQL

- **Location.** `xref.txt`, section "tables never referenced".
  - Chat and voice: `chat_rooms`, `chat_messages`, `chat_message_media`, `chat_message_mentions`, `chat_room_user_state`, `voice_rooms`, `voice_room_*` (8 tables).
  - Featured placements: `featured_items`, `featured_item_impressions`, `featured_item_statistics`, `featured_placement_rules`.
  - Billing catalogue: `billing_products`, `billing_product_prices`, `billing_provider_products`, `billing_addon_packages`, `billing_addon_prices`, `billing_order_items`, `billing_refunds`, `billing_webhook_events`.
  - Moderation and policy: `moderation_appeals`, `moderation_audit_log`, `moderation_policy_rules`, `policy_documents`, `policy_acceptances`, `privacy_data_requests`.
  - Marketplace leftovers: `marketplace_ledger_accounts`, `marketplace_payout_attempts`, `marketplace_promotions`, `promotion_categories`, `promotion_products`, `tax_documents`, `tax_document_lines`, `tax_registrations`.
  - Others: `job_listing_communities`, `matchmaking_profile_communities`, `ad_campaign_status_history`, `ad_community_sponsorships`, `ad_conversion_events`, `analytics_events`, `app_settings`, `country_verifications`, `country_verification_config`, `device_tokens`, `notification_deliveries`, `external_identity_credentials`, `service_category_media`, `service_engagement_media`.
  - Some may be written by DB triggers (for example `ad_campaign_status_history`). Check before dropping.
- **Impact.** Schema noise: about 17% of tables. The trigger functions on the voice and chat tables still run (see the `voice_room_messages` outbox trigger).
- **Fix.** Classify each table as planned (keep, add a `COMMENT ON TABLE 'reserved: <feature>'`) or dead (drop in a later migration after a backup). Notably, `job_listing_communities` duplicates `job_listings.community_id` and is dead.
- **Tests.** The `FreshInstallSchemaEquivalenceTest` regeneration only.

##### A-13 [P3] Polymorphic `*_id` columns without FKs; trigger-maintained counters masked by `GREATEST(0, …)`

- **Location**
  - No FK by design: `ad_creative_sources.source_id`, `featured_items.content_id`, `notifications.target_id`, `reports.target_id`, `user_content_views.content_id`, `content_translations.content_id`, `outbox_events.aggregate_id`, `service_reports.target_id`. 22 columns in total (`schema_report.txt`).
  - Counters: `feed_posts.comment_count`, `reaction_count` and `share_count` are maintained by triggers (full schema lines 1475-1523) using `GREATEST(0, n-1)`, which hides drift instead of surfacing it. `business_listings.average_rating` and `review_count` are recomputed by trigger, which is fine.
- **Impact.** Orphan rows after deletes (for example, an ad creative pointing at a deleted listing). Silent counter drift.
- **Fix.** Add periodic orphan sweeps or a reconcile job for the counters, and log when `GREATEST` clamps.
- **Tests.** A reconcile-job test.

##### A-14 [P3] 209 FK columns without a supporting index

- **Location.** `schema_report.txt`, section 2. Most are audit-actor columns (`*_by_user_id ON DELETE SET NULL`). The ones that matter on parent delete or for join paths:
  - `notifications(actor_user_id)` CASCADE
  - `message_requests(sender_id)` CASCADE
  - `business_reviews(reviewer_user_id)` CASCADE
  - `service_reviews(reviewer_user_id)` CASCADE
  - `service_reports(reporter_user_id)` CASCADE
  - `voice_room_*(user_id/sender_id)` CASCADE
  - `post_shares(user_id)` SET NULL
  - `feed_post_comments(parent_comment_id)` CASCADE
  - `post_saves(post_id)`, `event_saves(event_id)`, `job_saves(job_id)`, `business_saves(business_id)`, `spare_bag_listing_saves(listing_id)`: these primary keys lead with `user_id`.
  - `direct_messages(reply_to_message_id)`, `chat_messages(reply_to_message_id)`
  - `events(organizer_id)`, `job_listings(owner_user_id)`, `business_listings(owner_user_id)`
- **Impact.** User or post hard-deletes take sequential scans and long locks. This will bite when A-3 is implemented.
- **Fix.** One migration adding the indexes for CASCADE and SET NULL columns that reference `users`, `feed_posts` or `events`. Plain `CREATE INDEX`, per the V63 note.
- **Tests.** Schema regeneration. Optionally, a test asserting every CASCADE FK has a leading index.

##### A-15 [P3] Redundant indexes (9), including one added by V63

- **Location.** V63 line 32 adds `ix_user_content_views_user_type_content (user_id, content_type, content_id)`, which is identical to `user_content_views_pkey`. V63's own comment claims no existing index covered the join, but the PK does. The other redundant indexes:
  - `ix_business_listing_communities_listing` duplicates the PK.
  - `ix_content_translations_content` is a prefix of `ux_content_translations_target`.
  - `ix_seller_orders_order` is a prefix of the unique `(order_id, shop_id)`.
  - `ix_seller_transfers_seller_order` is a prefix of the unique `(seller_order_id, payment_id)`.
  - `ix_service_provider_services_category` and `..._category_provider` are identical.
  - `ix_service_quote_items_quote` duplicates the unique `(quote_id, line_no)`.
  - `ix_service_reports_review_queue` is a prefix of `ix_service_reports_queue_cursor`.
- **Impact.** Write amplification on the hottest write table (`user_content_views` is upserted on every feed view) and storage cost.
- **Fix.** A new migration that runs `DROP INDEX IF EXISTS` on the nine indexes.
- **Tests.** Schema regeneration, plus an `EXPLAIN` check in `FeedModuleIntegrationTest` that the FOR_YOU join still uses the PK.

##### A-16 [P3] Transaction boundaries are generally correct; minor issues

- **Scan result.** `tx_scan.py` found public multi-write service methods without `@Transactional` in only two places:
  - `AdAccess.activateOrAwaitPayment` (`ads/.../AdAccess.java:89`)
  - `OrderLifecycleService.refreshParentStatus` (`shopmarketplace/.../OrderLifecycleService.java:916`)

  Both are helpers, and every caller is already transactional; I checked all 9 call sites. `TaxService.recordPaidTransactions` and `TrackingWebhookService.handleShippo` are deliberately non-transactional (external calls, idempotency keys, claim rows).
- **Minor issues**
  - `MarketplaceJobs.exclusive` (`MarketplaceJobs.java:61`) takes a session-level `pg_try_advisory_lock` on a pooled connection. If unlock throws, the lock leaks with the connection until the pool recycles it (`max-lifetime` 10 minutes). Prefer `pg_try_advisory_xact_lock` inside a `TransactionTemplate`, as `AdsJobs` does.
  - `EventReminderWorker.sendReminders` (`EventReminderWorker.java:39`) holds one transaction for up to 500 events, runs one N+1 recipient query per event, and re-attempts every reminder insert every 5 minutes. It is safe only thanks to the `notifications` dedupe key, and it is not cluster-locked.
  - The seat-limit race is covered in A-10.
- **Fix.** Switch the two jobs above to transactional advisory locks. Batch the reminder recipients and record `reminded_at` per RSVP.
- **Tests.** Two-instance job test using two application contexts against the same container.

##### A-17 [P3] Fresh-install SQL includes PostGIS tiger and topology extensions from the Docker image

- **Location.** `Diasporum_v10_16_full_schema.sql:51-93` creates `fuzzystrmatch`, `postgis_tiger_geocoder` (schemas `tiger` and `tiger_data`) and `postgis_topology`.
- **Problem.** These come from the `postgis/postgis` image's initdb scripts, not from Flyway, so production installs created from the file get extensions the app never uses. The folder name `v10.16` also no longer matches the design version (v10.17).
- **Fix.**
  - In the test, dump with `--exclude-schema=tiger*` and `--exclude-schema=topology`, or create the test database from `template0` with only `postgis`.
  - Rename the folder to a version-neutral `db/fresh-install/`, or bump it.
- **Tests.** The existing equivalence test.

---

#### B. Technical debt and unnecessary code

##### B-1 [P1] Retired marketplaces' backends are fully live, writable and unmoderated

- **Location**

  | Module | Main LOC | Endpoints | Controllers |
  |---|---|---|---|
  | jobs | 1,675 | 22 | `JobController` (`/api/v1`) |
  | propertylistings | 2,165 | 22 | `PropertyController` |
  | vehiclelistings | 2,396 | 25 | `VehicleController` (+ scoped `VehicleExceptionHandler`) |
  | sparebag | 6,122 | 71 | `SpareBagController` (v1, `SpareBagController.java:43`, 25 endpoints), `SpareBagV2Controller` (40), `SpareBagV2AdminController` (6) |
  | servicemarketplace | 4,246 | 59 | `ServiceMarketplaceController`, `AdminServiceMarketplaceController` |
  | **Total** | **16,604** | **199** | |

- **Reachability**
  - All of these are authenticated by `SecurityConfig` (`anyRequest().authenticated()`).
  - None calls `CommunityApi.requireModule`. Only feed and matchmaking do, so community rollout flags cannot switch them off.
  - Mobile deleted every screen. `src/app/(app)` has no jobs, properties, vehicles, spare-bag or services folder, and `features/` has no such features.
  - Web never used them.
  - The only remaining client calls are the advertiser "promote existing content" pickers (`diasporum-mobile/src/features/ads/services/advertiser-api.ts:198-296` → `/me/properties`, `/me/vehicles`, `/me/jobs`, `/service/providers/mine`, `/spare-bag/v2/me/*`).
  - Five background workers still run every 15 minutes: `PropertyExpiryWorker`, `VehicleExpiryWorker`, `ServiceRequestExpiryWorker`, `SpareBagExpiryWorker` and `SpareBagPostingExpiryWorker`.
  - The admin endpoints (`/admin/spare-bag`, `/admin/service`) have no UI.
- **Impact.**
  - An abuse surface: any user can create content that cannot be moderated in any console but can be promoted through ads or attached to DMs.
  - About 17% of backend code and 40 tests to maintain.
  - Spare-bag carries two complete domain models (v1 listings and contact requests, v2 journeys, sender requests and match requests).
- **Fix (staged)**
  1. Freeze: create, update and publish return `410 MODULE_RETIRED` behind a flag. Keep GET for history and messaging contexts.
  2. Delete the spare-bag v1 API and the `SpareBagExpiryWorker` now. It has no client and v2 supersedes it.
  3. Remove the retired source types from ads (`ad_creative_sources` CHECK and the mobile pickers).
  4. Move the read-only views the messaging and business modules need behind small `{Module}Api` read methods.
  5. After a data export, drop the modules and archive the tables.
- **Tests.** A 410 contract test per retired write endpoint. Ads source-type validation. Messaging still resolves the context of a historical listing.

##### B-2 [P1] `payments` module: 29 admin endpoints that control money routing, zero tests

- **Location.**
  - `payments/internal/api/rest/*` (`/api/v1/admin/payments`).
  - `PaymentsAdminService` writes `payment_providers`, routes, corridors and payee accounts.
  - `grep -r "admin/payments\|PaymentsAdmin" src/test` returns 0.
  - `PaymentsApi` is exercised only indirectly by `ShopPaymentLifecycleIntegrationTest`.
- **Impact.** A regression in route or corridor administration silently changes where buyer money is collected and where payouts are sent.
- **Fix and tests.** Add `PaymentsAdminIntegrationTest` covering:
  - admin authorization (non-admin gets 403)
  - provider enable and disable, with audit row
  - collection-route priority and effective windows
  - corridor compliance approval
  - payee-account verification transitions

  Also add a test for each `guarded()` constraint-violation mapping.

##### B-3 [P2] Duplicated Stripe integration: two HTTP clients and two webhook verifiers

- **Location**
  - Events side: `events/internal/infrastructure/stripe/StripeHttp.java:25` (`HttpClient`), `StripeWebhookVerifier.java:46-110` (HMAC-SHA256, tolerance, `v1=` parsing), `StripeTicketPaymentGateway.java`.
  - Shop side: `shopmarketplace/internal/infrastructure/ProviderHttp.java:22` (`HttpClient`), `stripe/StripePaymentProvider.java:225-280` (the same verifier code, different error codes: `WEBHOOK_SIGNATURE_EXPIRED` versus `WEBHOOK_SIGNATURE_INVALID`), and `tax/StripeTaxProvider.java`.
  - A third `HttpClient` wrapper: `translation/internal/infrastructure/provider/TranslationHttp.java:20`.
  - Configuration is also split: `diasporum.events.ticketing.stripe.*` versus `diasporum.shop.*` Stripe keys.
- **Impact.** Security fixes to signature verification (tolerance, constant-time compare, key rotation with multiple `v1`) must be applied twice. Two Stripe API versions and timeouts drift.
- **Fix.** Create a `platform.integration.stripe` package (public, no `internal`) holding `StripeClient` and `StripeSignatureVerifier`, or make it part of `payments` behind `PaymentsApi`. Have a single `ProviderHttp` in `platform`.
- **Tests.** Move `StripeTicketAdapterTest` and the shop verifier tests onto the shared verifier, with a tolerance and multi-signature matrix.

##### B-4 [P3] Cursor codecs re-implemented in about 15 places

- **Location**
  - `EventService.java:1076`, `FeedService.java:1428`, `JobService.java:1005`, `JobApplicationService.java:326`, `NotificationInboxService.java:116-119`
  - `PropertyCursors.java:16-24`, `servicemarketplace/.../ServiceCursor.java`, `ServiceMarketplaceModels.java:207`, `vehiclelistings/domain/VehicleCursor.java:5`
  - `ShopSupport.java:176`, `SpareBagV2Support.java:52`, `DirectorySupport.java:117-123`, `MatchmakingSupport.java:72`, `TicketOrderStore.java:184`
  - 16 files use `Base64.getUrlEncoder`.
- **Impact.** Inconsistent tamper handling: some sign with a SHA-256 fingerprint (service, vehicle), most do not. Inconsistent error codes for bad cursors.
- **Fix.** Put `CursorCodec` in `platform.api.pagination`, using a versioned, optionally HMAC-signed payload, and migrate modules gradually.
- **Tests.** Codec unit tests, plus one invalid-cursor 400 test per module.

##### B-5 [P3] Other repeated helpers

- **SHA-256 hashing:** 8 files (`AuthService`, `TokenService`, `FeedPublicationService`, `ServiceCursor`, `SpareBagContactService`, `SpareBagMatchService`, `TranslationService`, `VehicleService`).
- **Idempotency-key handling:** three implementations with different semantics (feed purges expired rows under an advisory lock; spare-bag silently skips on conflict). See A-9.
- **Money and exponent helpers:** A-7.
- **Audit-log insertion:** 8 modules write `audit_logs` directly.
- **Fix.** Move these into `platform` utilities: `Hashing`, `IdempotencyService`, `Money`, `AuditApi`.

##### B-6 [P2] Shell modules and dead tables kept alive

- **Location**
  - `appconfiguration` (24 LOC), `communitychat` (24 LOC) and `voice` (32 LOC) contain only `package-info.java` files.
  - Their schemas (`chat_*`, `voice_room_*`, `app_settings`) are unreferenced (A-12).
  - The `voice` test directory contains only `package-info.java`.
  - Mobile `features/rooms` is a placeholder screen.
- **Fix.** Either delete the shell packages and remove them from `ModuleBoundaryTest.MODULES`, or record them as roadmap items in the master doc. Drop or annotate their tables (A-12).

##### B-7 [P3] Config sprawl and undocumented defaults

- **Locations and issues**
  - Flyway's `baseline-on-migrate` and `out-of-order` settings exist only in `application-local.yml:15-28`. The backend AGENTS (lines 95-96) presents them as global.
  - The migration README rule 6 says `spring.flyway.postgresql.transactional-lock: false` is "set in application.yaml". It is not in any config file, and V63 lines 3-11 states that the setting does not help.
  - Ten scheduler properties exist only as code defaults and are not in `application.yaml`: `diasporum.ads.jobs.*` (3) and `diasporum.shop.jobs.*` (7).
  - Binding style is mixed: 29 `@Value` keys versus 11 `@ConfigurationProperties` classes.
  - The DB name differs across files: `compose.yaml:27` defaults to `diasporum_dev`, while `.env.example:7` and `seed_categories.sql:18` use `diasporum_dev_v10_12`.
  - `.env.example` has 82 entries.
- **Fix.** Bind each module's config with one `@ConfigurationProperties` record. List every key in `application.yaml` with its default. Correct README rule 6 and the backend AGENTS.

##### B-8 [P3] Deprecated Keycloak remnants

- **Location**
  - `keycloak/realm-diasporum.json` and `keycloak/.env.example` (tracked)
  - `LOCAL_KEYCLOAK_SETUP.md` and `DIASPORUM_KEYCLOAK_REALM_REPORT.md`
  - `security/package-info.java:2` still says "JWT validation (Keycloak OIDC)".
  - `compose.yaml:15` says "Scope: PostgreSQL/PostGIS + Keycloak".
  - `LOCAL_DATABASE_SETUP.md:29` mentions Keycloak variables.
- **References.** `keycloak/realm` is referenced only by `DIASPORUM_KEYCLOAK_REALM_REPORT.md`, `LOCAL_KEYCLOAK_SETUP.md` and the two mobile phase-1 reports. No code references it.
- **Fix.** Delete the `keycloak/` folder and both docs. Fix the `package-info` line and the compose header. Update the AGENTS repository table.

##### B-9 [P3] Stray root files

- **Tracked**
  - `matchmaking-ui-8081-server-error.png` (46 KB) and `matchmaking-ui-secure-storage-error.png` (27 KB): debugging screenshots with no references. Remove them.
  - `seed_categories.sql`, `seed_communities.sql`, `seed_reference_data.sql`, `seed_service_marketplace.sql`: local-dev seeds at the repo root.
    - Only V62's comment and the files themselves reference them.
    - `seed_service_marketplace.sql` seeds a retired module.
    - Seeding also happens in migrations (V32, V36, V43), in `TaxonomyReferenceSeeder` and in `ShopMarketplaceStartupSeeder`: four mechanisms.
    - Move them to `diasporum-backend/dev/seeds/`, drop the service seed, and document the single seeding story.
- **Untracked (gitignored by `*.log`)**
  - `hs_err_pid*.log` (7 files, about 570 KB) and `replay_pid*.log` (3 files, about 3.9 MB). These are local JVM crash dumps, worth investigating locally (repeated JVM crashes) and deleting. No repo change is needed.

##### B-10 [P2] Test coverage gaps by module

Main = main-source files. Endpoints = REST mappings.

| Module | Main LOC | Endpoints | Test files | Test methods | Note |
|---|---|---|---|---|---|
| administration | 91 | 1 | 1 | 3 | |
| ads | 2,765 | 36 | 2 | 24 | |
| appconfiguration | 24 | 0 | 0 | 0 | shell |
| billing | 3,279 | 19 | 2 | 13 | low for size |
| businessaccounts | 1,674 | 19 | 3 | 25 | |
| businessdirectory | 2,666 | 38 | 1 | 18 | |
| community | 1,618 | 20 | 1 | 14 | |
| communitychat | 24 | 0 | 0 | 0 | shell |
| events (incl. ticketing) | 7,250 | 67 | 5 | 54 | |
| feed | 3,213 | 32 | 5 | 87 | |
| identity | 2,115 | 33 | 7 | 55 | |
| jobs | 1,675 | 22 | 1 | 16 | retired |
| matchmaking | 2,535 | 26 | 2 | 24 | |
| media | 900 | 6 | 3 | 16 | |
| messaging | 4,666 | 21 | 5 | 76 | |
| **moderation** | 175 | 0 | **0** | **0** | used by feed and events |
| **notifications** | 391 | 4 | **0** | **0** | inbox partly covered by `SocialModuleIntegrationTest` |
| **payments** | 1,206 | 29 | **0** | **0** | see B-2 |
| platform | 134 | 0 | 1 | 2 | |
| propertylistings | 2,165 | 22 | 1 | 22 | retired |
| security | 468 | 0 | 3 | 14 | |
| servicemarketplace | 4,246 | 59 | 3 | 21 | retired |
| shopmarketplace | 12,756 | 126 | 3 | 53 | **lowest ratio**: 0.4 tests per endpoint |
| social | 739 | 13 | 1 | 15 | |
| sparebag | 6,122 | 71 | 2 | 23 | retired |
| taxonomy | 1,477 | 13 | 1 | 7 | |
| translation | 600 | 1 | 1 | 11 | |
| vehiclelistings | 2,396 | 25 | 1 | 15 | retired |
| voice | 32 | 0 | 0 | 0 | shell (test directory has only `package-info`) |
| (schema / architecture) | | | 2 | ~30 | equivalence and ArchUnit |

Fix: prioritise payments (B-2), moderation and notifications (they become critical with A-4), and the shop admin and finance services.

##### B-11 [P3] Mobile ads still offer retired content types

- **Location.** `diasporum-mobile/src/features/ads/services/advertiser-api.ts:44-52,195-296` and `types/ads-types.ts:28-36`.
- **Problem.** An advertiser can promote a property, vehicle, job or spare-bag item whose detail screen no longer exists.
- **Fix.** Covered by B-1 step 3. Flag this to the mobile auditor.

---

#### C. Documentation inventory (all 101 tracked `*.md` files)

Legend:
- **KEEP**: implementation-critical or describes current behaviour.
- **CONSOLIDATE**: fold the listed facts into a new master review doc (for example `docs/ARCHITECTURE_AND_STATUS.md`), then delete.
- **REMOVE**: obsolete, superseded or duplicated.

"Referenced by" comes from `git grep -F <basename>` over all tracked files except the file itself. Matches on generic names (`README.md`, `AGENTS.md`) are mostly false positives and are marked *(generic)*.

##### C.1 Root (46)

| File | Lines | Last change | Class | Referenced by / notes |
|---|---|---|---|---|
| AGENTS.md | 135 | 12-03 | KEEP | (generic). Has contradictions to fix: C.6 |
| CLAUDE.md | 8 | 11-16 | KEEP | pointer |
| README.md | 42 | 11-16 | KEEP | (generic). Fix the v10.14 canonical claim and `next lint` |
| DIASPORUM_AUTH_MILESTONE_REPORT.md | 56 | 11-01 | REMOVE | diasporum-mobile/DIASPORUM_MOBILE_PHASE_1_REPORT.md (also REMOVE) |
| DIASPORUM_BACKEND_STRUCTURE_REPORT.md | 113 | 11-01 | REMOVE | DIASPORUM_DATABASE_VALIDATION_REPORT.md (also REMOVE) |
| DIASPORUM_BACKEND_STRUCTURE_REPORT_V2.md | 58 | 11-01 | REMOVE | none |
| DIASPORUM_BUSINESS_ACCOUNT_MOBILE_IMPLEMENTATION_REPORT.md | 292 | 11-01 | CONSOLIDATE | none. Business workspace and membership rules |
| DIASPORUM_BUSINESS_DIRECTORY_IMPLEMENTATION_REPORT.md | 187 | 12-03 | CONSOLIDATE | none. `docs/business-directory/spec.md` is canonical; fold the lifecycle and visibility rules |
| DIASPORUM_COMMUNITY_MODULE_REPORT.md | 35 | 11-01 | REMOVE | none |
| DIASPORUM_COMMUNITY_ONBOARDING_IMPLEMENTATION_REPORT.md | 306 | 11-01 | REMOVE | none. Superseded by the v10.13 Default/Extended design |
| DIASPORUM_DATABASE_VALIDATION_REPORT.md | 235 | 11-01 | REMOVE | DIASPORUM_DB_BASELINE_HEALTH_REVIEW.md, DIASPORUM_IMPLEMENTATION_STATUS_REPORT.md, LOCAL_DATABASE_SETUP.md (all REMOVE/CONSOLIDATE) |
| DIASPORUM_DB_BASELINE_HEALTH_REVIEW.md | 50 | 11-01 | REMOVE | none |
| DIASPORUM_EVENTS_IMPLEMENTATION_REPORT.md | 176 | 11-02 | CONSOLIDATE | none. RSVP, waitlist and visibility rules |
| DIASPORUM_EVENT_TICKETING_IMPLEMENTATION_REPORT.md | 164 | 11-16 | CONSOLIDATE | Diasporum_v10.14/Diasporum_v10_15_Design_Update.md. Payment model: platform Stripe, ledger, manual payouts |
| DIASPORUM_FEED_MODULE_REPORT.md | 60 | 11-01 | REMOVE | none |
| DIASPORUM_FEED_PRODUCTION_READINESS_AUDIT.md | 44 | 11-01 | REMOVE | none |
| DIASPORUM_IDENTITY_MODULE_REPORT.md | 37 | 11-01 | REMOVE | none |
| DIASPORUM_IDENTITY_PERSISTENCE_DESIGN.md | 94 | 11-01 | REMOVE | none |
| DIASPORUM_IMPLEMENTATION_PLAN.md | 134 | 11-01 | REMOVE | DIASPORUM_IMPLEMENTATION_STATUS_REPORT.md, DIASPORUM_INITIAL_REPOSITORY_ASSESSMENT.md, DIASPORUM_PHASE_1_SETUP_REPORT.md, **diasporum-backend/src/test/resources/application-test.yml:3** (comment; update it when removing) |
| DIASPORUM_IMPLEMENTATION_STATUS_REPORT.md | 158 | 11-01 | REMOVE | none |
| DIASPORUM_INITIAL_REPOSITORY_ASSESSMENT.md | 182 | 11-01 | REMOVE | DIASPORUM_IMPLEMENTATION_PLAN.md, DIASPORUM_PHASE_1_SETUP_REPORT.md |
| DIASPORUM_JOBS_IMPLEMENTATION_REPORT.md | 287 | 12-03 | CONSOLIDATE | none. Retired module: keep a short API and data summary for the archive |
| DIASPORUM_KEYCLOAK_REALM_REPORT.md | 51 | 11-01 | REMOVE | none |
| DIASPORUM_MATCHMAKING_REPORT.md | 517 | 11-16 | CONSOLIDATE | none. Lifecycle, privacy and erasure rules |
| DIASPORUM_MEDIA_MODULE_REPORT.md | 80 | 11-01 | REMOVE | none |
| DIASPORUM_MESSAGING_IMPLEMENTATION_REPORT.md | 718 | 11-02 | CONSOLIDATE | none. Conversation contexts, requests and outbox design |
| DIASPORUM_MOBILE_EVENTS_TICKETING_REPORT.md | 154 | 11-17 | REMOVE | none. Superseded by `screen-designs/events-list-detail-spec.md` |
| DIASPORUM_MOBILE_NAV_DRAWERS_REPORT.md | 124 | 11-19 | CONSOLIDATE | none. Overlaps `docs/design/social/SOCIAL_NAVIGATION.md` |
| DIASPORUM_NEARBY_FEED_MIGRATION_PROPOSAL.md | 29 | 11-01 | CONSOLIDATE | none. Unimplemented backlog item; its proposed V6 number is taken |
| DIASPORUM_NOT_INTERESTED_MIGRATION_PROPOSAL.md | 28 | 11-01 | CONSOLIDATE | none. Unimplemented backlog item; its proposed V7 number is taken |
| DIASPORUM_PHASE_1_SETUP_REPORT.md | 169 | 11-01 | REMOVE | DIASPORUM_BACKEND_STRUCTURE_REPORT.md |
| DIASPORUM_POLLS_REPORT.md | 332 | 11-03 | CONSOLIDATE | none. Poll lifecycle (see V59) |
| DIASPORUM_PROFILE_MILESTONE_REPORT.md | 30 | 11-01 | REMOVE | none |
| DIASPORUM_PROPERTY_MODULE.md | 109 | 11-02 | CONSOLIDATE | none. Retired module API contract |
| DIASPORUM_SOCIAL_MODULE_REPORT.md | 62 | 11-01 | REMOVE | none |
| DIASPORUM_SPARE_BAG_REDESIGN_IMPLEMENTATION_REPORT.md | 297 | 11-17 | CONSOLIDATE | Diasporum_v10.14/Diasporum_v10_15_Design_Update.md. The v1/v2 split; needed for the B-1 decommission |
| DIASPORUM_TAXONOMY_MODULE_REPORT.md | 35 | 11-01 | REMOVE | none |
| Diasporum_v10.17_DB_Migration_Design.md | 391 | 12-03 | REMOVE | Diasporum_v10.17_Implementation_Plan.md, Diasporum_v10.17_System_Design.md. Its full SQL duplicates V62 |
| Diasporum_v10.17_Implementation_Plan.md | 540 | 12-03 | REMOVE | none. Plan executed (V62, EVENT_REFERENCE feed items, mobile routes removed) |
| Diasporum_v10.17_System_Design.md | 580 | 12-03 | CONSOLIDATE | Diasporum_v10.17_DB_Migration_Design.md, Diasporum_v10.17_Implementation_Plan.md. Category codes, marketplace retirement, event feed integration |
| LOCAL_DATABASE_SETUP.md | 71 | 11-01 | CONSOLIDATE | none. Fold into README "Local setup"; it cites `V1__baseline.sql`, which is now archived |
| LOCAL_KEYCLOAK_SETUP.md | 96 | 11-01 | REMOVE | DIASPORUM_KEYCLOAK_REALM_REPORT.md |
| SERVICE_MARKETPLACE_IMPLEMENTATION_PLAN.md | 660 | 11-03 | REMOVE | none |
| SERVICE_MARKETPLACE_IMPLEMENTATION_REPORT.md | 174 | 11-19 | CONSOLIDATE | SERVICE_MARKETPLACE_IMPLEMENTATION_PLAN.md. Retired module |

##### C.2 `.github/` (1)

| File | Class | Notes |
|---|---|---|
| .github/copilot-instructions.md | KEEP | pointer to the AGENTS files |

##### C.3 `Diasporum_v10.13/` and `Diasporum_v10.14/` (8)

| File | Lines | Class | Referenced by / notes |
|---|---|---|---|
| v10.13/DIASPORUM_DEFAULT_EXTENDED_COMMUNITY_IMPLEMENTATION_REPORT.md | 211 | REMOVE | v10.13 siblings (System Design, Change & Decision, README_v10_13) |
| v10.13/Diasporum_Default_Extended_Community_System_Design.md | 143 | CONSOLIDATE | v10.13 siblings. Core DEFAULT/EXTENDED business rules; could be promoted to `docs/community/` instead |
| v10.13/Diasporum_Shop_Marketplace_Data_Model_v10_13.md | 705 | CONSOLIDATE | v10.13 siblings and `v10.13/design.txt`. Shop logical model, superseded in detail by V28/V40/V42 |
| v10.13/Diasporum_v10_13_Change_and_Decision_Report.md | 205 | CONSOLIDATE | README_v10_13_SQL_Package.md. Shop decisions |
| v10.13/README_v10_13_SQL_Package.md | 42 | REMOVE | none |
| v10.14/Diasporum_Combined_Data_Model_v10_14.md | 825 | REMOVE | v10.14/README. Its first 633 lines are a copy of the v10.13 shop model (its title still says "v10.13"); only the service-marketplace section is new, and that module is retired |
| v10.14/Diasporum_v10_15_Design_Update.md | 1,774 | CONSOLIDATE | v10.14/README. Design basis of V31-V33 (spare-bag v2, cross-community DMs, featured placement) |
| v10.14/README_Diasporum_v10_14_Updated_Data_Models.md | 45 | REMOVE | none |

The non-Markdown historical artefacts (v10.13/v10.14 `.sql`, `.docx`, `.pdf`, `design.txt`) should go with them. AGENTS already calls them historical.

##### C.4 `diasporum-backend/` (13)

| File | Lines | Class | Referenced by / notes |
|---|---|---|---|
| diasporum-backend/AGENTS.md | 134 | KEEP | (generic). Fix the module count and the Flyway notes (C.6) |
| diasporum-backend/DIASPORUM_PHASE_1_2_READINESS_REPORT.md | 127 | REMOVE | none. `docs/authentication-operations.md` is the living doc |
| diasporum-backend/DIASPORUM_PHASE_1_AUTH_REPORT.md | 146 | REMOVE | none |
| docs/ads/rate-card-pricing.md | 185 | KEEP | referenced from code (AdCampaignService, AdRateCardService, AdModels, V64) |
| docs/ads/system-design.md | 241 | KEEP | AGENTS.md, ads/package-info.java |
| docs/authentication-operations.md | 180 | KEEP | ops guide |
| docs/business-directory/spec.md | 255 | KEEP | current field spec |
| docs/shop-payments/ADR-001-collection-vs-payout.md | 114 | KEEP | V41 |
| docs/shop-payments/deployment-and-migration.md | 168 | KEEP | .env.example |
| docs/shop-payments/provider-capability-matrix.md | 383 | KEEP | PayoutRailAdapter.java, V43 |
| docs/shop-payments/system-design.md | 410 | KEEP | AGENTS.md |
| docs/shop-payments/test-report.md | 81 | CONSOLIDATE | none. Point-in-time test results |
| src/main/resources/db/migration/README.md | 32 | KEEP | (generic). Fix "through V49" and rule 6 (C.6) |

##### C.5 `diasporum-mobile/` (19), `diasporum-web/` (2), `docs/design/social/` (13), `screen-designs/` (2)

| File | Lines | Class | Referenced by / notes |
|---|---|---|---|
| diasporum-mobile/AGENTS.md | 94 | KEEP | |
| diasporum-mobile/README.md | 56 | REMOVE* | (generic). Unedited `create-expo-app` boilerplate; replace with a 5-line pointer to AGENTS.md rather than leaving no README |
| diasporum-mobile/DIASPORUM_COMMUNITY_SELECTION_REPORT.md | 226 | KEEP | Current developer doc for the shared community picker (updated 12-03). Move to `diasporum-mobile/docs/` |
| diasporum-mobile/DIASPORUM_COMMUNITY_FEED_IMPLEMENTATION_REPORT.md | 99 | REMOVE | none |
| diasporum-mobile/DIASPORUM_MOBILE_PHASE_1_REPORT.md | 595 | REMOVE | none |
| diasporum-mobile/DIASPORUM_MOBILE_PHASE_1_VERIFICATION_REPORT.md | 199 | REMOVE | none |
| diasporum-mobile/DIASPORUM_MOBILE_PHASE_2_REPORT.md | 250 | REMOVE | none |
| diasporum-mobile/DIASPORUM_MOBILE_PHASE_2_VERIFICATION_REPORT.md | 162 | REMOVE | none |
| diasporum-mobile/DIASPORUM_MOBILE_PHASE_3A_COMPLETION_REPORT.md | 155 | REMOVE | none |
| diasporum-mobile/DIASPORUM_MOBILE_PHASE_3A_REPORT.md | 180 | REMOVE | none |
| diasporum-mobile/DIASPORUM_MOBILE_PHASE_3B_REELS_REPORT.md | 132 | REMOVE | none |
| diasporum-mobile/DIASPORUM_MOBILE_PHASE_3B_TECHNICAL_ASSESSMENT.md | 62 | REMOVE | DIASPORUM_MOBILE_PHASE_3B_REELS_REPORT.md (also REMOVE) |
| diasporum-mobile/DIASPORUM_MOBILE_PHASE_4_EXPLORE_REPORT.md | 108 | REMOVE | none |
| diasporum-mobile/DIASPORUM_MOBILE_PHASE_4_TECHNICAL_ASSESSMENT.md | 62 | REMOVE | none |
| diasporum-mobile/DIASPORUM_ONBOARDING_UI_IMPLEMENTATION_REPORT.md | 152 | REMOVE | none |
| diasporum-mobile/DIASPORUM_PHASE_2_MOBILE_AUTH_REPORT.md | 60 | REMOVE | none |
| diasporum-mobile/DIASPORUM_PHASE_3A_3B_INTEGRATION_AUDIT_REPORT.md | 181 | REMOVE | none |
| diasporum-mobile/DIASPORUM_PHASE_3C_MEDIA_RELIABILITY_REPORT.md | 139 | CONSOLIDATE | none. Signed-URL refresh and orphan-media cleanup conventions |
| diasporum-web/AGENTS.md | 96 | KEEP | |
| diasporum-web/README.md | 36 | REMOVE* | (generic). Unedited `create-next-app` boilerplate; replace with a pointer |
| docs/design/social/README.md + 12 docs | 79-228 each | KEEP (13) | Design reference set, cross-linked and cited from mobile code (`theme.ts`, `post-media.tsx`, `action-bar.tsx`, `intl.ts`, …). Uses `[Exists]`/`[Proposed]` tags |
| screen-designs/ads-campaign-creative-spec.md | 528 | KEEP | design spec |
| screen-designs/events-list-detail-spec.md | 135 | KEEP | design spec |

`screen-designs/` also holds 23 images plus an `implemented/` folder. Some describe retired marketplaces: `Property_Marketplace_UI.png`, `Spare Bag Listings Dashboard.png`, `properties-list-screen.jpeg`, `vehicles-list-screen.jpeg`, `vehicles_marketplace_UI_mockup.png` and `services-home-screen-design.jpeg`. Move these to `screen-designs/archive/`.

##### C.6 Contradictions between docs, and between docs and code

1. **Migration range.**
   - `AGENTS.md:53` says V1–V48.
   - `db/migration/README.md:7` says "currently through V49".
   - The actual range is V1–V64.
2. **Canonical schema.**
   - `README.md:16` calls `Diasporum_v10.14/` "Canonical schema".
   - `AGENTS.md` says v10.16 is canonical and v10.13/v10.14 are historical. AGENTS matches the code and the test.
3. **v10.17 status.**
   - All three v10.17 docs say "Design — awaiting implementation" or "Planned".
   - In fact V62 is applied, `FeedService` emits `EVENT_REFERENCE` items via `EventsApi.eventSummaries()`, and the mobile marketplace routes are deleted.
   - The DB Migration Design also says V62 is the "next after V61", which is now stale.
4. **Module count.**
   - `diasporum-backend/AGENTS.md:32` says "26 modules".
   - Code and `ModuleBoundaryTest.MODULES` have 29: `ads`, `payments` and `translation` are missing from the doc.
5. **Flyway settings.**
   - `diasporum-backend/AGENTS.md:95-96` presents `baseline-on-migrate` and `out-of-order` as global. They are set only in `application-local.yml`.
6. **CONCURRENTLY rule.**
   - Migration README rule 6 says `CREATE INDEX CONCURRENTLY` works with `transactional-lock: false`, "set in application.yaml".
   - The setting is absent from all config, and V63 lines 3-11 states that CONCURRENTLY deadlocks under Flyway even with that setting.
7. **Lint command.**
   - `README.md:35` uses `npx next lint`.
   - `AGENTS.md` notes that `next lint` was removed in Next 16; use `npx eslint .`.
8. **Webhooks.**
   - `diasporum-backend/AGENTS.md:90` lists only `/api/v1/shop/webhooks/**`.
   - `SecurityConfig` also permits `POST /api/v1/webhooks/ticket-payments` and `GET /api/v1/shop/checkout/return`.
9. **Product scope.**
   - `AGENTS.md`, `README.md` and the root description still advertise marketplaces for "properties, vehicles, jobs, services" and "spare-bag travel logistics" as features.
   - The v10.17 design retired them, and the mobile screens are gone.
10. **Keycloak.**
    - `security/package-info.java:2` ("JWT validation (Keycloak OIDC)") and `compose.yaml:15` ("PostgreSQL/PostGIS + Keycloak") contradict the first-party auth stated everywhere else.
11. **Root reports.**
    - `AGENTS.md:22` says "~30 dated status/design reports".
    - There are 43 root report and design files.
12. **Ticketing payments.**
    - `AGENTS.md` says payments are "database-configured capabilities (payments module)".
    - Event ticketing hard-wires Stripe outside `payments` (A-8).
13. **Database name.**
    - `LOCAL_DATABASE_SETUP.md` and `compose.yaml` use `diasporum_dev`.
    - `.env.example` and `seed_categories.sql` use `diasporum_dev_v10_12`.

##### C.7 Suggested master document outline (destination for the CONSOLIDATE files)

1. Product scope now (feed-first; shop, events, matchmaking and business; retired modules listed).
2. Community model (DEFAULT/EXTENDED, from v10.13 design).
3. Module map with table ownership (from A-5).
4. Money and payments (shop-payments docs plus the ticketing model, with the A-2/A-7/A-8 debt).
5. Per-domain rules: events/RSVP, messaging contexts, matchmaking lifecycle, polls, business accounts and directory, media URL conventions.
6. Retired modules archive (jobs, property, vehicle, spare-bag v1/v2, services): endpoints, tables, decommission status.
7. Backlog (nearby feed, not-interested, featured placements, voice and chat, erasure, reports queue).
8. Local setup (from LOCAL_DATABASE_SETUP.md).

---

#### Appendix: verification notes

- Uniqueness checks that looked missing at first are actually present:
  - `uq_direct_conversations_pair_context` (`UNIQUE NULLS NOT DISTINCT`) and `matchmaking_matches(user_a_id, user_b_id)`.
  - Ticket inventory uses a conditional UPDATE (`TicketReservationService.java:27-28`).
  - Shop inventory uses `FOR UPDATE OF ii` (`CheckoutService.java:563`).
  - RSVPs lock the event row (`EventService.java:1195`).
  - Business review aggregates and feed counters are trigger-maintained.
- The community default selection is consistent:
  - `user_settings.default_community_id` and PRIMARY `community_memberships` are written together in `CommunityService.completeOnboarding`.
  - They are cleared by `trg_clear_settings_on_membership_end`.
  - Country changes reconcile through `CommunityCountryChangeListener` (same transaction).
  - The partial unique index `ux_community_membership_primary` guarantees one PRIMARY membership per user.
  - Residual duplication: `matchmaking_profiles.community_id` and the unused `matchmaking_profile_communities`.
- Events are not copied into the feed: feed items are assembled via `EventsApi`. Ads backing posts (V54/V55) are real `feed_posts` rows with `is_sponsored=true`, created and deleted via `FeedApi` (`AdCampaignService.java:150,321,338`). The contract "every organic listing excludes `is_sponsored`" relies on each query remembering it (A-5).

## Appendix F — Mobile and web clients (UI-)

### Diasporum client audit — mobile + web (feat/social-layer @ f577e34, 2026-12-04)

Scope: `diasporum-mobile` (Expo ~58 / RN 0.88) and `diasporum-web` (Next 16). Read-only; no project files modified.
Reference docs read: root `AGENTS.md`, `diasporum-mobile/AGENTS.md`, `diasporum-web/AGENTS.md`, `docs/design/social/README.md`, `Diasporum_v10.17_Implementation_Plan.md` (Stage 5), `screen-designs/feed-design.jpeg`, `screen-designs/profile-screen.jpeg`.

#### 0. Check results

| App | Check | Result |
|---|---|---|
| mobile | `npx tsc --noEmit` | PASS — 0 errors |
| mobile | `npx expo lint` | PASS — 0 errors, 17 warnings (7 no-require-imports, 5 unused eslint-disable, 4 react-hooks/exhaustive-deps, 1 no-unused-vars `settings/security.tsx:84 unlink`) |
| mobile | `npx jest --silent` | FAIL — Suites 9 failed / 69 passed / 78; Tests 17 failed / 905 passed / 922 (69 s) |
| web | `npx tsc --noEmit` | PASS — 0 errors |
| web | `npx eslint .` | PASS — 0 problems |

Jest failures (17): `feed/use-feed` x4 + `poll-community-switch` + `feed-following` (mock lacks `feedApi.communityContext` — "TypeError: feedApi.communityContext is not a function"), `poll-workflows` (poll card now renders "Save post" — test expects none; behaviour drift), `poll-card`, `poll-form`, `post-translation` ("Translated to French · Show original" text not found), `post detail engagement › toggles save state`, `community-selection` (CommunityPicker), `event-ticketing-screen` (no element labelled "GBP"), `matchmaking-ui` x5 (setup wizard / preferences — "Nationality: choose" label missing, 5–15 s timeouts). Mix of stale mocks, changed copy/labels and slow tests; none is environment-only.

#### 1. Per-area status

| Area | Status | Notes |
|---|---|---|
| Theme system | **Partial** | Central semantic `Colors.light/dark` + `useTheme()` exist and 259 files use them, but no user preference, no navigation ThemeProvider, a parallel static `BrandColors` palette used 413× in 78 files, 411 colour literals in 86 files. |
| Feed UI | **Partial** | Works end-to-end (modes, categories, polls, event cards, sponsored, translation, optimistic like/save). Still on the legacy 1,268-line `PostItem`; the spec-compliant components (ActionBar, PostBody w/ 8-line clamp, PostMedia, IdentityLine, PostContextLine, ComposerBar) exist but are not imported anywhere. N+1 follow lookups, re-render storm, resets every token refresh. |
| Communities UI | **Partial** | Switch via right drawer (icon-only, name hidden); Communities screen is a hidden tab route reachable only from the drawer; active card unreadable in dark mode; Voice Rooms is a "Coming soon" placeholder still in nav. |
| Events UI | **Implemented** | Discover/detail/create/edit/tickets/orders/checkout (Stripe PaymentSheet, server-confirmed PAID polling)/check-in/payouts/admin. Theme bypass heavy (event-detail 31 BrandColors refs; light-only pastel palettes). |
| Shop UI | **Implemented** | Full buyer/seller flows, own bottom nav. 10 files use RN `Image` instead of `expo-image`. |
| Dating UI | **Implemented** | Rich (swipe deck, matches, setup wizard, prefs) but its own UI kit (`matchmaking-ui.tsx` 1,579 lines), own bottom bar, most hard-coded colours, 5 failing tests. |
| Ads UI | **Implemented** | Advertiser manager, campaigns, creatives, analytics, billing, sponsored rendering (labelled "Sponsored", a11y ok). Promotable-source picker still offers retired listing types. |
| Profile/settings UI | **Partial** | Profile works; "Verified" tick = profileCompleted; settings = one Account & Security screen (no appearance/theme, notifications, language, account deletion); screen code lives in `src/app`. |
| Web | **Partial** | Admin console auth/session is well designed (httpOnly cookies, single-flight refresh in proxy, backend-authoritative actions). Public events page runs on mock data and is in the sitemap; no dark mode; landing advertises retired features. |

#### 2. Theme verdict

- Central theme: `diasporum-mobile/src/constants/theme.ts:10-85` — semantic tokens for light + dark (text, background, surface, elevated, divider, primary, onPrimary, error/success/warning/info + surfaces, like, threadLine, scrim). Read through `hooks/use-theme.ts:9-14`, which follows **system** `useColorScheme()` only. `app.json:9 userInterfaceStyle: "automatic"`.
- **No user theme setting** anywhere (no `Appearance.setColorScheme`, no stored preference, no settings row).
- **No React Navigation `ThemeProvider`** (`src/app/_layout.tsx:37-42`): navigator scene/card backgrounds fall back to the light DefaultTheme.
- Second palette `shared/theme/colors.ts:6-29 BrandColors` is static (light values) and used **413 times in 78 files** (`primary` 196, `white` 120, `error` 39, `primarySurface` 20 …). `BrandColors.primary #7C3AED` on dark `#101010` ≈ 3.3:1 (fails 4.5:1 for text); `primarySurface #EDE9FE` paints bright lavender blocks in dark mode.
- Hard-coded literals outside theme files (excluding tests): **279 hex + 119 rgb()/rgba() + 13 named = 411 literals in 86 files**. Worst: `shared/components/bootstrap-screen.tsx` 30, `features/matchmaking/components/swipe-deck.tsx` 20, `features/feed/screens/reels-screen.tsx` 18, `features/matchmaking/components/candidate-profile.tsx` 15, `components/animated-icon.tsx` 15, `features/events/screens/events-screen.tsx` 12, `matchmaking-ui.tsx` 10, `browse-grid.tsx` 10, `match-overlay.tsx` 9, `community-drawer.tsx` 9, `category-filter-bar.tsx` 9. Worst BrandColors users: `event-detail-screen.tsx` 31, `create-post-screen.tsx` 30, `reels-screen.tsx` 23, `business-workspace-screen.tsx` 21.
- Verdict: **dark mode is the design target (screen-designs are dark-first) but is implemented as an afterthought in practice** — the token set is good, adoption is ~60%, and shared primitives (`PrimaryButton`, `ErrorState`, `MatchedBadge`, `searchable-list`) themselves bypass it. Web has **no dark mode at all**.

#### 3. Findings

Severity counts: **P0 0 · P1 9 · P2 18 · P3 9** (36 total).

##### P1

**P1-1 — Every access-token refresh (15 min) recreates the API client, reloads the whole session and silently resets the home feed**
- Location: `diasporum-mobile/src/core/session/session-provider.tsx:70-77` (apiClient memo keyed on accessToken), `:85-130` (`load` keyed on accessToken) + `:135-140` effect; `features/feed/hooks/use-feed.ts:57, 144, 251-254`.
- Problem: `apiClient` identity changes on each refresh → every `createXxxApi(apiClient)` memo changes → `fetch` in `useFeed` changes → the "Initial load" effect re-runs `fetch({mode:"FOR_YOU", categoryId:null, postType:null}, null, false)` and replaces `items`, while `state.mode`/`categoryId` keep the user's selection. Simultaneously `load()` refires 5 session requests (`/auth/me`, profile, communities, active, access) and replaces `session`, re-rendering every consumer; other screens' effects keyed on their api objects refetch too.
- Impact: while scrolling, the feed jumps to page 1 of "For you" with the "Following"/category chip still highlighted (content/filter mismatch); bursts of ~5+N requests every 15 min; lost scroll position.
- Fix: create the client once per auth session (`useMemo(() => createApiClient({authContext: auth}), [])` — it already reads live tokens via `getCurrentTokens()`); key session loading on `authState.status`/`userId`, not the token; make `useFeed`'s initial-load effect run once per community.

**P1-2 — Transient refresh failure (offline / 5xx / timeout) logs the user out mid-session**
- Location: `core/auth/auth-provider.tsx:109-114`; `core/auth/auth-service.ts:57-72, 136-141, 161-165`; `core/api/api-client.ts:76-79`.
- Problem: `refreshAndUpdate` sets `status: 'unauthenticated'` for *any* error, including `NETWORK_ERROR` and `TOKEN_REFRESH_FAILED` (5xx) — only 400/401 should end the session. `restoreSession` deliberately keeps expired tokens on NETWORK_ERROR, so the first request after a cold start on a flaky network triggers a refresh → network error → login screen. The refresh `fetch` has no timeout, so a hung refresh blocks every request sharing the single-flight promise.
- Impact: users bounced to login on subway/roaming; tokens remain in SecureStore so a restart "fixes" it — confusing.
- Fix: in `refreshAndUpdate`, only clear auth on `AuthError.code === 'SESSION_EXPIRED'`; rethrow others as `ApiError.networkError` and keep the session; add `AbortSignal.timeout` to `post()` in auth-service.

**P1-3 — Theme infrastructure: system-only, no user setting, no navigation theme; root-level states unreadable in dark mode**
- Location: `src/app/_layout.tsx:20, 37-42` (no `ThemeProvider`, no `contentStyle`); `hooks/use-theme.ts:9-14`; `shared/components/error-state.tsx:103-110` (container has no background); used bare at `src/app/index.tsx:120-122` and `src/app/(app)/_layout.tsx:179-181, 195-200`.
- Problem: no way to choose Light/Dark/System; navigator scene backgrounds default to the light theme, so screens/states that don't paint their own background (ErrorState, stack transitions) show light grey under white `ThemedText` in dark mode. `ThemedView` silently ignores its `lightColor`/`darkColor` props (`components/themed-view.tsx:3-12`).
- Impact: boot/session errors and the "feature isn't available" gate are near-invisible in dark mode; white flashes during fades; no user control expected of a social app.
- Fix: add a `ThemePreferenceProvider` (System/Light/Dark persisted in SecureStore/AsyncStorage, applied with `Appearance.setColorScheme`) and wrap the root in `ThemeProvider` with themes built from `Colors`; give `ErrorState` a `theme.background`; add an Appearance row in settings.

**P1-4 — Static `BrandColors` and literals bypass the theme; concrete dark-mode breakages**
- Location: `shared/theme/colors.ts:6-29`; `src/app/(app)/(tabs)/communities.tsx:126-131` (active community card `#EDE9FE` bg with white `ThemedText` name ≈ 1.2:1); `shared/components/primary-button.tsx:26-31` (all variants static); `shared/components/error-state.tsx:111-123`; `shared/components/searchable-list.tsx:148`; `features/business/screens/business-accounts-screen.tsx:385,420,469`; `features/events/screens/events-screen.tsx:118-132` (pastels); `features/feed/components/post-item.tsx:71, 636-652` (poll badge `BrandColors.primary`).
- Problem: 413 BrandColors refs (78 files) + 411 literals (86 files) render light-palette values in dark mode. `#7C3AED` text/icons on `#101010` ≈ 3.3:1.
- Impact: unreadable selected states on the community screen, onboarding pickers and business screens; WCAG contrast failures across primary links/icons in dark mode.
- Fix: delete `BrandColors` (keep only `reaction`, move to theme `like`), codemod `BrandColors.X` → `theme.X` (`white` → `theme.onPrimary` or new `onMedia`), add tokens for on-media overlays/scrims so photo overlays stop using `#fff`/`rgba`; add an ESLint `no-restricted-syntax` rule for colour literals outside `constants/theme.ts`.

**P1-5 — N+1 follow-state request per feed row**
- Location: `features/feed/components/post-item.tsx:463-476` (also `:80-82` module cache).
- Problem: every mounted `PostItem` calls `GET /social/relationships/{authorId}` on mount, even though the backend offers batch `GET /social/relationships?ids=` (README capability matrix). Also renders an inline "Follow" pill on every unfollowed author (`:573-592`).
- Impact: up to 20 extra requests per page, re-fired on remount/scroll-back; header crowding.
- Fix: batch-fetch relationships per feed page in `useFeed` (one call with page author IDs) and pass `following` down; move follow to the avatar "+" badge (already supported by `shared/components/social/avatar.tsx` `badge="follow"`).

**P1-6 — Feed list re-renders every visible row on each viewability change**
- Location: `features/feed/screens/home-feed-screen.tsx:295-364` (`renderPost` deps include `viewableIds` and the whole `feed` object; inline `onPress/onReact/onSave/...` closures), `:366-400`, `:513-531` (`FlatList`).
- Problem: `setViewableIds` on scroll recreates `renderPost` → `renderItem` → every mounted row gets new callback props, defeating `React.memo(PostItem)`; each row also subscribes to `useSession`, `usePostTranslation`, owns a `Modal` and a `PhotoViewerModal`. `feed` (hook return object) changes on every state change. No FlashList.
- Impact: dropped frames on mid/low-end Android during scroll and video autoplay toggling.
- Fix: pass stable handlers keyed by id (`onReact(id, r)`), pass `isViewable` via a context/selector or `extraData` only for video rows, depend on individual stable callbacks not `feed`; lift the overflow menu/photo viewer to one screen-level instance; consider `@shopify/flash-list` (via `npx expo install`).

**P1-7 — Spec-compliant social components are built but unwired; feed still ships the legacy card**
- Location: unused (0 non-test imports): `features/feed/components/action-bar.tsx`, `post-body.tsx` (8-line clamp + "Show more", RTL/Ethiopic line height), `post-media.tsx`, `post-context-line.tsx`, `composer-bar.tsx`, `community-selector.tsx`, `shared/components/social/identity-line.tsx`, `features/feed/utils/post-menu.ts`, `post-context.ts`, `features/feed/hooks/use-categories.ts`. Legacy in use: `features/feed/components/post-item.tsx` (1,268 lines, exports its *own* `PostMedia` at `:294`).
- Problem: README problems #6, #7, #9, #16 remain live: row shows only `@username` (`post-item.tsx:453, 570-572`), stacked type + target pills (`:631-683`), poll badge purple fill, **no body truncation** (`:691-693` `HashtagText` without clamp), report via raw `Alert` listing 9 lower-cased enum values (`home-feed-screen.tsx:161-187`).
- Impact: one long post fills several screens; badge clutter vs the Threads benchmark; two divergent media implementations.
- Fix: rebuild `PostItem` as a composition of IdentityLine + PostContextLine + PostBody + PostMedia + ActionBar (target <300 lines), delete the duplicate `PostMedia`, replace the report Alert with the shared `action-sheet` and human labels.

**P1-8 — No in-app account deletion (store blocker)**
- Location: `src/app/(app)/settings/security.tsx` is the only settings screen (password, linked providers, sessions, sign out); no client call and no backend endpoint (`identity/.../AuthController.java` only deletes sessions/links).
- Impact: Apple App Review Guideline 5.1.1(v) and Google Play account-deletion policy require in-app deletion for apps with account creation — submission risk.
- Fix: add `DELETE /api/v1/me` (backend, with grace period + data export) and a "Delete account" flow under settings with re-auth confirmation.

**P1-9 — Web: public events pages serve fabricated events, are in the sitemap, and have dead CTAs**
- Location: `diasporum-web/app/events/page.tsx:4`, `app/events/[id]/page.tsx:4, 22-24` (`generateStaticParams` over `lib/events/mock-events.ts`), `:136-147, 187-192, 199-205, 232-237` ("Reserve a spot"/ticket buttons with no handler), `app/sitemap.ts:8-9` (`/events`, daily), `robots.ts` allows all.
- Problem: invented events/organisers are indexed and presented as real with no "preview" labelling; buttons do nothing. Styling uses Eventbrite's orange `#d1410c` / blue `#3d64ff` (22 occurrences) rather than brand tokens.
- Impact: misleading public content, SEO pollution, broken primary CTA on the only public product page.
- Fix: wire to the backend public discovery endpoint (or hide `/events` + remove from sitemap and add `noindex` until wired); CTAs deep-link to the app/store; replace hex classes with `brand-*`/`ink`/`muted` tokens.

##### P2

**P2-1 — Error envelope mismatch: field errors always dropped; backend messages ignored; 409/429 → "unexpected error"**
- Location: `diasporum-mobile/src/core/api/api-error.ts:18-24, 73-86, 100-107`.
- Problem: client reads `errors: [{field,message}]`; backend `ApiError` record sends `fieldErrors: Map<String,String>` (`platform/api/error/ApiError.java`). `userMessage` is always the generic default per status class; 409/429 map to `UNKNOWN` ("An unexpected error occurred."). `validationErrors` is consumed nowhere.
- Impact: server-side validation can't be shown inline; many alerts (e.g. "Could not close poll") show generic text.
- Fix: parse `fieldErrors` map, add `CONFLICT`/`RATE_LIMITED` codes, central `backendCode → message` map with sensible fallbacks; use field errors in forms.

**P2-2 — Navigation/IA inconsistencies**
- Location: `src/app/(app)/(tabs)/_layout.tsx:370-372` (Explore/Communities/Rooms hidden); Explore linked only from `components/app-tabs.web.tsx:27` (itself unused); `core/navigation/feature-drawer.tsx:127-136` (Voice Rooms → placeholder `features/rooms/screens/rooms-screen.tsx:117` "Coming soon"); `features/feed/components/feed-header.tsx` (community shown only as a swap icon); three different bottom navs: main tabs, `app/(app)/shop/(tabs)/_layout.tsx` (own Feed/Browse/Sell/Inbox/Profile), dating bar in `matchmaking-ui.tsx`; `core/navigation/app-tab-bar.tsx` is a hand-copied clone of the tabs layout used by `businesses-screen.tsx`; drawer lists Market + Business Directory + Shopping separately while the Market tab hubs the same modules.
- Impact: discovery (Explore/search) is unreachable on native; the user never sees which community they're in; switching features swaps the whole bottom bar.
- Fix: put Search/Explore in the header or tab bar; show the active community name as the header title/tap target; remove Voice Rooms until built; one tab bar component with feature sub-nav as top tabs.

**P2-3 — Community-module gate is a dead end and mislabelled**
- Location: `src/app/(app)/_layout.tsx:191-201`.
- Problem: deep links into a module disabled for the active community render `ErrorState` titled "Something went wrong" (32 pt) with only "Try again" (re-fetches session); no back, no "Switch community", no tab bar. On iOS there is no way out except force-quit/system gesture.
- Fix: dedicated "Not available in {community}" state with Switch community + Go home actions.

**P2-4 — Retired v10.17 marketplaces still surfaced (routes are gone)**
- Verified gone: `src/app/(app)/{jobs,properties,vehicles,spare-bag,services}` and their feature folders; `feature-nav.tsx` deleted; Market hub only Shop/Events/Business; `communityModuleForPath` has no retired paths.
- Still present: `features/ads/services/advertiser-api.ts:42-53` (PROMOTABLE_SOURCES offers Property/Vehicle/Job/Service/Spare-bag trip/request) and `:198-300` calling `/me/properties`, `/me/vehicles`, `/me/jobs`, `/spare-bag/v2/...`; `core/session/community-capabilities.ts:33-39` labels PROPERTY/VEHICLE/SPARE_BAG/JOBS/SERVICE_MARKETPLACE in the module summary; `features/ads/utils/ad-labels.ts:20-45`; `use-feature-previews.ts` docs mention "Jobs for you". Web landing `components/landing/sections.tsx:150-169` and footer `components/site/site-footer.tsx:29` advertise Spare-bag, Properties, Vehicles, Jobs, Services.
- Impact: advertisers can try to promote listings users can no longer create or view; public site promises features the app no longer has.
- Fix: trim PROMOTABLE_SOURCES to FEED_POST/BUSINESS_PROFILE/SHOP_PRODUCT/EVENT (align with backend), drop retired labels, rewrite landing marketplace section.

**P2-5 — Mobile test suite red (17 tests / 9 suites)** — see §0. Fix stale mocks (`communityContext`), update poll/translation/ticketing expectations, raise or fix slow matchmaking tests. CI should gate on `jest`.

**P2-6 — Typography/spacing tokens barely adopted; weights don't map to loaded Inter faces**
- Location: `shared/theme/text-styles.ts` (TextStyles imported by only 23 files); 1,094 `fontSize:` literals with 29 distinct sizes (9–48); 790 padding/margin literals; 467 `borderRadius` literals; 723 `fontWeight` literals. `constants/theme.ts:98-110` deprecated `Spacing` (six=64) still imported by 4 files vs `shared/theme/spacing.ts` (six=48). `components/themed-text.tsx` sets `fontFamily: Inter_500Medium`; with expo-google-fonts each weight is a separate family, so `fontWeight: '700'` on top doesn't select `Inter_700Bold` (synthesised or ignored per platform).
- Fix: extend `ThemedText` with `variant` = TextStyles keys and map weight → Inter family; lint-ban raw `fontSize`/`fontWeight` in features; remove the deprecated Spacing.

**P2-7 — Duplicated per-feature UI kits**
- Location: `features/ads/components/ads-ui.tsx`, `business-directory/components/directory-ui.tsx`, `matchmaking/components/matchmaking-ui.tsx` + `wizard-ui.tsx`, `shop/components/shop-ui.tsx`, `onboarding/components/onboarding-ui.tsx`, `events/components/ticket-ui.tsx`. Counted ≥8 status pill/badge components (StatusPill×2, StatusBadge×2, StatusChip×2, CampaignStatusBadge, CreativeStatusBadge), 7 screen headers, 6 empty states, 5 chip variants, 3 skeletons, 2 CountBadge, 2 DocumentChip, 2 action sheets, 2 event cards.
- Fix: promote to `shared/components` (Header, Chip, StatusPill(tone), EmptyState=StateView, Skeleton) and migrate feature by feature.

**P2-8 — "Verified" tick means "profile completed"**
- Location: `features/profile/screens/profile-screen.tsx:343` → `profile-identity.tsx:90-97` (`accessibilityLabel="Verified profile"`).
- Fix: remove until a backend verification field exists (IdentityLine already documents this).

**P2-9 — Settings/profile surfaces outdated**
- Location: `src/app/(app)/settings/security.tsx:155-212` (ThemedText `type="title"` = 48 pt page title, `subtitle` = 32 pt section headers, template styles), `:225-231` hard-coded `#DC2626`/`#8E8E93`, `:84` unused `unlink`; screen implemented inside `src/app` (also `(auth)/*`, `(onboarding)/*`, `(tabs)/communities.tsx`, `profile/edit.tsx`, `posts/tag/[tag].tsx` — 14 route files with StyleSheets) contrary to mobile AGENTS.md. No Appearance, Notifications, Language, Privacy/Blocked, Delete account. Profile header still stacks Workspace/Subscription/Ads promo cards (`profile-screen.tsx:345-349`); Followers/Following both open generic `/(app)/people` (`:323`).
- Fix: Settings hub (Account, Privacy & safety, Notifications, Appearance, Language, About); move screens to `features/*/screens`.

**P2-10 — Shop/messaging images bypass expo-image**
- Location: RN `Image` in `features/shop/screens/{cart,orders,product-detail,return-request,seller-products,seller-shop-settings,shop-page}-screen.tsx`, `shop/components/{order-seller-card,product-editor-parts,review-list}.tsx`, `messaging/components/{image-bubble,attachment-preview-bar}.tsx`, `events/components/event-cover.tsx`, `ads/screens/creative-detail-screen.tsx` (14 files).
- Impact: no disk cache/placeholder/transition; re-downloads signed URLs.
- Fix: switch to `expo-image` (already a dependency, used by 18 files) or `MediaImage`.

**P2-11 — Notification taps go nowhere for most types**
- Location: `features/notifications/utils/notification-route.ts:8-14` (only USER, FEED_POST, CONVERSATION, EVENT, MATCHMAKING_MATCH).
- Impact: shop order, ad review, billing, ticket, business notifications are dead taps.
- Fix: add routes for SHOP_ORDER/SELLER_ORDER/AD_CAMPAIGN/BILLING_PAYMENT/EVENT_ORDER/BUSINESS.

**P2-12 — Accessibility gaps**
- Good: 785 `accessibilityLabel`, 656 `accessibilityRole` for 691 pressables; 174 `hitSlop`; StateView/RowSkeleton.
- Gaps: dynamic type barely handled (`maxFontSizeMultiplier` 3 uses, 216 fixed `height:` values on text-bearing chips/rows, e.g. `category-filter-bar.tsx:202-207`); reduce-motion honoured in only 4 places; zero haptics; 123 raw `Alert.alert` calls (report reasons as lower-cased enums); the feed row is an `accessibilityRole="button"` that contains ~8 nested buttons (`post-item.tsx:532-544`), which VoiceOver groups poorly.
- Fix: audit at 200% text, replace fixed heights with minHeight, add `accessibilityActions` on the row, use action sheets with human labels.

**P2-13 — No localisation framework**
- Location: app-wide (0 i18n/expo-localization imports); `features/feed/utils/time-ago`; share text `post-item.tsx:504-507` `body.slice(0,140)` (splits graphemes/Ethiopic).
- Fix: adopt expo-localization + i18n catalogue; grapheme-safe truncation (`Intl.Segmenter` is already used in `shared/utils/intl.ts`).

**P2-14 — Feed chrome/clutter vs the Threads benchmark**
- Location: `home-feed-screen.tsx:450-501` (BackHomeStrip + CategoryFilterBar + FeedModeTabs on `theme.surface` lavender band), `:66-69` (pulse card inserted after the **1st** post; comment says 6th), `:253-287` (EVENT_REFERENCE cards + a separate "Upcoming events" preview card + up to 3 ads), `:128` (`fadeAnim` never animated — dead).
- Fix: one filter row (modes as segmented header, categories behind a sheet), pulse after ≥6 posts, de-duplicate event surfaces.

**P2-15 — Web has no dark mode**
- Location: `diasporum-web/app/globals.css:3-6` (only `:root` light vars), 0 `dark:` classes, no `prefers-color-scheme`.
- Fix: define dark values for `--background/--foreground/ink/muted/line` and use tokens in components.

**P2-16 — Web hard-coded colours / off-brand palette**
- Location: 187 hex literals in tsx (`app/events/[id]/page.tsx` 39, `components/events/filter-controls.tsx` 24, `app/events/page.tsx` 23, `components/landing/hero.tsx` 9 …), 144 arbitrary `[#…]` Tailwind classes, 175 raw palette classes; Eventbrite orange/blue ×22.
- Fix: use `brand-*`, `ink`, `muted`, `line` tokens exclusively; lint for `\[#` in class strings.

**P2-17 — Web lacks Privacy Policy / Terms pages**
- Location: `components/site/site-footer.tsx:5-30` (no legal column), no `app/privacy` or `app/terms` routes.
- Impact: app-store listings and the console login need a privacy policy URL; GDPR transparency.
- Fix: add `/privacy`, `/terms`, link from footer, landing and app.

**P2-18 — Moderators see "Edit" on other members' posts**
- Location: `home-feed-screen.tsx:313-321` (`canManage` includes MODERATOR/COMMUNITY_ADMIN) → `post-item.tsx:866-882`.
- Impact: either a dead action (backend 403) or moderators can rewrite members' words — both wrong. Delete/close-poll for moderators is reasonable; edit is not.
- Fix: show Edit only for `isOwner`; confirm backend rejects non-author edits.

##### P3

- **P3-1 Dead code** — 14 unused modules (see P1-7 list + `shared/components/{password-input,date-picker-field}.tsx`, `shared/utils/currencies.ts`, `features/matchmaking/utils/adult-eligibility.ts`, `core/api/api-types.ts`), Expo template leftovers (`components/app-tabs*.tsx`, `hint-row.tsx`, `ui/collapsible.tsx`, `web-badge.tsx`), ~2,000 lines of Reels behind `FEATURE_FLAGS.clips = false` (`core/config/feature-flags.ts`). Delete or move behind a clear flag boundary.
- **P3-2 Media upload** — `shared/services/media-upload.ts:34-38` has no timeout, progress or cancel for 25 MiB uploads. Use `expo/fetch` with AbortSignal + progress UI.
- **P3-3 401 retry refreshes unconditionally** — `core/api/api-client.ts:148-151`: a request that 401s after another request already rotated the token triggers a second rotation. Compare the token used vs `getCurrentTokens()` and just retry if it changed.
- **P3-4 Admin probe caches `false` on network error** — `core/admin/use-platform-admin.ts:17-22`; admins lose entry points until the client is recreated. Cache only definitive 200/403.
- **P3-5 Web refresh share window** — `diasporum-web/lib/auth/refresh.ts:24-37`: for 30 s anyone presenting the *old* refresh token gets the new pair from the in-process cache, masking backend replay detection; also per-process only. Key the cache by token hash and shorten to ~5 s; document single-instance requirement in deploy config.
- **P3-6 Web session cookies `Path=/`** — `lib/auth/cookies.ts:116-118`: admin bearer is sent with every public-page request. Scope to `/${slug}` (httpOnly, so the slug isn't exposed to JS).
- **P3-7 Web direct-path check is raw-string** — `lib/console/config.ts:44-46` compares the undecoded pathname; verify encoded variants (`/%61dmin-console`) also 404 (obscurity layer only; backend still authorises).
- **P3-8 Brand font mismatch** — web uses Geist (`app/layout.tsx:6-14`), mobile Inter. Pick one.
- **P3-9 `ThemedView` ignores `lightColor`/`darkColor`** — `components/themed-view.tsx:3-12`; remove the props or honour them.

#### 4. API client review (summary)

- Token handling: SecureStore (web: sessionStorage); proactive refresh 30 s before expiry; single-flight in `auth-service.ts:114-124`; 401 → refresh → retry once; bearer only sent to the API host (`api-client.ts:42-50`). Good foundation — defects are P1-1, P1-2, P3-3.
- Error envelope: P2-1.
- Client-side business rules: **none found that the backend should own.** Billing checkout uses idempotency keys and treats only server `SUCCEEDED` as done (`features/billing/screens/checkout-screen.tsx:92-104`); ticket checkout polls until the server reports `PAID` (`events/screens/ticket-checkout-screen.tsx:201-210`); community targeting/quota is documented as UX-only (`features/communities/utils/community-targeting.utils.ts:8,170`); module gating is UI-only and fails open on a missing snapshot (`community-capabilities.ts:60-67`), which is acceptable because the backend enforces. Payout completion is an admin endpoint under `/api/v1/admin/ticketing` (backend PLATFORM_ADMIN).

#### 5. Screens that look outdated / inconsistent (by route)

| Route | Reason |
|---|---|
| `/(app)/settings/security` | 48 pt / 32 pt template typography, hard-coded reds/greys, the only settings screen. |
| `/(app)/(tabs)` (home feed) | Legacy PostItem: handle-only identity, stacked pills, purple poll badge, no truncation, inline Follow pills; lavender band behind mode tabs; pulse card after first post. Compare `screen-designs/feed-design.jpeg` (clean rows, display name, avatar "+" follow, quiet action bar). |
| `/(app)/(tabs)/communities` | Hidden route; active card bright lavender in dark mode with unreadable name; letter avatars. |
| `/(app)/(tabs)/rooms` | "Coming soon" placeholder still reachable from drawer. |
| `/(app)/(tabs)/explore` | Unreachable on native. |
| `/(app)/(tabs)/profile` | Fake verified tick; three promo cards; Followers/Following → generic People screen. |
| `/(app)/shop/*` | Own bottom bar & UI kit; RN Image; differs from the rest of the app. |
| `/(app)/matchmaking/*` | Own UI kit and bottom bar, heavy literal colours (dark-only styling choices such as `#67E8F9`, `#FB7185`). Closest to `screen-designs/dating_screens.png` but diverges from the app's monochrome social language. |
| `/(app)/events/[id]`, `/(app)/events` | 31 / 13 static BrandColors refs; light pastel chip palettes; forced light StatusBar. |
| `/(app)/business/workspace/[accountId]` | 21 BrandColors refs incl. `primarySurface` as text colour (`business-workspace-screen.tsx:233,701,723`) — low contrast in light mode. |
| `/(app)/notifications` | No actor avatars/grouping (backend-limited) and dead taps for non-social types. |
| (any gated deep link) | "Something went wrong" dead end (P2-3). |
| web `/events`, `/events/[id]` | Mock data, Eventbrite palette, dead CTAs. |
| web `/` | Advertises retired marketplaces; no legal links. |

#### 6. Web (summary)

- Admin console auth: solid. Tokens only in httpOnly, SameSite=Lax, Secure-in-prod cookies (`lib/auth/cookies.ts`); only `proxy.ts` refreshes (single-flight with share window, `rejected` vs `unavailable` distinguished, cookies forwarded to the render and the browser); console responses `noindex`, `no-referrer`, `no-store`; slug fails closed if <16 chars; `safeConsoleRedirect` blocks open redirects; every page gates with `AdminOnly`/`adminLoad` (401 → login, 403 → no-access).
- Server actions (`ads/actions.ts`, `ad-pricing/actions.ts`, `admin-console/actions.ts`): validate UUIDs/enums/lengths, map backend codes to field errors, rely on backend PLATFORM_ADMIN; `toggleRate`/`removeRate` rethrow non-401 errors to the error boundary (minor UX).
- Public: landing is static and reasonably built (responsive header, store buttons degrade to "Coming soon"); events pages see P1-9; no dark mode (P2-15); no tests configured.

#### 7. Things verified as fixed since the design README audit

- `feature-nav.tsx` and the FeatureNav strip are gone; category bar replaced it.
- Retired route files for jobs/properties/vehicles/spare-bag/services are removed with their feature folders; no dangling `router.push` to them.
- `LightColors`/`DarkColors` dead code removed; `textTertiary` (4.83:1) and softer dark `border #3A3A3C` added.
- Post detail now has an overflow menu.
