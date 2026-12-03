/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#000000',
    background: '#ffffff',
    surface: '#F5F3FF',
    backgroundElement: '#F0F0F3',
    backgroundSelected: '#E0E1E6',
    textSecondary: '#60646C',
    textMuted: '#9CA3AF',
    border: '#E5E7EB',
    /** Diasporum brand */
    primary: '#7C3AED',
    primaryLight: '#A78BFA',
    primaryDark: '#5B21B6',
    primarySurface: '#EDE9FE',
    error: '#DC2626',
    errorSurface: '#FEE2E2',
    success: '#16A34A',
    successSurface: '#DCFCE7',
    warning: '#D97706',
    warningSurface: '#FEF3C7',
    info: '#2563EB',
    infoSurface: '#DBEAFE',
    /* Social design tokens — docs/design/social/SOCIAL_DESIGN_TOKENS.md §1.2 */
    elevated: '#FFFFFF',
    pressed: 'rgba(0,0,0,0.05)',
    scrim: 'rgba(0,0,0,0.40)',
    /** Placeholders / disabled labels — 4.83:1 on white (textMuted fails). */
    textTertiary: '#6B7280',
    divider: '#E5E7EB',
    threadLine: '#DADCE0',
    primaryPressed: '#6D28D9',
    onPrimary: '#FFFFFF',
    like: '#FF3040',
    likeText: '#E11D48',
    repost: '#15803D',
    mediaPlaceholder: '#F0F0F3',
  },
  dark: {
    text: '#ffffff',
    background: '#101010',
    surface: '#1A1825',
    backgroundElement: '#212225',
    backgroundSelected: '#2E3135',
    textSecondary: '#B0B4BA',
    textMuted: '#6B7280',
    border: '#3A3A3C',
    /** Diasporum brand */
    primary: '#A78BFA',
    primaryLight: '#C4B5FD',
    primaryDark: '#7C3AED',
    primarySurface: '#2E1B6E',
    error: '#F87171',
    errorSurface: '#7F1D1D',
    success: '#4ADE80',
    successSurface: '#14532D',
    warning: '#FCD34D',
    warningSurface: '#78350F',
    info: '#60A5FA',
    infoSurface: '#1E3A8A',
    /* Social design tokens — docs/design/social/SOCIAL_DESIGN_TOKENS.md §1.2 */
    elevated: '#181818',
    pressed: 'rgba(255,255,255,0.08)',
    scrim: 'rgba(0,0,0,0.60)',
    textTertiary: '#7A7D83',
    divider: '#262626',
    threadLine: '#333333',
    primaryPressed: '#8B5CF6',
    /** Dark primary is #A78BFA — text on it must be black (7.72:1). */
    onPrimary: '#000000',
    like: '#FF3040',
    likeText: '#FF3040',
    repost: '#4ADE80',
    mediaPlaceholder: '#1A1A1A',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

/** Inter weight faces loaded via @expo-google-fonts/inter. */
export const Fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semiBold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  mono: Platform.select({ ios: 'ui-monospace', default: 'monospace' }) ?? 'monospace',
} as const;

/**
 * @deprecated Use `Spacing` from `@/shared/theme/spacing` — this copy
 * disagrees on `six` (64 here, 48 there). Kept until callers migrate.
 */
export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
