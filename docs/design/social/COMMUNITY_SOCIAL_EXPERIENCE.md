# Community Social Experience

> Status tags: see [README › Status legend](README.md#status-legend-used-in-every-document).

Diasporum differs from X and Threads in one structural way: **every user lives in a community defined by where they are from and where they live now.** Content is community-scoped by default and can reach further on purpose. The UI must make that context obvious without turning every post into a label.

---

## 1. The community model (verified)

| Concept | Backend reality |
|---|---|
| Community | `communities`: name, slug, origin country, destination country, description, active, settings JSON. **No image.** |
| Naming | Seeds use the pattern **"{Demonym} community in {the Country}"**, e.g. "Ethiopian community in the UK", "Eritrean community in Germany". The slug encodes ISO codes: `et-diaspora-in-gb`. |
| Default community | Auto-assigned from origin + current country. Free features. (`DEFAULT` access) |
| Extended communities | Joined voluntarily. Premium features are billed through `BillingApi`. (`EXTENDED`; membership type PRIMARY / SECONDARY) |
| Active community | One at a time: `GET/PUT /me/active-community`. It drives the community feed, Explore and People. |
| Cross-community reach | `targetMode` on posts (single, selected, all same origin, all same current country). Billed beyond home. |
| Module availability | Per-community capability flags (`session.access`, `isCommunityModuleEnabled`) hide features such as Voice Rooms or Clips. |

## 2. Naming and display rules

| Context | Rule | Example |
|---|---|---|
| Full name | `community.name` exactly as stored. Never re-compose it on the client. | "Ethiopian community in the UK" |
| Header (tight) | Full name, one line, truncated at the tail | "Ethiopian community in t…" |
| Context line on posts | "In {name}" | "In Eritrean community in Germany" |
| Composer placeholder | "Share something with your community…" (the name is already on the AudienceChip) | – |
| **Community mark** (replaces a missing image) | Two ISO codes on `backgroundElement`, 40 pt circle, `caption` bold: "ET·GB". Derived from the slug pattern `{o}-diaspora-in-{d}` **[Client-only]**; fall back to the first letter of the name. **[Needs backend]** for a proper `originIso2`/`destinationIso2` or image field. | (ET·GB) |
| Member count | "3.8K members" (`caption`), from the members listing `total`. **One request per community, cached for the session.** | – |

### Flags  [Decision]
Country flag emoji are tempting ("🇪🇹 → 🇬🇧"), but:
- Flags are politically charged for some diaspora groups (contested national flags, regional or ethnic flags preferred by members).
- Flag emoji do not render on some Android OEM builds or on Windows web.

**Recommendation:** text and the ISO mark by default. Allow a per-community opt-in flag pair via `communities.settings` once the community team approves it. Never show flags on individual user profiles automatically.

## 3. Where community context appears

The rule is the same everywhere: **show the community only when it is not already implied.**

| Surface | Show community? | How |
|---|---|---|
| Home header | Always | CommunityIndicator `header` (tap to switch) |
| For you / Latest feed rows | **No** (implied by the header) | – |
| Following feed rows | **Yes**, when ≠ active community | Context line "In {name}" |
| Post detail | Always | In the timestamp footer: "14:32 · 19 Nov 2026 · {name}" |
| Profile | Always | CommunityIndicator `profile` under the bio (the user's DEFAULT community) |
| Explore results, hashtag feed, Saved | Yes, when ≠ active | Context line |
| Composer | Always | AudienceChip |
| Notifications | Only when a post is in another community | Appended to the excerpt: "· in {name}" |
| Multi-community posts | Author and moderators see the reach; other viewers do **not** | Context line "Shared to 3 communities" |

> Why hide reach from ordinary viewers? Seeing "Posted to all origin communities" on someone else's post adds no actionable information and reads as a promotional badge. Authors need it to understand billing and reach.

## 4. Community switching

### 4.1 Today
- A **right-side drawer** (`community-drawer.tsx`, 320 pt panel) opened from the header's swap icon or from the feature drawer's footer: current community, communities to join, and a manage footer.
- A separate, hidden **Communities tab screen** (`(tabs)/communities.tsx`), reached only from the drawer's "manage" link.
- `CommunitySelector` (a name + member count line) exists but is **unused**.

### 4.2 Target: Community switcher sheet  [Restyle]
Opened by tapping the Home header's community name. Bottom sheet, level-2 elevation, with a drag handle.

```
──────────── ▬ ────────────
Your communities
 (ET·GB) Ethiopian community in the UK      ✓   Home · 3.8K members
 (ET·DE) Ethiopian community in Germany          Joined · 1.1K members
──────────────────────────
Discover
 (ER·GB) Eritrean community in the UK    [Join]
 (ET·US) Ethiopian community in the US   [Join]   Premium
──────────────────────────
 Manage communities ›
```

- **Your communities:** the DEFAULT community first, labelled "Home"; then EXTENDED communities by recent use. The active one has a ✓ (`primary`). Tapping switches immediately (`setActiveCommunity`, exists), closes the sheet and shows the toast "Now viewing {name}".
- **Discover:** up to 3 from `/me/communities/available`. "Join" runs the existing `joinCommunity`. If the community is billed, show "Premium" (`caption`) and route through the existing entitlement confirmation (`confirmCommunityAction`) **before** joining.
- **Manage communities** opens the full Communities screen (leave, view details).
- The right drawer is retired as the switching mechanism. Keep its component until the sheet ships, then remove it.

### 4.3 Switching states
| State | UI |
|---|---|
| Switching | The row shows an inline spinner in place of ✓; other rows are disabled |
| Success | Sheet closes; the feed reloads with a skeleton (no stale posts) |
| Failure | Inline row error "Couldn't switch · Retry"; the sheet stays open |
| Join requires payment | The entitlement sheet (existing billing flow); on success, join and then offer "Switch now" |

## 5. Community details screen  [Client-only]
Route: `/(app)/communities/[id]` (new). Today there is no details screen.

- Header: 64 pt community mark · name (`title`) · description (`body`, 3 lines + more) · "3.8K members · Home community" (`caption`).
- Primary action: **Switch to this community** (if a member and not active) / **Join** (if not a member) / **Leave** (in ···, EXTENDED only; the DEFAULT community cannot be left).
- Tabs: **Posts** (`/feed/community`, LATEST) · **Members** (`/communities/{id}/members`) · **About** (enabled modules from `enabledModuleSummary`, which exists, plus the community rules once they exist **[Needs backend]**).
- Reached from the CommunityIndicator on profiles, context lines, Explore, and the switcher's "Manage".

## 6. Community content discovery

| Discovery need | Design | Status |
|---|---|---|
| Popular conversations | Explore › "Popular in {community}": top 5 posts from the last 72 h by `reactionCount + commentCount`, computed from a LATEST page on the client as a stop-gap | Client-only (approximate); **Needs backend** for real popularity |
| Trending topics | Explore › "Trending in {community}": hashtags with counts | **Needs backend** (trending endpoint). Until then, show the section **only** if a tag-suggest call with an empty prefix returns ranked tags. Otherwise hide it. |
| Community help | Feed › Help chip; Explore › "Open help requests" (3 newest OPEN help posts) | Exists (data) |
| Important announcements | ANNOUNCEMENT posts with the context line; Explore › "From your moderators" (latest 2) | Exists (data); pinning **Needs backend** |
| Local updates | Category chips (Immigration, NHS, Housing…) are the local-updates mechanism; they are country-specific taxonomy | Exists |
| Relevant people | Explore › "People to follow" (`/social/suggestions`) | Exists |
| Other communities | Explore › "Communities for you" (`/me/communities/available`) | Exists |
| Clips | Explore › "Clips" row of 9:16 tiles (`/feed/reels/community`) | Exists |

**No promotional modules inside the feed** other than ads served through `AdsApi` (which already respect community targeting) and the occasional "People to follow" carousel (at most one per 30 posts, For you only). **[Decision]**

## 7. Language and translation

### 7.1 Languages to design for
Amharic (Ge'ez/Ethiopic script), Tigrinya (Ethiopic), Afaan Oromo (Latin, Qubee), Somali (Latin), Arabic (RTL), English, plus the languages of the other seeded communities (Nigerian, Indian and others).

### 7.2 Presentation rules (apply now, no backend needed)  [Client-only]
1. **Script-aware line height** (tokens §2.3).
2. **Paragraph direction per text block:** `textAlign: 'auto'` and `writingDirection: 'auto'`. An Arabic post right-aligns inside the LTR app; mixed English/Arabic follows the first strong character.
3. **Truncation** by lines (`numberOfLines`) with "Show more"; never by character count.
4. **Graphemes:** avatar initials, share excerpts and notification excerpts use `Intl.Segmenter`.
5. **Hashtags in any script:** the parser already uses `\p{L}\p{N}`, which is correct; keep it.
6. **Numbers and dates** use `Intl.NumberFormat` and `Intl.DateTimeFormat` with the device locale. Replace the hand-rolled `compact()` and `timeAgo()` (English-only: "2h", "Jan 5") with `Intl.RelativeTimeFormat` in narrow style.
7. **UI strings** are hard-coded English today, and there is no i18n framework. **[Decision]** Introducing one (e.g. `expo-localization` + a message catalogue) is a new dependency and needs approval. The design must not depend on it, but **all new components must take their copy from a single strings module** so that localisation is a later swap, not a rewrite.
8. **App RTL mirroring** (full Arabic UI) is out of scope until UI localisation exists. Icons that imply direction (chevrons, reply arrow) must use `I18nManager.isRTL`-aware variants when it lands.

### 7.3 Translation UX  [Needs backend]
Specified in [SOCIAL_COMPONENT_GUIDELINES.md §5](SOCIAL_COMPONENT_GUIDELINES.md#5-translationcontrol--needs-backend). Additional rules:
- The language label uses the language's **own name** after "Translated from": "Translated from አማርኛ (Amharic)".
- Translations are cached per post and per viewer language (the `content_translations` table already models this).
- Never translate hashtags, mentions or URLs.
- Settings: "Translate posts automatically" (off by default) **[Decision]**.

### 7.4 Sample strings for design QA
Use these in mocks, Storybook-style fixtures and tests:
- Amharic: "እንኳን ደህና መጣችሁ! በሊድስ የሚገኙ ኢትዮጵያውያን ለመገናኘት ቅዳሜ ይሰባሰባሉ።"
- Tigrinya: "ሰላም ኩሉኹም! ኣብ ሎንዶን ዝርከቡ ኤርትራውያን ንሰንበት ተራኺብና።"
- Afaan Oromo: "Akkam jirtu! Ji'a dhufu walgahii hawaasaa Landan keessatti qabna."
- Somali: "Soo dhawaada! Kulanka bulshada ayaa dhici doona Sabtida."
- Arabic: "مرحباً بالجميع! سنلتقي يوم السبت في ليدز."
- Long display name: "ወ/ሮ ብርቱካን ገብረመድህን ኃይለማርያም"
