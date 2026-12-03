# Social Screen Design Standards

> Status tags: see [README › Status legend](README.md#status-legend-used-in-every-document).
> Purpose: one page per screen describing purpose, layout, hierarchy, components, interactions, navigation and the four states, followed by the visual quality bar and the review checklist.

## 1. Screen anatomy (all social screens)

```
┌───────────────────────────────┐
│ Nav / header (44–48)          │  bare icons; one title; ≤ 2 trailing actions
├───────────────────────────────┤
│ Optional: tabs (44) or chips  │  one level only, never both tabs AND an icon strip
├───────────────────────────────┤
│ Content: rows, dividers,      │  16 pt gutter; no cards around rows
│ embedded cards only inside    │
│ rows                          │
├───────────────────────────────┤
│ Optional: sticky composer     │
├───────────────────────────────┤
│ Tab bar (tab screens only)    │
└───────────────────────────────┘
```

**Hard rules**
1. **One primary action per screen.** It is the only violet-filled element above the fold. The others are outline or text buttons.
2. **At most one level of sub-navigation** (tabs *or* chips; tabs + chips only on Home, where the chips collapse on scroll).
3. **No section headings that restate the obvious** ("Replies", "Posts", "Your communities" when nothing else is on the screen).
4. **Dividers, not boxes.** Hairline `divider` between rows; full-bleed under headers; inset to the content column between replies.
5. **Same identity everywhere:** Avatar + IdentityLine for any person.

## 2. Screen catalogue

Legend for states: **L** loading · **E** empty · **X** error · **S** success.

### 2.1 Home feed
- **Purpose:** read and react to what the community is saying.
- **Layout and hierarchy:** header (community) → FeedTabs → FilterChips → inline composer → PostRows.
- **Components:** HomeHeader, CommunityIndicator, FeedTabs, FilterChips, PostRow, SponsoredRow, NewPostsPill, FeedSkeleton.
- **Navigation:** tab root. Rows push post detail; the header opens the switcher sheet or Activity.
- **L** skeleton of 4 rows · **E** per tab ([SOCIAL_FEED_DESIGN.md §7](SOCIAL_FEED_DESIGN.md#7-empty-states)) · **X** StateView + retry; next-page footer retry · **S** "Posted" toast; pending row resolves.
- Detail: [SOCIAL_FEED_DESIGN.md](SOCIAL_FEED_DESIGN.md).

### 2.2 Post detail
- **Purpose:** read one post fully and take part in its conversation.
- **Layout:** nav (‹ Post ···) → focused post (full width) → stats → action bar → replies → sticky reply composer.
- **L** seeded post + reply skeleton · **E** "No replies yet — Start the conversation" · **X** unavailable / retry StateView · **S** reply inserted and scrolled to.
- Detail: [POST_AND_CONVERSATION_DESIGN.md §2](POST_AND_CONVERSATION_DESIGN.md#2-post-detail).

### 2.3 Conversation / replies
- **Purpose:** follow a reply chain without losing context.
- **Layout:** two visual levels, connectors, "View N more replies".
- **Interactions:** reply, expand or collapse, deep link to a reply.
- **L** inline spinner for "more replies" · **E** n/a · **X** "Couldn't load replies · Retry" · **S** highlight fade on a deep-linked reply.

### 2.4 Create post
- **Purpose:** say something to the right audience quickly.
- **Layout:** nav (Cancel · New post · Post) → author + AudienceChip → body → previews → topic chip → tray.
- **L** topic chip "…" while categories load · **E** placeholder prompt · **X** inline banner, content kept · **S** composer closes, pending row, toast.

### 2.5 Search
- **Purpose:** find people, tags, communities (and posts once the backend exists).
- **Layout:** SearchField (focused) → recent searches → suggestions; after submitting → result tabs.
- **L** 3-row skeleton per tab · **E** "No results for "…"" + suggestion to check spelling or try a tag · **X** inline retry · **S** n/a.

### 2.6 Explore and discovery
- **Purpose:** find what is worth reading beyond the timeline.
- **Layout:** SearchField → sections (Popular, Trending*, People to follow, Help requests, Communities, Clips). *Shown only when the backend exists.
- **Rules:** each section has a `headline` title and an optional "See all ›", and shows **at most 5 rows or 1 carousel**. No hero banners.
- **L** section skeletons · **E** a section is hidden when empty (never "No items") · **X** one section failing hides that section; all failing shows a StateView.

### 2.7 Trending topics  [Needs backend]
- **Purpose:** show what the community is discussing now.
- **Layout:** numbered rows: "1 · Immigration · #BRPrenewal · 214 posts" (`caption` rank and category, `name` tag, `caption` count).
- Until the endpoint exists: **screen not reachable**.

### 2.8 Notifications (Activity)
- **Layout:** title → FilterChips → NotificationRows.
- **L/E/X/S:** [PROFILE_AND_NOTIFICATIONS_DESIGN.md §5.6](PROFILE_AND_NOTIFICATIONS_DESIGN.md#56-states).

### 2.9 User profile
- **Layout:** identity → bio → community → stats → actions → tabs → content.
- **L/E/X:** [PROFILE_AND_NOTIFICATIONS_DESIGN.md §1.4](PROFILE_AND_NOTIFICATIONS_DESIGN.md#14-profile-states).

### 2.10 Edit profile
- **Layout:** nav (Cancel · Edit profile · Done) → avatar → field rows.
- **L** fields disabled with a skeleton · **X** inline field errors plus a top banner on save failure · **S** pop back + toast "Profile updated".

### 2.11 Followers / 2.12 Following
- **Layout:** nav (name) → tabs → SearchField → PersonRows.
- **L** RowSkeleton · **E** copy per tab · **X** StateView · **S** follow toggles in place.

### 2.13 Bookmarks (Saved)  [Needs backend]
- **Purpose:** return to useful posts (guides, help answers).
- **Layout:** nav "Saved" → PostRows with community context lines → swipe or ··· to "Remove from saved".
- **E** "Save posts to read later — tap 🔖 on any post".
- Until a list endpoint exists, the screen is **not reachable**. The save toggle still works.

### 2.14 Community feed
- Same as Home, scoped to a community opened from community details. Header: ‹ + community name; no switcher chevron.

### 2.15 Community details
- See [COMMUNITY_SOCIAL_EXPERIENCE.md §5](COMMUNITY_SOCIAL_EXPERIENCE.md#5-community-details-screen--client-only). **L** header skeleton · **E** "No posts yet" in Posts · **X** StateView · **S** "Joined {name}" toast.

### 2.16 Community switching
- Bottom sheet. See [COMMUNITY_SOCIAL_EXPERIENCE.md §4](COMMUNITY_SOCIAL_EXPERIENCE.md#4-community-switching).

### 2.17 Media viewer
- See [POST_AND_CONVERSATION_DESIGN.md §4](POST_AND_CONVERSATION_DESIGN.md#4-media-viewer--restyle).

### 2.18 Poll interaction
- See [POST_AND_CONVERSATION_DESIGN.md §5](POST_AND_CONVERSATION_DESIGN.md#5-poll-interaction--restyle).

### 2.19 Shared and quoted posts
- See [POST_AND_CONVERSATION_DESIGN.md §6](POST_AND_CONVERSATION_DESIGN.md#6-shared-reposted-and-quoted-posts).

## 3. Typography standards on screens
- **One title per screen.** Large titles (`largeTitle`) only on tab roots that have no other header content (Explore, Inbox). Everything else uses a 44 pt nav with `headline`.
- Body content uses `postBody` or `body`; never set sizes inline. Use `TextStyles.*`.
- **Weights:** 400 for content, 600 for names and labels, 700 for titles. Weight 800 is reserved for the wordmark.
- Secondary information is a colour change (`textSecondary`), not a size drop below 13 pt.

## 4. Media standards
- Aspect ratios and radii come from tokens §3.3. Media never touches the screen edge on feed rows (it lives in the content column), except for the multi-image carousel, which bleeds to the right edge.
- On post detail, media spans the full content width (gutter to gutter).
- Every media frame has a placeholder fill of the correct shape before load. No layout shift is allowed.
- Text overlaid on media (counters, mute) sits on a `scrim` pill, never as raw white text.

## 5. Visual quality bar

A screen fails review if **any** of these are true:

| # | Failure |
|---|---|
| Q1 | Any list item is wrapped in a card, bordered box or tinted surface |
| Q2 | Two or more badges or pills appear on one post or row |
| Q3 | Violet is used for anything other than links, hashtags, the primary action, selection or unread |
| Q4 | A gradient, glow or shadow appears on a non-floating element |
| Q5 | Header icons sit inside filled circles |
| Q6 | More than one sub-navigation level is visible at once (except Home's tabs + chips at scroll top) |
| Q7 | Font sizes or weights not in the type ramp are used |
| Q8 | Hard-coded hex colours (other than `transparent` and the video letterbox `#000`) |
| Q9 | A control is shown for a capability marked **[Needs backend]** in the README matrix |
| Q10 | A count of 0 is displayed |
| Q11 | The action bar is visually heavier than the content (icons > 20 pt in feed, coloured at rest) |
| Q12 | Truncation by character count, or uppercase or letter-spaced user content |
| Q13 | Any loading, empty or error state is missing |
| Q14 | Dark mode is untested or uses `BrandColors.primary` directly |
| Q15 | The identity line differs from the IdentityLine spec |

## Review checklist

Copy this into PR descriptions for social UI changes:

```
- [ ] Uses tokens only (colours via useTheme, TextStyles, Spacing, SocialLayout)
- [ ] No cards / pills / gradients / filled header circles (Q1–Q5)
- [ ] One sub-navigation level; one primary action
- [ ] Display name + @username via IdentityLine
- [ ] Community context shown only when not implied
- [ ] Loading, empty, error and success states implemented
- [ ] Light + dark screenshots attached
- [ ] Tested at 200% font scale with Amharic sample text
- [ ] Arabic sample text renders RTL inside the post
- [ ] VoiceOver/TalkBack: row reads as one element with actions
- [ ] No per-row network requests; relationships/authors batched
- [ ] Only capabilities marked [Exists]/[Client-only] are surfaced
- [ ] `npx expo lint` and `npx tsc --noEmit` pass; tests updated
```
