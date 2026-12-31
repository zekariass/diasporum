/**
 * Group chats API — `/api/v1/groups` (docs/design/group-chats.md §4).
 * REST is the source of truth; realtime events only say when to refetch.
 */
import type { ApiClient } from '@/core/api/api-client';
import type {
  AddMembersResult,
  CreateGroupRequest,
  CreateGroupResult,
  DeclineInviteRequest,
  GroupCandidate,
  GroupDetail,
  GroupInvite,
  GroupMessage,
  GroupMessagePage,
  GroupReportRequest,
  GroupRole,
  GroupSummary,
  NotificationLevel,
  SeenView,
  SendGroupMessageRequest,
  UpdateGroupRequest,
} from '../types/group-types';

const BASE = '/api/v1/groups';
const auth = { authenticated: true } as const;

function query(params: Record<string, string | number | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

export function createGroupsApi(client: ApiClient) {
  return {
    /** My ACTIVE groups, newest activity first (unpaged, at most 200). */
    list: () => client.get<GroupSummary[]>(BASE, auth),

    /** My pending invites. */
    invites: () => client.get<GroupInvite[]>(`${BASE}/invites`, auth),

    /** People I might add: follows, followers and recent DM partners. */
    candidates: (q?: string, groupId?: string, limit = 50) =>
      client.get<GroupCandidate[]>(
        `${BASE}/candidates${query({ q: q?.trim() || undefined, groupId, limit })}`, auth),

    create: (req: CreateGroupRequest) => client.post<CreateGroupResult>(BASE, req, auth),

    detail: (groupId: string) => client.get<GroupDetail>(`${BASE}/${groupId}`, auth),

    update: (groupId: string, changes: UpdateGroupRequest) =>
      client.patch<GroupDetail>(`${BASE}/${groupId}`, changes, auth),

    addMembers: (groupId: string, userIds: string[]) =>
      client.post<AddMembersResult>(`${BASE}/${groupId}/members`, { userIds }, auth),

    /** Removes a member or cancels an invite. */
    removeMember: (groupId: string, userId: string) =>
      client.delete<void>(`${BASE}/${groupId}/members/${userId}`, auth),

    setRole: (groupId: string, userId: string, role: GroupRole) =>
      client.put<GroupDetail>(`${BASE}/${groupId}/members/${userId}/role`, { role }, auth),

    leave: (groupId: string) => client.post<void>(`${BASE}/${groupId}/leave`, {}, auth),

    acceptInvite: (groupId: string) =>
      client.post<GroupDetail>(`${BASE}/${groupId}/invite/accept`, {}, auth),

    declineInvite: (groupId: string, req: DeclineInviteRequest = {}) =>
      client.post<void>(`${BASE}/${groupId}/invite/decline`, req, auth),

    setNotificationLevel: (groupId: string, level: NotificationLevel) =>
      client.put<void>(`${BASE}/${groupId}/notifications`, { level }, auth),

    /** Newest first; `beforeSeq` pages back. */
    messages: (groupId: string, beforeSeq?: number, limit = 30) =>
      client.get<GroupMessagePage>(
        `${BASE}/${groupId}/messages${query({ beforeSeq, limit })}`, auth),

    send: (groupId: string, req: SendGroupMessageRequest) =>
      client.post<GroupMessage>(`${BASE}/${groupId}/messages`, req, auth),

    deleteMessage: (groupId: string, messageId: string) =>
      client.delete<void>(`${BASE}/${groupId}/messages/${messageId}`, auth),

    markRead: (groupId: string, lastReadSeq: number) =>
      client.post<void>(`${BASE}/${groupId}/read`, { lastReadSeq }, auth),

    seen: (groupId: string, messageId: string) =>
      client.get<SeenView>(`${BASE}/${groupId}/messages/${messageId}/seen`, auth),

    /** Ephemeral and rate-limited server-side: a failure never matters. */
    typing: (groupId: string, typing: boolean) =>
      client.post<void>(`${BASE}/${groupId}/typing`, { typing }, auth)
        .catch(() => { /* best effort */ }),

    /** Files a moderation report on the group (target CHAT_ROOM). */
    reportGroup: (groupId: string, req: GroupReportRequest) =>
      client.post<{ id: string }>(`${BASE}/${groupId}/report`, req, auth),

    /** Files a moderation report on one message (target CHAT_MESSAGE). */
    reportMessage: (groupId: string, messageId: string, req: GroupReportRequest) =>
      client.post<{ id: string }>(`${BASE}/${groupId}/messages/${messageId}/report`, req, auth),
  };
}

export type GroupsApi = ReturnType<typeof createGroupsApi>;
