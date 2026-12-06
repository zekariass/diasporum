/**
 * usePostTranslation — per-post translation state for feed rows, post detail
 * and sponsored posts.
 *
 * - One tap translates straight into the member's language (their last pick
 *   this session, else the preferred language from Settings); with neither,
 *   or when a translation is already showing, the tap opens the language
 *   sheet instead. Long-press always opens the sheet.
 * - Each language is requested and cached separately. The loading / failed
 *   state belongs to the *latest* request only, so picking A then B quickly
 *   never shows A's text or clears B's spinner (out-of-order safe).
 * - A cached result is only used while the post text it was produced from
 *   still matches (edit-safe).
 * - Session-scoped preferences (last pick, preferred language) are dropped
 *   when another account signs in; the language catalogue is shared by every
 *   row and fetched once.
 * - The backend returns the original text with source === target when the
 *   post is already in the requested language; that is surfaced as its own
 *   "already in this language" state, not as a translation.
 */

import { useCallback, useMemo, useRef, useState } from "react";

import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { createProfileApi } from "@/features/profile/services/profile-api";
import type { LanguageView } from "@/features/communities/types/community-types";
import { createTranslationApi } from "../services/translation-api";
import type { TranslationResult } from "../types/feed-types";

interface PrefsStore {
  /** User the preferences below belong to. */
  owner: string | null;
  /** Last picked target language. */
  lastTarget: string | null;
  /** One settings fetch per signed-in user — the preferred language. */
  preferred: Promise<string | null> | null;
  /** Language catalogue — same for everyone, fetched once per app run. */
  languages: LanguageView[] | null;
  languagesRequest: Promise<LanguageView[]> | null;
}

const store: PrefsStore = {
  owner: null,
  lastTarget: null,
  preferred: null,
  languages: null,
  languagesRequest: null,
};

/** Drop the previous account's preferences when someone else signs in. */
function scopeToUser(userId: string | null) {
  if (store.owner !== null && store.owner !== userId) {
    store.lastTarget = null;
    store.preferred = null;
  }
  store.owner = userId;
}

/** Settings changed the preferred language: use it from now on. */
export function setPreferredTranslationLanguage(
  code: string,
  userId: string | null = null,
) {
  scopeToUser(userId ?? store.owner);
  store.preferred = Promise.resolve(code);
  store.lastTarget = code;
}

/** Forget everything (tests, or an explicit full reset). */
export function resetPostTranslationState() {
  store.owner = null;
  store.lastTarget = null;
  store.preferred = null;
  store.languages = null;
  store.languagesRequest = null;
}

export type TranslationFailure =
  | "unavailable"
  | "tooLong"
  | "rateLimited"
  | "busy"
  | "timeout"
  | "failed";

/** Failures a retry cannot fix (the post is too long / hourly limit hit). */
export const NON_RETRYABLE_FAILURES: readonly TranslationFailure[] = [
  "tooLong",
  "rateLimited",
];

const FAILURE_BY_BACKEND_CODE: Record<string, TranslationFailure> = {
  TRANSLATION_UNAVAILABLE: "unavailable",
  TEXT_TOO_LONG: "tooLong",
  RATE_LIMITED: "rateLimited",
  TRANSLATION_BUSY: "busy",
  TRANSLATION_TIMEOUT: "timeout",
};

export type TranslationPhase =
  | "idle"
  | "loading"
  | "failed"
  | "same"
  | "translated"
  | "original";

interface CachedResult {
  body: TranslationResult;
  title: TranslationResult | null;
  /** Texts the translation was produced from — invalidates on post edit. */
  sourceBody: string;
  sourceTitle: string;
}

/** Marks "working out which language to use" before a code is known. */
const RESOLVING = "";

export function usePostTranslation(
  postId: string,
  body: string | null,
  title: string | null = null,
) {
  const { apiClient, session } = useSession();
  const userId = session?.me?.id ?? null;
  const api = useMemo(() => createTranslationApi(apiClient), [apiClient]);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetUsed, setSheetUsed] = useState(false);
  const [languages, setLanguages] = useState<LanguageView[] | null>(
    () => store.languages,
  );
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [preferredCode, setPreferredCode] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, CachedResult>>({});
  const [selected, setSelected] = useState<string | null>(() =>
    store.owner === userId ? store.lastTarget : null,
  );
  /** Code being requested, RESOLVING while the language is being worked out. */
  const [loadingCode, setLoadingCode] = useState<string | null>(null);
  const [failure, setFailure] = useState<TranslationFailure | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);

  /** The most recent request — older responses never touch the UI state. */
  const latest = useRef<string | null>(null);
  const inFlight = useRef(new Set<string>());

  const sourceBody = body ?? "";
  const sourceTitle = title ?? "";

  const loadLanguages = useCallback(() => {
    if (languages != null || listLoading) return;
    if (store.languages) {
      setLanguages(store.languages);
      return;
    }
    setListLoading(true);
    setListError(null);
    store.languagesRequest ??= api
      .languages()
      .then((r) => {
        store.languages = r.items;
        return r.items;
      })
      .finally(() => {
        store.languagesRequest = null;
      });
    store.languagesRequest
      .then((items) => setLanguages(items))
      .catch((cause) =>
        setListError(
          ApiError.isApiError(cause) ? cause.userMessage : "Please try again.",
        ),
      )
      .finally(() => setListLoading(false));
  }, [api, languages, listLoading]);

  /** The member's preferred language — fetched once per signed-in user. */
  const resolvePreferred = useCallback(() => {
    scopeToUser(userId);
    store.preferred ??= createProfileApi(apiClient)
      .settings()
      .then((s) => s.preferredLanguageCode)
      .catch(() => null);
    return store.preferred.then((code) => {
      setPreferredCode(code);
      return code;
    });
  }, [apiClient, userId]);

  const openSheet = useCallback(() => {
    setSheetUsed(true);
    setSheetOpen(true);
    loadLanguages();
    void resolvePreferred();
  }, [loadLanguages, resolvePreferred]);

  const closeSheet = useCallback(() => setSheetOpen(false), []);

  const fits = useCallback(
    (hit: CachedResult | undefined) =>
      !!hit && hit.sourceBody === sourceBody && hit.sourceTitle === sourceTitle,
    [sourceBody, sourceTitle],
  );

  const run = useCallback(
    (code: string) => {
      scopeToUser(userId);
      store.lastTarget = code;
      latest.current = code;
      setSelected(code);
      setShowOriginal(false);
      setFailure(null);
      if (fits(results[code]) || !postId) {
        setLoadingCode(null);
        return;
      }
      setLoadingCode(code);
      // Language names for the status line — one shared fetch.
      loadLanguages();
      if (inFlight.current.has(code)) return; // its handler checks `latest`
      inFlight.current.add(code);
      const bodyRequest = api.translate(postId, code, "body");
      // A title failure must not fail the post — it just stays untranslated.
      const titleRequest = sourceTitle.trim()
        ? api.translate(postId, code, "title").catch(() => null)
        : Promise.resolve(null);
      Promise.all([bodyRequest, titleRequest])
        .then(([bodyResult, titleResult]) => {
          setResults((prev) => ({
            ...prev,
            [code]: {
              body: bodyResult,
              title: titleResult,
              sourceBody,
              sourceTitle,
            },
          }));
          setLoadingCode((cur) => (cur === code ? null : cur));
        })
        .catch((cause) => {
          if (latest.current !== code) return;
          setLoadingCode(null);
          setFailure(
            (ApiError.isApiError(cause) && cause.backendCode
              ? FAILURE_BY_BACKEND_CODE[cause.backendCode]
              : undefined) ?? "failed",
          );
        })
        .finally(() => inFlight.current.delete(code));
    },
    [
      api,
      postId,
      userId,
      results,
      fits,
      loadLanguages,
      sourceBody,
      sourceTitle,
    ],
  );

  /** Language sheet pick. */
  const select = useCallback(
    (language: LanguageView) => run(language.languageCode),
    [run],
  );

  const result = selected && fits(results[selected]) ? results[selected] : null;
  const sameLanguage =
    !!result &&
    result.body.sourceLanguageCode != null &&
    result.body.sourceLanguageCode === result.body.targetLanguageCode;
  const translation = result && !sameLanguage ? result.body : null;

  let phase: TranslationPhase = "idle";
  if (loadingCode !== null) phase = "loading";
  else if (failure) phase = "failed";
  else if (sameLanguage) phase = "same";
  else if (translation) phase = showOriginal ? "original" : "translated";

  /** Retry the last failed language (or choose one if none is known). */
  const retry = useCallback(() => {
    if (selected) run(selected);
    else openSheet();
  }, [selected, run, openSheet]);

  /** The translate action: translate now, retry, or choose a language. */
  const press = useCallback(() => {
    if (loadingCode !== null) return;
    if (phase === "failed") {
      if (failure && !NON_RETRYABLE_FAILURES.includes(failure)) retry();
      return;
    }
    // Already translated (or already in that language): pick another one.
    if (phase !== "idle") {
      openSheet();
      return;
    }
    latest.current = RESOLVING;
    setLoadingCode(RESOLVING);
    setFailure(null);
    void resolvePreferred().then((preferred) => {
      if (latest.current !== RESOLVING) return; // the member picked meanwhile
      scopeToUser(userId);
      const code = store.lastTarget ?? preferred;
      if (!code) {
        setLoadingCode(null);
        openSheet();
        return;
      }
      run(code);
    });
  }, [loadingCode, phase, failure, retry, openSheet, resolvePreferred, userId, run]);

  const toggleOriginal = useCallback(() => setShowOriginal((v) => !v), []);

  const nameOf = (code: string | null | undefined) =>
    code
      ? (languages?.find((l) => l.languageCode === code)?.displayName ??
        code.toUpperCase())
      : null;

  const translatedTitle =
    translation && !showOriginal
      ? (result?.title?.translatedText ?? null)
      : null;

  return {
    phase,
    /** Run the translate action (one-tap, retry, or open the sheet). */
    press,
    retry,
    sheetOpen,
    /** True once the sheet has been opened — lets rows skip mounting it. */
    sheetUsed,
    openSheet,
    closeSheet,
    languages,
    listLoading,
    listError,
    loadLanguages,
    selected,
    preferredCode,
    select,
    failure,
    /** False for failures a retry can't fix (too long, hourly limit). */
    canRetry: !!failure && !NON_RETRYABLE_FAILURES.includes(failure),
    /** True while a request is running — the action shows a spinner. */
    busy: phase === "loading",
    /** The shown translation; null for the original text or same-language. */
    translation,
    showOriginal,
    toggleOriginal,
    languageName: nameOf(loadingCode || selected) ?? "",
    sourceLanguageName: nameOf(translation?.sourceLanguageCode),
    /** Body text to render — translated when a valid result is shown. */
    shownBody: translation && !showOriginal ? translation.translatedText : body,
    /** Title to render — translated when one was produced, else as posted. */
    shownTitle: translatedTitle ?? title,
  };
}

export type PostTranslation = ReturnType<typeof usePostTranslation>;
