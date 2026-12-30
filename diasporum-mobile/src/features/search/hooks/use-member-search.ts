import { useCallback } from "react";

import { useSession } from "@/core/session/session-provider";
import type { ProfileSummary } from "@/features/feed/types/feed-types";
import { createPeopleApi } from "@/features/people/services/people-api";

import { usePagedSearch } from "./use-paged-search";

const PAGE_SIZE = 20;
const idOf = (p: ProfileSummary) => p.id;

/** Members of one community by name, username or bio. */
export function useMemberSearch(communityId: string, query: string) {
  const { apiClient } = useSession();
  const fetchPage = useCallback(
    async (q: string, from: number | null) => {
      const page = from ?? 0;
      const res = await createPeopleApi(apiClient).members(communityId, page, PAGE_SIZE, q);
      return {
        items: res.items,
        total: res.total,
        next: (page + 1) * PAGE_SIZE < res.total ? page + 1 : null,
      };
    },
    [apiClient, communityId],
  );
  return usePagedSearch(communityId ? query : "", fetchPage, idOf);
}
