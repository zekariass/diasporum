# AI Agent Instructions: Implementing the Social Design System

You are an AI coding agent working on the Diasporum mobile app (`diasporum-mobile/`). This file tells you **what to read, what you may change, how to build it and how to verify it.** Follow it together with the repository rules in `AGENTS.md` and `diasporum-mobile/AGENTS.md`. Where they conflict, the repository rules win.

---

## 1. Before you write any code

1. Read [README.md](README.md), especially the **status legend** and the **verified capability matrix**.
2. Read the document for the surface you are touching (feed, post and conversation, profile and notifications, community, navigation).
3. Read [SOCIAL_DESIGN_TOKENS.md](SOCIAL_DESIGN_TOKENS.md) and [SOCIAL_COMPONENT_GUIDELINES.md](SOCIAL_COMPONENT_GUIDELINES.md).
4. Open the current implementation files named in those documents. **The documents describe intent. The code is the truth about what exists today.** If they disagree about what exists, trust the code, and update the README matrix in the same PR.
5. For any Expo or React Native API, check the SDK 58 docs (`https://docs.expo.dev/versions/v58.0.0/`). Do not rely on memory.

## 2. Hard rules

| # | Rule |
|---|---|
| R1 | **Do not change the backend** as part of a social UI task. Items marked **[Needs backend]** are out of scope. Leave them out of the UI; do not mock them. |
| R2 | **Do not add dependencies** without explicit approval. Everything in these docs is achievable with installed packages: `expo-image`, `expo-video`, `expo-file-system`, `expo-font`, `react-native-reanimated`, `react-native-gesture-handler`, `@expo/vector-icons`, `react-native-safe-area-context`. |
| R3 | **Preserve API contracts.** Use the existing `createFeedApi`, `createSocialApi`, `createPeopleApi`, `createExploreApi` and notifications services. Do not change request or response shapes. |
| R4 | **Colours come from `useTheme()`.** Do not use `BrandColors.primary` on social surfaces (it breaks dark mode). No hex literals in components. |
| R5 | **Type comes from `TextStyles`** (create it in phase 0). No inline `fontSize` or `fontWeight` in new social code. |
| R6 | **No per-row network requests.** Batch per page (`/feed/authors?ids=`, `/social/relationships?ids=`). |
| R7 | **Never render a control for a missing capability.** No disabled repost button, no fake trending, no "verified" tick from `profileCompleted`. |
| R8 | **Do not redesign marketplace modules** (Services, Events, Jobs, Property, Vehicles, Shop, Spare Bag, Business). They may consume shared primitives later, in their own tasks. |
| R9 | **Keep `testID`s and accessibility labels that tests depend on**, or update the tests in the same PR. Labels currently asserted include: "Post options", "Like", "Unlike", "Unsave", "Comment", "Send comment", "Delete post", "Confirm delete", "Follow", "Unfollow", "Follow back {name}", "Submit vote", "Update vote", "Save changes", and the `testID`s `post-card`, `poll-post-card`, `reels-list`, `notifications-badge`, `unread-dot`. |
| R10 | **One component per concept.** Before writing a new avatar, follow button, sheet or state view, search `src/shared/components` and `src/features/*/components`. Extend instead of duplicating. |
| R11 | Run `npx expo lint`, `npx tsc --noEmit` and `npm test` (in `diasporum-mobile/`) before declaring done. Report failures honestly. |
| R12 | Do not commit unless the user asks. Work on a feature branch. |

## 3. Implementation order

Each phase is independently shippable. Do not start a phase before the previous one's foundations exist. Inside a phase, keep PRs small (one component or screen).

### Phase 0: Foundations (no visual change yet)
1. Add the new colour keys to `constants/theme.ts` (tokens §8). Change dark `border` to `#3A3A3C`.
2. Create `shared/theme/text-styles.ts` (`TextStyles`) and a `SocialLayout` export (tokens §3.2).
3. Delete the unused `LightColors` and `DarkColors` from `shared/theme/colors.ts`. Mark `constants/theme.ts` `Spacing` deprecated in a comment.
4. Add `shared/utils/intl.ts`: `relativeTime(iso)`, `compactCount(n)`, `graphemeSlice(text, n)`, `firstGrapheme(text)`, `scriptLineHeight(text, base)`. Replace `timeAgo` and `compact` usages in social files.
5. Fix the `ReactionKey` type mismatch (`INSIGHTFUL` → `SUPPORT`) in `features/feed/types/feed-types.ts`. This aligns the type with the existing backend contract; it is not an API change.
6. Create a `strings.ts` per social feature for new copy.

### Phase 1: Shared primitives
`Avatar` (with `badge` and `ring`), `IdentityLine`, `ActionSheet` (built from `shared/components/sheet.tsx`), `Toast` and its provider, `FollowButton` variants, `SearchField`, the `StateView` restyle and skeleton geometry.

### Phase 2: PostRow
Refactor `post-item.tsx` into `PostRow` with: `PostContextLine`, `PostBody` (8-line collapse), PostMedia ratio rules, the PollCard restyle (remove the violet surface), the `ActionBar` (shared with detail), the overflow → `ActionSheet` with the report flow, the avatar follow badge using **batched** relationships, and removal of the stray thread line, the stacked pills and the inline Follow pill.

### Phase 3: Home
Header with CommunityIndicator and bell (remove the wordmark, ⇄ and the grey circles). Remove `FeatureNav` and move Help and Polls into FilterChips. Collapse the header on scroll (Reanimated). New-posts pill. Inline composer prompt. **[Decision #3]** Inline clips.

### Phase 4: Navigation
Make Explore a visible tab. Remove Rooms from the tab bar. Rename Messages to Inbox. Use the avatar as the Profile tab icon. Reorganise the drawer (remove "Posts" and "Community Chat"; make section titles sentence case). Build the community switcher **sheet** and retire the right drawer as the switching path. **[Decision #1]**

### Phase 5: Post detail and conversation
Add the nav overflow menu. Focused-post layout and full timestamp. Stats line. Two-level threading with connectors and collapse. Reply composer restyle. `?reply=` params.

### Phase 6: Composer
AudienceChip and audience sheet; type switch via the tray; inline hashtags with the suggest strip; topic chip; CTA sheet; voice sheet; close-on-post with the pending row; local drafts.

### Phase 7: Profile
The unified ProfileScreen layout for self and others; remove the cover, the tick and the promo cards; tabs Posts · Media · Listings (Replies and Saved only when the backend exists); connections route (self); Edit profile restyle.

### Phase 8: Activity
FilterChips; NotificationRow restyle; FOLLOW rows with a FollowButton; extra routes for service, marketplace and spare-bag targets.

### Phase 9: Explore and communities
Explore sections; search with real data sources only; Community details screen.

### Backend backlog (hand this to backend tasks; do not implement it in social UI PRs)
Notification `actor` in `NotificationView` · saved-posts list · `editedAt` on posts · media width/height + video poster · trending tags · server search (people, posts) · others' followers/following · comment likes and reply counts · repost and quote · mentions · translation endpoint + post language · link previews · user mute / not interested · comment and user reports · pinned announcements · push delivery + device tokens · community image / ISO codes.

## 4. Coding patterns to follow

```tsx
// ✅ Colours and type from tokens
const theme = useTheme();
<Text style={[TextStyles.postBody, { color: theme.text }]}>{body}</Text>

// ❌ Hard-coded brand colour and ad-hoc type
<Text style={{ fontSize: 15, fontWeight: '700', color: BrandColors.primary }}>…</Text>
```

```tsx
// ✅ Relationship flags batched per page (in the screen/hook)
const rels = useRelationships();               // features/people/hooks/use-relationships.ts
useEffect(() => { void rels.load(pageAuthorIds, true); }, [pageAuthorIds]);
<PostRow item={item} relationship={rels.rels.get(item.author?.id ?? '')} />

// ❌ Inside the row
useEffect(() => { socialApi.relationship(authorId).then(...) }, []);
```

```tsx
// ✅ User text: direction-aware, script-aware, line-clamped
<Text
  style={[TextStyles.postBody, { lineHeight: scriptLineHeight(body, 22), textAlign: 'auto', writingDirection: 'auto' }]}
  numberOfLines={expanded ? undefined : 8}
  onTextLayout={onLayout}
>
```

- Interactions publish through `feed-updates.ts` so other screens stay in sync.
- Animations use Reanimated worklets and check `useReducedMotion()`.
- Accessibility: PostRow is one accessible element with `accessibilityActions`. Update the tests that query inner buttons to use `fireEvent(row, 'accessibilityAction', …)` **or** keep the inner buttons accessible on web and tests behind a prop. Discuss this before changing it broadly, because many tests use `getByLabelText("Like")`.

## 5. Definition of done (per PR)
- [ ] It matches the relevant spec; deviations are documented in the PR with a reason.
- [ ] It passes the [review checklist](SOCIAL_SCREEN_DESIGN_STANDARDS.md#review-checklist).
- [ ] Light and dark screenshots, and one at 200 % font scale with Amharic content.
- [ ] Lint, typecheck and tests pass; new behaviour has tests in `src/__tests__/features/...`.
- [ ] The README capability matrix is updated if anything moved between statuses.
- [ ] No backend, dependency or marketplace-module changes.

## 6. When you are unsure
- If the spec is silent, choose the option that **adds less chrome** and **reuses an existing component**.
- If a product decision is needed, add it to the README's **Outstanding decisions** list and implement the documented recommendation behind a single constant, so it is easy to flip.
- Never invent a new colour, size, radius, icon set or motion curve.
