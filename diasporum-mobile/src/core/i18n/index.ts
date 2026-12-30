/**
 * i18n — app strings by key, in the member's interface language.
 *
 *   t("tabs.home")                         → "Home"
 *   t("feed.from", { name: "Habesha UK" }) → "From Habesha UK"
 *
 * The interface language is the "App language" setting (Settings), or the
 * first device language we have a catalogue for, else English. It is a
 * different thing from the language posts are translated into (the
 * server-side "Translate posts into" setting).
 *
 * Adding a language: create `<code>.ts` exporting a `PartialCatalogue`
 * (missing keys fall back to English), register it in CATALOGUES and list it
 * in APP_LANGUAGES. Right-to-left: list the language in RTL_LANGUAGES. Layout
 * only flips for a language we actually translate, so an Arabic-language
 * phone never gets an English UI mirrored. Before shipping the first RTL
 * catalogue, set `["expo-localization", { "supportsRTL": true }]` in app.json
 * and check screens for `left`/`right` styles that should be `start`/`end`.
 *
 * Strings move here feature by feature; until a screen moves, its copy stays
 * inline (and is English everywhere).
 */
import { useSyncExternalStore } from "react";
import { I18nManager } from "react-native";
import { getLocales } from "expo-localization";

import { am } from "./am";
import { en, type PartialCatalogue } from "./en";
import { so } from "./so";
import { ti } from "./ti";

export type { Catalogue, PartialCatalogue } from "./en";

const CATALOGUES: Record<string, PartialCatalogue> = { en, am, ti, so };

export interface AppLanguage {
  /** ISO 639-1 code. */
  readonly code: string;
  /** The language's name in itself, so a member can find it whatever is shown. */
  readonly nativeName: string;
}

/** Interface languages offered in Settings → App language, in this order. */
export const APP_LANGUAGES: readonly AppLanguage[] = [
  { code: "en", nativeName: "English" },
  { code: "am", nativeName: "አማርኛ" },
  { code: "ti", nativeName: "ትግርኛ" },
  { code: "so", nativeName: "Soomaali" },
];

/** "system" follows the device; otherwise one of APP_LANGUAGES' codes. */
export type LanguagePreference = "system" | (string & {});

export function nativeLanguageName(code: string): string {
  return APP_LANGUAGES.find((l) => l.code === code)?.nativeName ?? code;
}

/** Languages written right to left (ISO 639-1). */
const RTL_LANGUAGES = new Set(["ar", "fa", "he", "ur", "ps", "ku", "dv", "yi"]);

/** Dotted paths to every string in the English catalogue. */
type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${P}${K}`
    : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type TranslationKey = Leaves<typeof en>;

/** First device language we have a catalogue for, else English. */
export function resolveLanguage(
  preferred: readonly (string | null | undefined)[],
  available: readonly string[] = Object.keys(CATALOGUES),
): string {
  for (const code of preferred) {
    const base = code?.toLowerCase().split(/[-_]/)[0];
    if (base && available.includes(base)) return base;
  }
  return "en";
}

export function deviceLanguages(): string[] {
  try {
    return getLocales().map((l) => l.languageCode ?? l.languageTag);
  } catch {
    return [];
  }
}

/**
 * The interface language for a stored preference: the chosen language when we
 * have it, otherwise (System default, or a language since withdrawn) the
 * device's languages in order, then English.
 */
export function resolveAppLanguage(
  preference: LanguagePreference | null | undefined,
  device: readonly (string | null | undefined)[] = deviceLanguages(),
  available: readonly string[] = Object.keys(CATALOGUES),
): string {
  const chosen = preference === "system" ? undefined : preference;
  return resolveLanguage([chosen, ...device], available);
}

let language = resolveLanguage(deviceLanguages());
const listeners = new Set<() => void>();

export function currentLanguage(): string {
  return language;
}

/** Switches the interface language (Settings → App language, tests). */
export function setLanguage(code: string): void {
  const next = resolveLanguage([code]);
  if (next === language) return;
  language = next;
  listeners.forEach((listener) => listener());
}

/** Calls `listener` whenever the interface language changes. */
export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The current interface language; re-renders the caller when it changes. */
export function useLanguage(): string {
  return useSyncExternalStore(subscribeLanguage, currentLanguage, currentLanguage);
}

export function isRTLLanguage(code: string = language): boolean {
  return RTL_LANGUAGES.has(code);
}

function lookup(catalogue: PartialCatalogue | undefined, key: string): string | undefined {
  let node: unknown = catalogue;
  for (const part of key.split(".")) {
    if (node == null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

export function t(
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const text = lookup(CATALOGUES[language], key) ?? lookup(en, key) ?? key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/**
 * A string split around placeholders filled by non-string values (such as
 * styled text), so each language can put them where its grammar needs:
 *
 *   tParts("auth.legal", { terms: <Bold>…</Bold>, privacy: <Bold>…</Bold> })
 *   → ["By continuing you agree to our ", <Bold/>, " and ", <Bold/>, "."]
 */
export function tParts<T>(key: TranslationKey, parts: Record<string, T>): (string | T)[] {
  const text = t(key);
  const out: (string | T)[] = [];
  let last = 0;
  for (const match of text.matchAll(/\{(\w+)\}/g)) {
    if (!(match[1] in parts)) continue;
    if (match.index > last) out.push(text.slice(last, match.index));
    out.push(parts[match[1]]);
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * Lines native layout direction up with the resolved language. Called once
 * at startup; RN applies a direction change on the next launch.
 */
export function applyLayoutDirection(): void {
  const rtl = isRTLLanguage();
  if (I18nManager.isRTL === rtl) return;
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
}
