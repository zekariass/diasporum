import type { ReportView } from "./types";

/** Names for report targets where the enum name reads badly; the rest are humanized. */
const TARGET_LABELS: Record<string, string> = {
  CHAT_ROOM: "Group chat",
  CHAT_MESSAGE: "Chat message",
};

/** Targets whose owning module can take the content down (`REMOVE_CONTENT`). */
const REMOVABLE_TARGETS = new Set(["FEED_POST", "FEED_COMMENT", "CHAT_ROOM", "CHAT_MESSAGE"]);

export function targetLabel(targetType: string): string {
  const known = TARGET_LABELS[targetType];
  if (known) return known;
  const words = targetType.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Only content a module could describe can be removed. */
export function canRemoveContent(r: Pick<ReportView, "targetType" | "excerpt">): boolean {
  return REMOVABLE_TARGETS.has(r.targetType) && r.excerpt !== null;
}
