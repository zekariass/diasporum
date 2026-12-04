/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

/**
 * Semantic colour tokens. Values mirror the Figma "Color — Light" / "Color — Dark"
 * variable collections (identical token names in both). Always read them through
 * `useTheme()`; never hard-code colour literals outside this file.
 */
export const Colors = {
  light: {
    /* Semantic tokens — Figma "Color — Light" collection */
    canvas: '#FFFFFF',
    surface: '#F6F5F2',
    surfaceRaised: '#FFFFFF',
    selected: '#EEECE8',
    pressed: 'rgba(21,20,26,0.06)',
    scrim: 'rgba(21,20,26,0.45)',
    textPrimary: '#15141A',
    textSecondary: '#57545E',
    textMuted: '#6B6873',
    textBrand: '#7C3AED',
    textOnBrand: '#FFFFFF',
    textOnBrandSubtle: '#5B21B6',
    borderDefault: '#E3E0DB',
    borderSubtle: '#EEECE8',
    borderStrong: '#CFCBC4',
    brand: '#7C3AED',
    brandPressed: '#6D28D9',
    brandSubtle: '#EFE8FE',
    success: '#15803D',
    successSubtle: '#E6F4EA',
    warning: '#B45309',
    warningSubtle: '#FDF1DC',
    danger: '#DC2626',
    dangerSubtle: '#FDECEC',
    info: '#2563EB',
    infoSubtle: '#E7EEFE',
    premium: '#8A5300',
    premiumSubtle: '#FDF1DC',
    like: '#E11D48',
    inverseText: '#FFFFFF',
    inverseBackground: '#15141A',
    categoryGeneral: '#55606E',
    categoryGeneralSubtle: '#EBECEE',
    categoryQuestions: '#1D5BD8',
    categoryQuestionsSubtle: '#E4EBFA',
    categoryHelp: '#C0263F',
    categoryHelpSubtle: '#F7E5E8',
    categoryJobs: '#0F766E',
    categoryJobsSubtle: '#E2EFEE',
    categoryProperty: '#9A5B12',
    categoryPropertySubtle: '#F3EBE3',
    categoryVehicles: '#4F46E5',
    categoryVehiclesSubtle: '#EAE9FC',
    categoryServices: '#0E7490',
    categoryServicesSubtle: '#E2EEF2',
    categorySpareBag: '#B93D0B',
    categorySpareBagSubtle: '#F7E8E2',
    categoryPolls: '#7C3AED',
    categoryPollsSubtle: '#EFE7FD',
    categoryEvents: '#BE185D',
    categoryEventsSubtle: '#F7E3EC',
    categoryShop: '#047857',
    categoryShopSubtle: '#E1EFEB',
    /** Fixed colours that never change with the theme (over photos / video). */
    staticWhite: '#FFFFFF',
    staticBlack: '#000000',
    /** Dark translucent chrome drawn over media. */
    mediaScrim: 'rgba(0,0,0,0.45)',
    mediaScrimStrong: 'rgba(0,0,0,0.65)',
    mediaHairline: 'rgba(255,255,255,0.25)',
    /* Legacy names — aliases of the semantic tokens above (kept so existing code works). */
    text: '#15141A',
    background: '#FFFFFF',
    backgroundElement: '#F6F5F2',
    backgroundSelected: '#EEECE8',
    border: '#E3E0DB',
    primary: '#7C3AED',
    primaryLight: '#A78BFA',
    primaryDark: '#5B21B6',
    primarySurface: '#EFE8FE',
    error: '#DC2626',
    errorSurface: '#FDECEC',
    successSurface: '#E6F4EA',
    warningSurface: '#FDF1DC',
    infoSurface: '#E7EEFE',
    elevated: '#FFFFFF',
    textTertiary: '#6B6873',
    divider: '#EEECE8',
    threadLine: '#E3E0DB',
    primaryPressed: '#6D28D9',
    onPrimary: '#FFFFFF',
    likeText: '#E11D48',
    repost: '#15803D',
    mediaPlaceholder: '#EEECE8',
  },
  dark: {
    /* Semantic tokens — Figma "Color — Dark" collection */
    canvas: '#0D0C11',
    surface: '#17161C',
    surfaceRaised: '#1F1E25',
    selected: '#29272F',
    pressed: 'rgba(255,255,255,0.08)',
    scrim: 'rgba(0,0,0,0.66)',
    textPrimary: '#F4F3F6',
    textSecondary: '#B7B4BF',
    textMuted: '#8E8B97',
    textBrand: '#A78BFA',
    textOnBrand: '#160B33',
    textOnBrandSubtle: '#C4B5FD',
    borderDefault: '#36343D',
    borderSubtle: '#24222A',
    borderStrong: '#4A4852',
    brand: '#A78BFA',
    brandPressed: '#8B5CF6',
    brandSubtle: '#2A1A52',
    success: '#4ADE80',
    successSubtle: '#10291A',
    warning: '#FBBF24',
    warningSubtle: '#3A2A0E',
    danger: '#F87171',
    dangerSubtle: '#3A1517',
    info: '#60A5FA',
    infoSubtle: '#13213F',
    premium: '#F8C76B',
    premiumSubtle: '#3A2A0E',
    like: '#FF4D5E',
    inverseText: '#0D0C11',
    inverseBackground: '#F4F3F6',
    categoryGeneral: '#A3AEBD',
    categoryGeneralSubtle: '#25262D',
    categoryQuestions: '#7EA8FF',
    categoryQuestionsSubtle: '#1F2537',
    categoryHelp: '#FF8597',
    categoryHelpSubtle: '#341F26',
    categoryJobs: '#3DD6C4',
    categoryJobsSubtle: '#152C2E',
    categoryProperty: '#F2B661',
    categoryPropertySubtle: '#32271E',
    categoryVehicles: '#A5B0FF',
    categoryVehiclesSubtle: '#252637',
    categoryServices: '#4FD1EA',
    categoryServicesSubtle: '#182C34',
    categorySpareBag: '#FF9A5C',
    categorySpareBagSubtle: '#34231D',
    categoryPolls: '#C4B5FD',
    categoryPollsSubtle: '#2A2737',
    categoryEvents: '#F77DB5',
    categoryEventsSubtle: '#321E2B',
    categoryShop: '#4ADE9B',
    categoryShopSubtle: '#172E27',
    /** Fixed colours that never change with the theme (over photos / video). */
    staticWhite: '#FFFFFF',
    staticBlack: '#000000',
    /** Dark translucent chrome drawn over media. */
    mediaScrim: 'rgba(0,0,0,0.45)',
    mediaScrimStrong: 'rgba(0,0,0,0.65)',
    mediaHairline: 'rgba(255,255,255,0.25)',
    /* Legacy names — aliases of the semantic tokens above (kept so existing code works). */
    text: '#F4F3F6',
    background: '#0D0C11',
    backgroundElement: '#17161C',
    backgroundSelected: '#29272F',
    border: '#36343D',
    primary: '#A78BFA',
    primaryLight: '#C4B5FD',
    primaryDark: '#7C3AED',
    primarySurface: '#2A1A52',
    error: '#F87171',
    errorSurface: '#3A1517',
    successSurface: '#10291A',
    warningSurface: '#3A2A0E',
    infoSurface: '#13213F',
    elevated: '#1F1E25',
    textTertiary: '#8E8B97',
    divider: '#24222A',
    threadLine: '#36343D',
    primaryPressed: '#8B5CF6',
    onPrimary: '#160B33',
    likeText: '#FF4D5E',
    repost: '#4ADE80',
    mediaPlaceholder: '#29272F',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;
export type ThemeTokens = { [K in ThemeColor]: string };
export type ColorScheme = 'light' | 'dark';

/** Inter weight faces loaded via @expo-google-fonts/inter. */
export const Fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semiBold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  mono: Platform.select({ ios: 'ui-monospace', default: 'monospace' }) ?? 'monospace',
} as const;

/**
 * @deprecated Use `Spacing` from `@/shared/theme/spacing` â€” this copy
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
