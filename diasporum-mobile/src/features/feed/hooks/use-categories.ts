/**
 * useCategories — backend-driven category configuration for one module of a
 * country's taxonomy (v10.17 canonical categories). Re-fetches when the active
 * community's destination country changes. Results are keyed by country+module
 * so a stale fetch for a previous key never surfaces (same pattern as
 * use-home-country).
 */

import { useEffect, useState } from "react";

import { useSession } from "@/core/session/session-provider";
import { createFeedApi } from "../services/feed-api";
import type { CategoryView } from "../types/feed-types";

interface CategoriesState {
  categories: CategoryView[];
  loading: boolean;
  error: Error | null;
}

interface FetchResult {
  categories: CategoryView[];
  error: Error | null;
}

const EMPTY: CategoriesState = { categories: [], loading: false, error: null };

export function useCategories(
  countryId: string | null,
  module = "FEED",
): CategoriesState {
  const { apiClient } = useSession();
  const key = `${countryId ?? ""}:${module}`;
  // Last settled fetch, keyed by country+module — a stale result for a
  // previous key is ignored during render rather than reset in an effect.
  const [{ forKey, result }, setFetched] = useState<{
    forKey: string | null;
    result: FetchResult | null;
  }>({ forKey: null, result: null });

  useEffect(() => {
    if (!countryId) return;
    let cancelled = false;
    createFeedApi(apiClient)
      .feedCategories(countryId, module)
      .then((res) => {
        if (cancelled) return;
        const items = [...res.items].sort((a, b) => a.sortOrder - b.sortOrder);
        setFetched({ forKey: key, result: { categories: items, error: null } });
      })
      .catch((err) => {
        if (!cancelled) {
          setFetched({
            forKey: key,
            result: {
              categories: [],
              error: err instanceof Error ? err : new Error(String(err)),
            },
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [apiClient, countryId, module, key]);

  if (!countryId) return EMPTY;
  if (forKey !== key || result == null) {
    return { categories: [], loading: true, error: null };
  }
  return { categories: result.categories, loading: false, error: result.error };
}
