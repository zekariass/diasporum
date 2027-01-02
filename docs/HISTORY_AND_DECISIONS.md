# Diasporum: history and decisions

Facts and design decisions extracted from the old status reports and design notes before they were deleted (owner decision Q2). Each line names the source file; the source can be recovered from git history (`git log --diff-filter=D -- <file>`).

This is not a spec. The code, `AGENTS.md` files, `DIASPORUM_REVIEW_AND_REFACTOR_PLAN.md` and the KEEP docs under `diasporum-backend/docs/` win on any conflict. Test counts, dates and file lists from the old reports were dropped on purpose.

## Contents

1. Auth and identity
2. Communities and feed
3. Events and ticketing
4. Shop and payments
5. Business accounts and directory
6. Messaging
7. Matchmaking
8. Mobile conventions
9. Retired marketplaces (jobs, properties, vehicles, services, spare bag)
10. Unimplemented backlog
11. Infrastructure and local setup

---

## 1. Auth and identity

Auth is first-party (Diasporum RS256 JWTs). The Keycloak reports and `LOCAL_KEYCLOAK_SETUP.md` were removed as obsolete; `diasporum-backend/docs/authentication-operations.md` is the living ops doc.

- Local dev can run without JWT keys: the local profile generates an ephemeral pair per boot, so all sessions die on restart. Staging and prod must set both keys; the backend fails fast if the pair does not match. (`diasporum-backend/.env.example`)
- `users` is the permanent account identity; `profiles` is the optional one-to-one extension. Business ownership and staff access reuse `business_accounts` and `business_account_members` with fixed Java role policies; there is no generic roles/permissions table. (`Diasporum_v10_13_Change_and_Decision_Report.md`)
- Every endpoint derives the actor from the authenticated principal. Client-supplied actor, participant or business IDs are never trusted. (matchmaking and messaging reports)
- Persistence rule: no JPA entities. All persistence is `JdbcTemplate` with row mappers (see `AGENTS.md`).

## 2. Communities and feed

### Default and Extended communities (v10.13)
(`Diasporum_Default_Extended_Community_System_Design.md`)

- A usable community context needs an active account, an active community and an `ACTIVE` membership. The community's origin country must equal the user's `profiles.origin_country_id`.
- Default community: origin equals the profile origin and destination equals the profile's current country. Extended (`ORIGIN_EXTENDED`): origin matches but the destination differs from the current country, and membership is explicit (joined through the normal discovery/join flow).
- Classification is derived on every authorization decision. A client-supplied access type, module map, price, credit balance or eligibility is never trusted.
- `CommunityAccessPolicyService` is the central policy; `CommunityApi` exposes validated context and module eligibility to other modules. Unknown modules and unavailable capabilities fail closed.
- Extended communities enable Feed, Reels, Matchmaking and Community Help only. Business Directory, Events, Shop, chat, voice rooms and people connect are denied and hidden. Scoped `COMMUNITY_MODULE_{MODULE}` flags can disable a module further but cannot widen the Extended allow-list.
- Country change: a current-country change activates the new Default community and reclassifies other memberships by derivation. An origin-country change ends memberships whose origin no longer matches. Posts, help rows, matches, conversations and billing usage are not deleted.
- Extended-community billing: four `PER_TARGET` quota features (`EXTENDED_FEED_POST_PUBLISH`, `EXTENDED_REEL_PUBLISH`, `EXTENDED_MATCHMAKING_LIKE`, `EXTENDED_COMMUNITY_HELP_REQUEST_PUBLISH`), keyed on `target_type='COMMUNITY'`. Browsing, reactions, comments, saves, PASS, received likes and existing conversations are never charged. If no entitlement or grant is configured, the actions are free while the scoped fallback rule is enabled.
- A chargeable operation runs its domain writes and billing consumption in one transaction. Usage reversal is append-only (`reversed_at`, reason, actor, grant reference).
- Feed post, Reel and Community Help creation support whole-request replay: optional body `idempotencyKey`, derived as `feed-post-create:{key}` or `feed-help-create:{key}`, serialised by a PostgreSQL advisory lock, bound to a SHA-256 of the payload, with the stored JSON response committed together with the domain write.

### v10.15 community redesign (design basis of V31-V33)
(`Diasporum_v10_15_Design_Update.md`)

- A community is `origin_country_id` plus `destination_country_id`. A "home country" community has origin equal to destination. Each user or business has one derived primary community; users cannot set it by hand.
- Secondary communities are governed by billing entitlements, split into same-origin and different-origin. In a secondary community, viewing, liking, commenting, saving and sharing all need an entitlement, and posting needs an entitlement plus quota. The primary community is free (posting is quota limited).
- Posts can target several communities; `feed_posts.is_sponsored` was superseded by the ads module (a post counts as sponsored when an active `ad_creative_sources` row with a `PROMOTED_CONTENT` creative references it).
- Country verification design: `country_verifications` (methods `LIVE_LOCATION`, `MANUAL_REVIEW`, `ADMIN_OVERRIDE`, `DOCUMENT`) plus per-country `country_verification_config` (`grace_period_days` default 30, optional re-verification interval).
- Ads design notes (see also `diasporum-backend/docs/ads/system-design.md`): no `ad_accounts` table (reuse users and business membership); no per-impression or per-click rows (counters in `ad_campaign_metrics`); community sponsorship is a campaign kind; individuals and businesses can both advertise.

### Feed category refactor (v10.17, implemented as V62)
(`Diasporum_v10.17_System_Design.md`)

- Primary feed categories became canonical codes on `country_categories.category_code`: `GENERAL`, `QUESTIONS`, `HELP`, `JOB`, `PROPERTY`, `VEHICLE`, `SPARE_BAG`, `SERVICE`, `POLL`. Display name, icon, colour, order and enabled flag stay per country. `category_code` is immutable after creation (application-layer rule).
- The 13 older subject-based categories (housing, work-career, immigration-legal and so on) were deactivated but kept, because historical posts reference them by FK. `trg_feed_post_country_category` still validates that a category belongs to the post's country and the `FEED` module.
- New HELP-category posts use `post_type='GENERAL'`. `COMMUNITY_HELP` is a legacy post type with a mandatory `community_help_posts` companion row (lifecycle OPEN, PAUSED, RESOLVED, CLOSED, EXPIRED).
- Events appear in the community feed as `EVENT_REFERENCE` items (`itemId` `EVENT_REFERENCE:<event_uuid>`), using the existing `event_listing_communities` mapping; no new mapping table.
- The standalone mobile marketplace routes (jobs, properties, vehicles, spare-bag, services) were retired from the app. The v10.17 design said "tables preserved"; the review plan (Q1) now schedules the backend modules and tables for removal.
- The three v10.17 docs said "awaiting implementation" but V62, the `EVENT_REFERENCE` feed items and the route removal are all done.

### Polls (V59)
(`DIASPORUM_POLLS_REPORT.md`)

- Polls live in the `feed` module as `feed_posts.post_type='POLL'` with poll child tables. Generic `POST /feed/posts` rejects `POLL`; creation goes through `POST /api/v1/feed/polls`, which creates the parent post and poll rows in one transaction.
- Rules: question 1-20,000 chars; 2 to `maxOptions` options (default 10, range 2-20), each up to 250 chars; duplicate options (trimmed, case-insensitive) rejected.
- State (`ACTIVE`, `EXPIRED`, `CLOSED`) is derived from the database clock on every read. Closed or expired polls cannot be reopened; explicit close is idempotent.
- Options and policies are editable only before the first vote. Deadline edits only while active.
- Result visibility `IMMEDIATE`, `AFTER_VOTING` or `AFTER_CLOSE` applies equally to creator and viewers. Hidden aggregates serialise as `null`, never 0. A viewer's own selections stay visible. Anonymous polls expose no voter identities.
- `totalVoters` counts distinct voters; `totalVotes` counts vote rows. Percentage is `optionVoteCount / totalVoters`, one decimal, half-up (multi-choice can exceed 100%).
- Voting is serialised with row locks plus per-poll/user advisory locks. A single-choice change is an atomic UPDATE and needs no withdrawal permission. Withdrawal needs the policy flag.
- Rate limits (DB-backed rolling windows): `diasporum.feed.polls.create-per-hour` (10) and `diasporum.feed.polls.vote-per-minute` (120, new vote rows only). Poll reporting uses `ModerationApi` with target type `FEED_POST` (details max 4,000 chars).

### Nearby-feed and Not-Interested proposals
See section 10.

## 3. Events and ticketing

### Events
(`DIASPORUM_EVENTS_IMPLEMENTATION_REPORT.md`)

- Status values `GOING`, `INTERESTED`, `NOT_GOING`, `WAITLISTED`; one row per `(event_id, user_id)` (upsert).
- Going beyond `capacity` becomes `WAITLISTED`, not an error. Cancellation or capacity increase promotes the waitlist in FIFO order. RSVP and capacity changes lock the event row (`SELECT ... FOR UPDATE`) so capacity is never oversold.
- Lifecycle: draft, published, cancelled (`cancelled_at` plus reason; stays visible to participants), soft-deleted (organiser only, before start). RSVP is blocked for drafts, cancelled and started events. After start only title, description, cover and capacity increases can be edited.
- Visibility `COMMUNITY` (accepted members only) or `COUNTRY` (users whose current country matches the event's country). Switching is manager-only and before start only. Modes are `IN_PERSON` and `ONLINE_EXTERNAL`; `ONLINE_VOICE` returns `ONLINE_VOICE_NOT_SUPPORTED`.
- `events.voice_room_id` (V5) is a platform-owned reference only; provider credentials, URLs or tokens are never stored on `events`.
- Edit, cancel, delete and publish are for the organiser or an authorised manager of a business-owned event (resolved through `BusinessAccountsApi`). Participants are visible only to viewers who can see the event.
- Cover images use media purpose `EVENT`; the signed download URL endpoint re-checks event visibility server-side.
- Mobile date/time uses native pickers; stored wall-clock strings are interpreted in the event's IANA timezone, mapped through the device zone (DST-safe; rejects calendar overflow such as Feb 30).

### Ticketing
(`DIASPORUM_EVENT_TICKETING_IMPLEMENTATION_REPORT.md`, `Diasporum_v10_15_Design_Update.md` section 5)

- Payment model: buyers pay the platform Stripe account (PaymentIntents), money is tracked in an append-only organiser ledger, and payouts are manual by platform staff. No Stripe Connect and no organiser Stripe accounts. (Review plan A-8: this is still hard-wired outside the `payments` module.)
- Service layer lives in `events.internal.application.ticketing`. Stripe is an events-scoped REST adapter (no Stripe SDK); config under `diasporum.events.ticketing.*` (`STRIPE_SECRET_KEY`, `STRIPE_TICKETS_WEBHOOK_SECRET`, `STRIPE_API_BASE`, `PAYOUT_DATA_ENCRYPTION_KEY`, reservation/payment TTL PT15M, expiry interval PT1M).
- Fail-closed: blank Stripe key gives 503 `PAYMENT_PROVIDER_UNAVAILABLE` for paid checkout (free tickets still work); blank payout key gives 503 `PAYOUT_ENCRYPTION_UNAVAILABLE` for payout-account writes.
- Payout details are AES-256-GCM encrypted (`v1:` + base64(iv||ciphertext)); V38 widened `iban`, `account_number`, `mobile_money_phone` to `text`. Editing a payout account resets `verification_status` to PENDING; reads are masked.
- Inventory: reservation is one guarded UPDATE (`quantity_sold + quantity_reserved + q <= quantity_total`), 0 rows gives 409 `TICKETS_SOLD_OUT`; the CHECK is only the backstop.
- Order states: RESERVED, PAYMENT_PENDING, PAID, EXPIRED, CANCELLED, then REFUND_REQUESTED, PARTIALLY_REFUNDED, REFUNDED (`PENDING` is unused). Every transition is a locked conditional update plus a `ticket_order_status_history` row, so webhook, worker and buyer paths cannot both win. Free orders go RESERVED to PAID in one transaction.
- PAID is one transaction: order, held-to-sold inventory, reservation CONFIRMED, order items (price snapshots), issued tickets (opaque random codes), ledger sale and fee rows.
- Late payment (money lands for an EXPIRED/CANCELLED order or with no inventory): nothing is fulfilled; a full `ADMIN_OVERRIDE` refund is queued (`late-payment:{orderId}`).
- Refunds are whole-ticket: PENDING, APPROVED (organiser finance role or admin), PROCESSING, PROCESSED or FAILED. PROCESSED is one idempotent transaction (ticket REFUNDED, `quantity_sold - 1`, ledger `REFUND_DEDUCTION` debit and `FEE_REFUND` credit).
- Payouts are MANUAL only: PENDING, ON_HOLD, PROCESSING (needs a VERIFIED payout account), COMPLETED (records `transfer_reference`, writes a ledger `PAYOUT` debit). `canManageFinances` is OWNER/ADMINISTRATOR only; editors run events but do not move money.
- Fee config resolution: (country, category), then (country, any), then (global, any). No fee rows are seeded, so the fallback is zero fee and `payout_delay_days` 7. Per-unit fee is `round(unitNet * commission_rate_bps / 10000) + fixed fee` (fixed fee only when currencies match; no FX). `events.ticket_fee_model` (BUYER_PAYS, ORGANISER_ABSORBS, SPLIT) overrides the config.
- Payout eligibility: `coalesce(ends_at, starts_at) + payout_delay_days <= now`; available is ledger credit minus debit minus open payouts, and must be positive and at least `min_payout_amount`.
- Idempotency keys: orders `buyerId:clientKey` (reuse with another reservation gives 409 `IDEMPOTENCY_KEY_REUSED`); refunds `refund:{ticketId}:{attempt}`; payouts `actorId:clientKey`; ledger keys `order:{id}:sale|fee`, `refund:{id}:deduction|fee`, `payout:{id}` with `ON CONFLICT DO NOTHING`.
- Webhook (`POST /api/v1/webhooks/ticket-payments`): verify the Stripe signature before storing anything; insert-dedup committed separately; objects are re-fetched from Stripe rather than trusted from the payload.
- Design rationale for the ticketing tables (v10.15): organiser ledger for balances, reservations against overselling, one currency per event (`ticket_currency_code` plus trigger), per-event `refund_policy` and `refund_cutoff_hours`, `is_offline_scan`/`synced_at` on check-ins for poor venue connectivity, a `TRANSFERRED` ticket status (ticket transfer not yet implemented).

## 4. Shop and payments

The living docs are `diasporum-backend/docs/shop-payments/` (ADR-001, system design, provider matrix, deployment). The v10.13 shop model docs were removed; only decisions still in force are kept here.
(`Diasporum_v10_13_Change_and_Decision_Report.md`, `Diasporum_Shop_Marketplace_Data_Model_v10_13.md`)

- The shop is a separate domain from the lead-based service marketplace. Sellers are individuals or Business Accounts; a legal seller can run several shops.
- Money is stored in integer minor units with ISO 4217 codes; one checkout/order uses one currency; variant prices are explicit per market country. One central global `product_categories` taxonomy, separate from the other taxonomies.
- Products have at least one purchasable variant and seller-scoped SKUs. Stock is held per variant and location; checkout reservations (initially 15 minutes) are released idempotently by the backend. Digital goods are deferred.
- One multi-shop cart yields one customer-facing parent order containing seller orders; fulfilment, shipments, returns and refunds progress independently per seller order.
- Orders are created `PAYMENT_PENDING` at checkout confirmation, then the PaymentIntent is created idempotently; a verified payment-success webhook finalises the order and stock.
- Reuse existing shared structures: `featured_items` placements (SHOP/PRODUCT), `reports`, `moderation_actions`, `audit_logs`, notifications, `idempotency_keys`, `outbox_events`, immutable order address snapshots.
- Superseded: the v10.13 "single platform charge then Stripe Connect transfers" proposal. Buyer collection and seller payout are now separate database-configured capabilities (ADR-001, V40-V43).
- Tax: provider-backed (seven dedicated tables); no custom country-by-country rules engine. Tax liability and invoice issuer still need legal/accounting approval.
- Shipping: seller flat-rate, weight-based, free/threshold, Shippo-calculated and seller-managed external options; a seller order can have several shipments and packages.
- Premium subscriptions by card (V110): `StripeBillingPaymentProvider` sells prepaid terms on a Stripe-hosted Checkout Session (`mode=payment`, card) on the platform account; no SDK, no auto-renewing Stripe subscriptions (RECURRING is refused and V110 stops seeded GB/US capability rows from advertising it). Settled only from the re-fetched session (`client_reference_id` must name the payment; amount and currency must match); webhook `POST /api/v1/billing/webhooks/stripe` is signature-verified before anything is stored and deduplicated in `billing_webhook_events`; the reconcile job re-checks pending Stripe payments. Fails closed until `STRIPE_SECRET_KEY`, `STRIPE_BILLING_WEBHOOK_SECRET` and an HTTPS `DIASPORUM_BILLING_STRIPE_RETURN_URL` are set; `payment_providers.is_active` for STRIPE stays an operator switch, never a seed.
- Paying for ads on the website: the business dashboard pays through the same hosted checkouts, and comes back to `DIASPORUM_BILLING_WEB_RETURN_URL`; without that setting hosted methods are hidden on the web. The advertiser chooses the amount (at least 1,000 views or 10 clicks), may add more at any time, and the budget grows to what was paid. The apps keep selling fixed packs through the stores.
- Provider-statement reconciliation (V111): the shop reconciliation endpoint also compares Stripe balance transactions with payment, refund, transfer and sweep records (`MISSING_IN_RECORDS`, `MISSING_AT_PROVIDER`, `AMOUNT_MISMATCH`, `CURRENCY_MISMATCH`); providers without a statement API report `STATEMENT_NOT_SUPPORTED`. See `docs/shop-payments/system-design.md`.
- Test-report lessons (`diasporum-backend/docs/shop-payments/test-report.md`, 2026-11-17): a full verify run had a real FK regression where V41 capability rows blocked the `DELETE FROM countries` test cleanup. It was fixed by following the V35 `ON DELETE CASCADE` convention. Other earlier errors were Docker contention from concurrent Testcontainers runs.

## 5. Business accounts and directory

(`DIASPORUM_BUSINESS_ACCOUNT_MOBILE_IMPLEMENTATION_REPORT.md`, `DIASPORUM_BUSINESS_DIRECTORY_IMPLEMENTATION_REPORT.md`; field spec is `diasporum-backend/docs/business-directory/spec.md`)

- Fixed membership roles: `OWNER`, `ADMINISTRATOR`, `EDITOR`, `LISTING_MANAGER`, `BILLING_MANAGER`. Membership states: accepted, revoked, suspended, closed. Creating an account bootstraps an accepted `OWNER` and audit records in the same transaction (database trigger). Active or suspended accounts need an accepted active owner.
- The mobile app uses backend-returned capability flags for visibility, not role labels, and frontend visibility is never treated as authorization. Unknown roles get no capabilities.
- Pending and revoked memberships and closed accounts are excluded from the account selector; suspended accounts stay visible with their status.
- Team and invitation management (invite, accept, decline, revoke, role change, ownership transfer, seat limits) was not implemented in that slice.
- Directory profile has exactly one owner, personal or Business Account. Management needs live OWNER/ADMINISTRATOR/EDITOR membership, re-checked every operation (revocation is immediate). Non-public profiles are visible to managers only.
- Directory discovery: published-only; filters keyword, category, country, city, community, verification and PostGIS nearby; opaque keyset cursors, max page 50.
- Reviews: one current 1-5 review per user per profile, owner edit/delete, manager responses, trigger-maintained aggregates. Saves are idempotent. Verification is staff-only and audited; no profile is automatically verified. Branch public-address privacy is enforced.
- Managers (only) see `selectedCommunityIds` for `SELECTED_COMMUNITIES` visibility so the edit form can show the current audience.

## 6. Messaging

(`DIASPORUM_MESSAGING_IMPLEMENTATION_REPORT.md`)

- Conversation uniqueness is `(context_type, context_id, participant pair)`, enforced by the DB normalisation trigger; repeat creates return the existing row.
- Context types: `GENERAL`, `BUSINESS_PROFILE`, `EVENT`, `COMMUNITY_HELP_POST` plus the retired `PROPERTY_LISTING`, `VEHICLE_LISTING`, `JOB_LISTING`, `SPARE_BAG_CONTACT`, `SERVICE_REQUEST`. Contextual conversations start `ACCEPTED` after context authorisation; the context owner must be a participant (DB trigger). `SPARE_BAG_CONTACT` is module-API-only (REST returns `INVALID_CONTEXT_TYPE`).
- Authorisation error mapping: participant binding failure 400 `CONTEXT_RECIPIENT_MISMATCH`; business membership failure 403 `NOT_AUTHORIZED_ACTOR`; unsupported request acceptance 400 `CONTEXT_REQUEST_UNSUPPORTED`; other existence/status/visibility failures 403 `CONTEXT_NOT_AVAILABLE` (so callers cannot probe for resources).
- `dm_permission` applies to `GENERAL` conversations only (`NONE`, `MUTUAL_FOLLOWERS`, `COMMUNITY_MEMBERS`, `INTERACTED_USERS`, `EVERYONE`). One-way follows never grant access. `diasporum.messaging.context-respects-dm-permission=true` also applies it to contextual recipients.
- If privacy requires it, a GENERAL conversation becomes `REQUESTED`; the recipient accepts or declines. Request conversations accept only the requester's initial message.
- Blocks in either direction override everything and are re-checked on creation and every send. `DIRECT_MESSAGES`/`ALL` mutes block creation and sending.
- Abuse protection (DB-backed, keyed on acting user id): hourly and daily conversation-creation quotas, per-minute send limit, cap on outstanding requests (429 `MESSAGE_REQUEST_LIMIT`), decline cooldown (403 `MESSAGE_REQUEST_COOLDOWN`). Retrieving an existing conversation never consumes quota. Config under `diasporum.messaging.*`.
- Sends are idempotent via `client_message_id`; history uses keyset pagination on `sequence_no`; read state is a monotonic per-participant cursor; delete is soft and sender-only. Business actors: `participant_*_id` holds the acting member and `participant_*_business_account_id` the business, re-validated live.
- Realtime is transport only: events go through the transactional `outbox_events` table and an `@Scheduled` dispatcher after commit. Payloads are metadata-only, channels derive from the authenticated identity, and the realtime credentials stay server-side (today Centrifugo's `CENTRIFUGO_API_KEY` and `CENTRIFUGO_TOKEN_HMAC_SECRET`; before 2026-12-31, `ABLY_API_KEY`). Clients reconcile from the REST API after an event or reconnect. If the realtime server is down, events stay queued.
- Decision 2026-12-31: realtime moved from Ably to a self-hosted Centrifugo v6 server because of Ably's pricing change. It is still transport only through the outbox. Each user has one personal `user:{id}` channel; the backend's connection JWT (`POST /api/v1/realtime/token`, which also returns the websocket URL) subscribes it on the server side through the `channels` claim, and clients can neither subscribe nor publish. Publication `data` carries the event `type` (there is no separate event name) and `eventId` for outbox events. The `user` namespace keeps a small history (50 messages, 120 s) with forced recovery so short network drops replay missed events. The outbox destination is now `REALTIME`; the `ABLY` enum label is kept as a legacy alias for the same destination (PostgreSQL cannot drop an enum label), and the dispatcher still claims it. Server config: `centrifugo/` and the `realtime` compose profile.

## 7. Matchmaking

(`DIASPORUM_MATCHMAKING_REPORT.md`)

- Profile statuses users can set: `DRAFT`, `ACTIVE`, `PAUSED`. `SUSPENDED` and `DELETED` are system-managed.
- Activation needs: an adult user, discovery opt-in, a saved preference record, valid owner-owned taxonomy/reference data, and valid purpose-correct media. A photo is optional since V99: the platform avatar stands in.
- Deleting a profile closes active matches and marks the profile `DELETED`. Pausing removes the profile from discovery but keeps existing matches viewable and unmatchable (the match list does not require discovery eligibility).
- Discovery is reciprocal (both users must satisfy each other's requirements) and excludes blocked users. Candidate and match details return not-found rather than 403 to avoid disclosure.
- Identity (V99, replaces "hide name / blur until match"): everyone has a nickname (`anonymous_alias`) and a platform avatar (`matchmaking_avatars`, artwork in `resources/matchmaking/avatars`). Both are shown everywhere in Dating, also to matches, unless the member turns on `show_real_name`. The dating bio and `show_city` belong to the dating profile, not the main one. Private address coordinates are never in public DTOs.
- Photos and videos have two levels. Public: `photos_public` shows them to everyone who can see the profile. Match: one person asks, the other accepts, and both see each other's (`matchmaking_photo_reveals`, one row per match); it is only offered while the other person's photos are not public. After accepting, neither can hide them for `DIASPORUM_MATCHMAKING_REVEAL_LOCK` (default 24 h, fixed per reveal when it is accepted); after that, hiding by one hides both. After a decline or a hide, asking again waits for `DIASPORUM_MATCHMAKING_REVEAL_REQUEST_COOLDOWN`. The lock never stops unmatching, blocking or deleting a photo. Viewers without access get no URL at all, only `hasHiddenPhotos`.
- A match has its own conversation (`MATCHMAKING_MATCH`, context id = match), apart from a personal thread of the same two people. It names the other side by handle, nickname and avatar only, in REST, realtime and push.
- Discovery is a list, not a card deck. It can be narrowed by the country people live in and by community; choosing a joined community turns dating on there, and one that is not joined opens its page.
- A cancel-like only affects the actor's current outgoing active LIKE (history `LIKE_CANCELLED`, swipe `WITHDRAWN`). Rewind only affects the latest eligible unreversed swipe chosen by the server.
- Mutual match is application-owned (V12 removed the automatic triggers): advisory transaction locks serialise pair mutations; match, friendship, conversation link, billing, notifications and outbox events commit in one transaction (`MATCHMAKING_MATCHED`, `MATCHMAKING_UNMATCHED`).
- Unmatch locks the match, is idempotent, and changes match state only: friendship, accepted conversation and message history are preserved.
- `SocialApi.isFriend` means durable friendship only. Mutual-follow checks use both `isFollowing(a, b)` and `isFollowing(b, a)`. Messaging checks reciprocal follows explicitly for `MUTUAL_FOLLOWERS`.
- Reports use the shared moderation queue (details up to 4,000 chars, duplicates rejected).
- Photos: at most one primary per profile (partial unique index; a photo, never a video), `(user_id, sort_order)` unique, deleting the primary auto-promotes the next via an `AFTER DELETE` trigger.
- Erasure: no profile-erasure flow beyond delete-and-close-matches exists (still on the backlog in the review plan).

## 8. Mobile conventions

- Navigation (`DIASPORUM_MOBILE_NAV_DRAWERS_REPORT.md`; overlaps `docs/design/social/SOCIAL_NAVIGATION.md`): a global left `FeatureDrawer` (hamburger), a per-feature right drawer registered through `FeatureRightDrawerScope` / `useFeatureRightDrawer`, and a separate `CommunityDrawer` (opened by the FeatureDrawer footer and the feed header swap button). Only one drawer is visible at a time; `openRight` does nothing without a registered drawer; the right-edge swipe never opens the community drawer. Implemented with Modal plus `Animated.timing` (260 ms in, 220 ms out, 320 px panel), no react-navigation drawer. The Feed (Home) tab has no right drawer. Code is in `diasporum-mobile/src/core/navigation/`.
- Media URLs (`DIASPORUM_PHASE_3C_MEDIA_RELIABILITY_REPORT.md`): backend download URLs expire after 2 minutes (upload 15 minutes, max upload 25 MiB) and the response has no `expiresAt`. The client cache (`media-cache.ts`) therefore uses a conservative 100 s TTL with in-flight de-duplication, and `MediaImage` and the reels player refresh once and retry on error (no retry loop).
- Reel publishing: on a definite 4xx from `createPost` after upload, delete the asset (`DELETE /api/v1/media/{assetId}`) best-effort. Do not delete on timeout or 5xx, because the post may exist. Orphan sweep on the server (READY, unattached, older than a grace period) was never built; there is no create-post idempotency endpoint for ambiguous timeouts. A backward-compatible `expiresAt` on the download-URL response remains a deferred improvement.

## 9. Retired marketplaces (jobs, properties, vehicles, services, spare bag)

Removed from the product in v10.17 (mobile screens) and scheduled for backend removal in the review plan (Q1, B-1). Below is only what the decommission needs.

### Jobs (`DIASPORUM_JOBS_IMPLEMENTATION_REPORT.md`)
- Migration V7; tables `job_listings`, `job_listing_categories`, `job_media`, `job_applications`. Statuses `DRAFT`, `PAUSED`, `PUBLISHED`, `CLOSED`, `EXPIRED` (lazy expiry; soft delete via `deleted_at`).
- API under `/api/v1/jobs` (categories, CRUD, publish, close, media download URL, save, report, `/me`). Contact goes through Messaging context `JOB_LISTING`. Reports use target type `JOB`; media purpose `JOB`.

### Properties (`DIASPORUM_PROPERTY_MODULE.md`)
- Migration V9; tables `property_listings`, `property_media` (plus addresses, amenities, audiences). Terminal `CLOSED` status with `closed_at`. API `/api/v1/properties`, `/me/properties`; media purpose `PROPERTY`; messaging context `PROPERTY_LISTING`.
- Core searchable fields were relational; `additionalAttributes` JSONB was limited to bounded category-aware keys (residential: energyRating, yearBuilt, floor, parkingSpaces, petsAllowed, smokingAllowed, reference; land: plotUse, planningPermission; commercial: commercialUse and similar).

### Vehicles
- Tables `vehicle_listings`, `vehicle_media`, `vehicle_saved_searches`; messaging context `VEHICLE_LISTING`. (No dedicated report survives.)

### Services (`SERVICE_MARKETPLACE_IMPLEMENTATION_REPORT.md`)
- Lead-generation marketplace: providers with category mappings, one base point and a 1-300 km radius, ACTIVE/PAUSED/CLOSED; customer requests (OPEN/PAUSED), responses, reviews, paid lead access via Billing (`/api/v1/service/requests/{id}/lead-access/quote`, `/service/lead-access/me`).
- Migration V13 (non-transactional Flyway config) added only integration reference values. Tables include `service_listings`, `service_leads`, `service_packages`. Messaging context `SERVICE_REQUEST`.

### Spare bag (`DIASPORUM_SPARE_BAG_REDESIGN_IMPLEMENTATION_REPORT.md`)
- Two models coexist. Legacy: listings and contact requests (`/api/v1/spare-bag/listings*`, `/contact-requests*`, `/airports`, `/categories`, `SpareBagExpiryWorker`). v10.15 ("v2"): traveller profiles, journeys, sender requests and items, per-country config (V31 tables, V32 units, V39 `spare_bag_match_requests`), under `/api/v1/spare-bag/v2/**` and `/api/v1/admin/spare-bag/**`, code in `sparebag/internal/application/v2` and `.../persistence/v2`.
- v2 moderation: `moderation-mode` property, guarded `PENDING_REVIEW` updates, admin endpoints, `moderation_actions` plus `audit_logs`. Rejection returns a posting to DRAFT (no REJECTED status).
- Spare-bag visibility (v10.15 design): a community whose destination matches the sender's from-country or to-country can see and respond; the home-country community can see items to/from its country. Availability and prohibited categories are configured per country (`country-config`).
- All of the above sits behind the community `SPARE_BAG` module interceptor on `/api/v1/spare-bag/**`.

## 10. Unimplemented backlog

Proposals that were never applied; their original migration numbers (V6, V7) are long taken, so use the next free number.

- Nearby feed (`DIASPORUM_NEARBY_FEED_MIGRATION_PROPOSAL.md`): add nullable `feed_posts.location geography(Point,4326)` with a partial GiST index (`WHERE location IS NOT NULL AND status='PUBLISHED' AND deleted_at IS NULL`). Rejected alternatives: reuse `profiles.discovery_location` (leaks author position) and community centroid (not per-post). Opt-in per post; queried with `ST_DWithin`; never return raw geometry, distance or coordinates in payloads or logs; same visibility, block, mute and membership filters; keyset cursor.
- Not interested (`DIASPORUM_NOT_INTERESTED_MIGRATION_PROPOSAL.md`): one Feed-owned table `user_feed_preferences(user_id, kind ITEM|CATEGORY, content_type, content_id NULL for CATEGORY, created_at)` with two partial unique indexes. Stays distinct from Save (`post_saves`), Mute (`personal_mutes`) and Block (`user_blocks`). Undo is `DELETE`; works across feeds and external `content_reference_type` values; `expires_at` only if product wants temporary suppression.
- Other backlog is tracked in the review plan (featured placements, voice/chat, erasure, reports queue).

## 11. Infrastructure and local setup

Source for this section: `LOCAL_DATABASE_SETUP.md`, checked against `compose.yaml`, `AGENTS.md` and `diasporum-backend/.env.example`. Dropped as obsolete: the throwaway validation container (`diasporum-pg-validate`, port 55432), the `V1__baseline.sql` Flyway-adoption notes (V1 is archived) and the Keycloak variables (`KEYCLOAK_ISSUER_URI`, `KEYCLOAK_AUDIENCE`).

### Local setup

- Stack: Docker (engine running) with PostgreSQL 17 + PostGIS 3.5 (`postgis/postgis:17-3.5`), Java 21 for the backend, Node for web and mobile. A `psql` client is optional.
- Env files are per project; there is no shared root `.env`:

| File | Git | Used by |
|---|---|---|
| `diasporum-backend/.env` | ignored | `docker compose --env-file` and the Spring local profile |
| `diasporum-backend/.env.example` | committed | template |
| `diasporum-mobile/.env`, `.env.example` | ignored / committed | Expo; client-safe only (`EXPO_PUBLIC_API_BASE_URL`) |
| `diasporum-web/.env.local`, `.env.example` | ignored / committed | Next.js (`API_BASE_URL` server-side, `NEXT_PUBLIC_API_BASE_URL` public) |

- New machine: copy `diasporum-backend/.env.example` to `diasporum-backend/.env` and set a local `DIASPORUM_DB_PASSWORD`. The DB password lives only in the backend `.env`; web and mobile never receive database credentials, and `DIASPORUM_DB_URL` contains no password.
- Commands from the repo root (PowerShell):

```powershell
docker compose --env-file .\diasporum-backend\.env up -d      # create + start
docker compose --env-file .\diasporum-backend\.env ps         # expect "healthy"
docker compose --env-file .\diasporum-backend\.env logs -f postgres
docker compose --env-file .\diasporum-backend\.env stop       # data preserved
docker compose --env-file .\diasporum-backend\.env start
docker exec diasporum-postgres pg_isready -U diasporum -d <DIASPORUM_DB_NAME>
```

- Danger: `docker compose down -v` deletes the named volume `diasporum-postgres-data` and all local data. Plain `stop`, `start` and `down` keep it.
- `compose.yaml` maps only `POSTGRES_DB/USER/PASSWORD` into the container. The host port defaults to `5433` (bound to `127.0.0.1`) because a native PostgreSQL service may already own 5432; change `DIASPORUM_DB_PORT` and `DIASPORUM_DB_URL` together to relocate it.
- JDBC URL: from the host `jdbc:postgresql://localhost:5433/<db>`; from inside the Compose network `jdbc:postgresql://postgres:5432/<db>` (service name and container port, not `localhost`).
- Spring Boot does not auto-load `.env`: export the variables, use IDE env-file support or `direnv`, then run `./mvnw spring-boot:run -Dspring-boot.run.profiles=local`. Flyway applies all migrations to the empty database on first start; the schema SQL is not run automatically.
- Database name: `compose.yaml` defaults to `diasporum_dev` when `DIASPORUM_DB_NAME` is unset, but `.env.example` sets `diasporum_dev_v10_12` and so does `seed_categories.sql`. Whatever `.env` says wins; keep the name and the URL consistent.
- Data persists in the named volume `diasporum-postgres-data`; first boot creates the database and enables PostGIS.
- Known doc drift: the `compose.yaml` header and `security/package-info.java` still mention Keycloak (review plan C.6 item 10).
- Realtime (optional): `docker compose --env-file diasporum-backend/.env --profile realtime up -d centrifugo` starts Centrifugo on `127.0.0.1:8000` with `centrifugo/config.json`; a plain `up -d` still starts PostgreSQL alone. Setup and production notes: `centrifugo/README.md`.
