/**
 * Locale-aware formatting and multilingual text helpers for social surfaces.
 * Spec: docs/design/social/SOCIAL_DESIGN_TOKENS.md §2.3 and
 * COMMUNITY_SOCIAL_EXPERIENCE.md §7.2.
 *
 * Every Intl API is feature-detected: Hermes builds differ in which Intl
 * constructors and options they ship, so each helper has a deterministic
 * fallback. `undefined` locale = the device/runtime default locale.
 */

import type { TextStyle } from "react-native";

// ---------------------------------------------------------------------------
// Graphemes
// ---------------------------------------------------------------------------

type SegmenterLike = {
  segment: (input: string) => Iterable<{ segment: string }>;
};

let segmenter: SegmenterLike | null | undefined;
function getSegmenter(): SegmenterLike | null {
  if (segmenter !== undefined) return segmenter;
  try {
    const Ctor = (Intl as unknown as {
      Segmenter?: new (
        locale?: string,
        options?: { granularity: "grapheme" },
      ) => SegmenterLike;
    }).Segmenter;
    segmenter = Ctor ? new Ctor(undefined, { granularity: "grapheme" }) : null;
  } catch {
    segmenter = null;
  }
  return segmenter;
}

/**
 * Fallback grapheme approximation: a base code point plus combining marks,
 * variation selectors and ZWJ-joined sequences; regional-indicator pairs
 * (flags) stay together. Ethiopic syllables are single code points, Arabic
 * harakat are combining marks — both are handled.
 */
const GRAPHEME_FALLBACK =
  /[\u{1F1E6}-\u{1F1FF}]{2}|(?:\P{M}[\p{M}︎️\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]*)(?:‍\P{M}[\p{M}︎️\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]*)*/gu;

/** Splits text into user-perceived characters (grapheme clusters). */
export function graphemes(text: string): string[] {
  if (!text) return [];
  const seg = getSegmenter();
  if (seg) return Array.from(seg.segment(text), (s) => s.segment);
  return text.match(GRAPHEME_FALLBACK) ?? [];
}

/** First grapheme, e.g. for avatar initials — never half an emoji or syllable. */
export function firstGrapheme(text: string | null | undefined): string {
  const trimmed = text?.trim();
  if (!trimmed) return "";
  return graphemes(trimmed)[0] ?? "";
}

/**
 * Cuts text to at most `max` graphemes, at a word boundary when one is close,
 * appending an ellipsis when shortened. Use instead of `String.slice`.
 */
export function graphemeSlice(text: string, max: number): string {
  const parts = graphemes(text);
  if (parts.length <= max) return text;
  let cut = parts.slice(0, max).join("");
  const lastSpace = cut.search(/\s\S*$/u);
  if (lastSpace > cut.length * 0.6) cut = cut.slice(0, lastSpace);
  return `${cut.trimEnd()}…`;
}

// ---------------------------------------------------------------------------
// Scripts and direction
// ---------------------------------------------------------------------------

const TALL_SCRIPT = /[ሀ-᎟ⶀ-⷟꬀-꬯؀-ۿݐ-ݿࢠ-ࣿ]/u;
const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-﻿]/u;
const STRONG_CHAR = /[\p{L}]/u;

/** True when text contains Ethiopic or Arabic, which need extra leading. */
export function hasTallScript(text: string | null | undefined): boolean {
  return !!text && TALL_SCRIPT.test(text);
}

/** Base line height +2 for Ethiopic / Arabic content (tokens §2.3 rule 1). */
export function scriptLineHeight(
  text: string | null | undefined,
  base: number,
): number {
  return hasTallScript(text) ? base + 2 : base;
}

/** Paragraph direction from the first strong (letter) character. */
export function textDirection(text: string | null | undefined): "ltr" | "rtl" {
  if (!text) return "ltr";
  for (const ch of text) {
    if (RTL_CHAR.test(ch)) return "rtl";
    if (STRONG_CHAR.test(ch)) return "ltr";
  }
  return "ltr";
}

/**
 * Style for a block of user-generated text: right-aligned RTL paragraphs
 * inside the LTR app, script-aware line height. Does NOT mirror app layout.
 */
export function userTextStyle(
  text: string | null | undefined,
  baseLineHeight: number,
): TextStyle {
  const rtl = textDirection(text) === "rtl";
  return {
    lineHeight: scriptLineHeight(text, baseLineHeight),
    writingDirection: rtl ? "rtl" : "ltr",
    textAlign: rtl ? "right" : "left",
  };
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

function manualCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

let compactFormatter: Intl.NumberFormat | null | undefined;
function getCompactFormatter(): Intl.NumberFormat | null {
  if (compactFormatter !== undefined) return compactFormatter;
  try {
    const f = new Intl.NumberFormat(undefined, {
      notation: "compact",
      maximumFractionDigits: 1,
    });
    // Engines without compact notation silently ignore it — detect that.
    compactFormatter = f.format(12_345).length < 6 ? f : null;
  } catch {
    compactFormatter = null;
  }
  return compactFormatter;
}

/** "1.2K" style counts. Returns "" for zero or less — counts of 0 are hidden. */
export function compactCount(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return "";
  if (n < 1000) return String(Math.floor(n));
  const f = getCompactFormatter();
  return f ? f.format(n) : manualCompact(n);
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

type Unit = "second" | "minute" | "hour" | "day";
const unitFormatters = new Map<Unit, Intl.NumberFormat | null>();
const SHORT_FALLBACK: Record<Unit, string> = {
  second: "s",
  minute: "m",
  hour: "h",
  day: "d",
};

function narrowUnit(value: number, unit: Unit): string {
  if (!unitFormatters.has(unit)) {
    let f: Intl.NumberFormat | null = null;
    try {
      f = new Intl.NumberFormat(undefined, {
        style: "unit",
        unit,
        unitDisplay: "narrow",
      });
      // Engines without unit support print the bare number, and Hermes on iOS
      // converts to seconds ("7,200secs" for two hours).
      const one = f.format(1);
      if (/^\d+$/.test(one) || one.replace(/\D/g, "") !== "1") f = null;
    } catch {
      f = null;
    }
    unitFormatters.set(unit, f);
  }
  const f = unitFormatters.get(unit);
  return f ? f.format(value).replace(/\s+/g, "") : `${value}${SHORT_FALLBACK[unit]}`;
}

function safeDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Compact relative time for post rows: "now", "5m", "2h", "3d", then a short
 * locale date ("19 Nov" / "Nov 19"; the year is added when it differs).
 */
export function relativeTime(
  iso: string | null | undefined,
  now: number = Date.now(),
): string {
  const date = safeDate(iso);
  if (!date) return "";
  const s = Math.max(0, Math.floor((now - date.getTime()) / 1000));
  if (s < 60) return "now";
  const m = Math.floor(s / 60);
  if (m < 60) return narrowUnit(m, "minute");
  const h = Math.floor(m / 60);
  if (h < 24) return narrowUnit(h, "hour");
  const d = Math.floor(h / 24);
  if (d < 7) return narrowUnit(d, "day");
  const sameYear = new Date(now).getFullYear() === date.getFullYear();
  try {
    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      ...(sameYear ? {} : { year: "numeric" }),
    });
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** Absolute timestamp for post detail: "14:32 · 19 Nov 2026" (locale order). */
export function fullTimestamp(iso: string | null | undefined): string {
  const date = safeDate(iso);
  if (!date) return "";
  try {
    const time = date.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    });
    const day = date.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return `${time} · ${day}`;
  } catch {
    return date.toISOString().replace("T", " ").slice(0, 16);
  }
}
