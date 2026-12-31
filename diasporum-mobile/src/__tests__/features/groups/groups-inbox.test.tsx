/**
 * Group chats in the inbox: group rows merged into All by last activity,
 * the Groups chip, Unread, badge counts, the row preview / @ badge / muted
 * state, group invites in Requests, the "+" sheet, realtime refresh and the
 * feature flag. Session/apiClient, expo-router and the socket are mocked.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import MessagesScreen from '@/features/messaging/screens/messages-screen';
import { messagingRealtime } from '@/features/messaging/services/realtime-service';
import type { GroupInvite, GroupSummary } from '@/features/groups/types/group-types';
import { __live as liveClient, realtimeToken } from '../../../../__mocks__/centrifuge';

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockGroupChats = true;

jest.mock('@/global.css', () => ({}));
jest.mock('@/core/config/env', () => ({ appConfig: { apiBaseUrl: 'http://localhost:8080' } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('centrifuge');
jest.mock('@/core/config/feature-flags', () => ({
  FEATURE_FLAGS: { clips: false, feedCatchUp: false, get groupChats() { return mockGroupChats; } },
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useFocusEffect: (cb: () => void) => { require('react').useEffect(cb, [cb]); },
}));
jest.mock('@/core/session/session-provider', () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: 'u1', email: 'u1@test.com' }, memberships: [], activeCommunityId: null },
  }),
}));

const participant = (id: string, name: string) => ({
  side: 'B', userId: id, businessAccountId: null, displayName: name, business: false,
  avatarMediaId: null, avatarUrl: null, verified: false, publicProfileType: 'USER', publicProfileId: id,
});
const conversation = (id: string, name: string, at: string, unreadCount = 0) => ({
  id, contextType: 'GENERAL', contextId: null, status: 'ACCEPTED', matched: false,
  self: participant('u1', 'Me'), other: participant(`p-${id}`, name),
  lastMessageSeq: 2, lastMessageAt: at, lastMessagePreview: 'Hello', unreadCount,
  archivedAt: null, mutedUntil: null, pendingRequestId: null, pendingRequestDirection: null,
  createdAt: at, section: 'SOCIAL', marketplaceKind: null, contextTitle: null, contextSubtitle: null,
});
const person = (userId: string, displayName: string) => ({ userId, displayName, avatarUrl: null });
const group = (over: Partial<GroupSummary>): GroupSummary => ({
  id: 'g1', name: 'Book club', memberCount: 4, myRole: 'MEMBER', notificationLevel: 'ALL',
  unreadCount: 0, unreadMentionCount: 0, lastMessage: null, lastActivityAt: '2026-11-01T12:00:00Z',
  avatarPeople: [person('u2', 'Hana Tesfaye'), person('u3', 'Dawit Bekele')],
  adminsOnlySend: false, membersCanAdd: true, ...over,
});

const bookClub = group({
  id: 'g1', name: 'Book club', unreadCount: 2, unreadMentionCount: 1, lastActivityAt: '2026-11-01T12:00:00Z',
  lastMessage: {
    sequenceNo: 9, senderId: 'u2', senderName: 'Hana Tesfaye', preview: 'Chapter 3 tonight', type: 'TEXT',
    systemEvent: null, deleted: false, createdAt: '2026-11-01T12:00:00Z',
  },
});
const family = group({
  id: 'g2', name: 'Family', notificationLevel: 'OFF', unreadCount: 5, lastActivityAt: '2026-10-20T09:00:00Z',
  lastMessage: {
    sequenceNo: 3, senderId: 'u4', senderName: 'Meron', preview: null, type: 'SYSTEM',
    systemEvent: { kind: 'ADDED', actor: person('u4', 'Meron Alemu'), targets: [person('u1', 'Me')] },
    deleted: false, createdAt: '2026-10-20T09:00:00Z',
  },
});
const invite: GroupInvite = {
  groupId: 'g9', name: 'Running buddies', description: null, memberCount: 6,
  invitedBy: person('u5', 'Selam Kidane'), knownMembers: [], invitedAt: '2026-11-02T09:00:00Z',
};

function mockApi(opts: { groups?: GroupSummary[]; invites?: GroupInvite[] } = {}) {
  const dms = [
    conversation('conv-1', 'Ada Lovelace', '2026-11-01T10:00:00Z'),
    conversation('conv-2', 'Yonas Haile', '2026-10-25T10:00:00Z'),
  ];
  mockClient.get.mockImplementation((path: string) => {
    if (path.startsWith('/api/v1/conversations/unread-count')) {
      return Promise.resolve({ messages: 0, pendingRequests: 0, total: 0 });
    }
    if (path.startsWith('/api/v1/conversations?')) return Promise.resolve({ items: dms, nextCursor: null });
    if (path.startsWith('/api/v1/message-requests')) return Promise.resolve([]);
    if (path === '/api/v1/groups') return Promise.resolve(opts.groups ?? [bookClub, family]);
    if (path === '/api/v1/groups/invites') return Promise.resolve(opts.invites ?? []);
    return Promise.reject(new Error('unexpected ' + path));
  });
  mockClient.post.mockImplementation((path: string) => (path === '/api/v1/realtime/token'
    ? Promise.resolve(realtimeToken()) : Promise.reject(new Error('unexpected ' + path))));
}

const mount = () => render(
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MessagesScreen />
  </SafeAreaProvider>,
);

/** Row titles in list order. */
const rowTitles = () => screen.getAllByText(/^(Book club|Family|Ada Lovelace|Yonas Haile)$/)
  .map((n) => n.props.children as string);

const groupCalls = () => mockClient.get.mock.calls.filter((c) => c[0] === '/api/v1/groups').length;

beforeEach(() => {
  jest.clearAllMocks();
  mockGroupChats = true;
  messagingRealtime.disconnect();
});
afterEach(() => messagingRealtime.disconnect());

describe('Inbox with groups', () => {
  it('merges group rows into All by last activity', async () => {
    mockApi();
    await mount();
    await screen.findByText('Book club');
    expect(rowTitles()).toEqual(['Book club', 'Ada Lovelace', 'Yonas Haile', 'Family']);
  });

  it('shows the sender preview, the @ badge for mentions and a grey count when notifications are off', async () => {
    mockApi();
    await mount();
    const book = await screen.findByLabelText(/^Group Book club/);
    expect(within(book).getByText('Hana: Chapter 3 tonight')).toBeTruthy();
    expect(within(book).getByTestId('group-mention-badge')).toBeTruthy();
    expect(within(book).queryByTestId('group-muted-count')).toBeNull();
    expect(book.props.accessibilityLabel).toContain('2 unread');

    const fam = screen.getByLabelText(/^Group Family/);
    // System events read as text: "Meron added you".
    expect(within(fam).getByText('Meron added you')).toBeTruthy();
    expect(within(fam).getByTestId('group-muted-count')).toBeTruthy();
    expect(fam.props.accessibilityLabel).toContain('Muted');

    await fireEvent.press(book);
    expect(router.push).toHaveBeenCalledWith('/(app)/groups/g1');
  });

  it('adds a Groups chip after Unread, counting unread groups not set to Off and invites', async () => {
    mockApi({ invites: [invite] });
    await mount();
    await screen.findByText('Book club');
    const tabs = screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel as string);
    expect(tabs).toEqual(['All', 'Unread · 3', 'Groups · 3', 'Social', 'Marketplace']);

    await fireEvent.press(screen.getByRole('tab', { name: 'Groups · 3' }));
    expect(screen.getByText('Book club')).toBeTruthy();
    expect(screen.getByText('Family')).toBeTruthy();
    expect(screen.queryByText('Ada Lovelace')).toBeNull();
  });

  it('keeps unread groups in Unread, even those with notifications off', async () => {
    mockApi();
    await mount();
    await screen.findByText('Book club');
    await fireEvent.press(screen.getByRole('tab', { name: /^Unread/ }));
    await waitFor(() => expect(screen.queryByText('Ada Lovelace')).toBeNull());
    expect(screen.getByText('Book club')).toBeTruthy();
    expect(screen.getByText('Family')).toBeTruthy();
  });

  it('counts group invites in Requests and opens a lone invite directly', async () => {
    mockApi({ invites: [invite] });
    await mount();
    const entry = await screen.findByLabelText('Requests, 1 pending');
    expect(within(entry).getByText('Group invites')).toBeTruthy();
    await fireEvent.press(entry);
    expect(router.push).toHaveBeenCalledWith('/(app)/groups/invite/g9');
  });

  it('opens a sheet from "+" with New message and New group', async () => {
    mockApi();
    await mount();
    await fireEvent.press(await screen.findByLabelText('New chat'));
    await fireEvent.press(await screen.findByText('New group'));
    expect(router.push).toHaveBeenCalledWith('/(app)/groups/new');
  });

  it('refetches the groups when a group message arrives', async () => {
    mockApi();
    await mount();
    await screen.findByText('Book club');
    await waitFor(() => expect(liveClient()).toBeTruthy());
    const before = groupCalls();
    liveClient()?.publish('user:u1', { type: 'GROUP_MESSAGE_CREATED', groupId: 'g1', eventId: 'e-1' });
    await waitFor(() => expect(groupCalls()).toBeGreaterThan(before));
  });

  it('hides every group entry point when the flag is off', async () => {
    mockGroupChats = false;
    mockApi({ invites: [invite] });
    await mount();
    await screen.findByText('Ada Lovelace');
    expect(screen.queryByRole('tab', { name: /^Groups/ })).toBeNull();
    expect(screen.queryByText('Book club')).toBeNull();
    expect(screen.queryByLabelText('Requests, 1 pending')).toBeNull();
    expect(groupCalls()).toBe(0);
    await fireEvent.press(screen.getByLabelText('New message'));
    expect(router.push).toHaveBeenCalledWith('/(app)/people');
  });
});
