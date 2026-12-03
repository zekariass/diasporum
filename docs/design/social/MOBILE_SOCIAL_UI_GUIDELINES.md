# Mobile Social UI Guidelines

> Status tags: see [README › Status legend](README.md#status-legend-used-in-every-document).
> Platform: Expo SDK 58, React Native 0.88, Expo Router. Check the Expo docs for SDK 58 before using any Expo API (see `diasporum-mobile/AGENTS.md`).

## 1. Platform conventions

| Topic | iOS | Android | Notes |
|---|---|---|---|
| Back | Swipe from the left edge plus `chevron-back` | System back gesture or button plus `arrow-back` | Use `Platform.select` for the icon only. The behaviour is shared through Expo Router. |
| Nav bar title | Centred `headline` | Left-aligned `headline` after the back icon | Social stack screens follow the platform |
| Sheets | Bottom sheet with a drag handle | Same (Material-style bottom sheet) | One `ActionSheet` component for both; do not use `Alert` for menus with more than 2 options |
| Pull-to-refresh | Native `RefreshControl` | Native `RefreshControl` (set `colors`) | Tint `textSecondary` |
| Press feedback | `pressed` fill (rows), opacity 0.6 (icons) | `android_ripple` with `pressed` colour on rows | Never scale rows; scale (0.96) only on the Create button and the like icon |
| Haptics | – | – | Not available without `expo-haptics` **[Decision]** |
| Status bar | `auto`; light content on the media viewer and Clips | same | |

## 2. Touch targets and gestures
- **Minimum hit area 44 × 44 pt** for every interactive element. Small icons reach it with `hitSlop`.
- **Minimum spacing** between adjacent targets: 8 pt of visual space, with no overlapping hitSlop. The action bar's 56 pt slots guarantee this.
- **Gestures always have a visible alternative:**

| Gesture | Visible alternative |
|---|---|
| Double-tap media to like | Like button |
| Long-press a row for its menu | ··· button |
| Swipe down to dismiss the viewer | Close button |
| Swipe between feed tabs (if adopted) | Tabs |
| Swipe back | Back button |

- **Do not hijack horizontal swipes** in the feed except for media carousels.

## 3. Keyboard
- The composer and reply bar use `KeyboardAvoidingView` (iOS `padding`, Android `height`), as the existing screens do. The tray is attached to the keyboard (`InputAccessoryView` on iOS, and a bottom-anchored view that moves with `Keyboard` events on Android).
- `keyboardShouldPersistTaps="handled"` on all lists containing inputs (exists).
- Dismiss on scroll in post detail (`keyboardDismissMode="interactive"` on iOS, `on-drag` on Android).
- Return key: in the composer it inserts a newline; in search it is `search`; in the reply bar it is a newline (sending uses the button only, to prevent accidental sends in multi-line Ethiopic input).

## 4. Safe areas and layout
- Use `SafeAreaView` edges explicitly. Tab screens use the `top` edge only; the tab bar handles the bottom. Pushed screens with a bottom composer use `top` + `bottom`.
- The tab bar height is 49 + `insets.bottom` (today 62 + inset).
- Tablets and web: centre the social column at `contentMaxWidth` 600. Do not stretch rows to 1,000 pt+. `MaxContentWidth` 800 in `constants/theme.ts` is for other modules.
- Landscape is supported on tablets only. Phones stay in portrait (check `app.json` orientation before changing).

## 5. Performance standards
| Area | Standard |
|---|---|
| Lists | `FlatList` (or `Animated.FlatList`) with stable `keyExtractor`, memoised rows and `useCallback` handlers. No anonymous object props inside `renderItem`. |
| Network | **No requests from inside a row component.** Batch per page: authors (`/feed/authors?ids=`), relationships (`/social/relationships?ids=`). Media URL resolution goes through `media-cache.ts` (exists, deduplicates). |
| Images | `expo-image` with `cachePolicy="memory-disk"`, `recyclingKey`, a placeholder colour, and a 120 ms `transition`. Request a size close to the rendered size once the backend offers variants **[Needs backend]**. |
| Video | One active player. Pause when less than 60 % visible, when the app is backgrounded, or when navigating away. Release players for rows that leave the render window. |
| Animation | Reanimated worklets only; never `Animated` with JS-driven `setValue` loops during scroll. The legacy `Animated` cross-fade in `home-feed-screen.tsx` is replaced when FeatureNav is removed. |
| Startup | The Home skeleton must paint within one frame of the tab mount; the feed request starts in parallel with ads. |
| Budgets | 60 fps scrolling (mid-range Android); post detail is interactive in under 300 ms from a seeded tap; first feed page in under 1.5 s on a 4G connection. |

## 6. Optimistic updates
All toggles update immediately and roll back on failure (the existing pattern):

| Action | Optimistic | On failure |
|---|---|---|
| Like / unlike | Icon + count | Revert + toast "Couldn't like this post" |
| Save | Icon | Revert + toast |
| Follow (badge / button) | Button state | Revert + toast with the name |
| Vote | Selection | Revert + toast "Vote not counted · Retry" |
| Reply | Insert row with 60 % opacity until confirmed | Mark the row "Not sent · Retry" (do not remove it) |
| Delete post | Remove row | Restore + toast (exists: "It has been restored") |

Cross-screen consistency goes through `feed-updates.ts` (`publishFeedUpdate` / `subscribeFeedUpdates`). Every new interaction must publish through it.

## 7. Accessibility standards (WCAG 2.2 AA target)

### 7.1 Colour and contrast
- Text ≥ 4.5:1; large text (≥ 18 pt, or ≥ 14 pt bold) and icons ≥ 3:1. The tokens are pre-checked ([SOCIAL_DESIGN_TOKENS.md](SOCIAL_DESIGN_TOKENS.md#12-token-table)).
- **Never rely on colour alone:** a liked heart is filled, not just red; unread has a dot, not just bold; the selected tab has an underline and weight change.

### 7.2 Screen readers (VoiceOver / TalkBack)
- **PostRow is one element** with a composed label and `accessibilityActions` (like, reply, share, save, more, open profile). This prevents 8–10 swipe stops per post.
- Toggles expose `accessibilityState={{ selected }}`. Buttons with counts read "Reply, 12 replies".
- Images: "Photo 1 of 3 by {name}" until alt text exists **[Needs backend]**. Video: "Video, 0:42, muted".
- Live regions: "New posts" pill, toasts and posting progress use `AccessibilityInfo.announceForAccessibility`.
- Headers use `accessibilityRole="header"`; tabs use `tablist`/`tab`.
- **Focus order** on post detail: back → post (focused element) → actions → first reply → reply composer.

### 7.3 Dynamic type
- Every content text scales. Chrome is capped (tab labels at 1.3×, badges at 1.2×).
- At 200 % scale: the IdentityLine wraps the time onto a second line instead of truncating the name; the action bar keeps icons and drops counts into the accessibility label only.
- Test with **Ethiopic at 200 %**: it is the tallest script we ship.

### 7.4 Motion
- Respect Reduce Motion: no scale or translate animations, no autoplaying video (show the poster frame and a play button), and no parallax.
- No flashing content.

### 7.5 Input
- All actions work with switch control and an external keyboard: `Pressable` with `focusable`, and visible focus rings on web (`outline` of 2 pt `primary`).

## 8. Internationalisation and RTL (mobile specifics)
- See [COMMUNITY_SOCIAL_EXPERIENCE.md §7](COMMUNITY_SOCIAL_EXPERIENCE.md#7-language-and-translation) for the content rules.
- Layout uses `start`/`end` logical properties (`marginStart`, `paddingEnd`) in **new** components so a future RTL UI mirrors correctly. Avoid `left`/`right` except for physically anchored overlays (the media counter).
- Keep all new copy in one `strings` module per feature (e.g. `features/feed/strings.ts`) so localisation can be swapped in later.
- Format numbers, dates and relative times with `Intl.*`; Hermes supports `Intl.RelativeTimeFormat`, `Intl.NumberFormat` (compact notation) and `Intl.Segmenter`. Verify each on both platforms' Hermes builds before relying on it.

## 9. Offline and poor connectivity
- The feed keeps rendered items when offline. Its footer says so. Interactions queue for 30 s, then fail with a toast.
- The composer never loses text: autosave a local draft every 5 s while typing **[Client-only]**.
- Media uploads show per-file progress. A failed upload can be retried per file without re-picking it (the composer already keeps uploaded `mediaIds` on ambiguous failures; extend this to per-file state).

## 10. Dark mode
- All colours come from `useTheme()`. There are **no** `BrandColors.primary` literals on social surfaces; use `theme.primary` so dark mode gets `#A78BFA`. (Today `BrandColors.primary` is hard-coded in several social components: `feed-controls.tsx`, `post-item.tsx` tags, `home-feed-screen.tsx` CTA, the drawer and the composer.)
- Media gets a hairline `divider` border in both themes.
- Test every screen in both themes; screenshots in reviews must include dark mode.
