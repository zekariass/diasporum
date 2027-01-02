# Dyaspor Web

Next.js 16 / React 19 / Tailwind CSS 4 / TypeScript 5 — web frontend for the
Dyaspor platform: public landing page, public events pages (backend public events API), a
business dashboard for sellers, and a hidden platform-admin console wired to the backend.

## Current state

- `/` — static marketing/info landing page (`components/landing/`)
- `/events`, `/events/[id]` — public events from `GET /api/v1/public/events[/{id}]` (no mock data: an unreachable or empty API shows an honest empty state and the page goes noindex). Filters and cursor paging are URL params; RSVP and tickets happen in the app (CTAs deep-link to `diasporummobile://events/<id>`, store links as fallback); `generateMetadata`, schema.org Event JSON-LD and `sitemap.ts` come from real events
- `/p/[id]`, `/invite` — landing pages for links shared from the app (`components/share/`, `lib/share/`). Fixed copy only: no post content (posts are members-only) and nothing from the URL is rendered; "Open in the app" uses `diasporummobile://posts/<id>` / `community/<c>` (valid UUID `?c=`) / home. Both noindex; robots disallows `/p/`
- `/.well-known/apple-app-site-association`, `/.well-known/assetlinks.json` — app-link verification for `/p/*`, `/events/*`, `/invite`, built per request from `APPLE_TEAM_ID` / `ANDROID_SHA256_CERT_FINGERPRINTS` (unset → 404); excluded from the proxy matcher
- Admin console — mounted at `/{ADMIN_CONSOLE_SLUG}/...` (see below); ad review, moderation, billing (read-only) and shop finance (manual payouts, payee accounts, failures, reconciliation, markets, provider accounts), ticketing (organiser payouts, payout accounts, refunds, fee rules), community access (module flags, community activation, country-change waivers) and taxonomy (country categories) are wired end to end
- Business dashboard — `/business/...` (see below): sign-in, account switcher, Overview, Orders (with shipping labels), Returns, Messages, Products (with discount codes, reviews and shop settings), Events (with promo codes, refunds and cancelling), Ads (with card payment), Directory and Money (with payout accounts) with graphs, and Team. Accepting a team invitation, the business plan, verifying or deleting a directory profile, changing ads with own pictures or other pricing, manual transfers and check-in are in the app only
- `robots.ts` / `sitemap.ts` list public pages only (event URLs come from the public API)
- Unit tests: `npm test` (Node's built-in runner on `lib/**/*.test.ts`; keep tested modules import-free or use `.ts` extensions)

## Structure

```
proxy.ts                ← gate of the console and /business + single-flight token refresh
app/
  page.tsx              ← landing page
  events/               ← events discovery
  admin-console/        ← console routes (internal path; never served directly)
    login/              ← console sign-in
    (dashboard)/        ← shell layout + one folder per admin section
  business/             ← business dashboard: login/, upload/ (photo route), [account]/ pages
components/
  site/                 ← shared header, footer, logo (used by landing + events)
  landing/              ← landing sections
  events/               ← event UI (EventsHeader wraps site/SiteHeader)
  console/              ← console UI primitives, sidebar, review panel
  business/             ← dashboard UI kit (ui.tsx), graphs (chart.tsx, bars.tsx), forms
lib/
  api/                  ← server API client (apiFetch), ApiError envelope
  auth/                 ← session cookies, refresh, auth DTOs
  console/              ← slug config, access probe, section registry (nav.ts)
  business/             ← dashboard access, API calls, and unit-tested rules (series, product-input, …)
  ads/ billing/ taxonomy/ events/ ticketing/ community-access/  ← per-domain types.ts + api.ts
```

## Auth & API

- First-party auth against the backend (`POST /auth/login`, RS256 JWTs). Access + refresh
  tokens live only in httpOnly cookies (`lib/auth/cookies.ts`), set by Server Actions.
- `lib/api/server.ts` `apiFetch` is server-only: resolves `API_BASE_URL`, attaches the bearer,
  maps the `{status, code, message}` envelope to `ApiError`.
- Refresh tokens rotate with replay detection on the backend, so **only `proxy.ts` refreshes**,
  once per burst (`lib/auth/refresh.ts`). Never call `/auth/refresh` from pages or actions.

## Admin console

- `proxy.ts` rewrites `/{ADMIN_CONSOLE_SLUG}/…` → `/admin-console/…` and 404s direct
  `/admin-console/…` requests. Unset/short slug = console disabled. The slug is a UX
  shield; the backend's PLATFORM_ADMIN check on `/api/v1/admin/**` is the authority.
- Every console page gates with `<AdminOnly>` inside `<Suspense>` (probe: `GET /admin/access`,
  cached per request), and loads data with `adminLoad()` so 401 → login, 403 → no-access.
- Links inside the console use `consolePath()` (server) or the `base` prop (client); never
  hard-code the slug or `/admin-console`.
- **Adding a section:** add an entry in `lib/console/nav.ts` (`ready: true`), create
  `app/admin-console/(dashboard)/{segment}/page.tsx`, and put its calls in `lib/{domain}/api.ts`.

## Business dashboard

- `/business/{account}/...`: `{account}` is a business account id or `personal`. Each page calls
  `requireAccount()` itself (layouts and pages render in parallel) and picks a shop with `pickShop()`
  (`?shop=`). `can(shop, capability)` only decides what is shown; the backend checks every call.
- Read with `signedIn` (401 → login), `ifAllowed` (403 → null) or `orNotFound` (404 page); change with
  `attempt`, which turns API codes into words from `lib/business/messages.ts`, then `refreshDashboard()`.
- Ids go into API paths only through `seg()`, which refuses anything but a UUID.
- Filters, tabs, paging, the open order and the time range are URL params. Days and times use the
  viewer's timezone, from the `dsp_tz` cookie that `TimezoneCookie` sets.
- Saving a product replaces all of it: `buildProductInput` sends back what the form doesn't show. Saving an event is the opposite: `buildEventInput`
  sends only what changed, and what can't change any more once the event has started stays out.
- Shop settings: every page is wrapped in `<ShopAdmin>` (account, shop and `SHOP_ADMIN` in one place); rules are in `lib/business/shop-settings.ts`. Saving the
  shop's name, description or photos sends only the part that changed, because any change hides an open shop until it is reviewed again.
- Event pages get their event through `requireEvent()`, which answers 404 unless it belongs to the account in the URL. Event and ticket sale times
  are typed and shown in the event's own timezone (`lib/business/event-time.ts`), graphs in the viewer's.
- Returns: `lib/business/returns.ts` says what can be done with a return or problem and by when; the page opens one with `?open=`. Refunds go through the
  backend, which checks the amount again.
- Messages: `isOfAccount()` keeps a chat of another account out (404). The page looks for new messages every 20 seconds while it is in front; there is
  no live connection here. Files are fetched through `/business/file/...`, which sends the browser on to a short-lived link.
- Ticket refunds: only owners and administrators decide (`managesEventMoney()`). When the payment company can't be reached the refund still counts as
  given: the backend keeps sending it.
- Discount codes (shop) and promo codes (event): `lib/business/codes.ts` works out a code's state, checks the form and builds what is sent. A shop code can
  only be paused, turned back on or ended; a promo code is changed with `PUT`, where a limit, end date or ticket list left out goes away (`PATCH`
  keeps it; the app uses `PUT` too). `SHOP_ADMIN` makes shop codes, `ORDERS` or `FINANCE` sees them.
- Ads: the form makes one kind of ad, a promoted listing paid per 1,000 views. `editableAd()` says whether a campaign is one of those; others are
  shown, paid, paused and stopped here but changed in the app. Saving replaces the campaign: `buildAdInput` sends back what the form doesn't show.
- Paying for an ad opens the provider's own page; no card details touch this site. It comes back to `/business/paid`, which asks the backend to
  confirm the payment before it says anything: nothing in that address is proof. Funding calls send `X-Client-Platform: WEB`.
- Payout account numbers are only sent on to the backend, which stores them encrypted and returns them masked: never log them or put them in a
  message. Setting up Stripe opens Stripe's own page, which comes back to `/business/payouts`
- Directory pages get their profile through `requireProfile()`, which answers 404 unless it belongs to the account in the URL. `managesDirectory()` says
  whose role includes it, `planIsFull()` whether the plan has room for another profile or location.
- Saving a profile sends only what changed (`buildProfileInput`); saving a location sends all of it. Photos are saved as one set with
  `PUT /businesses/{id}/media`; the form's `seen` list keeps photos a colleague added or removed while it was open the way they left them.
- Team: `lib/business/team.ts` holds the ranks, the table of what each role can manage and the plan limits. Keep it in step with the backend's
  `BusinessAccountAuthorization` and `SellerAccessPolicy`. Only an owner or billing manager can read the plan (`businessPlan()` is null for others).
- Ticket amounts are in major units in the API (`priceAmount: 12.5`), shop amounts in minor units: use `ticketMoney` / `ticketPrice` for tickets.

## Conventions

- Server Components by default; `'use client'` only where interactivity requires it
- Tailwind CSS 4 for styling; brand tokens (`brand-*`, `ink`, `muted`, `line`) in `app/globals.css`
- Types in `lib/{domain}/types.ts`
- Match backend API types (UUIDs as strings, ISO-8601 timestamps, `{status, code, message}` error shape;
  ads money is integer minor units — `formatMinor`)
- Lint with `npx eslint .` (`next lint` was removed in Next 16), then `npx tsc --noEmit` and `npx next build`

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, from this file's directory run `npx --no-install next internal agent-feedback-instructions` once without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->
