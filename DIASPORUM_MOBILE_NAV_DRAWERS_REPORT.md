# Mobile Navigation Drawers: Global Left Nav and Per-Feature Right Drawers

This change touches `diasporum-mobile` only. It adds no new dependencies: it keeps the existing Modal + `Animated.timing` approach and uses no react-navigation drawer.

## 1. Architecture

### Drawer roles

| Drawer | Opened by | Content |
|---|---|---|
| **Left: `FeatureDrawer`** (global) | `NavDrawerButton` (hamburger) on every top-level feature screen, plus the left edge swipe | Main feature navigation (unchanged). Its footer is the community-switching entry point. |
| **Right: the feature's own drawer** | That feature's header button (`options-outline` for filters, `menu-outline` for menus), plus the right edge swipe | Registered once per feature. **Both the button and the swipe do nothing in features that register no drawer.** |
| **Community: `CommunityDrawer`** | The FeatureDrawer footer and the feed header's swap button | Community switching (unchanged content). **The right swipe never opens it.** |

### Core files (`src/core/navigation/`)

- **`drawer-context.tsx`**
  - `openDrawer` can be `"left" | "right" | "community" | null`, so only one drawer is ever visible.
  - Actions: `openLeft`, `openRight`, `openCommunity`, `close`.
  - `openRight` does nothing unless a feature drawer is registered.
  - Three contexts keep re-renders contained:
    - **control** (open/close state and actions);
    - **registry** (stable `set` / `clear` functions, owner-checked, so a stale unmount can't wipe a newer registration);
    - **node** (the registered drawer, read only by `RightDrawerHost`).

    Feature screens re-register their drawer on every render without re-rendering themselves, so there are no update loops.
  - Clearing a registration also closes the right drawer if it is open, so it can't linger after the user leaves the feature.
  - Outside the provider, every hook does nothing instead of throwing. Single-screen tests don't need a provider.
- **`feature-right-drawer.tsx`**
  - **`FeatureRightDrawerScope`** (used in a feature's `_layout`) owns the feature's single global registration. It forwards the drawer while the feature is focused (`useIsFocused` on the layout route) and clears it on blur and unmount. Sub-screens inherit it because the layout stays focused while they are pushed. Leaving the feature clears it, so the drawer can't leak into the next feature.
  - **`useFeatureRightDrawer(node | null)`**: a screen inside the scope supplies drawer content bound to its own state (filters and sorting). This overrides the scope's `fallback` while that screen is mounted; it stays mounted under pushed sub-screens. Outside a scope, the hook registers globally for the caller's lifetime.
- **`right-drawer-shell.tsx`**
  - **`RightDrawerShell`** uses the same recipe as FeatureDrawer, mirrored: Modal + `Animated.timing`, 260 ms in / 220 ms out, a 320 px panel (max 85%), a fading `rgba(0,0,0,0.4)` backdrop and safe-area padding.
  - It only unmounts when the exit animation finishes. Reopening during the close used to interrupt the animation and unmount the drawer anyway; the Spare Bag test caught this.
  - **`RightDrawerHost`** renders the registered drawer.
  - Building blocks for consistent content: `DrawerHeader`, `DrawerBody`, `DrawerSection`, `DrawerItem`, `DrawerOption`, `DrawerFooter`, `DrawerButton`. They use ThemedText, `useTheme` colours and Spacing/BorderRadius tokens, and every control has `accessibilityRole` and `accessibilityLabel`.
- **`nav-drawer-button.tsx`**: `NavDrawerButton` (label "Open navigation menu"), `FeatureDrawerButton` (`icon` and `label` props), and `NavLeading` (puts the hamburger in front of an existing title without restructuring the header).
- **`app-drawers.tsx`**: `AppDrawers` mounts FeatureDrawer, then RightDrawerHost, then CommunityDrawer, after the app content, so drawers present above screen sheets such as the ticket picker.
- **`feature-stack-layout.tsx`**: `FeatureStackLayout({ fallback })`, a minimal feature `_layout` (a header-less Stack inside the scope).
- **`drawer-edge-gestures.tsx`**: unchanged logic; child views still get first refusal on touches. A right-edge swipe calls `openRight`, so it does nothing without a feature drawer.
- **`app/(app)/_layout.tsx`**: now just `NavigationDrawerProvider`, `DrawerEdgeGestures`, `Stack` and `AppDrawers`.

## 2. Each feature

### Features with a right drawer

| Feature | Right-drawer content | Registered in | Behaviour changes |
|---|---|---|---|
| **Jobs** | One merged drawer, `JobsRightDrawer`: every discovery filter (community, city, scope, category, employment type, work arrangement, salary, date posted) as a draft with **Clear all** / **Show results**, plus the Jobs menu (Browse, My listings, My applications, Saved, Post a job) | `app/(app)/jobs/_layout.tsx` (new; fallback is the menu only, on every Jobs screen); `jobs-screen` adds filters through `useFeatureRightDrawer` | **Merge:** the old left `JobsFilterDrawer` and right `JobsMenuDrawer` are now one right drawer. The header's left "Filters" button became the global hamburger. "Filters" (with its count badge) moved right and opens the merged drawer. The "Jobs menu" button was removed because the menu is in the drawer. The location and sort sheets and the quick chips are unchanged. |
| **Properties** | `PropertyRightDrawer`: sorting (applied immediately); filter shortcuts (All filters, Property type, Price, Bedrooms, Location & distance) that open the existing filter sheet at that section, which keeps its live count and nearby search; Clear all filters; menu (My properties, Create property, Saved properties) | `app/(app)/properties/_layout.tsx` (new; menu-only fallback); `properties-screen` adds the discovery part | The local left `PropertyMenuDrawer` is deleted and migrated. The header's "Menu" button became the global hamburger, and a right `options-outline` button was added. The menu's "Diasporum Feeds" item was dropped because global navigation covers it. The "Filters" and "Sort properties" controls on the screen are unchanged. |
| **Spare Bag** | `SpareBagRightDrawer`: Browse Listings, My Spare Bag, Saved, Requests | `app/(app)/spare-bag/_layout.tsx` (new; static fallback for every Spare Bag screen) | The local left `SpareBagMenuDrawer` is deleted and migrated. The left header button is now the global hamburger. "Spare Bag menu" (`menu-outline`) moved next to Create. |
| **Events** | `EventsRightDrawer`: feature navigation (Discover, Saved events, My events, My tickets, My orders, Create event). On Discover, it adds the discovery filters (date, format, visibility, category) as a draft with **Clear all** / **Show events**. | `app/(app)/events/_layout.tsx` (new; navigation-only fallback); `events-screen` adds the filters | The local left `EventFilterDrawer` was migrated; `event-filter-drawer.tsx` now holds only the filter model. The "Open filters" button in the search pill opens the feature drawer. A hamburger sits before the search pill. `EventsHeader` (Saved, My events, Tickets, Orders, Checkout) gains an "Events menu" button. The Events bottom nav is unchanged. |
| **Services** | `ServicesRightDrawer`: category filter on the home screen (current path, Choose/Change category opens the cascading picker, Clear category), plus the marketplace menu ("Find help" / "Work with us") | `app/(app)/services/_layout.tsx` (new; menu-only fallback); `services-screen` adds the category part | The local `ServicesMenuDrawer` (its own shell) is deleted. The hero's "Services menu" button and the `ScreenHeader menu` button on six sub-screens now open the feature drawer. A hamburger was added at the left of the hero. |
| **Vehicles** | `VehiclesRightDrawer` (new): sorting (Newest, Lowest price, Highest price, Nearest; Nearest asks for location as before); shortcuts into each section of the live "Filter Vehicles" sheet; Saved searches; Clear all filters; menu (My vehicle listings, Saved vehicles, Create vehicle) | `app/(app)/vehicles/_layout.tsx` (new; menu-only fallback); `vehicles-screen` adds the discovery part | Vehicles had no drawer before. `PropertyHeader` gained an optional `navMenu` prop. Vehicles uses it to replace the top-level back button with the hamburger; detail screens still get back. A right "Vehicle filters and sorting" button was added. The existing sheets and pills are unchanged. |
| **Business Directory** | `DirectoryRightDrawer` (new): sort (Newest/Nearest), Show (All visible/My community), Verified only, Category (all applied immediately, like the chips they mirror), plus the menu (Saved, Manage, Create) | `app/(app)/businesses/_layout.tsx` (new; menu-only fallback); `businesses-screen` adds the filters, registered before its loading early return | Hamburger before the title, and a right "Directory filters and menu" button. The inline chips are unchanged. |
| **Shop** | `ShopRightDrawer`: category, sort and condition as **one** draft with **Clear all** / **Show items**, plus the shop menu (Wishlist, Cart, My orders, Seller dashboard) | `app/(app)/shop/_layout.tsx` (existing; now wraps its Stack in the scope, with a menu-only fallback covering the shop tabs and every pushed screen); `browse-screen` adds the filters | **Merge:** the local left Categories drawer and right Filter & Sort drawer are now one right drawer. Both existing pills open it. A hamburger sits before the search field. |

### Feed (Home tab): no registered right drawer

Communities are reached through `openCommunity` consistently. The feed header's swap button calls `openCommunity()` (previously `openRight`), and so does the FeatureDrawer footer. The right swipe on the feed does nothing, so it never opens the community switcher.

### Features with no right drawer (hamburger only)

| Screen | Where the hamburger went |
|---|---|
| Messages, Rooms, Explore, Communities, Settings (Account & Security) | `NavLeading` in front of the existing title |
| People | Replaces the top-level back button (People is a feature root reached from the drawer) |
| Matchmaking | The Discovery header gets it before the mode switch. The "Dating" entry, intro and status states use a new `ScreenHeader navMenu` prop (hamburger instead of back). Sub-screens keep back. |
| Reels | Added next to the existing back button over the video (white on a dark backdrop) |
| Profile | Top-left of the cover (the brand mark stays centred) |
| Billing (`BillingShell`), Business workspace | Back stays; the hamburger sits on the right of the title row |

The right edge swipe does nothing on all of these.

## 3. Tests

**New: `__tests__/core/navigation/drawers.test.tsx` (9 tests)**
- `openRight` does nothing without a registration.
- Register, open, then unmount clears the registration and closes the drawer.
- An earlier registrant unmounting doesn't clear a newer one.
- Mutual exclusion across left, community and right.
- `NavDrawerButton` opens the left drawer.
- The hooks do nothing outside the provider.
- **Scope:** the fallback is registered; a screen's node overrides the fallback, and the fallback returns when that screen unmounts; blur clears the registration (no leak) and refocus restores it.

**Migrated drawers**
- `jobs-ui.test.tsx` renders with the real provider and drawer host. The filter flow now goes through the merged right drawer.
- A new Jobs test checks that the hamburger is present, the old "Jobs menu" button is gone, and that filters and menu share one drawer ("Saved jobs" navigates and the drawer unmounts).
- `spare-bag-ui.test.tsx` uses the real structure (provider, the `spare-bag/_layout` scope and the host); its menu-navigation test passes unchanged.

**Drawer-context mocks:** `poll-workflows.test.tsx` still mocks `FeedHeader` and `CommunityDrawer`; no change was needed. The other screen tests need no mock because the hooks do nothing without the provider.

## 4. Verification

**`npx expo lint`:** `✖ 23 problems (0 errors, 23 warnings)`. These are the same 23 warnings as before, all in untouched files. The three warnings this change briefly introduced were fixed.

**`npx tsc --noEmit`:** clean, no output.

**`npx jest` (full suite)**

| Tree | Suites | Tests |
|---|---|---|
| Baseline (untouched HEAD `8d39803`, separate worktree) | 51 (8 failed) | 34 failed, 641 passed, 675 total |
| Changed tree | 53 (5 failed) | 13 failed, 676 passed, 689 total |

- **One failure appears only in the changed tree:** `vehicle discovery › renders results…`. Run on its own, `vehicles-ui.test.tsx` passes **22/22 in both trees**. It is one of the full-suite timing flakes; it also failed in an earlier baseline run.
- **Every other failure in the changed tree also fails on the baseline.**
  - `poll-workflows` fails 4 tests identically on untouched HEAD, even when run alone (missing "Category Social" and "Report poll").
  - The 3 Create-event tests fail on the baseline too.
  - The rest are load-sensitive suites (reels, profile, services, directory, job applications) that pass when run alone.
- **New tests:** the 9 drawer tests and the new Jobs test pass. `jobs-ui` is 16/16 and `spare-bag-ui` passes.

**Manual on-device checklist: not run.** No device or simulator was available here, so these are unverified:
- the hamburger and left swipe open FeatureDrawer on every top-level screen;
- the right swipe and button open the feature's drawer on its screens and sub-screens, and do nothing elsewhere;
- community switching works from the FeatureDrawer footer and the feed header;
- only one drawer is open at a time.

These behaviours are covered by the unit tests above.

## 5. Notes

- **Deep links into a sub-screen.** If a user deep-links straight into a feature sub-screen without passing through its discovery screen, they get the feature's menu-only fallback, without filters. That is intended: there is no discovery state to filter.
- **Observation, not changed:** `core/session/community-capabilities.ts` checks the segment `shops`, but the route is `/shop`, so the module guard never applies `SHOP_MARKETPLACE`.
