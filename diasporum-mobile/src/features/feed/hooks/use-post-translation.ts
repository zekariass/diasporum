/**
 * usePostTranslation — per-post translation state for feed rows.
 *
 * - Lazy-loads the active language catalogue and the viewer's preferred
 *   language once (module-level), preselecting the sheet on first open.
 * - Caches results per language for the mounted row; a result is only shown
 *   while the post body it was produced from still matches (edit-safe).
 * - The backend endpoint is idempotent — re-picking a language is a cheap
 *   cache hit server-side.
 */

import { useCallback, useMemo, useState } from "react";

import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { useAppAlert } from "@/shared/components/app-alert";
import { createProfileApi } from "@/features/profile/services/profile-api";
import type { LanguageView } from "@/features/communities/types/community-types";
import { createTranslationApi } from "../services/translation-api";
import type { TranslationResult } from "../types/feed-types";

/** Last picked target language — persists across posts for the app session. */
let lastTargetCode: string | null = null;
/** One settings fetch per app run — seeds the default picker selection. */
let preferredCodePromise: Promise<string | null> | null = null;

/** Settings changed the preferred language: preselect it from now on. */
export function setPreferredTranslationLanguage(code: string) {
  preferredCodePromise = Promise.resolve(code);
  lastTargetCode = code;
}

interface CachedResult extends TranslationResult {
  /** Body text the translation was produced from — invalidates on post edit. */
  sourceBody: string;
}

export function usePostTranslation(postId: string, body: string | null) {
  const { apiClient } = useSession();
  const api = useMemo(() => createTranslationApi(apiClient), [apiClient]);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [languages, setLanguages] = useState<LanguageView[] | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, CachedResult>>({});
  const [selected, setSelected] = useState<string | null>(lastTargetCode);
  const [busy, setBusy] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const { show: showAlert, alertProps } = useAppAlert();

  const loadLanguages = useCallback(() => {
    if (languages != null || listLoading) return;
    setListLoading(true);
    setListError(null);
    api
      .languages()
      .then((r) => setLanguages(r.items))
      .catch((cause) =>
        setListError(
          ApiError.isApiError(cause) ? cause.userMessage : "Please try again.",
        ),
      )
      .finally(() => setListLoading(false));
  }, [api, languages, listLoading]);

  const openSheet = useCallback(() => {
    setSheetOpen(true);
    loadLanguages();
    // Seed the default selection once: last pick, else the settings'
    // preferredLanguageCode — never overrides an explicit user choice.
    preferredCodePromise ??= createProfileApi(apiClient)
      .settings()
      .then((s) => s.preferredLanguageCode)
      .catch(() => null);
    void preferredCodePromise.then((code) => {
      if (code) setSelected((prev) => prev ?? code);
    });
  }, [apiClient, loadLanguages]);

  const closeSheet = useCallback(() => setSheetOpen(false), []);

  const select = useCallback(
    (language: LanguageView) => {
      const code = language.languageCode;
      lastTargetCode = code;
      setSelected(code);
      setShowOriginal(false);
      setSheetOpen(false);
      const hit = results[code];
      if (hit && hit.sourceBody === (body ?? "")) return;
      setBusy(true);
      api
        .translate(postId, code)
        .then((res) =>
          setResults((prev) => ({
            ...prev,
            [code]: { ...res, sourceBody: body ?? "" },
          })),
        )
        .catch((cause) => {
          const unavailable =
            ApiError.isApiError(cause) &&
            cause.backendCode === "TRANSLATION_UNAVAILABLE";
          showAlert({
            tone: unavailable ? "warning" : "error",
            title: "Couldn't translate",
            message: unavailable
              ? "Translation isn't available right now."
              : ApiError.isApiError(cause)
                ? cause.userMessage
                : "Please try again.",
          });
        })
        .finally(() => setBusy(false));
    },
    [api, postId, body, results, showAlert],
  );

  const toggleOriginal = useCallback(
    () => setShowOriginal((v) => !v),
    [],
  );

  const result = selected ? results[selected] : undefined;
  // A result only counts while it still matches the current body — an edited
  // post silently falls back to the original until re-translated.
  const translation =
    result && result.sourceBody === (body ?? "") ? result : null;
  const languageName =
    (selected &&
      languages?.find((l) => l.languageCode === selected)?.displayName) ||
    selected?.toUpperCase() ||
    "";

  return {
    sheetOpen,
    openSheet,
    closeSheet,
    languages,
    listLoading,
    listError,
    loadLanguages,
    selected,
    select,
    busy,
    translation,
    showOriginal,
    toggleOriginal,
    languageName,
    /** Body text to render — translated when a valid result is shown. */
    shownBody: translation && !showOriginal ? translation.translatedText : body,
    /** Spread onto `<AppAlert>` to render translation error dialogs. */
    alertProps,
  };
}
