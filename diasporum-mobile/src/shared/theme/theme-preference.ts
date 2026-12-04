/**
 * Persisted appearance preference (System / Light / Dark).
 * Native: expo-secure-store. Web: tab-scoped sessionStorage (same policy as
 * auth-storage — SecureStore has no web implementation).
 */

import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type ThemePreference = 'system' | 'light' | 'dark';

export const THEME_PREFERENCE_OPTIONS: readonly ThemePreference[] = ['system', 'light', 'dark'];

const KEY = 'dsp_theme_pref';

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

export async function loadThemePreference(): Promise<ThemePreference> {
  try {
    const raw =
      Platform.OS === 'web'
        ? globalThis.sessionStorage?.getItem(KEY) ?? null
        : await SecureStore.getItemAsync(KEY);
    return isThemePreference(raw) ? raw : 'system';
  } catch {
    return 'system';
  }
}

export async function saveThemePreference(value: ThemePreference): Promise<void> {
  try {
    if (Platform.OS === 'web') globalThis.sessionStorage?.setItem(KEY, value);
    else await SecureStore.setItemAsync(KEY, value);
  } catch {
    // Preference is a convenience; failing to persist must never break the UI.
  }
}
