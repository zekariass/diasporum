import { ShadowColor } from '@/constants/colors';

/** Spacing scale (multiples of 4px). */
export const Spacing = {
  px: 1,
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 48,
  seven: 64,
} as const;

/** Figma radius tokens: none/xs/sm/md/lg/xl/full. */
/** Figma space tokens (space-0 ... space-3xl). */
export const Space = { none: 0, xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

export const BorderRadius = {
  none: 0,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  full: 999,
} as const;

/** Figma elevation tokens 1-3 (RN shadow props). */
export const Elevation = {
  1: { shadowColor: ShadowColor, shadowOpacity: 0.06, shadowOffset: { width: 0, height: 1 }, shadowRadius: 3, elevation: 1 },
  2: { shadowColor: ShadowColor, shadowOpacity: 0.1, shadowOffset: { width: 0, height: 4 }, shadowRadius: 16, elevation: 4 },
  3: { shadowColor: ShadowColor, shadowOpacity: 0.18, shadowOffset: { width: 0, height: 12 }, shadowRadius: 32, elevation: 8 },
} as const;
