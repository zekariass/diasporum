/** The photo reveal strip above a dating chat, kept current by realtime. */
import React, { useCallback, useEffect, useState } from "react";

import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { useMatchmakingRealtime } from "../hooks/use-matchmaking-realtime";
import type { MatchView } from "../types/matchmaking-types";
import { RevealCard } from "./reveal-card";

export function ChatRevealStrip({
  matchId,
  onRevealed,
}: {
  matchId: string;
  /** Photos became visible or hidden, so the chat header is out of date. */
  onRevealed: () => void;
}) {
  const api = useMatchmakingApi();
  const [match, setMatch] = useState<MatchView | null>(null);
  // Best effort: the chat works without it, and the match screen has it too.
  const load = useCallback(() => {
    api.match(matchId).then(setMatch).catch(() => {});
  }, [api, matchId]);
  useEffect(load, [load]);
  useMatchmakingRealtime(load);

  if (!match) return null;
  return (
    <RevealCard
      compact
      match={match}
      onChange={(next) => {
        setMatch(next);
        if (next.reveal?.state !== match.reveal?.state) onRevealed();
      }}
    />
  );
}
