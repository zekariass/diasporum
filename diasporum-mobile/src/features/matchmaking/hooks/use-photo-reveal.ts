import { useCallback, useRef, useState } from "react";
import { ApiError } from "@/core/api/api-error";
import { matchmakingError } from "../services/matchmaking-errors";
import type { MatchmakingApi } from "../services/matchmaking-api";
import type { MatchView } from "../types/matchmaking-types";

export type RevealAction = "request" | "accept" | "decline" | "cancel" | "hide";

const CALLS = {
  request: "requestReveal",
  accept: "acceptReveal",
  decline: "declineReveal",
  cancel: "cancelReveal",
  hide: "hideReveal",
} as const satisfies Record<RevealAction, keyof MatchmakingApi>;

/** Runs the photo reveal steps of one match and reports the updated match. */
export function usePhotoReveal(
  api: MatchmakingApi,
  matchId: string,
  onChange: (match: MatchView) => void,
) {
  const busy = useRef(false);
  const [pending, setPending] = useState<RevealAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The step failed because the member has no photo of their own yet. */
  const [needsPhoto, setNeedsPhoto] = useState(false);

  const run = useCallback(
    async (action: RevealAction) => {
      if (busy.current) return;
      busy.current = true;
      setPending(action);
      setError(null);
      setNeedsPhoto(false);
      try {
        onChange(await api[CALLS[action]](matchId));
      } catch (cause) {
        const code = ApiError.isApiError(cause)
          ? (cause.backendCode ?? cause.message)
          : "";
        if (code === "MATCHMAKING_PHOTO_REQUIRED") {
          setNeedsPhoto(true);
        } else {
          setError(matchmakingError(cause, "That could not be done. Try again."));
          // The other person may have acted first: show where things stand.
          if (ApiError.isApiError(cause) && cause.httpStatus === 409)
            await api.match(matchId).then(onChange).catch(() => {});
        }
      } finally {
        busy.current = false;
        setPending(null);
      }
    },
    [api, matchId, onChange],
  );

  return { run, pending, error, needsPhoto };
}
