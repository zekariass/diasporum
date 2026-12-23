/**
 * Relationship state for people lists — one batched `/social/relationships`
 * call per page instead of a request per row, optimistic follow/unfollow with
 * rollback, and the "Message" action (open or create the 1:1 thread).
 */

import { useCallback, useMemo, useRef, useState } from "react";

import { router } from "expo-router";

import { ApiError } from "@/core/api/api-error";
import { useSession } from "@/core/session/session-provider";
import type { RelationshipView } from "@/features/profile/services/social-api";
import { messagingErrorMessage } from "@/features/messaging/utils/messaging-errors";
import { openDirectConversation } from "@/features/messaging/utils/open-direct-conversation";
import { createPeopleApi, RELATIONSHIP_BATCH } from "../services/people-api";
import { appAlert } from "@/shared/components/alert-host";

export const NO_RELATIONSHIP: RelationshipView = {
  following: false,
  followedBy: false,
  mutual: false,
  friends: false,
  blockedByMe: false,
};

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function useRelationships() {
  const { apiClient, session } = useSession();
  const api = useMemo(() => createPeopleApi(apiClient), [apiClient]);
  const myId = session?.me.id ?? "";
  const [rels, setRels] = useState<Map<string, RelationshipView>>(new Map());
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [messaging, setMessaging] = useState<string | null>(null);
  const requested = useRef(new Set<string>());

  /** Loads flags for ids not loaded yet (or all of them with `force`). */
  const load = useCallback(
    async (ids: string[], force = false) => {
      const wanted = [...new Set(ids)].filter(
        (id) => id && id !== myId && (force || !requested.current.has(id)),
      );
      if (!wanted.length) return;
      wanted.forEach((id) => requested.current.add(id));
      await Promise.all(
        chunks(wanted, RELATIONSHIP_BATCH).map((batch) =>
          api
            .relationships(batch)
            .then((res) =>
              setRels((prev) => {
                const next = new Map(prev);
                batch.forEach((id) => next.set(id, res.items[id] ?? NO_RELATIONSHIP));
                return next;
              }),
            )
            .catch(() => batch.forEach((id) => requested.current.delete(id))),
        ),
      );
    },
    [api, myId],
  );

  const set = useCallback((id: string, update: Partial<RelationshipView>) => {
    setRels((prev) => {
      const next = new Map(prev);
      const cur = next.get(id) ?? NO_RELATIONSHIP;
      const merged = { ...cur, ...update };
      next.set(id, { ...merged, mutual: merged.following && merged.followedBy });
      return next;
    });
  }, []);

  const toggleFollow = useCallback(
    async (id: string, name: string) => {
      if (busy.has(id)) return;
      const wasFollowing = rels.get(id)?.following ?? false;
      setBusy((b) => new Set(b).add(id));
      set(id, { following: !wasFollowing });
      try {
        if (wasFollowing) await api.unfollow(id);
        else await api.follow(id);
      } catch (err) {
        set(id, { following: wasFollowing });
        if (ApiError.isApiError(err) && err.backendCode === "FOLLOW_NOT_ALLOWED") {
          appAlert("Can't follow", `${name} isn't accepting new followers.`);
        } else if (!wasFollowing) {
          appAlert("Couldn't follow", messagingErrorMessage(err, "Please try again."));
        }
      } finally {
        setBusy((b) => {
          const next = new Set(b);
          next.delete(id);
          return next;
        });
      }
    },
    [api, busy, rels, set],
  );

  /** Opens (or creates) the 1:1 conversation and navigates to the thread. */
  const message = useCallback(
    async (id: string) => {
      if (messaging) return;
      setMessaging(id);
      try {
        const conversationId = await openDirectConversation(apiClient, id);
        router.push(`/(app)/messages/${conversationId}` as never);
      } catch (err) {
        appAlert("Can't start a conversation", messagingErrorMessage(err, "Please try again."));
      } finally {
        setMessaging(null);
      }
    },
    [apiClient, messaging],
  );

  return { rels, busy, messaging, load, set, toggleFollow, message, myId };
}
