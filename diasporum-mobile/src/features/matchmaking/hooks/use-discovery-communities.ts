/** The discovery screen's community chips, saved straight into preferences. */
import { useCallback, useEffect, useMemo, useState } from "react";

import { useSession } from "@/core/session/session-provider";
import { matchmakingError } from "../services/matchmaking-errors";
import type { MatchmakingApi } from "../services/matchmaking-api";
import type { MatchmakingPreferences } from "../types/matchmaking-types";
import {
  effectiveSelection,
  joinedCommunities,
  preferencesRequest,
} from "../utils/dating-communities";

export function useDiscoveryCommunities(api: MatchmakingApi, onChanged: () => void) {
  const { session } = useSession();
  const communities = useMemo(() => joinedCommunities(session), [session]);
  const [preferences, setPreferences] = useState<MatchmakingPreferences | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (communities.length === 0) return;
    let live = true;
    api
      .preferences()
      .then((result) => {
        if (live) setPreferences(result);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [api, communities.length]);

  const selected = effectiveSelection(preferences?.communityIds, communities, session?.activeCommunityId);

  const toggle = useCallback(
    async (id: string) => {
      if (!preferences || saving) return;
      const next = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
      if (next.length === 0) {
        setNotice("Keep at least one community selected.");
        return;
      }
      setSaving(true);
      setNotice(null);
      const before = preferences;
      setPreferences({ ...preferences, communityIds: next });
      try {
        await api.savePreferences(preferencesRequest(preferences, communities, { communityIds: next }));
        onChanged();
      } catch (error) {
        setPreferences(before);
        setNotice(matchmakingError(error, "Your communities could not be saved."));
      } finally {
        setSaving(false);
      }
    },
    [api, communities, onChanged, preferences, saving, selected],
  );

  return { communities: preferences ? communities : [], selected, toggle, notice };
}
