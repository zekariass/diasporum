# Social Feed Design

> Status tags: see [README › Status legend](README.md#status-legend-used-in-every-document).
> The feed is the most important surface in Diasporum. It should be the fastest, calmest and most polished screen in the app.

## 1. Today vs target

### Today (`home-feed-screen.tsx`)
```
┌───────────────────────────────────────┐
│ (≡)        [D] diasporum     (🔔)(⇄)  │  FeedHeader – grey circles, wordmark centre
├───────────────────────────────────────┤
│ [🏠]  [🎞]  [✋]  [📊]                 │  FeatureNav – Feed/Clips/Help/Polls (icon bubbles)
│ Feed  Clips Help  Polls               │
├───────────────────────────────────────┤
│ (A) abebe                  🖼  📊  ✋  │  ComposerBar
│     What's new?                       │
├───────────────────────────────────────┤
│  For you  │ Following │  Latest       │  FeedModeTabs
├───────────────────────────────────────┤
│ (All)(Immigration)(Housing)(Jobs)…    │  CategoryFilter
├───────────────────────────────────────┤
│ (A) selam [Follow] 2h · Housing   ··· │  PostItem – username only
│ │  [✋ Community help · Requesting]    │  type pill
│ │  [🌐 Posted to all communities here] │  target pill
│ │  Title…                             │
│ │  Body… (unclamped)                  │
│ │  #tag #tag                          │
│    ♥ 25   💬 12   ✈ 3            🔖   │
└───────────────────────────────────────┘
```

### Target
```
┌───────────────────────────────────────┐
│ (av) Ethiopian community in the UK ▾ 🔔•│  HomeHeader 48 – collapses on scroll
├───────────────────────────────────────┤
│   For you      Following     Latest   │  FeedTabs 44 – sticky
├───────────────────────────────────────┤
│ (All)(Help)(Polls)│(Immigration)(NHS)…│  FilterChips 48 – collapses with header
├───────────────────────────────────────┤
│ (av) Share something with your        │  Inline composer prompt (For you/Latest only)
│      community…                  🖼   │
├───────────────────────────────────────┤
│      ✋ Asking for help · Immigration │  PostContextLine (one, optional)
│ (av) Selam Tadesse @selam · 2h    ··· │  IdentityLine
│  +   Has anyone renewed a BRP …       │  PostBody (≤ 8 lines, "Show more")
│      [ image 4:5 … 1.91:1 ]           │  One attachment
│      ♡ 25   💬 12   ✈            🔖   │  ActionBar
├───────────────────────────────────────┤
│ (av) Yonas G. @yonas · 5h         ··· │
│      …                                │
```

The first post now starts about 140 pt below the safe area (today it is about 280 pt), and on scroll the header and chips collapse, leaving only the 44 pt FeedTabs.

## 2. Feed structure

### 2.1 Feed tabs
| Tab | Source | Status | Notes |
|---|---|---|---|
| **For you** (default) | `GET /feed/community?mode=FOR_YOU` | **Exists** (unseen first; then publish time, moved later for people you follow and for replies and likes: `FeedService.RANK_TS`) | Rename nothing. Events already in "Happening now" are left out, and two posts come before each other event. |
| **Following** | `GET /feed/following` | **Exists** | Spans all communities the viewer can read. **Every post shows a community context line** when it is not from the active community. |
| **Latest** | `GET /feed/community?mode=LATEST` | **Exists** | Strictly newest first in the active community |

- Swiping horizontally between tabs **[Client-only]** is optional. It conflicts with media carousels, so it is allowed only if the pager ignores gestures that start on a carousel. **[Decision]** The recommendation is tap-only for v1.
- Remember the last selected tab per device **[Client-only]**. Use the existing per-viewer convenience storage approach; never sync it to the server.

### 2.2 Filters (replaces the FeatureNav strip)
A single horizontal chip row:

`All` · `Help` · `Polls` │ category chips…

- `Help` sets `postType=COMMUNITY_HELP`. `Polls` sets `postType=POLL`. **[Exists]** (backend filter)
- Category chips set `categoryId`. **[Exists]** Today's client (`use-feed.ts`) drops `categoryId` whenever a `postType` filter is set, so the two are mutually exclusive in practice. In the UI, **selecting Help or Polls clears the category and dims category chips**, and selecting a category returns to "All".
- The chip row is hidden on **Following**, which has no community or category scope. Same as today.
- **Clips** leaves this row. It is reached from Explore and from inline video posts. See §2.4.
- Selecting Help or Polls shows a **one-line intro** under the chips ("Requests and offers from people in your community." plus a text button "Ask for help"). Today this is a tinted icon block with a filled CTA pill.

### 2.3 Community switching from the feed
- The header centre is the **CommunityIndicator** (`header` variant). Tapping it opens the **Community switcher sheet** ([COMMUNITY_SOCIAL_EXPERIENCE.md](COMMUNITY_SOCIAL_EXPERIENCE.md#4-community-switching)).
- After switching: For you and Latest reload. The list scrolls to the top with a skeleton, never showing stale posts from the previous community. A toast confirms "Now viewing Eritrean community in the UK".
- The swap icon in today's header and the right-edge drawer trigger are removed from the feed. The drawer remains reachable from the side menu for management.

### 2.4 Clips (reels) in the timeline  [Decision → recommended]
Today `use-feed.ts` drops every `REEL` item from the timeline. Recommendation: **show REEL posts inline** as video posts (muted autoplay, 4:5 frame) with a context line "Clip". Tapping opens the full-screen Clips viewer at that item (`/(app)/reels`). Use one vocabulary everywhere: **"Clips"**.

### 2.5 Ordering and ranking
| Behaviour | Status |
|---|---|
| Newest first with seen/unseen preference | **Exists** |
| Engagement-weighted ranking, diversity of authors | **Needs backend** |
| Pinned announcements at the top of the community feed | **Needs backend** (no pin field). Until then, announcements are ordered like any other post, with their context line. |
| Sponsored posts every N items (`interleaveSponsored`, `SponsoredCard`) | **Exists**. They must follow the PostRow anatomy, with a "Sponsored" context line, and never use a card or tinted surface. They are suppressed in Help, Polls and Following. |

### 2.6 Loading, pagination and refresh
| Behaviour | Spec | Status |
|---|---|---|
| Initial load | `FeedSkeleton`: 4 rows that mirror real geometry. Header and tabs are visible immediately. | Restyle |
| Pagination | Cursor, size 20, `onEndReachedThreshold` 0.6 (today 0.4, which is too late on fast flings). The footer shows a 20 pt spinner. | Exists |
| End of feed | "You're all caught up" (`caption`) plus, on Latest, a text button "See older posts in Explore" | Restyle |
| Pull-to-refresh | Native `RefreshControl`, tint `textSecondary`. On iOS it reloads ads and the feed together (exists). | Exists |
| **New posts pill** | When the app returns to the foreground after 5 minutes or more, or a refresh finds new items while the viewer is scrolled down, show a floating pill "↑ New posts" (`elevated`, level 1, `buttonSmall`, top centre under the tabs). Tapping it scrolls to the top and inserts the new items. **Never reorder content under the viewer's finger.** | Client-only |
| Tap the Home tab while on Home | Scroll to top. A second tap refreshes. | Client-only |
| Return from post detail | Refetch the opened post's counts (exists via `openedPostRef`) | Exists |
| Offline | Keep the rendered items. The footer reads "You're offline. Showing saved posts." and new attempts are queued. | Client-only |
| Error, first load | `StateView` (error tone) with "Try again" | Exists |
| Error, next page | Footer "Couldn't load more · Retry" (button), not "Pull to retry" | Restyle |
| View tracking | 50 % visible, once per session per post (`recordView`) | Exists |

### 2.7 Header behaviour on scroll  [Client-only]
- Scrolling down more than 8 pt hides the HomeHeader and FilterChips (`translateY`, `motion.reveal`). FeedTabs stay pinned.
- Scrolling up more than 8 pt reveals them.
- At the top, everything is visible.
- Implement this with Reanimated `useAnimatedScrollHandler` on an `Animated.FlatList`. Do not re-render list items on scroll.

## 3. Post presentation in the feed

Anatomy and spacing come from [SOCIAL_COMPONENT_GUIDELINES.md](SOCIAL_COMPONENT_GUIDELINES.md). The table below shows **how each content type maps onto that anatomy**. No type gets its own background, border or badge.

| Content | Context line | Body | Attachment slot | Action bar |
|---|---|---|---|---|
| General text | – (or community, if cross-community) | ✓ | – | full |
| Image(s) | as above | optional | PostMedia | full |
| Video | as above | optional | PostMedia (video) | full |
| Voice / audio | as above | optional | Audio row | full |
| Document | as above | optional | Document chip | full |
| Poll | – | question | PollCard | full (reply enabled) |
| Community help | "Asking for help · {category}" / "Offering help · {category}" (+ status) | title (semibold) + body | media if any | full; owner's ··· has "Mark resolved" |
| Announcement | "Announcement · {community}" | title + body | media if any | full |
| Clip (reel) | "Clip" | caption | inline video | full |
| CTA post | as type | ✓ | as type, then **CtaButton**: full-width 36 pt outline button (`border`, `text`, `button` style, `open-outline` 14 pt). Today it is a violet 1.5 pt outline. | full |
| Sponsored | "Sponsored" | ✓ | as creative | per ads module |
| Repost **[Needs backend]** | "{name} reposted" | original post rendered as a normal row | | full, acting on the original |
| Quote **[Needs backend]** | – | quoter's text | QuotedPost | full |
| Link **[Needs backend: preview]** | – | ✓ | LinkPreview | full |
| Reply in Following **[Needs backend]** | "Replying to @user" | ✓ | | full |
| Edited **[Needs backend]** | – | – | – | "· edited" appended after the time |

### 3.1 Identity rules
- Always **display name + @username**. Today the feed shows `@username` only.
- Display names in Ethiopic or Arabic keep the same weight. Do not fall back to the username because of the script.
- Your own posts: identical, with no "You" label.

### 3.2 Removed from feed rows
- The inline "Follow" pill (replaced by the Avatar follow badge; relationship flags batched per page).
- The thread connector under the avatar when `commentCount > 0`.
- Stacked type and target pills.
- The category suffix in the header line (it moves into the context line for help posts and into detail for others).
- The duplicated "Save" in the overflow menu while Save is in the action bar (keep one: action bar).

## 4. Interactions in the feed

| Gesture | Result | Status |
|---|---|---|
| Tap row (not on a control) | Open post detail, seeded | Exists |
| Tap avatar or name | Open profile (your own → Profile tab) | Restyle |
| Tap avatar "+" badge | Follow (optimistic) | Client-only |
| Tap image | Open the media viewer at that index. Today, single images in the feed open the detail screen; **change to the viewer**, as on X and Threads. | Restyle |
| Tap "Show more" | Expand in place | Client-only |
| Tap hashtag | Hashtag feed `/(app)/posts/tag/[tag]` | Exists |
| Double-tap media | Like with a heart burst over the media (`motion.state`) | Client-only |
| Long-press row | Opens the ActionSheet, same as ··· | Client-only |
| Like | Optimistic toggle with rollback | Exists |
| Reply icon | Opens detail with the reply composer focused (`?reply=1`) | Restyle (today it just opens detail) |
| Share | System share sheet + share tracking. The message is the **deep link + first 2 lines** (grapheme-safe). | Restyle |
| Save | Toggle; first-time toast "Saved. Find it in your profile." The saved list itself is **[Needs backend]**, so until it exists the toast reads only "Saved". | Restyle |

## 5. Inline composer prompt  [Restyle]
- Shown at the top of **For you** and **Latest** (not Following, not filtered views). It scrolls away with content. It is not sticky.
- A 40 pt avatar, the placeholder "Share something with your community…" (`postBody`, `textTertiary`) and one trailing 20 pt image icon.
- Tapping the text opens the composer. Tapping the image icon opens the composer **and** the photo picker.
- Remove the poll and help shortcut icons. These modes live in the composer's type switch and in the Help and Polls filter intros.

## 6. Help and Polls filtered views
- The header and tabs remain. The chip row shows the selected chip in its inverse style.
- One-line intro: "Requests and offers from people in your community · **Ask for help**" (the bold part is a `primary` text button).
- Empty: `StateView`, "No open help requests" / "No polls yet", with the action "Ask for help" / "Create a poll".

## 7. Empty states

| Situation | Title | Body | Action |
|---|---|---|---|
| New community, no posts | "Be the first to post in {community}" | "Introduce yourself or ask a question." | "Write a post" |
| Following, follows nobody | "Follow people to fill this feed" | "Posts from people you follow, from every community, appear here." | "Find people" → People Connect |
| Following, follows people, no posts | "Nothing new from people you follow" | – | "Go to For you" |
| Category filter empty | "No posts in {category} yet" | – | "Clear filter" |

(These exist in `FeedEmpty` with slightly different copy. Update the copy and drop the tinted hero circle.)

## 8. Performance requirements
- `PostRow` stays `React.memo`. Callbacks must be stable, and props must not include fresh objects per render.
- **No per-row network calls.** Today `PostItem` calls `relationship(authorId)` per row. Replace this with one `GET /social/relationships?ids=` per page, held in a page-level map.
- `FlatList`: keep `windowSize 9`, `initialNumToRender 6`, `removeClippedSubviews` on Android. Provide `getItemLayout` only for fixed-height lists (not the feed).
- Images: `expo-image` with `recyclingKey={mediaId}`, `cachePolicy="memory-disk"`, a placeholder `mediaPlaceholder` colour, and `transition` of 120 ms.
- At most **one** video player active at a time.
- Target: 60 fps scroll on a mid-range Android device (Pixel 6a class) with 50 mixed posts loaded.

## 9. Accessibility in the feed
- Each PostRow is **one** focusable "button" summarising: "{name}, {time}. {context}. {body first 2 lines}. {media count} photos. 25 likes, 12 replies." The actions inside it are reachable as custom actions (`accessibilityActions`: like, reply, share, save, more). This avoids five extra swipe stops per post.
- The FeedTabs use `accessibilityRole="tablist"` and `tab`. The chips use `button` with `selected` state.
- The "New posts" pill is announced politely.
