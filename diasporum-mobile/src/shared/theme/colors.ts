/**
 * Diasporum design-system colour tokens.
 * Primary brand colour: purple (#7C3AED / Violet 600).
 */

export const BrandColors = {
  /** Primary brand purple */
  primary: '#7C3AED',
  primaryLight: '#A78BFA',
  primaryDark: '#5B21B6',
  primarySurface: '#EDE9FE',

  /** Neutrals */
  white: '#FFFFFF',
  black: '#000000',

  /** Like / heart reaction (posts, comments, reels) */
  reaction: '#FF3040',

  /** Semantic */
  success: '#16A34A',
  successSurface: '#DCFCE7',
  warning: '#D97706',
  warningSurface: '#FEF3C7',
  error: '#DC2626',
  errorSurface: '#FEE2E2',
  info: '#2563EB',
  infoSurface: '#DBEAFE',
} as const;

// LightColors / DarkColors were removed (never imported). Theme colours live in
// `@/constants/theme` (Colors.light / Colors.dark) and are read via useTheme().
