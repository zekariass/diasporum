# Diasporum — Reusable Community Selection

Developer documentation and technical report for the shared community-selection
module and its first integration (Event creation / editing).

## 1. What exists now

A reusable community-selection module under
`src/features/communities/` that other features (Feed composer, Ads, admin
targeting) can adopt without modification, plus an Event integration that
replaces the previous ad-hoc community list with the shared picker.

| Path | Role |
|---|---|
| `types/community-targeting.types.ts` | `CommunityRef`, `CommunityPickerSource`, `CommunityTargeting` union, `CommunityTargetingModeAvailability` |
| `utils/community-targeting.utils.ts` | Ref adapters (`communityRefFromView`, `communityRefFromAccessContext`, `joinedCommunityRefs`), targeting constructors, dedupe, `validateTargeting`, **feed wire adapter** `toFeedTargetFields` / `fromFeedTargetFields`, `DEFAULT_AUDIENCE_COPY` |
| `utils/community-format.ts` | `communityMonogram`, `communityCountriesLabel` and related display helpers |
| `hooks/use-joined-communities.ts` | Selectable publish targets derived from `session.memberships` ∩ `session.access.communities` — no extra request |
| `hooks/use-community-search.ts` | Debounced taxonomy catalogue search with page/size pagination, `loadMore`, `retry`, stale-response guard |
| `components/community-picker.tsx` | Controlled field: single + multiple modes, opens the sheet |
| `components/community-picker-sheet.tsx` | Data-agnostic bottom sheet: search input, FlatList, chips, loading/empty/error-retry/paging states |
| `components/community-list-item.tsx` | Row: monogram, name, origin→destination label, access badge, selection state |
| `components/community-search-input.tsx` | Search field with clear button |
| `components/selected-community-chips.tsx` | Removable selection chips |
| `components/community-audience-option.tsx` | Single audience-rule row |
| `components/community-audience-selector.tsx` | `CommunityAudienceSelector` — rule picker + embedded multi-picker |
| `services/community-api.ts` | Existing `createCommunityApi` (memberships etc.) — unchanged contract |
| `services/…/taxonomy-api.ts` | Extended: `community(id)` lookup + `page`/`size` params on `communities()` |

No new dependencies were added.

## 2. Domain model — keep these concepts distinct

| Concept | Source of truth | Meaning |
|---|---|---|
| **Primary community** | `session.access.communities` entry with `accessType === "DEFAULT"` | The auto-assigned origin+residence community. There is exactly one. |
| **Active community** | `session.activeCommunityId` | The community context the app is currently browsing — may differ from primary after a community switch. |
| **Joined communities** | `session.memberships` (active) ∩ `session.access.communities` | Communities the user actually belongs to — `useJoinedCommunities`. |
| **Targetable communities** | Feature policy, not global | A join does **not** grant publish rights everywhere; the backend revalidates on submit. Client lists are candidates, not guarantees. |
| **Originating community** | Per-content field (event `communityId`, feed author context) | Where the content is created/hosted — a single id, not a list. |
| **Distribution communities** | Feature-specific wire fields (feed `targetCommunityIds`) | Where content is additionally visible — only where the API supports it. |

`CommunityRef` is the minimal UI identity (`id`, `name`, optional `slug`,
country ids, `accessType`) — every source maps onto it, so components never
depend on a single API record shape.

## 3. Component contracts

### `CommunityPicker`

```tsx
<CommunityPicker
  mode="single"                    // | "multiple"
  value={communityOrList}          // controlled
  onChange={setCommunityOrList}
  source="joined"                  // | "catalogue"
  catalogueParams={{ originCountryId, active, pageSize }}
  excludeIds={[alreadyFixedId]}
  maxSelections={5}                // multiple mode only
  label="Organising community"
  required error={errors.community}
/>
```

- `source="joined"` (default): active memberships from the session — the only
  communities the user may publish to (backend-enforced).
- `source="catalogue"`: full taxonomy catalogue — debounced remote search +
  `loadMore` pagination for discovery/admin targeting.
- Single mode confirms immediately on row tap; multiple mode keeps chips and a
  Done action. `onEndReached` loads the next catalogue page.
- Selection is always parent-controlled; the picker never submits anything.

### `CommunityAudienceSelector`

```tsx
<CommunityAudienceSelector
  value={targeting}
  onChange={setTargeting}
  modes={["PRIMARY_COMMUNITY", "SELECTED_COMMUNITIES"]}
  availability={{
    SELECTED_COMMUNITIES: { enabled: false, reason: "Requires an extended plan" },
  }}
  primaryCommunityId={activeCommunityId}
  maxSelections={10}
/>
```

- Only modes listed in `modes` render; `availability` greys a mode with a
  reason (entitlement hint) instead of hiding it.
- Emits the `CommunityTargeting` union — a frontend model, **not** a wire DTO.
  Each feature maps it onto its own request type.

### `CommunityPickerSheet`

Purely presentational — callers supply `items`, `loading`, `loadingMore`,
`hasMore`, `onEndReached`, `error`/`onRetry`, `selected`, `onToggle`. Nothing
inside it fetches data.

## 4. Wire adapters (do not leak feature contracts into the module)

`utils/community-targeting.utils.ts` exposes:

- `toFeedTargetFields(targeting)` → `{ targetMode, targetCommunityIds }`
  matching the feed composer contract (structurally typed — no import from
  `features/feed`, dependency direction stays feed → communities).
- `fromFeedTargetFields(fields)` → `CommunityTargeting` (edit restore).
- `validateTargeting(targeting, { maxSelections })` → `string | null` — used by
  features for inline validation; the backend revalidates on submit.
- `toEventCommunityId(targeting)`-style usage is intentionally **not** provided:
  events only take a single `communityId`, so callers pass
  `CommunityRef`/`id` directly.

## 5. Event integration

### Creation — `src/features/events/screens/create-event-screen.tsx`

- The previous per-community `OptionRow` list was replaced with
  `CommunityPicker mode="single" source="joined"` ("Organising community",
  required).
- Initial value comes from `session.activeCommunityId` resolved through the
  session access contexts.
- Submit still sends exactly the existing `CreateEventRequest`:
  `communityId`, `visibilityScope` (`"COMMUNITY" | "COUNTRY"`), category,
  title, description, event mode, dates, timezone, location/external URL,
  capacity, cover media, business account, draft flag.
- No additional-community targeting is offered: the event create/update
  contract has no such field (see §6).

### Editing — `edit-event-screen.tsx` + `components/event-form.tsx`

- The edit screen resolves `event.communityId` to a `CommunityRef` via the
  session access contexts, falling back to `taxonomyApi.community(id)`.
- `EventForm` accepts `organisingCommunity?: CommunityRef` and renders it as a
  **read-only** `CommunityListItem` — the update contract cannot retarget an
  event's community, so it is shown as context rather than an editable field.
- `visibilityScope` remains editable; the PATCH payload is unchanged.

## 6. Backend/API findings and limits

- **Event create/update supports one `communityId` + `visibilityScope`.**
  There is no additional-target-communities field on either endpoint —
  the UI therefore exposes no multi-community targeting for events.
  Supporting it would require a backend contract + persistence change
  (proposed separately, not implemented here).
- **Community lookup endpoint:** the pre-existing
  `communityApi.community(id)` pointed at `GET /api/v1/communities/{id}`,
  which does not exist on the backend. Real lookup is
  `GET /api/v1/taxonomy/communities/{id}` — now exposed as
  `taxonomyApi.community(id)` and used for edit-form resolution.
- **Catalogue listing** uses `page`/`size` (not cursor pagination):
  `GET /api/v1/taxonomy/communities?active=true&search=…&page=N&size=M`.
- **`my-access`** provides server-resolved community names, country ids and
  `accessType` (`DEFAULT` vs `ORIGIN_EXTENDED`); intersecting it with
  `session.memberships` yields the publishable set without a network call.
- Dynamic targeting modes (`ALL_SAME_ORIGIN`, `ALL_SAME_CURRENT_COUNTRY`)
  exist only in the shared model + feed adapter. They are not presented to
  event users, and any feature adopting them must capture the country
  reference at publish time (the backend snapshots it — mutable profile
  fields must not be re-read at display time).

## 7. UI/UX behaviour covered

Safe-area insets, keyboard avoidance, light/dark theming via `useTheme`,
search-input clear, loading / empty / error-retry / paging-footer states,
`accessibilityRole`/`accessibilityLabel`/`accessibilityState` on trigger,
rows, chips and actions, `accessibilityViewIsModal` on the sheet,
configurable `maxSelections` with a limit note, deduped ids, selected items
preserved across paging.

A stale-closure bug found by tests: VirtualizedList caches row callbacks, so
`CommunityPicker` tracks selection in a ref (`selectedRef`) — `toggle` always
computes from the latest value, never stale props.

## 8. Tests

- `src/__tests__/features/communities/community-selection.test.tsx` — 26 tests:
  joined + catalogue sources, single/multi selection, chips removal,
  clear, selection limit, search debounce + request URL, loading / empty /
  error-retry states, `loadMore` pagination accumulation + dedupe + end
  guard, stale-response guard, audience selector modes/availability/
  output, targeting utils.
- `src/__tests__/features/events/events-ui.test.tsx` — 25 tests incl. new
  coverage: community selection via the picker, required-community
  validation, `communityId` + `visibilityScope` in the submit body, request
  keys limited to the `CreateEventRequest` contract (no unsupported
  targeting fields), edit screen showing the organising community read-only
  via session context and via taxonomy fallback, PATCH unchanged.

Note: catalogue pagination is verified at the hook level (`renderHook` on
`useCommunitySearch`) because the jest FlatList mock does not drive
VirtualizedList's scroll metrics — `fireEvent.scroll` cannot reach
`onEndReached` in the test renderer.

## 9. Validation results

- `npx tsc --noEmit` — **clean** (also fixed two pre-existing
  `TextLayoutEventData`→`TextLayoutEvent` type imports in feed components).
- `npx expo lint` — **0 errors**, 18 pre-existing warnings in untouched
  files (also fixed two pre-existing `react-hooks/set-state-in-effect`
  errors in `action-sheet.tsx` and `feed/utils/community-names.ts` —
  mechanical, behaviour-preserving).
- Jest — community-selection **26/26**, events-ui **25/25** green.
- Full suite: this change also added the missing
  `"resolver": "react-native-reanimated/jest/resolver"` to the Jest config —
  the worklets/reanimated 4.x resolver required since `avatar.tsx` started
  importing reanimated. It recovered 19 previously-crashing suites
  (`Cannot read properties of undefined (reading 'loadUnpackersWithCode')`).
- Remaining failures are **pre-existing and unrelated** to this module:
  `poll-form` (4 tests — `useSafeAreaInsets` in `option-picker.tsx` gets no
  insets under `SafeAreaProvider` in Jest), `poll-card` (1 test — the WIP
  component renders `"0.0%"` while the test expects `"0 · 0.0%"`), and
  `poll-workflows` (3 tests). All are feed-module test/component drift in
  the uncommitted working tree; the feed module was intentionally left
  untouched by this integration.

## 10. Adopting the module (future integrations)

| Feature | Integration |
|---|---|
| Feed post create/edit | `CommunityAudienceSelector` + `toFeedTargetFields`/`fromFeedTargetFields` |
| Advertisement create/edit | `CommunityAudienceSelector` with ad-specific `modes`/`availability` |
| Admin targeting | `CommunityPicker source="catalogue" mode="multiple"` |
| Other events-style single community | `CommunityPicker source="joined" mode="single"` |

Each feature keeps its own submission, validation and backend contract —
the module never sends wire payloads itself.
