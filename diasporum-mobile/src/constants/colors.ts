/** Colour tokens and fixed palettes. React Native-free so it can be imported anywhere. */
/**
 * Semantic colour tokens. Values mirror the Figma "Color - Light" / "Color - Dark"
 * variable collections (identical token names in both). Always read them through
 * `useTheme()`; never hard-code colour literals outside this file.
 */
export const Colors = {
  light: {
    /* Semantic tokens - Figma "Color - Light" collection */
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
    /* Legacy names - aliases of the semantic tokens above (kept so existing code works). */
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
    /* Semantic tokens - Figma "Color - Dark" collection */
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
    /* Legacy names - aliases of the semantic tokens above (kept so existing code works). */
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



/**
 * Theme-independent colours for content drawn over photos / video / brand art.
 * These are the only sanctioned way to use a fixed white or black.
 */
export const StaticColors = {
  white: '#FFFFFF',
  black: '#000000',
  transparent: 'transparent',
} as const;

/** White at the given opacity (0-1) - glass chrome over media. */
export const whiteAlpha = (alpha: number) => `rgba(255,255,255,${alpha})`;
/** Black at the given opacity (0-1) - scrims and shadows over media. */
export const blackAlpha = (alpha: number) => `rgba(0,0,0,${alpha})`;

/** Fixed identity accents for matchmaking sections and provider marks. */
export const AccentColors = {
  pink: '#FF4FA3',
  blue: '#2F80ED',
  green: '#16A34A',
  violet: '#A020F0',
  /** Dark editor / camera backdrops. */
  mediaBlack: '#0E0D12',
  mediaBlackWarm: '#17131F',
  google: { red: '#EA4335', blue: '#4285F4', yellow: '#FBBC05', green: '#34A853' },
} as const;

/**
 * Home "Happening now" card gradients (same in both themes — white text sits
 * on them, so every stop keeps at least 4.5:1 contrast with white).
 */
export const HighlightGradients = [
  ['#BE185D', '#7C3AED'],
  ['#0F766E', '#047857'],
  ['#1D5BD8', '#5B21B6'],
] as const;

/** Brand identity violets for the splash, logo and illustrations (not theme-dependent). */
export const BrandPalette = {
  violet25: '#FAF8FF',
  violet50: '#F3E8FF',
  violet100: '#EDE9FE',
  violet200: '#DDD6FE',
  violet300: '#C4B5FD',
  violet400: '#A78BFA',
  violet500: '#8B5CF6',
  violet600: '#7C3AED',
  violet800: '#5B21B6',
  violet900: '#4C1D95',
  violet950: '#2E1065',
  violetDeep: '#2D0B57',
} as const;

/**
 * The splash, welcome and onboarding world: a dotted globe on a deep violet
 * night, the same in light and dark mode.
 */
export const GlobePalette = {
  ground: '#1A0B38',
  body: '#26124F',
  rim: '#5A3FA0',
  land: '#B79CFF',
  orbit: '#8F78CF',
  /** Country lights, routes and progress. */
  light: '#FFD08A',
  lightClear: 'rgba(255,208,138,0)',
  white: '#FFFFFF',
  softText: '#E4DCF7',
  mutedText: '#C9BFE6',
  border: '#7F68BF',
  activeRow: '#3B2270',
  idle: '#4A3579',
  idleText: '#D9D0F0',
  buttonText: '#2E1065',
  success: '#7EE2A8',
  danger: '#FF9AA2',
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;
export type ThemeTokens = { [K in ThemeColor]: string };
export type ColorScheme = 'light' | 'dark';

/** Theme tokens for everything shown over the globe, so shared components fit in. */
export const GlobeTokens: ThemeTokens = {
  ...Colors.dark,
  canvas: GlobePalette.ground,
  background: GlobePalette.ground,
  surface: GlobePalette.body,
  surfaceRaised: GlobePalette.body,
  backgroundElement: GlobePalette.body,
  elevated: GlobePalette.body,
  selected: GlobePalette.activeRow,
  backgroundSelected: GlobePalette.activeRow,
  textPrimary: GlobePalette.white,
  text: GlobePalette.white,
  textSecondary: GlobePalette.mutedText,
  textTertiary: GlobePalette.mutedText,
  textMuted: GlobePalette.mutedText,
  textBrand: GlobePalette.white,
  brand: GlobePalette.white,
  primary: GlobePalette.white,
  brandPressed: GlobePalette.softText,
  primaryPressed: GlobePalette.softText,
  brandSubtle: GlobePalette.activeRow,
  primarySurface: GlobePalette.activeRow,
  textOnBrand: GlobePalette.buttonText,
  onPrimary: GlobePalette.buttonText,
  textOnBrandSubtle: GlobePalette.white,
  borderDefault: GlobePalette.border,
  border: GlobePalette.border,
  borderStrong: GlobePalette.border,
  borderSubtle: GlobePalette.idle,
  divider: GlobePalette.idle,
  success: GlobePalette.success,
  danger: GlobePalette.danger,
  error: GlobePalette.danger,
};

/** Shadow ink for Figma elevation tokens (same in both themes). */
export const ShadowColor = '#14121A';
