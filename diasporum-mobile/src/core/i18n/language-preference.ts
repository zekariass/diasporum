/**
 * Persisted "App language" choice (System default or an interface language).
 * Stored on this device only, like the appearance preference: native in
 * expo-secure-store, web in tab-scoped sessionStorage.
 *
 * This is not the server-side "Translate posts into" language.
 */

import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { APP_LANGUAGES, type LanguagePreference } from "./index";

const KEY = "dsp_app_language";

/** A storage read that never answers must not keep the app on its splash. */
const LOAD_TIMEOUT_MS = 1500;

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return value === "system" || APP_LANGUAGES.some((l) => l.code === value);
}

async function read(): Promise<string | null> {
  if (Platform.OS === "web") return globalThis.sessionStorage?.getItem(KEY) ?? null;
  return SecureStore.getItemAsync(KEY);
}

export async function loadLanguagePreference(): Promise<LanguagePreference> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const raw = await Promise.race([
      read(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), LOAD_TIMEOUT_MS);
      }),
    ]);
    return isLanguagePreference(raw) ? raw : "system";
  } catch {
    return "system";
  } finally {
    clearTimeout(timer);
  }
}

export async function saveLanguagePreference(value: LanguagePreference): Promise<void> {
  try {
    if (Platform.OS === "web") globalThis.sessionStorage?.setItem(KEY, value);
    else await SecureStore.setItemAsync(KEY, value);
  } catch {
    // A convenience: failing to persist must never break the UI.
  }
}
