# Social Design Reference Catalog (X and Threads)

> Status tags: see [README › Status legend](README.md#status-legend-used-in-every-document).

## 0. Provenance: read this first

**Honesty statement.** No new screenshots of X or Threads were captured while writing these documents. The authors had no access to authenticated sessions of either app. Every reference below is labelled with its source:

| Label | Meaning |
|---|---|
| **[Screenshot]** | A genuine screenshot already in this repository |
| **[Public report]** | A change described in dated public reporting (links in §3) |
| **[Product knowledge]** | Well-established, long-standing patterns of the product. **Re-verify against the live app before using a detail as a hard requirement**, because both apps change often. |

### 0.1 Visual assets in the repository

| File | What it is | Use |
|---|---|---|
| `screen-designs/feed-design.jpeg` | **[Screenshot]** A genuine **Threads** home feed: Android, dark mode, about Oct 2026. It shows the top bar (menu, wordmark, search), the "What's new?" composer prompt, post rows with a verified badge, a 16h timestamp, ···, a portrait video with a mute toggle, and the action row ♡ 25 · 💬 12 · ↻ 1 · ✈. Bottom bar: Home · DMs (paper plane) · Create (+ in a rounded square) · Activity (heart, with a red dot) · Profile. | The primary visual benchmark for feed rhythm. **Note:** it contains third-party users' names and photos. Keep it internal; do not publish it or embed it in public material. |
| `screen-designs/Diasporum Community Feed UI.png` | **Internal Diasporum concept mockup** (not a benchmark). It shows a community header with a member count, a module icon strip, category chips with icons, posts with category pills, an event card, and a "View 64 replies" facepile. | Useful for intent (community header, facepile, repost slot). This design system **rejects** its module icon strip, pill badges on every post and icon chips. |
| `screen-designs/profile-screen.jpeg` | A screenshot of a **third-party dating app** profile (not X or Threads) | Not a social benchmark. Matchmaking may refer to it. |

### 0.2 How to add real references later
1. Create `docs/design/social/reference/` and name files `{product}-{platform}-{screen}-{yyyy-mm}.png`, e.g. `threads-ios-post-detail-2026-12.png`.
2. Capture from a team member's **own** account. **Blur other people's names, faces and content** before committing.
3. Add a row to the matching section below with the **[Screenshot]** label and the file path.
4. Never commit screenshots that include private messages or personal data.

---

## 1. Pattern catalogue

Each entry: **Reference** (product · screen · source) → **Pattern** → **Adopt** → **Do differently**.

### 1.1 Home timeline structure
- **Reference:** X · Home · [Product knowledge]
- **Pattern:** "For you" / "Following" text tabs directly under a slim top bar; the top bar hides on scroll; a floating compose button.
- **Adopt:** text tabs (For you · Following · Latest) as the only sticky element; hide the header on scroll.
- **Do differently:** no floating compose button (Diasporum has a Create tab); a third **Latest** tab, because "For you" is not truly ranked yet and community members value chronological order for local updates.

### 1.2 Feed visual rhythm
- **Reference:** Threads · Home · **[Screenshot]** `feed-design.jpeg`
- **Pattern:** no cards; a hairline divider between posts; a 40-ish pt avatar column; name, badge and time on one line; body directly under the name; media inside the content column with rounded corners; an icon-only action row with small counts; a lot of black space.
- **Adopt:** all of it, through PostRow (avatar column, IdentityLine, `postBody` 15/22, media radius 12, compact action bar).
- **Do differently:** show the **display name and @username** (Threads shows the username only), because Diasporum users recognise each other by real names, often in Ethiopic script. Bookmark lives in the row (practical guides are saved often).

### 1.3 "+" follow badge on avatars
- **Reference:** Threads · Home · **[Screenshot]** (the "+" on avatars of accounts not followed)
- **Pattern:** a tiny follow affordance on the avatar instead of a button in the header.
- **Adopt:** Avatar `badge='follow'` in For you and Explore.
- **Do differently:** load follow state **once per page** (batched). Today Diasporum makes one request per post.

### 1.4 Inline composer prompt
- **Reference:** Threads · Home · **[Screenshot]** ("What's new?" under your avatar and username)
- **Adopt:** an inline prompt at the top of For you and Latest.
- **Do differently:** the copy addresses the community ("Share something with your community…"); the audience (community) is shown and chosen in the composer.

### 1.5 Switching between feeds
- **Reference:** Threads · Home · [Public report]. Feeds became swipeable on the home screen (Nov 2024); a "Feeds" drop-down menu was added later for custom feeds, reportedly because few people used the swipe gesture.
- **Adopt:** an explicit, tappable control (tabs) rather than relying on swipe.
- **Do differently:** the Diasporum-specific axis is **community**, not custom topic feeds. It is switched from the header title, not from the feed tabs.

### 1.6 Post anatomy and type handling
- **Reference:** X · Timeline · [Product knowledge]
- **Pattern:** a single row anatomy for every type (text, media, poll, quote, repost) with a "social context" line above ("X reposted", "Pinned"); polls, quotes and cards render as embedded objects.
- **Adopt:** PostContextLine (one, prioritised) and a single attachment slot.
- **Do differently:** Diasporum context lines include **help requests** and **cross-community reach**, and never stack.

### 1.7 Conversation threads
- **Reference:** X · Post detail · [Product knowledge]. Threads · Replies · [Public report]: replies under a post are now **indented** to make conversations easier to follow (rolled out on iOS, testing on Android).
- **Pattern (X):** the focused post is shown larger and full-width with an absolute timestamp; replies below; connector lines join self-threads.
- **Pattern (Threads):** a vertical line under the avatar joins a post to its replies; indentation shows reply depth.
- **Adopt:** the focused post at full width with an absolute timestamp (X); connectors plus **one** level of indentation (Threads).
- **Do differently:** cap visual depth at two levels, with "Replying to @user" for deeper replies. Narrow screens plus tall Ethiopic text make deep indentation unreadable. Never draw a connector to hidden content (today's feed does).

### 1.8 Action bar
- **Reference:** X and Threads · Feed · **[Screenshot]** for Threads, [Product knowledge] for X
- **Pattern:** Threads: ♡ 💬 ↻ ✈, left-aligned, small counts. X: reply · repost · like · views · bookmark · share, spread across the full width.
- **Adopt:** Threads' left-aligned compactness and icon weight; X's right-aligned bookmark.
- **Do differently:** no view counts (Diasporum records views but showing them invites comparison in small communities); Like comes first (the most common action).

### 1.9 Repost and quote
- **Reference:** X and Threads · Repost menu · [Product knowledge]
- **Pattern:** tapping ↻ offers "Repost" or "Quote"; reposts show a context line; quotes embed the original as a card.
- **Adopt:** the same two-option sheet and rendering (spec in POST_AND_CONVERSATION_DESIGN §6).
- **Do differently:** **[Needs backend]**. Nothing ships until the endpoints exist, and there is no placeholder button.

### 1.10 Composer
- **Reference:** Threads · New thread · [Product knowledge]. X · Compose · [Product knowledge].
- **Pattern (Threads):** a full-screen sheet, avatar and username, a large text area, a small attachment row (gallery, camera, GIF, voice, poll), an audience control ("Anyone can reply") at the bottom.
- **Pattern (X):** an audience pill above the text ("Everyone ▾"), reply settings, a toolbar above the keyboard, a character ring.
- **Adopt:** the audience chip near the author (X) and the minimal attachment tray (Threads).
- **Do differently:** the audience is a **community and reach** choice with billing implications, so it shows the community name and "Premium" options inside the sheet. Help requests and announcements are post types reached from the tray.

### 1.11 Profile
- **Reference:** Threads · Profile · [Product knowledge]. X · Profile · [Public report]: in 2026 the mobile profiles moved **Replies and Reposts into separate tabs**.
- **Pattern (Threads):** name and username on the left, avatar on the right, bio, follower count with a facepile, "Edit profile" / "Share profile" buttons, tabs (Threads · Replies · Media · Reposts).
- **Pattern (X):** banner, avatar overlapping it, name, handle, bio, metadata (location, joined), Following/Followers counts, and tabs.
- **Adopt:** the Threads header (no banner while covers don't exist), the X-style metadata line for the community and city, and separate tabs.
- **Do differently:** a **community line** is part of identity; marketplace items are grouped into one **Listings** tab; account tools (Workspace, Ads, Subscription) leave the header.

### 1.12 Notifications / Activity
- **Reference:** Threads · Activity · [Product knowledge] (filters: All, Follows, Replies, Mentions, Quotes, Reposts, Verified). X · Notifications · [Product knowledge] (tabs: All, Verified, Mentions; grouped likes).
- **Pattern:** an actor avatar with a small type glyph, grouped likes ("and 12 others"), filter chips, a Follow button on follow notifications.
- **Adopt:** avatar + glyph rows, filter chips, an inline Follow back.
- **Do differently:** an **Updates** filter collects marketplace, events, jobs and billing notifications, which Diasporum has and X/Threads don't; grouping waits for the backend.

### 1.13 Search and Explore
- **Reference:** X · Explore · [Product knowledge] (search bar, "Trending in {location}", topic tabs). Threads · Search · [Product knowledge] (search bar plus a "Follow suggestions" list).
- **Adopt:** a search bar at the top; trends labelled by place, here by **community** ("Trending in Ethiopian community in the UK"); follow suggestions.
- **Do differently:** sections are capped at five rows, with no news or entertainment modules; trends appear only when the backend provides them; "Open help requests" and "Communities for you" are Diasporum-specific sections.

### 1.14 Bookmarks
- **Reference:** X · Bookmarks · [Product knowledge]
- **Pattern:** a private list reached from the profile menu, with removal from the ··· menu.
- **Adopt:** the same (from the profile ··· menu → Saved).
- **Do differently:** **[Needs backend]**. The list endpoint is missing; the save toggle exists.

### 1.15 Translation
- **Reference:** X · "Translate post" link · [Product knowledge]. Threads · "Translate" · [Product knowledge].
- **Pattern:** a small text link under foreign-language posts, with an inline translation and attribution.
- **Adopt:** an inline text control with "Show original".
- **Do differently:** show the **source language's own name** (አማርኛ); never translate hashtags; Diasporum's multilingual audience makes this a core feature, not an extra. **[Needs backend]**

### 1.16 Media viewer
- **Reference:** X and Threads · Full-screen media · [Product knowledge]
- **Pattern:** a black background, swipe down to dismiss, paging, the post's actions available at the bottom.
- **Adopt:** all of it. Diasporum's `PhotoViewerModal` already has paging and swipe-to-dismiss; add the bottom action bar.

### 1.17 Bottom navigation
- **Reference:** Threads · **[Screenshot]** (Home · DMs · Create · Activity · Profile, Oct 2026). X · [Public report]: Android app rebuilt in July 2026; bottom-bar customisation reportedly withdrawn and the bar reset to the default layout.
- **Adopt:** a 5-slot bar, icon-first with a neutral active state, and Create in the centre as a soft rounded rectangle (matching the Threads screenshot and Diasporum's current Create button).
- **Do differently:** **Explore** and **Inbox** take slots; Activity lives in the header (see SOCIAL_NAVIGATION §2.2 for the reasoning and the alternative). Labels stay visible under icons; Diasporum's audience includes less tech-fluent users, and labels aid translation.

---

## 2. What Diasporum should never copy
- Brand marks, wordmarks, the X blue, Threads' "@" logo, verification badge shapes or colours, or proprietary icon glyphs.
- Engagement-maximising patterns that conflict with small, tight-knit communities: public view counts, quote-dunking prompts, algorithmic rage amplification, infinite autoplay of unrelated video.
- Verification-for-payment semantics. Any future Diasporum verification must mean identity or organisation verification ([README decision #4](README.md#outstanding-decisions)).

## 3. Sources (public reporting used for [Public report] labels)
- [TechCrunch: Threads now lets you swipe between different feeds right from the home screen (Nov 2024)](https://techcrunch.com/2024/11/27/threads-now-lets-you-swipe-between-different-feeds-right-from-the-home-screen)
- [Social Media Today: Threads updates custom feeds UI with drop-down menu](https://www.socialmediatoday.com/news/threads-updates-custom-feeds-ui-drop-down-menu/751682/)
- [The Next Web: Threads website redesign and direct messages on desktop (Apr 2026)](https://thenextweb.com/news/threads-website-redesign-direct-messages-desktop)
- [MediaPost: Meta redesigns Threads website, tests DMs and shortcuts](https://mediapost.com/publications/article/414405/meta-redesigns-threads-website-tests-dms-shortc.html)
- [AlternativeTo: Threads introduces interest tags, custom feeds, reply controls and improved video controls (Mar 2025)](https://alternativeto.net/news/2025/3/threads-introduces-interest-tags-custom-feeds-reply-controls-and-improved-video-controls)
- [Digital Trends: X rebuilt its Android app (2026)](https://www.digitaltrends.com/social-media/x-finally-rebuilt-its-neglected-android-app-and-it-only-took-a-year/)
- [Lowyat: X rebuilt Android app (Jul 2026)](https://www.lowyat.net/2026/399170/x-rebuilt-android-app/)
- [Roboin: X may remove navigation customization from Premium (Jun 2026)](https://roboin.io/article/en/2026/06/08/x-may-remove-undo-post-and-navigation-customization-features-from-premium/)
- [Roboin: Why reposts and replies don't appear on X's new Android and iOS profiles (Jul 2026)](https://roboin.io/article/en/2026/07/17/why-reposts-and-replies-are-not-showing-on-x/)
- [Social Media Today: X tests dedicated video tab](https://www.socialmediatoday.com/news/x-formerly-twitter-tests-dedicated-video-tab/736376/)

The reply-indentation change for Threads (§1.7) comes from the same search summary of public reporting; confirm it on a current build before relying on its details.
