/**
 * Community name resolution for context lines ("In Eritrean community in
 * Germany"). Names come from the session's access snapshot first; unknown
 * communities resolve ONCE per id via the taxonomy detail endpoint and are
 * cached for the session (per community — never per post).
 */
import { useEffect, useState } from "react";

import type { ApiClient } from "@/core/api/api-client";
import { useSession } from "@/core/session/session-provider";
import { createFeedApi } from "../services/feed-api";

const names = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();

export function rememberCommunityName(id: string, name: string) {
  if (id && name) names.set(id, name);
}

function resolve(client: ApiClient, id: string): Promise<string | null> {
  const cached = names.get(id);
  if (cached) return Promise.resolve(cached);
  let p = inflight.get(id);
  if (!p) {
    p = createFeedApi(client)
      .communityDetail(id)
      .then((d) => {
        if (d?.name) names.set(id, d.name);
        return d?.name ?? null;
      })
      .catch(() => null)
      .finally(() => inflight.delete(id));
    inflight.set(id, p);
  }
  return p;
}

/** Name of a community, or null while unknown. */
export function useCommunityName(id: string | null | undefined): string | null {
  const { apiClient, session } = useSession();
  const fromSession = id
    ? session?.access?.communities.find((c) => c.communityId === id)
        ?.communityName
    : undefined;
  const [resolved, setResolved] = useState<string | null>(
    () => (id ? (names.get(id) ?? null) : null),
  );

  useEffect(() => {
    if (id && fromSession) {
      names.set(id, fromSession);
      return;
    }
    if (!id) return;
    let cancelled = false;
    void resolve(apiClient, id).then((n) => {
      if (!cancelled) setResolved(n);
    });
    return () => {
      cancelled = true;
    };
  }, [apiClient, id, fromSession]);

  return fromSession ?? resolved;
}

/**
 * Community mark text: "ET·GB" from the seed slug pattern
 * `{origin}-diaspora-in-{destination}`; falls back to the first letter.
 * (COMMUNITY_SOCIAL_EXPERIENCE.md §2 — no community images exist.)
 */
export function communityMonogram(
  slug: string | null | undefined,
  name: string | null | undefined,
): string {
  const m = slug?.match(/^([a-z]{2})-diaspora-in-([a-z]{2})$/i);
  if (m) return `${m[1].toUpperCase()}·${m[2].toUpperCase()}`;
  return (name?.trim()[0] ?? "?").toUpperCase();
}
