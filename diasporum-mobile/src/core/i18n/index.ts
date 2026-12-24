/**
 * i18n — app strings by key, in the device's language when we have it.
 *
 *   t("tabs.home")                         → "Home"
 *   t("feed.from", { name: "Habesha UK" }) → "From Habesha UK"
 *
 * Adding a language: create `<code>.ts` exporting a `PartialCatalogue`
 * (missing keys fall back to English) and register it in CATALOGUES.
 * Right-to-left: list the language in RTL_LANGUAGES. Layout only flips for
 * a language we actually translate, so an Arabic-language phone never gets
 * an English UI mirrored. Before shipping the first RTL catalogue, set
 * `["expo-localization", { "supportsRTL": true }]` in app.json and check
 * screens for `left`/`right` styles that should be `start`/`end`.
 *
 * Strings move here feature by feature; until a screen moves, its copy stays
 * inline (and is English everywhere).
 */
import { I18nManager } from "react-native";
import { getLocales } from "expo-localization";

import { en, type PartialCatalogue } from "./en";

export type { Catalogue, PartialCatalogue } from "./en";

const CATALOGUES: Record<string, PartialCatalogue> = { en };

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

function deviceLanguages(): string[] {
  try {
    return getLocales().map((l) => l.languageCode ?? l.languageTag);
  } catch {
    return [];
  }
}

let language = resolveLanguage(deviceLanguages());

export function currentLanguage(): string {
  return language;
}

/** Overrides the device language (tests, a future in-app language setting). */
export function setLanguage(code: string): void {
  language = resolveLanguage([code]);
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
 * Lines native layout direction up with the resolved language. Called once
 * at startup; RN applies a direction change on the next launch.
 */
export function applyLayoutDirection(): void {
  const rtl = isRTLLanguage();
  if (I18nManager.isRTL === rtl) return;
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
}
