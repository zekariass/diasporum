/**
 * Design tokens entry point. Colour tokens live in `./colors` (re-exported here).
 */

import '@/global.css';

import { Platform } from 'react-native';

export * from './colors';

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
