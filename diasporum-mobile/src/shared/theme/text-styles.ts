/**
 * Social type ramp, layout constants and icon sizes.
 * Spec: docs/design/social/SOCIAL_DESIGN_TOKENS.md §2–§6.
 *
 * Only weights 400 / 600 / 700 are used (800 is reserved for the wordmark).
 * Colours are NOT part of these styles — combine with `useTheme()` values.
 */

import { StyleSheet } from "react-native";
import { Fonts } from "@/constants/theme";

export const TextStyles = StyleSheet.create({
  largeTitle: { fontFamily: Fonts.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
  title: { fontFamily: Fonts.bold, fontSize: 22, lineHeight: 28, letterSpacing: -0.4 },
  headline: { fontFamily: Fonts.semiBold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2 },
  postBodyFocus: { fontFamily: Fonts.regular, fontSize: 17, lineHeight: 25, letterSpacing: -0.1 },
  postBody: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 22 },
  name: { fontFamily: Fonts.semiBold, fontSize: 15, lineHeight: 20 },
  meta: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 20 },
  body: { fontFamily: Fonts.regular, fontSize: 15, lineHeight: 22 },
  labelSmall: { fontFamily: Fonts.semiBold, fontSize: 13, lineHeight: 18 },
  overline: { fontFamily: Fonts.semiBold, fontSize: 12, lineHeight: 16, letterSpacing: 0.4 },
  secondary: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20 },
  button: { fontFamily: Fonts.semiBold, fontSize: 15, lineHeight: 20 },
  buttonSmall: { fontFamily: Fonts.semiBold, fontSize: 13, lineHeight: 18 },
  count: {
    fontFamily: Fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ["tabular-nums"],
  },
  caption: { fontFamily: Fonts.regular, fontSize: 13, lineHeight: 18 },
  tabLabel: { fontFamily: Fonts.semiBold, fontSize: 11, lineHeight: 14, letterSpacing: 0.1 },
  badge: { fontFamily: Fonts.bold, fontSize: 11, lineHeight: 14, letterSpacing: 0.2 },
});

export type TextStyleName = keyof typeof TextStyles;

/** Layout constants for social surfaces (tokens §3.2). */
export const SocialLayout = {
  gutter: 16,
  contentMaxWidth: 600,
  avatarFeed: 40,
  avatarReply: 32,
  avatarRow: 44,
  avatarProfile: 80,
  avatarComposer: 36,
  avatarFacepile: 20,
  avatarGap: 12,
  postPaddingTop: 12,
  postPaddingBottom: 4,
  blockGap: 8,
  actionBarHeight: 36,
  actionMinWidth: 42,
  navBarHeight: 44,
  homeHeaderHeight: 48,
  feedTabsHeight: 44,
  chipHeight: 32,
  tabBarHeight: 49,
  mediaRadius: 12,
  carouselHeight: 240,
  /** Single-image ratio clamp: 4:5 portrait … 1.91:1 landscape. */
  mediaMinRatio: 0.8,
  mediaMaxRatio: 1.91,
  mediaMaxHeight: 520,
  /** Feed body clamp before "Show more". */
  feedBodyLines: 8,
} as const;

/** Icon sizes (tokens §6). */
export const IconSize = {
  tab: 24,
  header: 24,
  action: 20,
  actionDetail: 22,
  menu: 20,
  inline: 14,
  emptyHero: 32,
} as const;

/** Motion durations in ms (tokens §7). */
export const Motion = {
  press: 100,
  state: 160,
  reveal: 220,
  sheet: 280,
} as const;
