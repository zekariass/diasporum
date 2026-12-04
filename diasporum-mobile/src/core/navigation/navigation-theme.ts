import { DarkTheme, DefaultTheme, type Theme } from 'expo-router';

import type { ColorScheme, ThemeTokens } from '@/constants/theme';

/** React Navigation theme built from semantic tokens. */
export function buildNavigationTheme(scheme: ColorScheme, tokens: ThemeTokens): Theme {
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return {
    ...base,
    dark: scheme === 'dark',
    colors: {
      primary: tokens.brand,
      background: tokens.canvas,
      card: tokens.surfaceRaised,
      text: tokens.textPrimary,
      border: tokens.borderDefault,
      notification: tokens.danger,
    },
  };
}
