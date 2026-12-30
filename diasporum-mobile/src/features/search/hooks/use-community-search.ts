import { useCallback } from "react";

import { useSession } from "@/core/session/session-provider";
import type { CommunityView } from "@/features/communities/types/community-types";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";

import { usePagedSearch } from "./use-paged-search";

const PAGE_SIZE = 20;
const idOf = (c: CommunityView) => c.id;

/** Every active community by name, joined or not. */
export function useCommunitySearch(query: string) {
  const { apiClient } = useSession();
  const fetchPage = useCallback(
    async (q: string, from: number | null) => {
      const page = from ?? 0;
      const res = await createTaxonomyApi(apiClient).communities({ active: true, search: q, page, size: PAGE_SIZE });
      return {
        items: res.items,
        total: res.total,
        next: (page + 1) * PAGE_SIZE < res.total ? page + 1 : null,
      };
    },
    [apiClient],
  );
  return usePagedSearch(query, fetchPage, idOf);
}
