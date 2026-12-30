# Social Component Guidelines

> Status tags: see [README › Status legend](README.md#status-legend-used-in-every-document). Token names refer to [SOCIAL_DESIGN_TOKENS.md](SOCIAL_DESIGN_TOKENS.md).

Each entry gives the component's **purpose, anatomy, variants, states, behaviour, accessibility and implementation mapping**. "Today" names the current file. "Target" is the proposed location.

Proposed home for new shared social primitives: `diasporum-mobile/src/features/feed/components/` for post-specific parts, and `diasporum-mobile/src/shared/components/social/` for primitives that other features also use (Avatar, IdentityLine, FollowButton, SearchField, Toast, ActionSheet).

---

## Component map

```
PostRow
├── PostContextLine          (optional: reposted / community / announcement / help / reach)
├── [Avatar]  IdentityLine   (name · @username · time · ···)
├── PostBody                 (collapsible, script-aware, links/hashtags)
│   └── TranslationControl   [Needs backend]
├── PostAttachment slot      (exactly one of: PostMedia | PollCard | LinkPreview | QuotedPost | HelpSummary)
├── CtaButton                (optional)
└── ActionBar                (like · reply · repost · share ········ save)
```

**One attachment slot per post.** If a post has both media and a CTA, both render, in that order. A poll never shows media.

---

## 1. Avatar  [Restyle]
**Today:** `features/feed/components/avatar.tsx` · **Target:** `shared/components/social/avatar.tsx` (re-export from the old path during migration)

| Prop | Type | Notes |
|---|---|---|
| `size` | `20 \| 32 \| 36 \| 40 \| 44 \| 80` | Only these sizes (layout tokens) |
| `name`, `mediaId`, `userId` | existing | `userId` is required for other users' photos (block-checked endpoint) |
| `badge` | `'follow' \| null` | "+" badge at the bottom right (Threads pattern). See behaviour below. |
| `ring` | `boolean` | 2 pt `background`-coloured ring, used for facepiles |

- **Fallback:** an initial on `backgroundSelected` (already correct). For Ethiopic or Arabic names, render the first **grapheme** (`Intl.Segmenter`), not `[0]`.
- **Follow badge** (`badge='follow'`): an 18 pt circle in `text` fill with an `add` icon in `background` colour. It sits at the avatar's bottom right, offset −2. Tapping it follows the author (optimistic), and it animates out over 160 ms. It shows only in **For you** and **Explore**, only for authors the viewer doesn't follow, and only once relationship flags have loaded from the **batched** `GET /social/relationships?ids=`. **[Client-only]**
- **A11y:** the avatar is part of the author link ("Open Selam Tadesse's profile"). The badge is a separate button ("Follow Selam Tadesse").
- **Never:** coloured status rings, gradients, square avatars on social surfaces. Matchmaking may keep its own style.

## 2. IdentityLine  [Restyle → new component]
**Today:** inline in `post-item.tsx` (shows only `@username`), and in `post-detail-screen.tsx` (two lines).

Anatomy (single line, `minHeight: 20`, baseline-aligned):
`Display Name` (`name`, `text`, truncates last) · `@username` (`meta`, `textSecondary`, truncates **first**) · `· 2h` (`meta`, `textSecondary`, never truncates) · `···` (right-aligned, 20 pt icon, 44 pt hit area)

| Variant | Use |
|---|---|
| `inline` (default) | Feed rows, replies, quoted posts |
| `stacked` | Post detail focus and profile header: name on line 1, `@username` on line 2, time moves to the detail footer |
| `compact` | Notification rows: name only, plus the action text |

- **Verified indicator:** reserved slot after the name. Hidden until a real verification field exists **[Needs backend]**. **Do not** map `profileCompleted` to a tick.
- **Premium badge:** a 12 pt `diamond` in `premium`, right after the name, when the server says `premiumBadge`. Never a tick, a seal or a brand-coloured mark: it must not read as "verified".
- Tapping the name or avatar opens the profile, including your own (today your own author is not tappable; it should open the Profile tab).

## 3. PostContextLine  [Client-only, except where noted]
A single quiet line **above** the identity line, aligned to the content column. A 14 pt icon sits in the avatar column, right-aligned. Text uses `secondary` in `textSecondary`. **At most one per post**, chosen by priority:

| Priority | Condition | Text | Icon |
|---|---|---|---|
| 1 | Reposted **[Needs backend]** | "Selam reposted" | `repeat-outline` |
| 2 | `contentType = ANNOUNCEMENT` | "Announcement · Ethiopian community in the UK" | `megaphone-outline` |
| 3 | `contentType = COMMUNITY_HELP` | "Asking for help · Immigration" / "Offering help · Housing" (+ " · Resolved" if not OPEN) | `hand-left-outline` |
| 4 | Post community ≠ viewing community (Following feed, profile, Explore, tag feed) | "In Eritrean community in Germany" | `people-outline` |
| 5 | `targetMode ≠ SINGLE_COMMUNITY` and the viewer is the author or a moderator | "Shared to 3 communities" / "Shared with all Ethiopian communities" | `globe-outline` |

This **replaces** today's stacked pill badges (`typeBadge`, `targetBadge`) and the category suffix in the header. The category moves into the help context line, or into the detail footer for general posts.

## 4. PostBody  [Restyle]
**Today:** `HashtagText` (light markdown, hashtags; `numberOfLines` prop unused in the feed).

- Style: `postBody` with script-aware line height, `textAlign: 'auto'`.
- **Collapse:** in feeds, clamp to **8 lines**. If it overflows (detected with `onTextLayout`), show "Show more" in `primary` (`secondary` size) on its own line. Tapping it expands in place; tapping the body elsewhere opens the detail screen. Detail screens never clamp.
- **Title** (help posts, announcements): `name` style (15/20 semibold) on the line above the body, at most 2 lines. Do not use 17 pt bold in the feed.
- **Markdown in the feed:** keep bold, italic, links and lists. Headings render at `postBody` size in semibold (no 20 pt+ headings in a feed). Code blocks use `backgroundElement` and `radius.sm`.
- **Hashtags and links** use `primary`. **Mentions** use `primary` and link to the profile **[Needs backend]**; until they ship, an `@word` renders as plain text.
- The separate **tag chip row** under the body is **removed** when the tag already appears in the body. It stays only for explicit tags not present in the text, rendered inline as `#tag #tag` in `primary`, `secondary` size, wrapping.

## 5. TranslationControl  [Needs backend]
- Rendered under the body when the post language ≠ the viewer's `preferred_language_code`.
- At rest: "Translate" (`secondary`, `primary` colour, 14 pt `language-outline` icon).
- Loading: "Translating…" with a 12 pt spinner. Do not shift the layout.
- Translated: the body is replaced by the translation, followed by "Translated from Amharic · Show original" (`caption`, `textSecondary`). The original stays one tap away.
- Failure: "Couldn't translate. Try again." The original text is untouched.
- Never auto-translate the viewer's own posts.

## 6. PostMedia  [Restyle]
**Today:** `PostMedia` in `post-item.tsx`

- Follow the media rules in tokens §3.3: one image is clamped between 4:5 and 1.91:1; several images become a 240 pt-high carousel with a peeking next tile; hairline border; 12 pt radius.
- **Image count:** a small "1/4" overlay pill (`scrim` fill, white `caption`) on the first tile only when there are more than 2 images.
- **Video** **[Restyle]**: inline, muted autoplay when at least 60 % visible (one playing at a time), loops. Mute toggle at the bottom right (28 pt `scrim` circle). Tapping opens the media viewer with sound. Today it uses native controls in a fixed 320 pt box.
- **Audio:** keep `AudioAttachment`, restyled as a full-width row on `backgroundElement`, `radius.md`, 48 pt high: play button, waveform or progress, duration.
- **Document:** a chip on `backgroundElement` showing file-type icon, file name (today only the size is shown) and size.
- **Alt text** **[Needs backend]**: screen readers announce "Photo 1 of 3" until alt text exists.

## 7. PollCard  [Restyle]
**Today:** `poll-card.tsx`, rendered on a `primarySurface` background with a violet border.

- **Remove the violet post background and border.** A poll is a normal post row with the poll as its attachment.
- Question = the post body (`postBody`). Options are full-width 40 pt rows, `radius.md`, with a hairline `border` outline.
- **Before voting:** option text plus a selection affordance (radio, or checkbox if `allowMultiple`).
- **After voting, or when results are visible:** a result bar fills behind the text (`backgroundSelected`; the viewer's choice uses `primarySurface` with a 14 pt `checkmark-circle` in `primary`). The percentage is right-aligned (`count`, tabular).
- **Footer:** "128 votes · 2 days left" / "Final results" / "Results shown after you vote" (`caption`, `textSecondary`).
- Polls keep **reply and share** in the action bar. Today they show only share and save; there is no product reason to block discussion of a poll.

## 8. LinkPreview  [Needs backend]
An embedded card (`radius.md`, hairline `border`): a 1.91:1 image on top, or a 72 pt square thumbnail on the left when the image is missing or small. Then the domain (`secondary`, `textSecondary`) and the title (`name`, at most 2 lines). Until the backend exists, a bare `linkUrl` renders as a tappable link inside the body.

## 9. QuotedPost  [Needs backend]
An embedded card (`radius.md`, hairline `border`, 12 pt padding): a 20 pt avatar plus a compact IdentityLine, the body clamped to 4 lines, and the first media item as a 64 pt thumbnail on the right. Tapping opens the quoted post. If the quoted post was deleted: "This post is unavailable" in `textSecondary`.

## 10. ActionBar  [Restyle]
**Today:** inline in `post-item.tsx` (like, reply, share, save). It is duplicated with different sizes in `post-detail-screen.tsx`.

- **Order:** Like · Reply · Repost **[Needs backend]** · Share ········ Save (right-aligned).
- Until repost ships, the bar is Like · Reply · Share ········ Save. **No disabled placeholder.**
- Each slot is `actionMinWidth` 56 with a 20 pt icon. The count follows with a 4 pt gap (`count`, `textSecondary`). A count of 0 hides the number.
- Left edge aligned with the content column (−8 pt optical offset so the icon's glyph lines up with the text).
- **States**

| State | Visual |
|---|---|
| Rest | outline icon, `textSecondary` |
| Pressed | 32 pt circle `pressed` fill behind the icon |
| Liked | `heart` in `like`; count in `likeText`; pop animation (`motion.state`) |
| Saved | `bookmark` in `text` (not violet) |
| Reposted | `repeat` in `repost`, with the count in `repost` |
| Disabled (comments off) | Reply icon in `textTertiary`; tapping opens detail with the note "Replies are turned off" |

- **A11y labels:** "Like, 25 likes" / "Unlike, 25 likes" · "Reply, 12 replies" · "Share" · "Save post" / "Remove from saved". Use `accessibilityState={{ selected }}` for toggles.
- **One component** serves feed and detail (`size="feed" | "detail"`; detail has 22 pt icons and no counts, because counts move to the stats line).

## 11. Post overflow menu → ActionSheet  [Restyle]
**Today:** an anchored popover (`Modal` plus `measureInWindow`) in `post-item.tsx`; report reasons go through `Alert`.

- Replace it with a **bottom ActionSheet** (built on the existing `shared/components/sheet.tsx` pattern). This works one-handed, scales with Dynamic Type and handles long Amharic labels.
- **Groups** (hairline separators between groups):
  1. *Viewer actions:* Save / Remove from saved · Copy link **[Client-only: app scheme is `diasporummobile://posts/{id}` (app.json). A shareable https link needs a public web route. See [Decision] in the README.]** · Not interested **[Needs backend]**
  2. *About the author:* Follow / Unfollow @user · Mute @user **[Needs backend]** · Block @user **[Exists]**
  3. *Owner or moderator:* Edit · Close poll · Mark help resolved **[Exists: `/community-help/{id}/status`]** · Delete (`error` colour)
  4. *Safety:* Report post (`error` colour)
- **Report flow:** a second sheet lists human-readable reasons ("Spam", "Scam or fraud", "Harassment or bullying", "Hate speech", "Sexual content", "False information", "Impersonation", "Private information", "Something else"), with an optional details field and a confirmation toast. These map to the existing `ReportReason` values.
- **Destructive confirmations** run inside the sheet ("Delete this post? This can't be undone." with [Delete] [Cancel]), not in a nested popover.

## 12. FollowButton  [Restyle]
**Today:** `FollowButton` in `features/people/components/person-row.tsx`; an inline "Follow" pill in `post-item.tsx`.

| Variant | Visual | Label |
|---|---|---|
| `follow` | `primary` fill, `onPrimary` text | "Follow" |
| `followBack` | `primary` fill | "Follow back" |
| `following` | `border` outline, `text` | "Following" |
| `friends` | `border` outline | "Friends" |
| `blocked` | `border` outline, `error` text | "Unblock" |

- Sizes: `regular` (32 pt high, `buttonSmall`, 16 pt horizontal padding) for rows; `large` (36 pt, `button`, flex 1) for the profile header.
- Tapping `following` asks for confirmation in an ActionSheet ("Unfollow @user?").
- **Not used inside feed rows.** Use the Avatar follow badge instead.

## 13. Reply components  [Restyle]
**Today:** `CommentItem` in `post-detail-screen.tsx`

- **ReplyRow:** same anatomy as PostRow with a 40 pt avatar for top-level replies and 32 pt for child replies. Body is `postBody`. Action bar: Reply · Like **[Needs backend: comment likes]** · ···.
- **Connector:** a 2 pt `threadLine` runs from below a parent avatar down to the next child avatar in the same chain. **Draw it only when a child is rendered directly below.** Never draw it for a hidden or collapsed count.
- **"Replying to @user"** (`caption`, `textSecondary`) appears above the body of a child reply only when its parent is not visible directly above it.
- **CollapsedReplies:** "View 4 more replies" (`secondary`, `primary`), indented to the child column.
- Full specification: [POST_AND_CONVERSATION_DESIGN.md](POST_AND_CONVERSATION_DESIGN.md).

## 14. Composer parts  [Restyle]
- **ComposerAuthorRow:** a 36 pt avatar, plus a two-line block: display name (`name`) and an **AudienceChip** below it.
- **AudienceChip:** "Ethiopian community in the UK ▾" (`buttonSmall`, `textSecondary`, hairline `border`, `radius.full`, 28 pt). It opens the audience sheet (community + target mode). Billed target modes show "Premium" in `caption` inside the sheet, not on the chip.
- **AttachmentTray:** a keyboard-accessory toolbar with 24 pt icons spaced 20 pt apart: Photo · Video · Poll · Voice · ··· (Document, Audio file, Link button). On the right: the character or attachment counter (`caption`).
- **AttachmentPreview:** horizontal tiles 120 pt high, `radius.lg`. Each has a remove "×" (24 pt `scrim` circle) at the top right, and an upload progress ring overlay while uploading.
- **ComposerSubmit:** "Post" pill (`primary`, 32 pt, `buttonSmall`) at the top right of the nav bar. It is disabled (`backgroundSelected` fill, `textTertiary` text) until the post is valid.

## 15. SearchField  [Client-only]
36 pt high, `backgroundElement` fill, `radius.full`, 16 pt `search` icon in `textSecondary`, placeholder "Search Diasporum" in `textTertiary`. It gains a "Cancel" text button when focused. Today Explore uses an ad-hoc input.

## 16. NotificationRow  [Restyle]
- A 44 pt **actor avatar** **[Needs backend: actor in NotificationView]** with an 18 pt **type glyph** badge at the bottom right (`background` ring): heart (`like` fill), person-add (`primary`), chatbubble (`primary`), repeat (`repost`).
- Until actor data exists, show the type glyph alone inside a 44 pt `backgroundElement` circle (today's look, minus the tint).
- Text: "**Selam Tadesse** replied to your post" (name in `name` weight, the rest in `body`), with a time suffix `· 2h` in `textSecondary`. On a second line, a post excerpt (`body`, `textSecondary`, at most 2 lines).
- **Unread:** a 6 pt `primary` dot at the leading edge, inside the gutter. **Do not** bold the whole title.
- A FOLLOW notification shows a trailing FollowButton (`followBack` / `following`).

## 17. ProfileHeader  [Restyle]
See [PROFILE_AND_NOTIFICATIONS_DESIGN.md](PROFILE_AND_NOTIFICATIONS_DESIGN.md#1-user-profile). Parts: identity block, Avatar 80, bio, CommunityIndicator, stats line, action buttons, tabs.

## 18. CommunityIndicator  [Restyle → new component]
| Variant | Where | Visual |
|---|---|---|
| `header` | Home header centre | "Ethiopian community in the UK" (`headline`) + 14 pt `chevron-down`; tappable; truncates to 1 line |
| `context` | PostContextLine | "In Eritrean community in Germany" with a 14 pt `people-outline` |
| `profile` | Profile header | 14 pt `people-outline` + "Ethiopian community in the UK" (`body`, `textSecondary`); tapping opens community details |
| `row` | Switcher and Explore | A 40 pt **community mark** (two-letter monogram on `backgroundElement`, e.g. "ET·UK" in `caption` bold), then the name (`name`) and the member count (`caption`) |

Community naming and flags: see [COMMUNITY_SOCIAL_EXPERIENCE.md](COMMUNITY_SOCIAL_EXPERIENCE.md).

## 19. FeedTabs and FilterChips  [Restyle]
- **FeedTabs:** 44 pt, text-only, equal-width. Active: `text`, 600, with a 2 pt × 32 pt `text` underline (not violet). Inactive: `textSecondary`, 600. A hairline `divider` runs below. This is today's `FeedModeTabs`, adjusted for weight and colour.
- **FilterChips:** 32 pt, `radius.full`. Rest: `backgroundElement` fill, `text` label, no border. Selected: `text` fill with `background` label (inverse), **not violet**. Horizontal scroll with a 16 pt leading inset.

## 20. Feedback primitives
| Component | Status | Spec |
|---|---|---|
| `StateView` | Exists | Keep. Hero icon 32 pt (not 48) in `textSecondary`, no tinted circle. Title `headline`, body `body`, one action. |
| `RowSkeleton` / `FeedSkeleton` | Exists | Must mirror the real row geometry (40 pt avatar, 3 text bars, action-bar placeholder). `backgroundElement` blocks with a pulse; Reduce Motion shows them static. |
| `Toast` | Client-only | Bottom, above the tab bar. `elevated` fill, level-1 elevation, `body` text with an optional action ("Posted · View"). Auto-dismiss after 4 s. Announced by screen readers (`AccessibilityInfo.announceForAccessibility`). |
| `CountBadge` | Exists | `primary` fill, `onPrimary` text, `badge` style, "99+". |
| `InlineProgress` | Client-only | 2 pt `primary` bar under the home header while posting |

## Component state checklist
Every interactive component must define: **rest · pressed · focused (keyboard and switch access) · disabled · loading · selected (if toggle) · error (if it can fail)**, in both light and dark, at 100 % and 200 % font scale, and with Ethiopic and Arabic sample text.
