# Social Navigation and Information Architecture

> Status tags: see [README › Status legend](README.md#status-legend-used-in-every-document).

## 1. Current navigation (verified)

| Layer | Today | File |
|---|---|---|
| Bottom tabs | **Home · Rooms*** · **(+) Create** · **Messages** (unread badge) · **Profile**. *Rooms shows only when the `VOICE_ROOMS` module is enabled, and it is a "Coming soon" placeholder. | `app/(app)/(tabs)/_layout.tsx` |
| Hidden tab routes | `explore`, `communities` (`href: null`). **Explore has no native entry point.** Only the web tab bar (`components/app-tabs.web.tsx`) links it. | same |
| Home header | ☰ (left drawer) · centred "diasporum" wordmark · 🔔 (notifications, badge) · ⇄ (community drawer) | `feed-header.tsx` |
| Home sub-navigation | FeatureNav icon strip: Feed · Clips (pushes `/reels`) · Help · Polls | `feature-nav.tsx` |
| Left drawer (FeatureDrawer) | Profile shortcut; **Posts**; **CONNECT**: People Connect, Dating; **COMMUNITY**: Events, Jobs, *Community Chat* (routes to the **Messages** tab, which is direct messages, so the label is misleading), Voice Rooms; **MARKETPLACE**: Business Directory, Shopping, Service Marketplace, Spare Bag, Properties, Vehicles; a footer to switch community | `core/navigation/feature-drawer.tsx` |
| Right drawer | Community switching (`CommunityDrawer`) | `features/feed/components/community-drawer.tsx` |
| Notifications | A pushed stack screen from the Home header bell only | `app/(app)/notifications/index.tsx` |

**Problems:** Explore is a dead end; a placeholder occupies a primary tab; notifications are only reachable from Home; there are two ways to switch community (header ⇄ and drawer footer) and neither shows the current community; "Community Chat" points to DMs; Home stacks two navigation systems (FeatureNav and mode tabs).

## 2. Recommended structure

### 2.1 Bottom tab bar (5 slots)
```
┌────────┬────────┬────────┬────────┬────────┐
│  Home  │ Explore│   (+)  │  Inbox │ Profile│
│   ⌂    │   ⌕    │ Create │   ✉ 3  │   (av) │
└────────┴────────┴────────┴────────┴────────┘
```

| Tab | Content | Change |
|---|---|---|
| **Home** | Community timeline (For you / Following / Latest) | Restyle header (see §3) |
| **Explore** | Search + discovery (trends, people, communities, clips) | **Promote** the hidden `explore` route to a visible tab |
| **Create (+)** | Opens the CreateSheet (Post, Clip, Ask for help, then listings) | Exists; keep the centre position. The button is 48 × 32 pt, `backgroundElement` fill, `text` icon (today 56 × 36). **Not violet.** |
| **Inbox** | Direct messages. Rooms appear here later as a segment ("Chats · Rooms") when the backend exists. | Rename "Messages" to "Inbox". Exists. |
| **Profile** | Own profile. The tab icon is the user's **24 pt avatar** (`text`-coloured 1.5 pt ring when active). | Restyle |

**Rooms leaves the tab bar.** Until rooms ship, Voice Rooms stays in the drawer, marked "Soon". When they ship, they become a segment in Inbox, or an Explore section for live rooms. **[Decision]**

### 2.2 Why not copy X or Threads exactly?
| Option | Tabs | Verdict |
|---|---|---|
| Threads-like | Home · Search · Create · Activity · Profile | Leaves DMs without a tab. DMs are core to Diasporum (people reconnecting across countries); burying them hurts the main retention loop. |
| X-like | Home · Search · (Grok/Communities) · Notifications · Messages | No Create tab, and profile hidden behind an avatar drawer. Diasporum's Create also launches listings and events, so it deserves a slot. |
| **Recommended** | Home · Explore · Create · Inbox · Profile | DMs and creation get first-class slots. Activity sits in the Home header, where people look after reading (as Instagram does). |
| Alternative **[Decision]** | Home · Explore · Create · Activity · Inbox, with Profile reached from the Home header avatar | Choose this if notifications engagement matters more than profile access. Profile then depends on the header, which the drawer already partly duplicates. |

### 2.3 Activity (notifications) entry
- A bell in the **Home header** (top right) with a `CountBadge` (exists).
- The same bell appears in the **Explore** header, so Activity is never more than one tap away from either primary reading surface.
- Tapping a push notification **[Needs backend]** deep-links straight to the target. The back button returns to Activity.

## 3. Home header (target)
```
┌────────────────────────────────────────────┐
│ ☰   Ethiopian community in the UK ▾    🔔• │  48 pt; bare icons 24 pt, 44 pt hit areas
└────────────────────────────────────────────┘
```
- **Left ☰:** opens the module drawer (§4). Bare icon with no grey circle.
- **Centre:** CommunityIndicator `header` (the current community, tap to switch). It **replaces** the wordmark: the user's community is more useful than the brand they already chose to open. The brand mark appears on the splash screen, in auth and on empty states.
- **Right 🔔:** Activity, with an unread badge.
- The ⇄ button is removed.
- The header collapses on scroll ([SOCIAL_FEED_DESIGN.md §2.7](SOCIAL_FEED_DESIGN.md#27-header-behaviour-on-scroll--client-only)).

## 4. Module drawer (left)  [Restyle]
Keep the drawer. It is the right container for Diasporum's many non-social modules, and it keeps them out of the tab bar. Reorganise and rename:

```
(av) Abebe Kebede                       ›   → Profile
     Ethiopian community in the UK ▾        → Community switcher sheet
─────────────────────────────
CONNECT
  People Connect
  Dating
COMMUNITY
  Events
  Jobs
  Community help                            → Home with the Help filter
  Voice Rooms              Soon             (until backend)
MARKETPLACE
  Business Directory · Shopping · Services · Spare Bag · Properties · Vehicles
─────────────────────────────
  Professional tools  (Workspace, Ads, Subscription)
  Settings
```
- **Remove "Posts"** (it duplicates the Home tab) and **remove "Community Chat"** (it pointed to DMs; DMs are the Inbox tab). When community chat rooms ship, they belong under Inbox or Rooms.
- Rows are 48 pt: 22 pt outline icon, `body` label. The active row uses a `backgroundElement` fill. Section titles are `caption`, `textSecondary`, **not uppercase** (uppercase does not translate well into Ethiopic).
- Module visibility keeps using `isCommunityModuleEnabled`.

## 5. Explore tab (IA)
```
[ ⌕ Search Diasporum                 ] 🔔
Popular in Ethiopian community in the UK   (5 posts, compact rows)
Trending                                    [Needs backend]
People to follow ›                          (carousel)
Open help requests ›
Communities for you ›
Clips ›                                     (9:16 tiles)
```
- **Search focused:** recent searches (local) and hashtag suggestions as you type (`/feed/tags/suggest`).
- **Search submitted:** tabs **Top · People · Posts · Tags · Communities**. Until server search exists **[Needs backend]**:
  - People = members of the active community filtered on the client (exists today).
  - Tags = suggestions (exists).
  - Communities = `/taxonomy/communities?search` (**exists**).
  - Posts = hidden. Do not filter 20 loaded posts and present the result as "search".
- Today's Explore category tabs (People / Communities / Posts / Reels) become the sections above.

## 6. Route map

| Route | Purpose | Status |
|---|---|---|
| `/(app)/(tabs)/index` | Home | Exists |
| `/(app)/(tabs)/explore` | Explore (make it a visible tab) | Exists (hidden) |
| `/(app)/(tabs)/messages` | Inbox | Exists |
| `/(app)/(tabs)/profile` | Own profile | Exists |
| `/(app)/(tabs)/rooms` | Remove from tabs; keep the route for deep links | Exists (placeholder) |
| `/(app)/(tabs)/communities` | Manage communities (from the switcher's "Manage") | Exists (hidden) |
| `/(app)/communities/[id]` | Community details | **New, Client-only** |
| `/(app)/posts/[id]` | Post detail; `?reply=1` focuses the composer; `?reply={commentId}` scrolls to that reply | Exists; params **Client-only** |
| `/(app)/posts/create?mode=` | Composer | Exists |
| `/(app)/posts/edit/[id]` | Edit | Exists |
| `/(app)/posts/tag/[tag]` | Hashtag feed | Exists |
| `/(app)/people` | People Connect | Exists |
| `/(app)/people/[userId]` | Member profile | Exists |
| `/(app)/people/[userId]/connections?tab=` | Followers / Following / Friends | **New** (self: Client-only; others: Needs backend) |
| `/(app)/notifications` | Activity | Exists |
| `/(app)/saved` | Saved posts | **Needs backend** |
| `/(app)/reels` | Clips viewer | Exists (rename the label only) |

## 7. Navigation behaviour rules
| Rule | Spec |
|---|---|
| Re-tap the active tab | Scroll to top; a second re-tap refreshes (Home, Explore, Inbox) **[Client-only]** |
| Tab badges | Inbox = unread conversations (exists). Profile = none. Home = a 6 pt dot when "New posts" are available. |
| Back | Stack screens show a bare `chevron-back` 24 pt (no grey circle). iOS swipe-back is always enabled. `safeBack()` (exists) handles cold deep links. |
| Modals | Composer, media viewer and community switcher are modal. Everything else is pushed. |
| Tab bar visibility | Hidden on the composer, post detail **while the keyboard is open**, the media viewer and Clips. Visible elsewhere. |
| Deep links | `diasporummobile://posts/{id}`, `…/people/{id}`, `…/posts/tag/{tag}`, `…/communities/{id}`. Universal (https) links need a public web route. **[Decision]** |
| State restoration | Each tab keeps its own stack and scroll position when the user switches tabs |

## 8. Coexistence with marketplace modules
- Marketplace modules keep their own stacks (`/(app)/jobs`, `/(app)/events`, …) and headers. They adopt the **shared** pieces: bare-icon nav bar, `headline` title, tokens, Avatar, IdentityLine (for posters and sellers), FollowButton (for business follows, if any), StateView.
- They do **not** adopt FeedTabs, PostRow or the ActionBar. Listings remain cards or rows as their own design docs specify.
- A listing shared into the feed in future **[Needs backend]** appears as an embedded card in the attachment slot, the same pattern as a link preview.
