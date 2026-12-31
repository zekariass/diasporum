/**
 * Group chats: the pure pieces — inbox merge and badge counts, previews and
 * system lines, mentions, candidate notes, settings diffs, notification
 * routing, the REST paths and the error mapping.
 */
import { ApiError } from '@/core/api/api-error';
import { mentionParts } from '@/features/groups/components/group-message';
import { mentionQuery, mentionSuggestions } from '@/features/groups/components/group-composer';
import { candidateNote, isChoosable } from '@/features/groups/screens/choose-people-screen';
import { settingsChanges } from '@/features/groups/screens/group-info-screen';
import { createGroupsApi } from '@/features/groups/services/groups-api';
import type { GroupCandidate, GroupDetail, GroupSummary, Person } from '@/features/groups/types/group-types';
import { groupErrorMessage, isGroupGone } from '@/features/groups/utils/group-errors';
import { lastMessagePreview, memberNote, systemEventText, typingLabel } from '@/features/groups/utils/group-text';
import { groupsBadgeCount, mergeInboxRows } from '@/features/groups/utils/inbox-merge';
import type { ConversationView } from '@/features/messaging/types/messaging-types';
import { notificationIcon, notificationRoute, notificationTone } from '@/features/notifications/utils/notification-route';

jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('@/core/config/env', () => ({ appConfig: { apiBaseUrl: 'http://localhost:8080' } }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));
jest.mock('@/core/session/session-provider', () => ({ useSession: () => ({ apiClient: {}, session: null }) }));
jest.mock('centrifuge');

const person = (userId: string, displayName: string): Person => ({ userId, displayName, avatarUrl: null });
const me = person('u1', 'Me Myself');
const hana = person('u2', 'Hana Tesfaye');
const dawit = person('u3', 'Dawit Bekele');

const dm = (id: string, at: string) => ({ id, lastMessageAt: at, createdAt: at } as unknown as ConversationView);
const group = (over: Partial<GroupSummary> = {}): GroupSummary => ({
  id: 'g1', name: 'Book club', memberCount: 3, myRole: 'MEMBER', notificationLevel: 'ALL',
  unreadCount: 0, unreadMentionCount: 0, lastMessage: null, lastActivityAt: '2026-12-01T10:00:00Z',
  avatarPeople: [], adminsOnlySend: false, membersCanAdd: true, ...over,
});

describe('mergeInboxRows', () => {
  const dms = [dm('a', '2026-12-05T10:00:00Z'), dm('b', '2026-12-03T10:00:00Z')];

  it('slots groups between DMs by last activity, newest first', () => {
    const rows = mergeInboxRows(dms, [group({ id: 'g1', lastActivityAt: '2026-12-04T10:00:00Z' })], false);
    expect(rows.map((r) => r.key)).toEqual(['dm:a', 'group:g1', 'dm:b']);
  });

  it('holds back groups older than the oldest loaded DM while more DM pages exist', () => {
    const groups = [
      group({ id: 'new', lastActivityAt: '2026-12-06T10:00:00Z' }),
      group({ id: 'old', lastActivityAt: '2026-11-01T10:00:00Z' }),
    ];
    expect(mergeInboxRows(dms, groups, true).map((r) => r.key)).toEqual(['group:new', 'dm:a', 'dm:b']);
    // Every DM page is in: all groups show.
    expect(mergeInboxRows(dms, groups, false).map((r) => r.key)).toEqual(['group:new', 'dm:a', 'dm:b', 'group:old']);
  });

  it('shows all groups when there are no DMs at all', () => {
    expect(mergeInboxRows([], [group({ id: 'x' })], false).map((r) => r.key)).toEqual(['group:x']);
  });
});

describe('groupsBadgeCount', () => {
  it('counts unread in groups not set to Off, plus pending invites', () => {
    const groups = [
      group({ id: 'a', unreadCount: 2 }),
      group({ id: 'b', unreadCount: 3, notificationLevel: 'MENTIONS' }),
      group({ id: 'c', unreadCount: 7, notificationLevel: 'OFF' }),
    ];
    expect(groupsBadgeCount(groups, [{ groupId: 'd' } as never])).toBe(6);
    expect(groupsBadgeCount([], [])).toBe(0);
  });
});

describe('previews and system lines', () => {
  const last = (over: Record<string, unknown>) => ({
    sequenceNo: 5, senderId: 'u2', senderName: 'Hana Tesfaye', preview: 'See you there', type: 'TEXT',
    systemEvent: null, deleted: false, createdAt: '2026-12-01T10:00:00Z', ...over,
  }) as never;

  it('prefixes the sender, "You" for mine, and says when a message was deleted', () => {
    expect(lastMessagePreview(last({}), 'u1')).toBe('Hana: See you there');
    expect(lastMessagePreview(last({ senderId: 'u1', senderName: 'Me Myself' }), 'u1')).toBe('You: See you there');
    expect(lastMessagePreview(last({ deleted: true, preview: null }), 'u1')).toBe('Hana: Message deleted');
    expect(lastMessagePreview(null, 'u1')).toBe('No messages yet');
  });

  it('renders system events as text, with "You" for the viewer, from people or ids', () => {
    expect(systemEventText({ kind: 'CREATED', actor: hana }, 'u1')).toBe('Hana created the group');
    expect(systemEventText({ kind: 'CREATED', actor: me }, 'u1')).toBe('You created the group');
    expect(systemEventText({ kind: 'ADDED', actor: hana, targets: [me, dawit] }, 'u1')).toBe('Hana added you and Dawit');
    expect(systemEventText({ kind: 'REMOVED', actorId: 'u1', targetIds: ['u3'] }, 'u1',
      new Map([['u3', 'Dawit Bekele']]))).toBe('You removed Dawit');
    expect(systemEventText({ kind: 'LEFT', actorId: 'u9' }, 'u1')).toBe('Someone left the group');
    expect(systemEventText({ kind: 'ADMIN_GRANTED', targets: [dawit] }, 'u1')).toBe('Dawit is now an admin');
    expect(systemEventText({ kind: 'ADMIN_GRANTED', targets: [me] }, 'u1')).toBe("You're now an admin");
    expect(systemEventText({ kind: 'SOMETHING_NEW' }, 'u1')).toBe('The group was updated');
    expect(lastMessagePreview(last({ type: 'SYSTEM', systemEvent: { kind: 'JOINED', actor: dawit } }), 'u1'))
      .toBe('Dawit joined the group');
  });

  it('names who is typing', () => {
    expect(typingLabel([])).toBe('');
    expect(typingLabel(['Dawit Bekele'])).toBe('Dawit is typing');
    expect(typingLabel(['Dawit Bekele', 'Hana'])).toBe('2 people are typing');
  });

  it('notes how each member got in', () => {
    const member = (over: Record<string, unknown>) => ({
      person: dawit, role: 'MEMBER', status: 'ACTIVE', addedBy: null, invitedBy: null, joinedAt: null, ...over,
    }) as never;
    expect(memberNote(member({ status: 'INVITED', invitedBy: hana }), 'u1', 'u1')).toBe('Invited by Hana · not joined yet');
    expect(memberNote(member({ status: 'INVITED', invitedBy: me }), 'u1', 'u1')).toBe('Invited by you · not joined yet');
    expect(memberNote(member({ person: hana }), 'u1', 'u2')).toBe('Created the group');
  });
});

describe('mentions', () => {
  it('marks "@Full Name" and "@First" for the people mentioned only', () => {
    expect(mentionParts('Thanks @Hana Tesfaye and @Dawit!', [hana, dawit])).toEqual([
      { text: 'Thanks ', mention: false },
      { text: '@Hana Tesfaye', mention: true },
      { text: ' and ', mention: false },
      { text: '@Dawit', mention: true },
      { text: '!', mention: false },
    ]);
    expect(mentionParts('mail me @ home', [])).toEqual([{ text: 'mail me @ home', mention: false }]);
  });

  it('finds the @word being typed and suggests matching members', () => {
    expect(mentionQuery('hi @da', 6)).toEqual({ start: 3, query: 'da' });
    expect(mentionQuery('email@site', 10)).toBeNull();
    expect(mentionQuery('hi there', 8)).toBeNull();
    expect(mentionSuggestions([hana, dawit], 'da')).toEqual([dawit]);
    expect(mentionSuggestions([hana, dawit], '')).toEqual([hana, dawit]);
  });
});

describe('choosing people', () => {
  const candidate = (addMode: GroupCandidate['addMode'], reason: GroupCandidate['reason']): GroupCandidate =>
    ({ person: hana, addMode, reason });

  it('says what adding each person does and blocks those who cannot be added', () => {
    expect(candidateNote(candidate('DIRECT', 'FOLLOWS_YOU'))).toBe('Follows you · joins straight away');
    expect(candidateNote(candidate('INVITE', 'NEEDS_INVITE'))).toBe('Gets an invite');
    expect(candidateNote(candidate('NOT_ALLOWED', 'NOT_ACCEPTING'))).toBe("Doesn't take messages from you");
    expect(isChoosable(candidate('DIRECT', 'FOLLOWS_YOU'))).toBe(true);
    expect(isChoosable(candidate('INVITE', 'NEEDS_INVITE'))).toBe(true);
    expect(isChoosable(candidate('NOT_ALLOWED', 'NOT_ACCEPTING'))).toBe(false);
    expect(isChoosable(candidate('NOT_ALLOWED', 'ALREADY_MEMBER'))).toBe(false);
    expect(isChoosable(candidate('NOT_ALLOWED', 'INVITE_PENDING'))).toBe(false);
  });
});

describe('settingsChanges', () => {
  it('sends only what changed', () => {
    const g = { name: 'Book club', description: null, membersCanAdd: true, adminsOnlySend: false } as GroupDetail;
    expect(settingsChanges(g, { name: 'Book club', description: '', membersCanAdd: true, adminsOnlySend: true }))
      .toEqual({ adminsOnlySend: true });
    expect(settingsChanges(g, { name: ' Readers ', description: 'Monthly', membersCanAdd: false, adminsOnlySend: false }))
      .toEqual({ name: 'Readers', description: 'Monthly', membersCanAdd: false });
  });
});

describe('notification routing', () => {
  it('opens the group, or its invite when the person is only invited', () => {
    expect(notificationRoute({ type: 'GROUP_MESSAGE', targetType: 'CHAT_ROOM', targetId: 'g1' })).toBe('/(app)/groups/g1');
    expect(notificationRoute({ type: 'GROUP_MENTION', targetType: 'CHAT_ROOM', targetId: 'g1' })).toBe('/(app)/groups/g1');
    expect(notificationRoute({ type: 'GROUP_ADDED', targetType: 'CHAT_ROOM', targetId: 'g1' })).toBe('/(app)/groups/g1');
    expect(notificationRoute({ type: 'GROUP_INVITE', targetType: 'CHAT_ROOM', targetId: 'g1' })).toBe('/(app)/groups/invite/g1');
    expect(notificationRoute({ type: 'GROUP_INVITE', targetType: 'CHAT_ROOM', targetId: null })).toBeNull();
  });

  it('gives group notifications their own icons and the brand tone', () => {
    expect(notificationIcon('GROUP_MENTION')).toBe('at');
    expect(notificationIcon('GROUP_INVITE')).toBe('people');
    expect(notificationTone('GROUP_MESSAGE')).toBe('brand');
  });
});

describe('groups API', () => {
  const client = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
  const api = createGroupsApi(client as never);
  const auth = { authenticated: true };
  beforeEach(() => jest.clearAllMocks());

  it('uses the group chat endpoints', async () => {
    client.post.mockResolvedValue({});
    client.get.mockResolvedValue({});
    await api.messages('g1');
    await api.messages('g1', 40);
    await api.candidates(' ab ', 'g1');
    await api.declineInvite('g1', { report: true, reason: 'SPAM' });
    await api.markRead('g1', 12);
    await api.setNotificationLevel('g1', 'OFF');
    await api.setRole('g1', 'u2', 'ADMIN');
    await api.reportMessage('g1', 'm1', { reason: 'SPAM' });
    expect(client.get).toHaveBeenCalledWith('/api/v1/groups/g1/messages?limit=30', auth);
    expect(client.get).toHaveBeenCalledWith('/api/v1/groups/g1/messages?beforeSeq=40&limit=30', auth);
    expect(client.get).toHaveBeenCalledWith('/api/v1/groups/candidates?q=ab&groupId=g1&limit=50', auth);
    expect(client.post).toHaveBeenCalledWith('/api/v1/groups/g1/invite/decline', { report: true, reason: 'SPAM' }, auth);
    expect(client.post).toHaveBeenCalledWith('/api/v1/groups/g1/read', { lastReadSeq: 12 }, auth);
    expect(client.put).toHaveBeenCalledWith('/api/v1/groups/g1/notifications', { level: 'OFF' }, auth);
    expect(client.put).toHaveBeenCalledWith('/api/v1/groups/g1/members/u2/role', { role: 'ADMIN' }, auth);
    expect(client.post).toHaveBeenCalledWith('/api/v1/groups/g1/messages/m1/report', { reason: 'SPAM' }, auth);
  });

  it('never lets a failed typing hint surface', async () => {
    client.post.mockRejectedValue(new Error('rate limited'));
    await expect(api.typing('g1', true)).resolves.toBeUndefined();
  });
});

describe('group errors', () => {
  const err = (backendCode: string, httpStatus = 409) =>
    new ApiError({ code: 'CONFLICT', httpStatus, backendCode } as never);

  it('maps the group error codes to plain sentences', () => {
    expect(groupErrorMessage(err('GROUP_FULL'))).toBe('This group is full. Groups can have up to 50 people.');
    expect(groupErrorMessage(err('ADMINS_ONLY_SEND', 403))).toBe('Only admins can send messages in this group.');
    expect(groupErrorMessage(err('LAST_ADMIN'))).toBe("You're the only admin. Make someone else an admin first.");
    expect(groupErrorMessage(new Error('boom'), 'Fallback')).toBe('Fallback');
  });

  it('treats GROUP_NOT_FOUND and 404s as the group being gone', () => {
    expect(isGroupGone(err('GROUP_NOT_FOUND', 404))).toBe(true);
    expect(isGroupGone(err('SOMETHING', 404))).toBe(true);
    expect(isGroupGone(err('GROUP_FULL'))).toBe(false);
  });
});
