# Diasporum Social Design System

This folder holds the design direction for Diasporum's social experience: the feed, posts, conversations, profiles, notifications, discovery and community context. It uses **X** as the functional benchmark and **Threads** as the visual benchmark, adapted for diaspora communities and multilingual content.

This is documentation only. No application code was changed to produce it.

| # | Document | Read it when you are… |
|---|---|---|
| 1 | [SOCIAL_DESIGN_PHILOSOPHY.md](SOCIAL_DESIGN_PHILOSOPHY.md) | deciding *whether* something belongs in the social UI |
| 2 | [SOCIAL_DESIGN_TOKENS.md](SOCIAL_DESIGN_TOKENS.md) | choosing a colour, size, space, radius or motion value |
| 3 | [SOCIAL_COMPONENT_GUIDELINES.md](SOCIAL_COMPONENT_GUIDELINES.md) | building or changing a reusable social component |
| 4 | [SOCIAL_FEED_DESIGN.md](SOCIAL_FEED_DESIGN.md) | working on the home timeline or any post list |
| 5 | [POST_AND_CONVERSATION_DESIGN.md](POST_AND_CONVERSATION_DESIGN.md) | working on the composer, post detail or replies |
| 6 | [PROFILE_AND_NOTIFICATIONS_DESIGN.md](PROFILE_AND_NOTIFICATIONS_DESIGN.md) | working on profiles, follow lists or notifications |
| 7 | [COMMUNITY_SOCIAL_EXPERIENCE.md](COMMUNITY_SOCIAL_EXPERIENCE.md) | showing community context, switching, discovery, language |
| 8 | [SOCIAL_NAVIGATION.md](SOCIAL_NAVIGATION.md) | changing tabs, headers, drawers or routes |
| 9 | [MOBILE_SOCIAL_UI_GUIDELINES.md](MOBILE_SOCIAL_UI_GUIDELINES.md) | handling gestures, keyboard, performance, accessibility |
| 10 | [SOCIAL_SCREEN_DESIGN_STANDARDS.md](SOCIAL_SCREEN_DESIGN_STANDARDS.md) | composing a screen, or checking one before review |
| 11 | [AI_AGENT_SOCIAL_DESIGN_INSTRUCTIONS.md](AI_AGENT_SOCIAL_DESIGN_INSTRUCTIONS.md) | you are an AI coding agent implementing any of the above |
| 12 | [SOCIAL_DESIGN_REFERENCE_CATALOG.md](SOCIAL_DESIGN_REFERENCE_CATALOG.md) | you want to know what X or Threads does, and what we take from it |

---

## Status legend (used in every document)

Every proposal is tagged so nobody mistakes a design intent for a shipped feature.

| Tag | Meaning |
|---|---|
| **[Exists]** | Implemented in the mobile app and backed by a backend endpoint today. |
| **[Restyle]** | Exists today; this design changes only how it looks or where it sits. |
| **[Client-only]** | Not built yet, but buildable with **existing** backend endpoints. |
| **[Needs backend]** | Requires a new endpoint, field or table. Do not fake it in the client. |
| **[Decision]** | An open product decision. See [Outstanding decisions](#outstanding-decisions). |

---

## Verified capability matrix (as of 19 Nov 2026)

This table was checked against the repository: `diasporum-mobile/src/features/*` and `diasporum-backend/.../feed`, `social`, `notifications`, `community`, `media`, plus the Flyway migrations. **It is the source of truth for every "exists" claim in this folder.** Update it when a capability ships.

### Feed and posts

| Capability | Status | Evidence / notes |
|---|---|---|
| Community feed, cursor-paginated | **Exists** | `GET /api/v1/feed/community?communityId&mode&categoryId&tag&postType&cursor&size` (max 50) |
| Feed modes For you / Following / Latest | **Exists** | Mobile `FeedModeTabs`. "For you" is **not ranked**: it shows unseen posts first, then seen ones, both newest first. |
| Following feed (cross-community) | **Exists** | `GET /feed/following`. It only considers the first 1,000 accounts you follow. |
| Help and Polls filters | **Exists** | `postType=COMMUNITY_HELP` or `POLL` on the community feed |
| Category filter chips | **Exists** | Taxonomy categories per country (`module=FEED`) |
| Hashtag feed | **Exists** | `GET /feed/tags/{key}/posts?communityId`, scoped to one community, newest first |
| Hashtag autocomplete | **Exists** | `GET /feed/tags/suggest?q` (prefix match, ordered by post count) |
| Trending topics / trending hashtags | **Needs backend** | There is no endpoint. `feed_tags.post_count` and `last_used_at` exist but are not exposed as trends. |
| Post types | **Exists** | GENERAL, ANNOUNCEMENT (moderators only), POLL, REEL, COMMUNITY_HELP. The backend also allows RECOMMENDATION, RESOURCE, WARNING, OPPORTUNITY and EVENT_NOTICE, but mobile never creates them. |
| Images (up to 10), video, audio/voice, documents | **Exists** | `FEED_IMAGE`, `FEED_VIDEO`, `FEED_AUDIO`, `DOCUMENT`. 25 MiB maximum; audio up to 5 minutes. |
| Media dimensions or thumbnails in the API | **Needs backend** | Width and height columns exist but are not returned. There are no video poster frames and no blurhash. |
| Polls (multi-choice, change or withdraw vote, anonymous, results visibility, close) | **Exists** | `/feed/polls/*` |
| Link previews | **Needs backend** | `PostRow.linkUrl` exists, but nothing fetches preview metadata |
| Call-to-action button on posts | **Exists** | `ctaLabel` / `ctaUrl` |
| Multi-community targeting | **Exists** | `targetMode`: SINGLE_COMMUNITY, SELECTED_COMMUNITIES, ALL_SAME_ORIGIN, ALL_SAME_CURRENT_COUNTRY. Targeting beyond the home community is billed. |
| Followers-only or public audience | **Needs backend** | Only `visibilityScope` COMMUNITY or COUNTRY |
| Edit and delete posts | **Exists** | PATCH (text, tags, targeting, CTA; **not media**), soft DELETE |
| "Edited" indicator | **Needs backend** | `updated_at` exists but is not returned |
| Drafts and scheduled posts | **Needs backend** | Possible client-side as local drafts **[Client-only]** using `expo-file-system` |
| Mentions (@user) | **Needs backend** | Only community chat has a mentions table, and that module has no code |
| Translation and language detection | **Needs backend** | The `content_translations` table and the `TRANSLATION_READY` notification type exist, but there is no code or endpoint. Posts have no language column. |
| User verification badge | **Needs backend** | No user field. Only businesses have `business_verification_status`. |

### Interactions

| Capability | Status | Evidence / notes |
|---|---|---|
| Like | **Exists** | `PUT/DELETE /feed/posts/{id}/reaction`. The backend accepts LIKE, LOVE, HELPFUL, SUPPORT and THANKS, but the UI uses only LIKE. ⚠️ The mobile `ReactionKey` type lists `INSIGHTFUL`, which the backend does not accept; it should be `SUPPORT`. |
| Reply / comment | **Exists** | `POST /feed/posts/{id}/comments {body, parentCommentId?}` |
| Nested replies | **Partial** | `parentCommentId` has no depth limit. The API returns a flat list in ascending order with **offset** paging. The UI renders two levels. |
| Comment likes, comment reply counts | **Needs backend** | |
| Repost, quote post | **Needs backend** | No table or endpoint |
| Share (system sheet, tracked) | **Exists** | `POST /feed/posts/{id}/share {target}` returns `shareCount` |
| Save / bookmark a post | **Exists** | `PUT/DELETE /feed/posts/{id}/save` |
| Bookmarks list screen | **Needs backend** | There is no endpoint to list saved posts |
| Report post | **Exists** | `POST /feed/posts/{id}/reports` |
| Report comment or user | **Needs backend** | The enum values exist; the endpoint does not |
| Block / unblock user | **Exists** | `/social/blocks/{id}` |
| Mute user, Not interested, Hide post | **Needs backend** | The `user_mutes` table is for moderator restrictions only |
| Follow / unfollow | **Exists** | `/social/follows/{id}`. Batch relationship flags via `GET /social/relationships?ids=` |
| View tracking | **Exists** | `POST /feed/views` |

### People, profiles, notifications, discovery

| Capability | Status | Evidence / notes |
|---|---|---|
| Own profile (name, username, bio, city, avatar) | **Exists** | `GET/PATCH /me/profile` |
| Other member's profile + follower/following counts + relationship | **Exists** | `GET /social/profiles/{id}` |
| Profile cover photo | **Needs backend** | The `profile_media` COVER variant exists in the schema but no code uses it |
| Own followers / following / friends lists | **Exists** | `/social/followers`, `/social/following`, `/social/friends` (page/size) |
| **Another member's** followers / following lists | **Needs backend** | The list endpoints have no `{userId}` parameter |
| People suggestions | **Exists** | `GET /social/suggestions` (from the follow graph) |
| Author's posts | **Exists** | `GET /feed/authors/{id}/posts` (excludes reels) |
| Author's replies tab | **Needs backend** | |
| Notifications inbox, unread count, mark read / all read | **Exists** | `/notifications`, keyset cursor, realtime (Centrifugo) badge refresh |
| Notification actor (avatar, name) | **Needs backend** | `actor_user_id` is stored (V52) but **not returned** in `NotificationView` |
| Notification grouping ("Selam and 4 others") | **Needs backend** | Only dedupe keys exist |
| Push notifications | **Needs backend** | The tables and outbox trigger exist. There is no sender and no device-token endpoint. |
| Server search (people, posts, hashtags) | **Needs backend** | Only community name search exists. A full-text index exists, unused. Explore filters loaded items in the client. |
| Community list, details, join, switch active | **Exists** | `/me/communities`, `/me/communities/available`, `PUT /me/active-community`, `/communities/{id}/join`, `/taxonomy/communities?search` |
| Community image / member count field | **Partial** | No image. The count comes only from the `total` of a members listing. |
| Rooms (voice / text) | **Needs backend** | Schema only. The Java modules are empty, and the mobile Rooms tab is a "Coming soon" placeholder. |

---

## Current-state audit (mobile social UI)

### What is already good

- **Flat timeline rows with hairline dividers.** `PostItem` is already an avatar-column + content-column row, not a card. That is the correct foundation.
- **Neutral, monochrome tab bar.** Active is `text`, inactive is `textSecondary`. Purple appears only on the badge.
- **Optimistic interactions with rollback** for like, save and follow, plus cross-screen sync through `feed-updates.ts`.
- **Seeded post detail.** `post-detail-seed.ts` paints the post instantly from the feed snapshot.
- **Good accessibility labels** on most controls, and hit slop on small icons.
- **Real empty, error and skeleton states** for the feed, notifications, people and post detail (`StateView`, `RowSkeleton`, `FeedSkeleton`).
- **Measured image aspect ratios** are cached across mounts, so media does not jump when it loads.

### Main problems found

| # | Problem | Where | Impact |
|---|---|---|---|
| 1 | **Four stacked layers of chrome before the first post:** brand header, FeatureNav icon strip (Feed / Clips / Help / Polls), composer bar, mode tabs, then category chips | `home-feed-screen.tsx`, `feature-nav.tsx`, `feed-controls.tsx` | Roughly 280 pt (header 60, strip ~70, composer ~66, tabs ~40, chips ~50) of a ~700 pt viewport is chrome, so content starts below the fold on small phones. Two competing tab systems. |
| 2 | **"Verified" checkmark means "profile completed"** | `profile-screen.tsx` passes `verified={profile?.profileCompleted}` | Misleading trust signal. A checkmark universally means identity verification. |
| 3 | **Explore is unreachable on native.** It is hidden from the tab bar and absent from the drawer; only the web tab bar links to it. | `(tabs)/_layout.tsx`, `feature-drawer.tsx` | Discovery is a dead end |
| 4 | **Rooms occupies a primary tab but is a placeholder** ("Coming soon") | `(tabs)/rooms.tsx`, `rooms-screen.tsx` | Wastes the most valuable navigation slot |
| 5 | **A per-post follow-state request** (`socialApi.relationship(authorId)` in every `PostItem`), plus an inline "Follow" pill on every unfollowed author | `post-item.tsx` | Up to 20 requests per page (N+1). The header is crowded. |
| 6 | **Feed rows show only `@username`; detail shows the display name.** Identity differs between screens. | `post-item.tsx` vs `post-detail-screen.tsx` | People recognise display names, especially in Ethiopic or Arabic script |
| 7 | **Stacked tinted pill badges** (type badge + target-mode badge), and polls get a purple surface with a purple border | `post-item.tsx` | Badge clutter. Polls read as ads or cards. |
| 8 | **Thread connector under the avatar whenever `commentCount > 0`**, connecting to nothing | `post-item.tsx` | A false affordance taken from Threads without its meaning |
| 9 | **No body truncation in the feed.** Markdown headings, checklists and code render at full length. | `PostItem` → `HashtagText` (no `numberOfLines`) | One long post can fill several screens |
| 10 | **Two parallel token systems:** `constants/theme.ts` (used through `useTheme`) and `shared/theme/colors.ts` (where `LightColors` and `DarkColors` are unused dead code). `FontSize` and `LineHeight` tokens are never imported. | `constants/`, `shared/theme/` | 18 distinct font sizes in social screens alone. Inconsistent spacing. |
| 11 | **Dark mode borders too strong** (`#374151` on `#000`) and placeholder text too faint (`textMuted #9CA3AF` on white = **2.54:1**) | `constants/theme.ts` | Busy dark UI; inaccessible placeholders |
| 12 | **Own profile header carries three promotional entry cards** (Workspace, Subscription, Ads) **and nine content tabs**, six of them marketplace | `profile-screen.tsx`, `profile-content.ts` | Profile reads as an account dashboard, not a social identity |
| 13 | **Followers / Following on the profile both open the generic People screen** | `profile-screen.tsx` → `/(app)/people` | No dedicated list, and the counts are not trustworthy |
| 14 | **The composer is a long form:** mode tabs, author row, body, attachments, voice card, audience picker, CTA fields, help expiry, category picker, separate tag input | `create-post-screen.tsx` (1,885 lines) | Slow to post. Settings dominate writing. |
| 15 | **Notifications have no actor avatar, no grouping and no filters**, and social items mix with marketplace, billing and ads | `notifications-screen.tsx` | Hard to scan. Social activity is buried. |
| 16 | **Overflow menu lacks** copy link, mute, block, not interested. Report uses a raw `Alert` listing nine lower-cased enum values. | `post-item.tsx`, `home-feed-screen.tsx` | Safety actions are hard to reach |
| 17 | **Post detail has no overflow menu at all** (no report, edit or delete) | `post-detail-screen.tsx` | Actions available in the feed disappear on the canonical screen |
| 18 | **Inconsistent naming:** "Clips" (FeatureNav), "Reels" (Explore), "Video" (type badge) for the same content | multiple | Vocabulary drift |
| 19 | **Reels are silently removed from the home timeline** (`use-feed.ts` filters out `REEL`) | `use-feed.ts` | Video posts are only discoverable through a strip entry |
| 20 | **No localisation framework** (no `expo-localization` and no i18n library). Strings and `timeAgo` are hard-coded English; shares cut text with `slice(0,140)`. | app-wide | Breaks the multilingual promise; slicing can split Ethiopic or emoji graphemes |
| 21 | **Header controls sit in grey filled circles** (menu, bell, swap); the brand wordmark is centred | `feed-header.tsx` | Heavy chrome. The most useful context (which community you are in) is hidden behind a swap icon. |

---

## Outstanding decisions

These need a product owner's call. Each document marks where they apply with **[Decision]**.

1. **Bottom navigation.** The recommendation is *Home · Explore · Create · Inbox · Profile*, with Activity (notifications) in the Home header. The alternative is Activity as a tab with Inbox in the header. See [SOCIAL_NAVIGATION.md](SOCIAL_NAVIGATION.md).
2. **Where Help and Polls live.** The recommendation is filter chips under the feed tabs, not a separate icon strip.
3. **Reels in the home timeline.** The recommendation is to show REEL posts inline as video posts that open the Clips viewer, and to settle on one name ("Clips" is recommended).
4. **Verification.** Remove the checkmark now. Decide whether user verification will exist, and what qualifies.
5. **Repost and quote.** Confirm they are wanted. Both need backend work. The UI reserves the slot but must not show a dead button.
6. **Bookmark placement.** The recommendation is to keep it in the action bar (Diasporum users save practical guides), right-aligned, as X does.
7. **Country flags in community identity.** Flags can be politically sensitive in some diaspora communities (for example, contested flag variants). The recommendation is text-first, with flags opt-in per community via the community settings JSON. **Needs community-team input.**
8. **Translation.** Choose a provider and decide whether translation is on demand or automatic. The `content_translations` schema already exists.
9. **Marketplace items on the profile.** The recommendation is to merge them into a single "Listings" tab rather than six tabs.
10. **Default feed tab.** The recommendation is "For you", with a remembered last choice. Revisit once real ranking exists.
