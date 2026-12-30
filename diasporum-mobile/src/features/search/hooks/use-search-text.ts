import { useEffect, useState } from "react";

/** The server ignores shorter searches. */
export const MIN_SEARCH_LENGTH = 2;
const TYPING_PAUSE_MS = 300;

/** What to search for: `text` once typing pauses, or "" while it is too short. */
export function useSearchText(text: string): { query: string; typing: boolean } {
  const wanted = text.trim().length < MIN_SEARCH_LENGTH ? "" : text.trim();
  const [paused, setPaused] = useState(wanted);
  useEffect(() => {
    const id = setTimeout(() => setPaused(wanted), TYPING_PAUSE_MS);
    return () => clearTimeout(id);
  }, [wanted]);
  return { query: wanted ? paused : "", typing: wanted !== paused };
}
