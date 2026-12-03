# Post, Composer and Conversation Design

> Status tags: see [README › Status legend](README.md#status-legend-used-in-every-document).

Covers: the composer (create and edit), post detail, replies and threads, the media viewer, polls, and shared or quoted posts.

---

## 1. Post composer

### 1.1 Today (`create-post-screen.tsx`, 1,885 lines)
A full-screen form: Cancel / title / Post nav bar → mode tabs (Post · Poll · Help · Announcement*) → author row (letter avatar) → help kind toggle → help title → body with a formatting toolbar → voice/audio rows → image, video and document previews → voice recorder card → **target audience** radio list → **call-to-action** label and URL fields → help expiry options → **category picker (required)** → hashtag input with suggestions. The attachment buttons sit at the bottom.

**Problems:** the settings outweigh the writing area; the category is a mandatory form field; tags are a separate input even though the backend parses `#tags` from the body; the author avatar ignores the user's photo; nothing tells the user which community they are posting to until they scroll.

### 1.2 Target layout
```
┌───────────────────────────────────────┐
│ Cancel          New post        (Post)│  nav 44 – Post pill disabled until valid
├───────────────────────────────────────┤
│ (av) Abebe Kebede                     │  ComposerAuthorRow
│      [Ethiopian community in the UK ▾]│  AudienceChip → audience sheet
│                                       │
│      Share something with your        │  body – postBody 17/25 (composer size),
│      community…                       │  autogrow, script-aware
│                                       │
│      [img][img][+]                    │  AttachmentPreview (120 pt tiles)
│                                       │
│      Topic: Immigration ▾             │  Topic chip (category) – only if required
├───────────────────────────────────────┤
│ 🖼  🎥  📊  🎙  ···            240/5000│  AttachmentTray (keyboard accessory)
└───────────────────────────────────────┘
```

### 1.3 Post type switch
The composer opens as a **post**. A post type is chosen in one of three ways, and never through a top tab bar:
- **From the tray:** 📊 Poll turns the body into the poll question plus option fields.
- **From the "···" tray menu:** "Ask for help" / "Offer help" adds the help title field and expiry. "Announcement" appears for moderators and admins only.
- **From deep links:** the Help and Polls filter intros open `/(app)/posts/create?mode=help|poll` (this route parameter **exists**).

The active type shows as a removable chip under the author row ("✋ Asking for help ×").

### 1.4 Fields and where they go
| Field | Today | Target | Status |
|---|---|---|---|
| Body | Text input + formatting toolbar | Plain writing area. Formatting moves into a text-selection menu ("B I • link"). The toolbar is hidden by default and opened from "···". | Restyle |
| Hashtags | Separate tag input + suggestions | Typed inline. Typing `#` shows a suggestion strip above the tray (`GET /feed/tags/suggest`). Tags are extracted from the body; the explicit `tags[]` is still sent for compatibility. | Client-only |
| Mentions | – | Typing `@` shows a people suggestion strip | **Needs backend** |
| Community / audience | Target-mode radio list in the body | **AudienceChip → audience sheet**: (1) Community, from your memberships. (2) Reach: "Just this community" · "Selected communities" · "All {origin} communities" · "All communities in {country}". Billed options show "Premium" and run the existing `confirmCommunityAction` / entitlement messaging. | Restyle |
| Category | Required picker | "Topic" chip under the body. Required only where the backend requires it (`categoryId` is mandatory for polls and optional for general posts since V22). | Restyle |
| CTA button | Two inline text fields | "··· → Add a link button" opens a small sheet with label + URL and a live preview of the button | Restyle |
| Help expiry | Inline option row | Shown only for help posts, as a compact "Expires in 7 days ▾" chip | Restyle |
| Media | Buttons at the bottom; previews mid-form | Tray icons; previews directly under the body; drag to reorder **[Client-only]** | Restyle |
| Voice | Recorder card | 🎙 in the tray opens a bottom recorder sheet (hold or tap to record, 5 minute maximum), and the result appears as an audio row in the previews | Restyle |
| Character counter | – | Appears at 80 % of the limit, turns `error` at 100 %. **Note:** confirm the backend body limit before choosing the number. | Client-only |

### 1.5 Composer entry points
| Entry | Behaviour | Status |
|---|---|---|
| Create tab (+) | Opens the existing `CreateSheet` (Post · Reel · Property · Vehicle · Spare Bag · Service Request · Event · Job · Community Help & Offers). "Post" opens this composer. **[Restyle]** Group it into "Share" (Post, Clip, Ask for help) and "List" (Event, Job, Property, Vehicle, Spare Bag, Service request), and rename "Reel" to "Clip". | Exists |
| Inline prompt in the feed | Composer; the image icon opens the photo picker immediately | Restyle |
| Help / Polls intros | Composer preset to that type | Exists |
| Reply from post detail | Uses the inline reply composer (§3.5), not this screen | Exists |
| Quote **[Needs backend]** | Composer with a QuotedPost preview under the body | – |

**Full screen vs compact.** The composer is **always a full-screen modal** (slide up). Compact composing is reserved for replies (the inline bar on post detail). This matches Threads and X and keeps one mental model.

### 1.6 Validation and publishing
| Stage | UI |
|---|---|
| Invalid | Post pill disabled. No inline red errors until the user tries to post. |
| Tap Post | **Close the composer immediately** **[Client-only]** and return to the feed. A 2 pt `InlineProgress` bar and a pending row at the top of the list show "Posting… (uploading 2 of 4)" with a 40 pt thumbnail. Today the composer stays open with a spinner. |
| Upload progress | Per-attachment rings in the pending row. The overall bar shows the fraction of bytes. |
| Success | The pending row becomes the real post (optimistic insert, then reconciliation). Toast: "Posted to Ethiopian community in the UK · View". |
| Failure, recoverable (network, 5xx) | The pending row turns into "Couldn't post · Retry · Edit". The request and uploaded media are retained (the composer already keeps `pendingPublication` with an idempotency key, so retry is safe). |
| Failure, 4xx (validation or entitlement) | Reopen the composer with the content intact and an inline message at the top, e.g. "Posting to all UK communities needs Premium", with an action. The existing `friendlyTargetModeMessage` copy is reused. |
| Cancel with content | ActionSheet: "Discard post?" · "Save draft" **[Client-only, local]** · "Keep editing" |

### 1.7 Drafts  [Client-only]
Local only, on the device. One draft per mode, stored as JSON under the app document directory via `expo-file-system`, which is already a dependency. Media is stored as local URIs. Restore with a banner: "Continue your draft?". Server drafts are **[Needs backend]**.

### 1.8 Edit post  [Restyle]
- Same composer layout, titled "Edit post". The audience can change (allowed by PATCH). **Media is locked**: the tiles show a lock and the note "Photos and videos can't be changed after posting".
- After saving: "· edited" **[Needs backend]**. Until `editedAt` is returned, show nothing; never fake it.

---

## 2. Post detail

### 2.1 Layout
```
┌───────────────────────────────────────┐
│ ‹                Post             ··· │  nav 44 – ··· = full ActionSheet (missing today)
├───────────────────────────────────────┤
│      ✋ Asking for help · Immigration │  context line
│ (av) Selam Tadesse                    │  IdentityLine stacked
│      @selam                           │
│ Has anyone renewed a BRP through …    │  postBodyFocus 17/25, full width (no avatar column)
│ [ media, full content width ]         │
│ [Translate]                           │  [Needs backend]
│ 14:32 · 19 Nov 2026 · Ethiopian       │  caption, textSecondary – full timestamp + community
│ community in the UK · Immigration     │
├───────────────────────────────────────┤
│ 25 likes · 3 shares                   │  stats line (only non-zero), tappable later
├───────────────────────────────────────┤
│   ♡        💬        ✈           🔖   │  ActionBar size="detail" (22 pt, no counts)
├───────────────────────────────────────┤
│ (av) Yonas G. @yonas · 1h         ··· │  replies…
│ │    I did it last month…             │
│ (av) Selam Tadesse @selam · 50m       │  child reply (connector)
│      Thank you!                       │
│      View 3 more replies              │
├───────────────────────────────────────┤
│ (av) Reply to Selam…            (↑)   │  sticky reply composer
└───────────────────────────────────────┘
```

### 2.2 Rules
- The focused post uses the **full width** (no avatar column indent) and the larger `postBodyFocus` type. This is what tells the user which post they are on (pattern from X).
- **Full timestamp** in the viewer's locale (`Intl.DateTimeFormat`), plus the community name and category. Remove the relative time here.
- The **stats line** replaces counts in the action bar. Hide it when everything is zero.
- **Overflow menu (···)** in the nav bar is the same ActionSheet as in the feed. This fixes today's gap where the detail screen has no edit, delete or report.
- The **"Replies" section heading** is removed; the divider already separates the post from its replies.
- **Unavailable** (403 or 404): keep today's `StateView` ("This post isn't available").
- **Seeded paint** from the feed: keep it (exists). Comments show a 3-row skeleton below the seeded post.

## 3. Replies and threads

### 3.1 Data reality
| Fact | Consequence |
|---|---|
| `parentCommentId` supports any depth **[Exists]** | The UI may render chains |
| Comments are returned **flat, oldest first, offset-paged (20)**, with no author object **[Exists]** | The client groups by parent and batch-resolves authors (exists) |
| No reply counts, likes or "top" sort **[Needs backend]** | "Relevant" ordering cannot be done properly yet |

### 3.2 Display model: two visual levels
- **Level 1:** top-level replies (`parentCommentId == null`, or a parent not loaded). 40 pt avatar.
- **Level 2:** every descendant of a level-1 reply, **flattened in time order** under it, each with a 32 pt avatar indented to the level-1 content column. Deeper replies do **not** indent further. They show "Replying to @user" when their direct parent is not the row immediately above.
- This keeps long conversations readable on a 360 pt-wide screen, where X-style infinite indentation breaks down, especially with Ethiopic text.

### 3.3 Connectors
- A level-1 avatar has a 2 pt `threadLine` that runs down to the first visible level-2 avatar.
- Each level-2 row connects to the next level-2 row only if it is in the same chain and directly adjacent.
- **No connector** when the children are collapsed. The "View N more replies" row starts at the child column with no line.

### 3.4 Ordering, expand and collapse
| Behaviour | Spec | Status |
|---|---|---|
| Level-1 order | Oldest first (matches the API). **[Decision]** "Top" or "Newest" sort needs the backend. | Exists |
| Author's own replies | The original poster's level-2 replies get "Author" in `caption` `textSecondary` after the time. Do not use a badge. | Client-only |
| Children shown | First **2** children of each level-1 reply. The rest go behind "View N more replies". | Client-only |
| Collapse | Tapping "Hide replies" on an expanded group collapses it back to 2 | Client-only |
| Loading more level-1 | Infinite scroll; the footer spinner; on error "Couldn't load replies · Retry" (exists) | Exists |
| Deep link to a reply **[Client-only]** | `/(app)/posts/[id]?reply={commentId}` scrolls to the reply and highlights it with a `pressed` fill that fades over 1.5 s. This needs paging until the comment is found; cap it at 5 pages. | Client-only |

### 3.5 Reply composer (sticky)
- A 36 pt avatar, a growing input (1–5 lines, then scroll), and a 32 pt round send button (`primary` / `onPrimary`). The send button is disabled until there is text.
- Placeholder: "Reply to {display name}…".
- When replying to a reply, a **reply bar** above the input reads "Replying to @user ×" (exists; restyle as `caption`).
- After sending: the new reply appears in place (exists), the list scrolls to it, and the input clears. If sending fails, the text is restored with "Couldn't send · Retry" under the input.
- If comments are disabled: the composer is replaced by "Replies are turned off for this post" (`caption`, centred).
- Keyboard: `KeyboardAvoidingView` (exists). Respect the bottom inset. Tapping a reply's "Reply" focuses the input.

### 3.6 Reply actions
- **Reply** · **Like [Needs backend]** · **···** (own: Edit **[Exists PATCH]**, Delete **[Exists]**; others: Report **[Needs backend: comment reports]**, Block author **[Exists]**).
- Edit happens inline in the reply composer, prefilled, with the bar "Editing reply ×".
- Delete is confirmed in an ActionSheet. Today it uses `Alert`, which is acceptable but inconsistent.

## 4. Media viewer  [Restyle]
**Today:** `PhotoViewerModal` (paging, swipe-down to dismiss, close button). Good foundation.
- A black background in **both** themes. Chrome (close, counter "2 / 4", ···) fades out on a single tap.
- Video: plays with sound and controls; swipe down to dismiss.
- **Bottom bar** (new): author IdentityLine (compact) and the post's ActionBar (like, reply, share), so people can act without leaving. Tapping reply opens post detail.
- Pinch to zoom and double-tap to zoom (only if the existing viewer supports it; otherwise **[Decision]**, because it may need gesture work with `react-native-gesture-handler`, which is already installed).
- A11y: "Photo 2 of 4, by Selam Tadesse". Close is the first focus target.

## 5. Poll interaction  [Restyle]
- Render as specified in [SOCIAL_COMPONENT_GUIDELINES.md §7](SOCIAL_COMPONENT_GUIDELINES.md#7-pollcard--restyle).
- **Vote:** tap an option for an optimistic selection, then call `vote(optionId)`. Results animate in (bars grow 0 → value over 220 ms) when `resultsVisible` becomes true.
- **Change or withdraw:** if `allowVoteChange` is set, tapping another option moves the vote. If `allowVoteWithdraw` is set, tapping your option again withdraws it, after confirming with a toast that has Undo for 4 s.
- **Multiple choice:** checkboxes plus a "Vote" button (32 pt) that appears after the first selection.
- **Anonymous:** footer "Anonymous poll". Never show voter lists.
- **Closed:** "Final results". Disable the options and keep the bars.
- **Owner or moderator:** "Close poll" in the ActionSheet (exists).

## 6. Shared, reposted and quoted posts

| Pattern | Status | Design |
|---|---|---|
| **Share** to other apps | **Exists** | The system share sheet with a deep link and the first two lines. Tracked with `target=SYSTEM_SHARE`. |
| **Copy link** | **Client-only** | In the ActionSheet; `target=COPY_LINK`; toast "Link copied". Needs a URL scheme decision (README › Decisions). |
| **Send in a message** | **Client-only** (messaging exists) | ActionSheet "Send in message" opens a conversation picker, which sends the link as a text message; `target=IN_APP`. |
| **Repost** | **Needs backend** | Tap ↻ to open a mini sheet: "Repost" / "Quote". Reposts render with the "{name} reposted" context line. Undo by tapping again. |
| **Quote** | **Needs backend** | Composer with a QuotedPost preview. The feed renders the quoter's post with an embedded QuotedPost card. |

When repost and quote ship, the feed must **de-duplicate**: if the original and a repost appear on the same page, show only the newest occurrence, with the repost context.

## 7. Screen states summary

| Screen | Loading | Empty | Error | Success |
|---|---|---|---|---|
| Composer | Categories loading: Topic chip shows "…" | – | Inline banner at the top; content kept | Close + toast "Posted" |
| Post detail | Seeded post + reply skeleton; or a full skeleton when not seeded | "No replies yet" + "Start the conversation" (focuses the composer) | `StateView` with retry; unavailable variant | Reply inserted + scroll |
| Media viewer | Spinner on a black background per item | – | "Couldn't load this photo · Retry" | – |
| Poll | Option rows skeleton | – | Toast "Vote not counted · Retry"; selection rolls back | Bars animate |
