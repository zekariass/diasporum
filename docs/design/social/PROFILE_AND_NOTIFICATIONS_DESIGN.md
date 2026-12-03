# Profile, Follow Lists and Notifications Design

> Status tags: see [README › Status legend](README.md#status-legend-used-in-every-document).

---

## 1. User profile

### 1.1 Today
- **Own profile** (`features/profile/screens/profile-screen.tsx`): a 148 pt violet-tinted **cover band** with a brand mark and edit/settings buttons → a 92 pt avatar overlapping it → name + **"verified" tick driven by `profileCompleted`** → username, city, bio → **Workspace card**, **Subscription card**, **Ads card** → a stats card (Posts / Followers / Following, where both follower counts open the generic People screen) → **nine** content chips (Posts, Media, Polls, Events, Jobs, Services, Vehicles, Properties, Spare Bag) → a section header with count and "See all".
- **Another member** (`features/people/screens/person-profile-screen.tsx`): avatar, name, counts, relationship badge ("Follows you" / "Friends"), Follow / Message / Block, and their posts.
- The two screens look different although they show the same kind of object.

### 1.2 Target: one ProfileScreen layout for self and others
```
┌───────────────────────────────────────┐
│ ‹ (others) / ≡ (self)            ··· │  nav 44, transparent; ··· = share/block/report
├───────────────────────────────────────┤
│ Selam Tadesse                   (av80)│  title 22/28 bold        avatar right (Threads)
│ @selam                                │  meta, textSecondary
│                                       │
│ Nurse in Leeds. Helping new arrivals  │  bio, body 15/21, 4 lines + "more"
│ with NHS registration.                │
│ 👥 Ethiopian community in the UK ·    │
│    📍 Leeds                           │  CommunityIndicator(profile) · city
│ (fp)(fp) 1.2K followers · 340 following│  stats line, tappable parts; facepile = mutuals [Needs backend]
│ Follows you                           │  relationship (others only), caption
│                                       │
│ [ Follow ]  [ Message ]               │  others: FollowButton large + secondary
│ [ Edit profile ]  [ Share profile ]   │  self
├───────────────────────────────────────┤
│  Posts   Replies   Media   Listings   │  ProfileTabs (text, underline)
├───────────────────────────────────────┤
│ … PostRows / media grid / listings    │
```

### 1.3 Decisions embedded in this layout
| Change | Reason | Status |
|---|---|---|
| **Remove the cover band** | No cover photo exists (the COVER variant in the schema is unused). A decorative violet band is chrome without content. If covers ship later, they get a 3:1 banner above the identity. | Restyle / [Needs backend] for real covers |
| **Remove the verification tick** | `profileCompleted` is not verification | Restyle |
| **Stats as one text line**, not a three-column card | Threads/X pattern; less visual weight; no "Posts" stat needed because the tab shows them | Restyle |
| **Move Workspace, Subscription and Ads** to a single "Professional tools" row in the profile ··· menu and in Settings | These are account tools, not social identity | Restyle |
| **Tabs: Posts · Replies · Media · Listings** (self adds **Saved**) | Nine chips become four or five tabs. "Listings" merges Events, Jobs, Services, Vehicles, Properties and Spare Bag into one list, with a segmented filter inside the tab. | Restyle; Replies **[Needs backend]**; Saved **[Needs backend]** |
| **Polls** become a filter inside Posts ("All · Polls · Help") | Avoids a tab per post type | Restyle (data exists via `/feed/mine?postType`) |
| **Message** button on others' profiles | Exists today (`useRelationships().message`) | Exists |
| **Community line** | Diasporum-specific identity: "where I am from, where I live" | Client-only (community name from the session for self; for others it needs the community name. `ProfileSummary` has `originCountryId` and `currentCountryId`, so the name can be resolved through the taxonomy communities search). |

Tabs that are **[Needs backend]** are hidden until their endpoint exists; they are not shown disabled.

### 1.4 Profile states
| State | Self | Others |
|---|---|---|
| Loading | Skeleton: 2 text bars + 80 pt circle + 2 button bars + 3 row skeletons | same |
| Empty posts | "Share your first post" + "Write a post" | "{name} hasn't posted yet" |
| Blocked by viewer | – | Identity only + "You blocked @user" + [Unblock] (exists) |
| Blocked the viewer / missing | – | `StateView` "This profile isn't available" (exists) |
| Error | `StateView` with retry | same |
| Own avatar tap | Opens the media viewer, then "Change photo" in its ··· | Media viewer |

### 1.5 Profile overflow (···)
- **Self:** Share profile · Professional tools (Workspace, Subscription, Ads) · Settings & security · Saved (once it exists).
- **Others:** Share profile · Copy link · Mute **[Needs backend]** · Block **[Exists]** · Report user **[Needs backend]**.

## 2. Edit profile  [Restyle]
**Today:** `app/(app)/profile/edit.tsx`: Display name, Username (availability check exists), Bio, City, Save button.

- Nav: "Cancel · Edit profile · **Done**". Done is a `primary` text button, disabled until something changes.
- An 80 pt avatar at the top with "Edit photo" below it. That opens an ActionSheet: Choose photo · Take photo · Remove.
- Fields are rows: a label on the left (`caption`, `textSecondary`, 96 pt column) and the value on the right. Tapping a row edits it inline, or opens a sub-screen for the bio. The bio counter appears at 80 % of the limit.
- Username: live availability with a 14 pt check or cross plus a message under the field.
- Community line: **read-only** "Ethiopian community in the UK", with "Change countries" leading to the existing onboarding and countries flow (`CountriesChangedEvent` reconciles communities).
- Leaving with unsaved changes asks "Discard changes?" in an ActionSheet.

## 3. Followers and Following

### 3.1 Today
Tapping either count opens the People screen (`/(app)/people`), whose tabs are Members, Following and Followers. There is no list for another member's followers.

### 3.2 Target
- New route **`/(app)/people/[userId]/connections?tab=followers|following`** **[Client-only for self; Needs backend for others]**.
- A nav title with the person's name, then FeedTabs-style tabs: **Followers · Following** (self also gets **Friends**, using `/social/friends`, which exists).
- A **SearchField** filters loaded rows on the client (the same approach as the People screen today).
- **PersonRow:** 44 pt avatar · name (`name`) + @username (`meta`) · bio, one line (`body`, `textSecondary`) · trailing FollowButton (`regular`). The relationship line "Follows you" (`caption`) shows under the username when relevant.
- Relationship flags load in **one batched call per page** (`/social/relationships?ids=`, as the People screen already does).
- Empty: "No followers yet" / "Not following anyone yet" + "Find people".
- For another member's lists, until the backend adds `{userId}` support, the counts on their profile are **not tappable**. Do not route to the viewer's own lists.

## 4. People Connect (discovery of people)
The existing `/(app)/people` screen keeps its role as **community member discovery**. Restyle: drop the tinted header and use the standard nav and SearchField. Put "Suggested for you" (`/social/suggestions`, exists) as a horizontal carousel of 140 pt person tiles at the top (avatar 56, name, mutual line, Follow), then the Members list.

---

## 5. Notifications (Activity)

### 5.1 Today
`features/notifications/screens/notifications-screen.tsx`: back button in a grey circle + "Notifications" + "Mark all read" → a flat list. Each row has a tinted icon circle by type, a bold title when unread, a body preview, the time, and a violet dot. All types (social, events, jobs, marketplace, billing, ads, security) are mixed. There is no actor avatar (the API doesn't return one) and no grouping.

### 5.2 Target layout
```
┌───────────────────────────────────────┐
│ Activity                      ✓ (all) │  largeTitle or nav; "Mark all read" as an icon button with a label
├───────────────────────────────────────┤
│ (All)(Replies)(Follows)(Updates)      │  FilterChips (client-side filter over loaded types)
├───────────────────────────────────────┤
│•(av)♥ Selam Tadesse liked your post · 2h│
│       "Has anyone renewed a BRP…"     │  excerpt, textSecondary
│ (av)👤 Yonas G. followed you · 5h [Follow back]│
│ (📅)  Event reminder: Leeds meetup    │  non-social: type glyph, no actor
│       starts tomorrow · 1d            │
```

### 5.3 Filters  [Client-only]
| Chip | Types |
|---|---|
| All | everything |
| Replies | COMMENT, REPLY |
| Follows | FOLLOW |
| Likes | REACTION |
| Updates | EVENT_*, JOB_*, SERVICE_*, PROPERTY_ENQUIRY, VEHICLE_ENQUIRY, MARKETPLACE_*, SPARE_BAG_*, MATCHMAKING_*, BILLING_*, AD_*, MODERATION*, ACCOUNT_SECURITY, SYSTEM, TRANSLATION_READY |

**Mentions** and **Reposts / Quotes** chips appear only when those notification types exist **[Needs backend]**.

The filter applies to loaded pages. Because the API supports `unreadOnly` but not a type filter, the client keeps paging while a filtered view has fewer than 10 rows (maximum 5 pages), then shows "Load more". A server-side `types=` filter is **[Needs backend]** for a clean implementation.

### 5.4 Row anatomy
See [SOCIAL_COMPONENT_GUIDELINES.md §16](SOCIAL_COMPONENT_GUIDELINES.md#16-notificationrow--restyle).
- **Social rows** (FOLLOW, COMMENT, REPLY, REACTION) show the actor avatar plus a type glyph **[Needs backend: actor]**. Until then, use the glyph circle.
- **Non-social rows** keep the glyph circle and title.
- The **post excerpt** comes from `body`. It must be grapheme-safe and clamped to 2 lines.
- **FOLLOW** rows show a trailing FollowButton (relationship batched per page).
- **Unread:** a 6 pt leading dot. A subtle `pressed` row tint is **not** used for unread, because it is too close to the press state.
- Tapping a row marks it read (exists) and navigates via `notificationRoute` (exists). Add routes for SERVICE_*, MARKETPLACE_* and SPARE_BAG_*, which today fall back to "no route".

### 5.5 Grouping  [Needs backend]
"Selam Tadesse and 4 others liked your post" needs aggregation on the server. Grouping on the client across cursor pages is unreliable. **Do not do it.**

### 5.6 States
| State | Spec |
|---|---|
| Loading | `RowSkeleton` (7 rows, 44 pt avatar) – exists |
| Empty (All) | "No activity yet" · "Replies, follows and likes will appear here." – no action |
| Empty (filter) | "No {filter} yet" + "Show all" |
| Error | `StateView` with retry – exists |
| Mark all read | The dots fade out over 160 ms, the tab badge clears, and a toast offers Undo for 4 s **[Client-only; needs a per-item mark-unread endpoint → Needs backend]**. Until that exists, there is no undo and the action is confirmed in an ActionSheet. |

### 5.7 Placement
Activity is reached from the **bell in the Home header**, with an unread count badge (this exists today). See [SOCIAL_NAVIGATION.md](SOCIAL_NAVIGATION.md) for the alternative of making it a tab. **[Decision]**

### 5.8 Push  [Needs backend]
Push delivery and device-token registration do not exist yet. When they do: tapping a push deep-links through the same `notificationRoute`; the in-app list must already contain the item on open (refresh on foreground).
