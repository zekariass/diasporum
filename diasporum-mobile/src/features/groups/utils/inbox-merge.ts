/**
 * Mixing groups into the paged DM inbox (docs/design/group-chats.md §6):
 * the groups list is small and unpaged, the DM list is paged, so a group is
 * shown only once the DM pages loaded reach back to its last activity — every
 * group newer than the oldest loaded DM, or all of them once the DM list has
 * no more pages. Rows are newest first.
 */
import type { ConversationView } from '@/features/messaging/types/messaging-types';
import type { GroupInvite, GroupSummary } from '../types/group-types';

export type InboxRow =
  | { kind: 'dm'; key: string; at: number; conversation: ConversationView }
  | { kind: 'group'; key: string; at: number; group: GroupSummary };

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0);

export const dmActivityAt = (c: ConversationView) => time(c.lastMessageAt ?? c.createdAt);
export const groupActivityAt = (g: GroupSummary) => time(g.lastActivityAt ?? g.lastMessage?.createdAt);

export function mergeInboxRows(
  dms: ConversationView[],
  groups: GroupSummary[],
  dmHasMore: boolean,
): InboxRow[] {
  const dmRows: InboxRow[] = dms.map((c) => ({
    kind: 'dm', key: `dm:${c.id}`, at: dmActivityAt(c), conversation: c,
  }));
  if (groups.length === 0) return dmRows;
  const oldestDm = dmRows.length ? Math.min(...dmRows.map((r) => r.at)) : Infinity;
  const groupRows: InboxRow[] = groups
    .map((g): InboxRow => ({ kind: 'group', key: `group:${g.id}`, at: groupActivityAt(g), group: g }))
    .filter((r) => !dmHasMore || r.at >= oldestDm);
  // Stable: rows from one list keep their server order on equal times.
  return [...dmRows, ...groupRows]
    .map((row, index) => ({ row, index }))
    .sort((a, b) => b.row.at - a.row.at || a.index - b.index)
    .map(({ row }) => row);
}

/** Unread across groups whose notifications aren't off — the badge share. */
export function groupsBadgeCount(groups: GroupSummary[], invites: GroupInvite[] = []): number {
  return groups.reduce((sum, g) => sum + (g.notificationLevel === 'OFF' ? 0 : g.unreadCount), 0)
    + invites.length;
}

/** Case-insensitive match on the group's name and last line. */
export function groupMatches(g: GroupSummary, needle: string, preview: string): boolean {
  return [g.name, preview].some((field) => field.toLocaleLowerCase().includes(needle));
}
