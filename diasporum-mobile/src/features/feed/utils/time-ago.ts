/**
 * Relative timestamp: "now", "5m", "2h", "3d", then a short locale date.
 * Delegates to the shared locale-aware formatter (shared/utils/intl.ts).
 */
import { relativeTime } from "@/shared/utils/intl";

/** Pass `now` from `useNow()` in components so the label keeps counting up. */
export function timeAgo(iso: string, now?: number): string {
  return relativeTime(iso, now);
}
