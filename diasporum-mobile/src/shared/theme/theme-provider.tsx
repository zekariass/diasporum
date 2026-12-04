/**
 * App-wide theme provider: resolves the user's System / Light / Dark
 * preference to an effective scheme and exposes that scheme's tokens.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';

import { Colors, type ColorScheme, type ThemeTokens } from '@/constants/theme';
import {
  loadThemePreference,
  saveThemePreference,
  type ThemePreference,
} from './theme-preference';

export interface ThemeContextValue {
  preference: ThemePreference;
  scheme: ColorScheme;
  tokens: ThemeTokens;
  setPreference: (preference: ThemePreference) => void;
}

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function resolveScheme(preference: ThemePreference, system: string | null | undefined): ColorScheme {
  if (preference === 'system') return system === 'dark' ? 'dark' : 'light';
  return preference;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');

  useEffect(() => {
    let active = true;
    void loadThemePreference().then((stored) => {
      if (active) setPreferenceState(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  // Keep native chrome (status bar, alerts, keyboards) in step with the choice.
  useEffect(() => {
    try {
      Appearance.setColorScheme?.(preference === 'system' ? 'unspecified' : preference);
    } catch {
      // Unsupported platform — tokens still follow the preference.
    }
  }, [preference]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    void saveThemePreference(next);
  }, []);

  const scheme = resolveScheme(preference, system);
  const value = useMemo<ThemeContextValue>(
    () => ({ preference, scheme, tokens: Colors[scheme], setPreference }),
    [preference, scheme, setPreference],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Preference + effective scheme. Works without a provider (follows the system). */
export function useThemePreference(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  const system = useColorScheme();
  if (ctx) return ctx;
  const scheme = resolveScheme('system', system);
  return { preference: 'system', scheme, tokens: Colors[scheme], setPreference: () => {} };
}
