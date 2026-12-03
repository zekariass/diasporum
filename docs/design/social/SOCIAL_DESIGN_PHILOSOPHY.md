# Social Design Philosophy

> Status tags: see [README › Status legend](README.md#status-legend-used-in-every-document).

## One sentence

**Diasporum's social experience is a calm, fast, text-first conversation space where people always know which community they are speaking to, and where content, not chrome, does the talking.**

## What we take from each benchmark

| From **X** (function) | From **Threads** (form) | Diasporum's own |
|---|---|---|
| Timeline modes (For you / Following) as top tabs | Monochrome UI: black and white with one restrained accent | **Community context** is a first-class header, not a buried setting |
| Dense, scannable post rows with a full action bar | Generous line height, 15 pt body, light dividers, no cards | **Multilingual by default**: Ethiopic, Arabic and Latin scripts all look intentional |
| Rich conversation model (reply chains, quote, repost) | Avatar-column thread connectors that read as a conversation | **Community help** requests and **polls** as native social objects |
| Explore = search + trends + who to follow | Composer that feels like writing, not form-filling | **Cross-community reach** (target modes) shown honestly and quietly |
| Notifications grouped by actor and target | Profile header with name, avatar, bio and simple counts | Social and marketplace kept **side by side, not blended** |

We copy **patterns**, never identity. No X or Threads logos, wordmarks, icon sets, exact layouts, colours (X blue, Threads mark) or copy strings.

## Principles

### 1. Content first, chrome last
The first post should start within the top **~150 pt** of the safe area on the home screen. Every persistent bar needs a reason that holds up on every scroll. Headers collapse on scroll down and return on scroll up.

### 2. One accent, used for meaning
Diasporum violet (`#7C3AED` light / `#A78BFA` dark) marks **links, hashtags, the primary call to action, selection and unread state**. It is not decoration. Surfaces are neutral. There are no gradients, no tinted cards and no violet backgrounds behind content.

### 3. Rows, not cards
Lists of social content are full-bleed rows separated by hairline dividers. Cards (rounded, filled or bordered containers) are allowed **only** for embedded objects inside a post: a quoted post, a link preview, a document chip, a poll's option bars. Never for the post itself.

### 4. Identity is people, context is community
Every post shows **display name** (primary) and **@username** (secondary). The community is shown **only when it adds information**, meaning it differs from what the viewer is already looking at (see [COMMUNITY_SOCIAL_EXPERIENCE.md](COMMUNITY_SOCIAL_EXPERIENCE.md)).

### 5. Every script is a first-class script
Amharic (ፊደል), Tigrinya, Afaan Oromo (Latin Qubee), Somali, Arabic (RTL) and English sit side by side. Typography, truncation, line height and direction must work for all of them, not just Latin. No uppercase transforms, no letter-spacing on body text, and no truncation by character count.

### 6. Interactions are quiet until used
The action bar is visually subordinate to the content: secondary colour, 20 pt icons, compact counts. State changes (liked, saved, reposted) are the moment of colour.

### 7. Honest UI
Never show a control whose backend does not exist (no dead repost button, no fake trending, no "verified" tick for a completed profile). A **[Needs backend]** feature is absent from the UI, not mocked.

### 8. Safety within one tap
Report, block, mute and "not interested" are reachable from every post's ··· menu and every profile. Moderator actions appear only for moderators, and never ahead of the viewer's own options.

### 9. Fast feels better than fancy
Optimistic updates, seeded detail screens, cached media ratios and skeletons that match the real layout. Motion is short (150–250 ms) and only signals a change of state or place.

### 10. Social does not swallow the platform
Marketplace modules (Services, Events, Jobs, Property, Vehicles, Shop, Spare Bag) keep their own layouts. The social system provides **shared foundations** (tokens, avatar, identity line, action affordances, headers) that those modules can adopt. It does not ask them to look like a feed.

## Tone of voice in UI copy

- Short, warm, plain English (for now; see i18n notes in [MOBILE_SOCIAL_UI_GUIDELINES.md](MOBILE_SOCIAL_UI_GUIDELINES.md)).
- Address the community: "Share something with your community…" (with the community name visible on the audience chip), not the generic "What's on your mind?".
- Empty states suggest one next action; they never scold.
- Errors say what happened and what to do: "Couldn't post. Your text is safe — try again."

## Anti-patterns (rejected on review)

| Don't | Why |
|---|---|
| Wrap posts, notifications or people rows in cards | Adds visual noise and reduces density; cards are for embedded objects only |
| Stack two or more pill badges on a post | Badge clutter. Use one quiet context line instead. |
| Purple-tinted surfaces for special content (polls, help) | Reads as an advert; breaks the monochrome rhythm |
| Filled grey circles behind every header icon | Heavy. Use bare 24 pt icons with 44 pt hit areas. |
| Icon-above-label strips as secondary navigation | Duplicates the tab bar visually. Use text tabs or chips. |
| Gradients, glows and large shadows on social screens | Decorative only. Elevation is reserved for menus and sheets. |
| Section headings like "Replies" above an obvious list | Unnecessary label; the structure already explains itself |
| Showing a count of 0 | Show the icon alone until a count exists |
| Engagement colour on resting icons | Colour signals *your* state, not the existence of an action |

## How decisions are made

1. Does a verified capability exist? Check the [capability matrix](README.md#verified-capability-matrix-as-of-19-nov-2026).
2. Is there an existing component or token? Use it ([SOCIAL_COMPONENT_GUIDELINES.md](SOCIAL_COMPONENT_GUIDELINES.md), [SOCIAL_DESIGN_TOKENS.md](SOCIAL_DESIGN_TOKENS.md)).
3. Does it pass the [screen checklist](SOCIAL_SCREEN_DESIGN_STANDARDS.md#review-checklist)?
4. If it is still unclear, add it to the README's **Outstanding decisions** rather than inventing a local style.
