/**
 * Group chat wire types — mirror the `/api/v1/groups` shapes in
 * docs/design/group-chats.md §4 (stage 1: small private groups).
 */

/** A person as the group API shows them. */
export interface Person {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
}

export type GroupRole = 'ADMIN' | 'MEMBER';

export type NotificationLevel = 'ALL' | 'MENTIONS' | 'OFF';

export type GroupMessageType = 'TEXT' | 'SYSTEM';

export type SystemEventKind =
  | 'CREATED' | 'ADDED' | 'JOINED' | 'LEFT' | 'REMOVED' | 'RENAMED'
  | 'ADMIN_GRANTED' | 'ADMIN_REVOKED' | 'SETTINGS_CHANGED';

/**
 * Structured system event; the app renders the sentence so names stay
 * current and the text is translated. Messages carry resolved people; the
 * inbox's `lastMessage` may carry only ids (`actorId` / `targetIds`).
 */
export interface GroupSystemEvent {
  kind: SystemEventKind | (string & {});
  actor?: Person | null;
  targets?: Person[];
  actorId?: string | null;
  targetIds?: string[];
  /** RENAMED only: the name the group was given then. */
  name?: string | null;
}

export interface GroupLastMessage {
  sequenceNo: number;
  senderId: string | null;
  senderName: string | null;
  preview: string | null;
  type: GroupMessageType;
  systemEvent: GroupSystemEvent | null;
  deleted: boolean;
  createdAt: string;
}

export interface GroupSummary {
  id: string;
  name: string;
  memberCount: number;
  myRole: GroupRole;
  notificationLevel: NotificationLevel;
  unreadCount: number;
  unreadMentionCount: number;
  lastMessage: GroupLastMessage | null;
  lastActivityAt: string;
  /** Two other members for the stacked avatar, most recent speakers first. */
  avatarPeople: Person[];
  adminsOnlySend: boolean;
  membersCanAdd: boolean;
}

export interface GroupInvite {
  groupId: string;
  name: string;
  description: string | null;
  memberCount: number;
  invitedBy: Person;
  /** Members the invitee follows (at most 3). */
  knownMembers: Person[];
  invitedAt: string;
}

export type AddMode = 'DIRECT' | 'INVITE' | 'NOT_ALLOWED';

export type CandidateReason =
  | 'FOLLOWS_YOU' | 'NEEDS_INVITE' | 'NOT_ACCEPTING' | 'ALREADY_MEMBER' | 'INVITE_PENDING';

export interface GroupCandidate {
  person: Person;
  addMode: AddMode;
  reason: CandidateReason;
}

export type GroupMemberStatus = 'ACTIVE' | 'INVITED';

export interface GroupMember {
  person: Person;
  role: GroupRole;
  status: GroupMemberStatus;
  addedBy: Person | null;
  invitedBy: Person | null;
  joinedAt: string | null;
}

export interface GroupDetail {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  createdBy: Person | null;
  membersCanAdd: boolean;
  adminsOnlySend: boolean;
  myRole: GroupRole;
  notificationLevel: NotificationLevel;
  myLastReadSeq: number;
  /** ACTIVE members. */
  memberCount: number;
  lastMessageSeq: number;
  /** ACTIVE first (admins first, then by joinedAt), then INVITED. */
  members: GroupMember[];
}

export interface GroupReplyTo {
  messageId: string;
  senderName: string | null;
  preview: string | null;
  deleted: boolean;
}

export interface GroupMessage {
  id: string;
  groupId: string;
  sequenceNo: number;
  type: GroupMessageType;
  sender: Person | null;
  /** Null when deleted or SYSTEM. */
  body: string | null;
  deleted: boolean;
  replyTo: GroupReplyTo | null;
  mentions: Person[];
  systemEvent: GroupSystemEvent | null;
  createdAt: string;
  clientMessageId: string | null;
}

export interface GroupMessagePage {
  items: GroupMessage[];
  hasMore: boolean;
}

export interface CreateGroupRequest {
  name: string;
  description?: string;
  membersCanAdd?: boolean;
  adminsOnlySend?: boolean;
  memberIds: string[];
}

export interface AddMembersResult {
  added: string[];
  invited: string[];
}

export interface CreateGroupResult extends AddMembersResult {
  group: GroupDetail;
}

export interface UpdateGroupRequest {
  name?: string;
  description?: string;
  membersCanAdd?: boolean;
  adminsOnlySend?: boolean;
}

export interface SendGroupMessageRequest {
  body: string;
  clientMessageId: string;
  replyToMessageId?: string;
  mentionedUserIds?: string[];
}

export interface SeenView {
  seenBy: Person[];
  notSeen: Person[];
}

export interface DeclineInviteRequest {
  report?: boolean;
  reason?: string;
  /** Optional report details (sent only with `report`). */
  details?: string;
}

export interface GroupReportRequest {
  reason: string;
  details?: string;
}

/** Group size limit: ACTIVE + INVITED, the creator included. */
export const GROUP_MAX_MEMBERS = 50;
export const GROUP_NAME_MAX = 60;
export const GROUP_DESCRIPTION_MAX = 300;
