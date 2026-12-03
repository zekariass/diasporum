# Social Design Tokens

> Status tags: see [README › Status legend](README.md#status-legend-used-in-every-document).
> All contrast ratios below were computed with the WCAG 2.x relative-luminance formula.

## 0. Where tokens live today (and the fix)

| File | What it holds | Used? |
|---|---|---|
| `diasporum-mobile/src/constants/theme.ts` | `Colors.light/dark` (returned by `useTheme()`), `Spacing` (six = 64), `Fonts`, `MaxContentWidth` | **Yes.** `useTheme` is used in about 267 files. |
| `diasporum-mobile/src/shared/theme/colors.ts` | `BrandColors` (used), `LightColors` / `DarkColors` | `BrandColors` yes. `LightColors` and `DarkColors` are **dead code**. |
| `diasporum-mobile/src/shared/theme/spacing.ts` | `Spacing` (six = **48**, differs from above), `BorderRadius` | Yes |
| `diasporum-mobile/src/shared/theme/typography.ts` | `FontSize`, `LineHeight` | **Never imported.** Social screens use 18 ad-hoc font sizes. |

**Target state** (implementation phase 1, see [AI_AGENT_SOCIAL_DESIGN_INSTRUCTIONS.md](AI_AGENT_SOCIAL_DESIGN_INSTRUCTIONS.md)):

1. `constants/theme.ts` `Colors` remains **the only colour source** read through `useTheme()`. The new social keys below are **added** to it; existing keys keep their names.
2. `shared/theme/spacing.ts` remains the spacing source. The duplicate `Spacing` in `constants/theme.ts` is marked deprecated (keep the export until callers migrate; the two disagree on `six`).
3. A new `shared/theme/text-styles.ts` exports the **type ramp** below as `TextStyles`. `typography.ts` is folded into it.
4. `LightColors` and `DarkColors` are deleted. `BrandColors` stays for theme-independent values (white, reaction).

None of this needs a new dependency.

---

## 1. Colour

### 1.1 Principles
- **Neutral surfaces, ink text, one violet accent.** Violet appears on links, hashtags, the primary button, selection indicators, unread dots and badges, and nowhere else.
- **Dark mode is true black** (`#000000`), as it is today. It suits OLED screens and matches the Threads benchmark.
- **Engagement colours appear only in the active state**: liked (red), reposted (green), saved (ink, filled).

### 1.2 Token table

Keys marked **new** are additions. **changed** means the value should change.

| Token | Light | Dark | Use | Contrast (on its background) |
|---|---|---|---|---|
| `background` | `#FFFFFF` | `#000000` | Screens, rows | – |
| `elevated` **new** | `#FFFFFF` | `#181818` | Sheets, menus, popovers | – |
| `backgroundElement` | `#F0F0F3` | `#212225` | Inputs, chips, avatar fallback, search field | – |
| `backgroundSelected` | `#E0E1E6` | `#2E3135` | Selected chip, pressed row on fill | – |
| `pressed` **new** | `rgba(0,0,0,0.05)` | `rgba(255,255,255,0.08)` | Row press highlight (replaces `opacity: 0.7` on rows) | – |
| `scrim` **new** | `rgba(0,0,0,0.40)` | `rgba(0,0,0,0.60)` | Behind sheets and modals | – |
| `text` | `#000000` | `#FFFFFF` | Primary text, active icons | 21:1 |
| `textSecondary` | `#60646C` | `#B0B4BA` | Username, timestamps, counts, resting icons | 5.94 / 10.08 |
| `textTertiary` **new** | `#6B7280` | `#7A7D83` | Placeholders, disabled labels, "· edited" | 4.83 / 5.09 |
| `textMuted` **deprecate** | `#9CA3AF` | `#6B7280` | Do **not** use for text. Fails on light (2.54:1). | ✗ |
| `divider` **new** | `#E5E7EB` | `#262626` | Hairline between rows, under headers | decorative |
| `border` **changed (dark)** | `#E5E7EB` | `#3A3A3C` (was `#374151`) | Input outlines, outline buttons, embedded cards | decorative |
| `threadLine` **new** | `#DADCE0` | `#333333` | Reply connectors | decorative |
| `primary` | `#7C3AED` | `#A78BFA` | Links, hashtags, primary button, indicators | 5.70 / 7.72 |
| `primaryPressed` **new** | `#6D28D9` | `#8B5CF6` | Pressed primary button | – |
| `onPrimary` **new** | `#FFFFFF` | `#000000` | Text on a primary fill | 5.70 / 7.72 |
| `primarySurface` | `#EDE9FE` | `#2E1B6E` | **Restricted:** selected chip only (violet text on it = 4.80:1). Never a post background. | – |
| `like` **new** (= `BrandColors.reaction`) | `#FF3040` | `#FF3040` | Filled heart icon | 3.65 (icon OK ≥ 3:1) / 5.75 |
| `likeText` **new** | `#E11D48` | `#FF3040` | Like count when liked | 4.70 / 5.75 |
| `repost` **new** | `#15803D` | `#4ADE80` | Reposted icon and count. **[Needs backend]**: unused until repost ships. | 5.02 / 12.05 |
| `error` | `#DC2626` | `#F87171` | Destructive menu items, failures | – |
| `success` | `#16A34A` | `#4ADE80` | Success toasts (icon only on light: 3.3:1) | – |
| `mediaPlaceholder` **new** | `#F0F0F3` | `#1A1A1A` | Media frame before it loads | – |

**Removed from social use:** `surface` (`#F5F3FF`, a violet tint) must not be used behind social content. It may remain for marketplace modules until they are reviewed.

### 1.3 Colour rules
- **Text on violet** must use `onPrimary`. White on `#7C3AED` passes (5.70:1). In dark mode the button fill is `#A78BFA`, so the text must be **black**.
- **Counts never use the brand colour.**
- A like count uses `likeText` only while the viewer has liked the post; otherwise it uses `textSecondary`.
- **Do not hard-code hex values in components.** The only allowed literals are `transparent` and `#000` for a video letterbox.

---

## 2. Typography

### 2.1 Font family
- **System fonts:** San Francisco on iOS, Roboto on Android. Already configured as `Fonts.sans`. No custom Latin font.
- **Ethiopic script (Amharic, Tigrinya):** the system fallback is *Kefa* / *Abyssinica* on iOS and *Noto Sans Ethiopic* on Android.
- **Arabic:** the system fallback is *SF Arabic* / *Noto Naskh Arabic*.
- **[Decision]** Bundling Noto Sans Ethiopic through the existing `expo-font` package would give the same Ethiopic look on both platforms. It needs no new dependency, but it adds about 400 KB of font assets.

### 2.2 Type ramp (`TextStyles`)

Use only these three weights: 400 (regular), 600 (semibold) and 700 (bold). 800 is reserved for the wordmark.

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `largeTitle` | 28 / 34 | 700 | Top-level tab screen titles when the large-title header is shown (Explore, Inbox) |
| `title` | 22 / 28 | 700 | Profile display name, sheet hero titles |
| `headline` | 17 / 22 | 600 | Navigation bar titles ("Post", "Notifications"), section titles in Explore |
| `postBodyFocus` | 17 / 25 | 400 | Body of the focused post on post detail |
| `postBody` | 15 / 22 | 400 | Post text in the feed, reply text |
| `name` | 15 / 20 | 600 | Display name on posts, rows and notifications |
| `meta` | 15 / 20 | 400 | `@username`, `· 2h` on the post header line, which shares a baseline with `name` |
| `body` | 15 / 21 | 400 | Bios, descriptions, notification text |
| `secondary` | 14 / 20 | 400 | Context lines ("Selam reposted", "In Eritrean community in Germany"), link-preview domain |
| `button` | 15 / 20 | 600 | Primary and secondary buttons |
| `buttonSmall` | 13 / 18 | 600 | Follow pill in rows, chips |
| `count` | 13 / 18 | 400, tabular numerals | Action-bar counts |
| `caption` | 13 / 18 | 400 | Timestamps on detail, helper text, footers ("You're all caught up") |
| `tabLabel` | 11 / 14 | 600 | Bottom tab labels (today 10 pt, which is too small) |
| `badge` | 11 / 14 | 700 | Numeric badges |

**Counts:** set `fontVariant: ['tabular-nums']` so numbers do not jitter as they change.

### 2.3 Multilingual typography rules
1. **Script-aware line height.** When a text node contains Ethiopic (`U+1200–U+139F`, `U+2D80–U+2DDF`) or Arabic (`U+0600–U+06FF`, `U+0750–U+077F`), raise line height by +2 pt (`postBody` 15/24, `postBodyFocus` 17/27). Implement this as a pure helper `scriptLineHeight(text, base)`. **[Client-only]**
2. **Direction.** Never set `textAlign: 'left'` on user-generated text. Use `textAlign: 'auto'`, plus `writingDirection: 'auto'` on iOS, so an Arabic post renders right-to-left inside a left-to-right UI.
3. **No `textTransform: 'uppercase'`** and **no `letterSpacing`** on any text that can contain user or translated content.
4. **Truncation by lines, never characters.** Use `numberOfLines` plus `onTextLayout` (the profile bio already does this correctly). When a string must be cut (share sheet, notifications), cut by grapheme using `Intl.Segmenter`, which Hermes supports, not `String.slice`.
5. **Mixed scripts in one line** (an Amharic name with a Latin `@username`): keep both on one baseline. Do not force a fixed `height` on the header row; use `minHeight`.

### 2.4 Dynamic Type / font scaling
- Allow scaling on all content text.
- Cap chrome at `maxFontSizeMultiplier`: tab labels 1.3, badges 1.2, header titles 1.4.
- Rows must grow vertically. Never clip text in a fixed-height row.

---

## 3. Spacing and layout

### 3.1 Scale
A 4-pt grid using `shared/theme/spacing.ts`: `one 4 · two 8 · three 16 · four 24 · five 32 · six 48 · seven 64`. Use `12` (`Spacing.two + Spacing.one`) where the layout tables below specify it.

### 3.2 Social layout constants (`SocialLayout`, new export)

| Constant | Value | Notes |
|---|---|---|
| `gutter` | 16 | Screen side margin for all social lists |
| `contentMaxWidth` | 600 | Feed column on tablets and web, centred (today `PostItem` uses 720) |
| `avatarFeed` | 40 | Post rows (today 42) |
| `avatarReply` | 32 | Child replies in a thread |
| `avatarRow` | 44 | People rows, notification rows |
| `avatarProfile` | 80 | Profile header |
| `avatarComposer` | 36 | Composer author row and reply bar |
| `avatarFacepile` | 20 | Stacked "replied by" avatars, with a 2 pt ring in `background` |
| `avatarGap` | 12 | Avatar column → content column |
| `postPaddingTop` | 12 | |
| `postPaddingBottom` | 4 | The action bar's own height supplies the rest |
| `headerLineHeight` | 20 | Name, username and time line (`minHeight`) |
| `bodyGapAfterHeader` | 2 | |
| `blockGap` | 8 | Between body, media, poll, link preview |
| `actionBarHeight` | 36 | Hit area per action is 44 × 44 through `hitSlop` |
| `actionMinWidth` | 56 | Icon plus count, so slots don't shift as counts change |
| `navBarHeight` | 44 | Stack screens (iOS standard) |
| `homeHeaderHeight` | 48 | Collapses on scroll |
| `feedTabsHeight` | 44 | For you / Following / Latest |
| `chipHeight` | 32 | Filter chips |
| `tabBarHeight` | 49 + bottom inset | Today 62 + inset |

### 3.3 Media
| Rule | Value |
|---|---|
| Single image ratio clamp | **4:5 (0.8)** portrait to **1.91:1** landscape. Today the portrait limit is 9:16 with a 320 pt cap, which crops landscape photos and squeezes portraits. |
| Single image max height | `min(width × 1.25, 520)` |
| Single video | Same clamp; poster is the `mediaPlaceholder` fill until a poster frame exists **[Needs backend]** |
| Multi-image carousel | Fixed row height **240**. Each tile's width follows its own ratio (clamped 0.8–1.91), with a 4 pt gap. The carousel bleeds to the right screen edge. |
| Corner radius | 12 (unchanged) |
| Border | Hairline `divider` around images on `background`, so white photos do not disappear into a white screen |

---

## 4. Radius

| Token | Value | Use |
|---|---|---|
| `radius.sm` | 6 | Inline code, small tags |
| `radius.md` | 12 | Media, embedded cards (quote, link preview, doc chip), menus |
| `radius.lg` | 16 | Bottom-sheet top corners, composer attachment tiles |
| `radius.full` | 9999 | Avatars, buttons, chips, badges |

## 5. Elevation

| Level | Light | Dark | Use |
|---|---|---|---|
| 0 | none | none | Everything in a list |
| 1 | `shadowOpacity 0.10, radius 12, y 4` | no shadow; `elevated` fill + hairline `border` | Popover menus, toasts |
| 2 | `shadowOpacity 0.16, radius 24, y 8` | `elevated` + `scrim` behind | Bottom sheets, media viewer chrome |

No shadow is ever applied to a row, post, avatar, tab bar or header.

## 6. Iconography
- **Set:** Ionicons through `@expo/vector-icons` (already used). Do not mix in other icon sets on social screens.
- **Style:** outline at rest, filled when active or selected.
- **Sizes:** tab bar 24 · header 24 · action bar 20 · menu rows 20 · inline metadata 14 · empty-state hero 32 (not 48).
- **Canonical glyphs**

| Meaning | Rest | Active |
|---|---|---|
| Like | `heart-outline` | `heart` (`like`) |
| Reply | `chatbubble-outline` | – |
| Repost **[Needs backend]** | `repeat-outline` | `repeat` (`repost`) |
| Share | `paper-plane-outline` | – |
| Save | `bookmark-outline` | `bookmark` (`text`) |
| More | `ellipsis-horizontal` | – |
| Community context | `people-outline` (14) | – |
| Cross-community reach | `globe-outline` (14) | – |
| Help request | `hand-left-outline` (14) | – |
| Announcement | `megaphone-outline` (14) | – |
| Translate **[Needs backend]** | `language-outline` (14) | – |

## 7. Motion

| Token | Duration | Easing | Use |
|---|---|---|---|
| `motion.press` | 100 ms | linear | Press highlight in and out |
| `motion.state` | 160 ms | ease-out | Like pop (scale 1 → 1.18 → 1), count roll, save fill |
| `motion.reveal` | 220 ms | ease-out | Header hide and show, chip-row collapse, toasts |
| `motion.sheet` | 280 ms | spring (damping 22) | Bottom sheets, community switcher |

- Use `react-native-reanimated` (already installed) and run animations on the UI thread.
- Respect Reduce Motion with `useReducedMotion()`: replace scale and translate with a 0-duration opacity change.
- **[Decision]** Haptics on like and pull-to-refresh would need `expo-haptics`, which is not installed. Leave them out unless the dependency is approved.

## 8. Proposed `constants/theme.ts` diff (reference only; do not apply during the docs phase)

```ts
// Additions to Colors.light
elevated: '#FFFFFF', pressed: 'rgba(0,0,0,0.05)', scrim: 'rgba(0,0,0,0.40)',
textTertiary: '#6B7280', divider: '#E5E7EB', threadLine: '#DADCE0',
primaryPressed: '#6D28D9', onPrimary: '#FFFFFF',
like: '#FF3040', likeText: '#E11D48', repost: '#15803D', mediaPlaceholder: '#F0F0F3',

// Additions to Colors.dark (+ border: '#3A3A3C')
elevated: '#181818', pressed: 'rgba(255,255,255,0.08)', scrim: 'rgba(0,0,0,0.60)',
textTertiary: '#7A7D83', divider: '#262626', threadLine: '#333333',
primaryPressed: '#8B5CF6', onPrimary: '#000000',
like: '#FF3040', likeText: '#FF3040', repost: '#4ADE80', mediaPlaceholder: '#1A1A1A',
```
