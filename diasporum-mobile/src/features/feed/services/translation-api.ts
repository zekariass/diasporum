/**
 * Translation API service — on-demand post translation plus the language
 * catalogue for the picker. POST /api/v1/translations is idempotent: the
 * backend serves its durable cache when the source text hasn't changed.
 */

import type { ApiClient } from "@/core/api/api-client";
import type {
  LanguageView,
  PagedResponse,
} from "@/features/communities/types/community-types";
import type { TranslationResult } from "../types/feed-types";

export function createTranslationApi(client: ApiClient) {
  return {
    translate: (
      contentId: string,
      targetLanguageCode: string,
      fieldName: "body" | "title" = "body",
    ) =>
      client.post<TranslationResult>(
        "/api/v1/translations",
        {
          contentType: "FEED_POST",
          contentId,
          targetLanguageCode,
          fieldName,
        },
        { authenticated: true },
      ),

    /** Active languages for the picker — taxonomy reference catalogue. */
    languages: () =>
      client.get<PagedResponse<LanguageView>>(
        "/api/v1/taxonomy/languages?active=true&size=200",
        { authenticated: true },
      ),
  };
}
