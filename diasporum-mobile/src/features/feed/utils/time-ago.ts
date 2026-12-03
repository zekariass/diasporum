/**
 * Relative timestamp: "now", "5m", "2h", "3d", then a short locale date.
 * Delegates to the shared locale-aware formatter (shared/utils/intl.ts).
 */
import { relativeTime } from "@/shared/utils/intl";

export function timeAgo(iso: string): string {
  return relativeTime(iso);
}
