/**
 * Group thread: system lines, sender names, reply quotes, highlighted
 * mentions, deleted messages, optimistic send and its reconciliation,
 * @mention autocomplete, the long-press menu (reply / delete / report),
 * "Seen by", the typing line, the read cursor, the admins-only bar, realtime
 * and reconnect, and removal. The socket is the Centrifuge manual mock.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { ApiError } from '@/core/api/api-error';
import GroupThreadScreen from '@/features/groups/screens/group-thread-screen';
import type { GroupDetail, GroupMessage, Person } from '@/features/groups/types/group-types';
import { messagingRealtime } from '@/features/messaging/services/realtime-service';
import { __live as liveClient, realtimeToken } from '../../../../__mocks__/centrifuge';

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
let mockUuid = 0;

jest.mock('@/global.css', () => ({}));
jest.mock('@/core/config/env', () => ({ appConfig: { apiBaseUrl: 'http://localhost:8080' } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('expo-crypto', () => ({ randomUUID: () => `client-${++mockUuid}` }));
jest.mock('centrifuge');
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ id: 'g1' }),
  useIsFocused: () => true,
}));
jest.mock('@/core/session/session-provider', () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: 'u1', email: 'u1@test.com' }, memberships: [], activeCommunityId: null },
  }),
}));

const person = (userId: string, displayName: string): Person => ({ userId, displayName, avatarUrl: null });
const me = person('u1', 'Me Myself');
const hana = person('u2', 'Hana Tesfaye');
const dawit = person('u3', 'Dawit Bekele');
const AUTH = { authenticated: true };

const member = (p: Person, role: 'ADMIN' | 'MEMBER') => ({
  person: p, role, status: 'ACTIVE' as const, addedBy: null, invitedBy: null, joinedAt: '2026-11-01T10:00:00Z',
});
const detail = (over: Partial<GroupDetail> = {}): GroupDetail => ({
  id: 'g1', name: 'Book club', description: null, createdAt: '2026-11-01T10:00:00Z', createdBy: hana,
  membersCanAdd: true, adminsOnlySend: false, myRole: 'MEMBER', notificationLevel: 'ALL',
  myLastReadSeq: 0, memberCount: 3, lastMessageSeq: 5,
  members: [member(hana, 'ADMIN'), member(me, 'MEMBER'), member(dawit, 'MEMBER')], ...over,
});
const message = (over: Partial<GroupMessage>): GroupMessage => ({
  id: 'm', groupId: 'g1', sequenceNo: 1, type: 'TEXT', sender: null, body: null, deleted: false,
  replyTo: null, mentions: [], systemEvent: null, createdAt: '2026-11-01T10:00:00Z', clientMessageId: null, ...over,
});

/** Newest first, as the server pages them. */
const baseMessages = [
  message({ id: 'm5', sequenceNo: 5, sender: me, body: 'Running late', createdAt: '2026-11-01T10:05:00Z' }),
  message({
    id: 'm4', sequenceNo: 4, sender: hana, body: 'Thanks @Dawit, see you at 6', mentions: [dawit],
    replyTo: { messageId: 'm3', senderName: 'Dawit Bekele', preview: 'Where do we meet?', deleted: false },
    createdAt: '2026-11-01T10:04:00Z',
  }),
  message({ id: 'm3', sequenceNo: 3, sender: dawit, body: 'Where do we meet?', createdAt: '2026-11-01T10:03:00Z' }),
  message({ id: 'm2', sequenceNo: 2, sender: dawit, deleted: true, createdAt: '2026-11-01T10:02:00Z' }),
  message({ id: 'm1', sequenceNo: 1, type: 'SYSTEM', systemEvent: { kind: 'CREATED', actor: hana } }),
];

let serverPage: GroupMessage[] = baseMessages;
let groupDetail: GroupDetail | Error = detail();
let invites: unknown[] = [];
let sendImpl: (body: Record<string, unknown>) => Promise<unknown> = () => Promise.reject(new Error('no send'));

function mockApi() {
  mockClient.get.mockImplementation((path: string) => {
    if (path === '/api/v1/groups/g1') {
      return groupDetail instanceof Error ? Promise.reject(groupDetail) : Promise.resolve(groupDetail);
    }
    if (path.startsWith('/api/v1/groups/g1/messages?')) {
      return groupDetail instanceof Error ? Promise.reject(groupDetail)
        : Promise.resolve({ items: serverPage, hasMore: false });
    }
    if (path === '/api/v1/groups/g1/messages/m5/seen') return Promise.resolve({ seenBy: [hana], notSeen: [dawit] });
    if (path === '/api/v1/groups/invites') return Promise.resolve(invites);
    return Promise.reject(new Error('unexpected GET ' + path));
  });
  mockClient.post.mockImplementation((path: string, body: Record<string, unknown>) => {
    if (path === '/api/v1/realtime/token') return Promise.resolve(realtimeToken());
    if (path === '/api/v1/groups/g1/read' || path === '/api/v1/groups/g1/typing') return Promise.resolve(undefined);
    if (path === '/api/v1/groups/g1/messages') return sendImpl(body);
    if (path.endsWith('/report')) return Promise.resolve({ id: 'r1' });
    return Promise.reject(new Error('unexpected POST ' + path));
  });
  mockClient.delete.mockResolvedValue(undefined);
}

const mount = async () => {
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <GroupThreadScreen />
    </SafeAreaProvider>,
  );
  await screen.findByText('Running late');
};

const publish = async (data: Record<string, unknown>) => {
  await waitFor(() => expect(liveClient()).toBeTruthy());
  await act(async () => liveClient()?.publish('user:u1', data));
};

const bubble = (from: string, body: string) => screen.getByLabelText(new RegExp(`^Message from ${from}, ${body}`));
const ownBubble = (body: string) => screen.getByLabelText(new RegExp(`^${body}, `));
const sendCalls = () => mockClient.post.mock.calls.filter((c) => c[0] === '/api/v1/groups/g1/messages');

beforeEach(() => {
  jest.clearAllMocks();
  mockUuid = 0;
  serverPage = baseMessages;
  groupDetail = detail();
  invites = [];
  sendImpl = () => Promise.reject(new Error('no send'));
  messagingRealtime.disconnect();
  mockApi();
});
afterEach(() => messagingRealtime.disconnect());

describe('Group thread', () => {
  it('shows system lines, sender names, reply quotes, highlighted mentions and deleted messages', async () => {
    await mount();
    expect(screen.getByText('Hana created the group')).toBeTruthy();
    expect(screen.getByText('Hana Tesfaye')).toBeTruthy();
    // The quote repeats the replied-to message.
    expect(screen.getAllByText('Where do we meet?')).toHaveLength(2);
    // The mention is its own highlighted run inside the body.
    expect(screen.getByText('@Dawit')).toBeTruthy();
    expect(screen.getByText('Message deleted')).toBeTruthy();
    expect(screen.getByText('3 members · tap for group info')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Book club, Open group info'));
    expect(router.push).toHaveBeenCalledWith('/(app)/groups/g1/info');
  });

  it('marks the newest message read while the thread is in view', async () => {
    await mount();
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledWith('/api/v1/groups/g1/read', { lastReadSeq: 5 }, AUTH));
  });

  it('sends optimistically with a clientMessageId and swaps in the server copy once', async () => {
    let resolveSend: (m: unknown) => void = () => {};
    sendImpl = () => new Promise((resolve) => { resolveSend = resolve; });
    await mount();
    await fireEvent.changeText(screen.getByLabelText('Message input'), 'Hello all');
    await fireEvent.press(screen.getByLabelText('Send message'));
    expect(screen.getByText('Sending…')).toBeTruthy();
    expect(sendCalls()[0][1]).toEqual({ body: 'Hello all', clientMessageId: 'client-1' });

    const sent = message({
      id: 'm6', sequenceNo: 6, sender: me, body: 'Hello all', clientMessageId: 'client-1', createdAt: '2026-11-01T10:06:00Z',
    });
    await act(async () => resolveSend(sent));
    expect(screen.queryByText('Sending…')).toBeNull();
    expect(screen.getAllByText('Hello all')).toHaveLength(1);

    // The realtime echo of my own message changes nothing.
    serverPage = [sent, ...baseMessages];
    await publish({ type: 'GROUP_MESSAGE_CREATED', groupId: 'g1', messageId: 'm6', sequenceNo: 6, senderId: 'u1', eventId: 'e1' });
    await waitFor(() => expect(screen.getAllByText('Hello all')).toHaveLength(1));
  });

  it('suggests members after @ and sends the mentioned user ids', async () => {
    sendImpl = (body) => Promise.resolve(message({ id: 'm6', sequenceNo: 6, sender: me, body: String(body.body) }));
    await mount();
    const input = screen.getByLabelText('Message input');
    await fireEvent.changeText(input, 'Thanks @da');
    expect(screen.queryByLabelText('Mention Hana Tesfaye')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Mention Dawit Bekele'));
    expect(screen.getByLabelText('Message input').props.value).toBe('Thanks @Dawit Bekele ');
    await fireEvent.changeText(screen.getByLabelText('Message input'), 'Thanks @Dawit Bekele for booking');
    await fireEvent.press(screen.getByLabelText('Send message'));
    await waitFor(() => expect(sendCalls()).toHaveLength(1));
    expect(sendCalls()[0][1]).toEqual({
      body: 'Thanks @Dawit Bekele for booking', clientMessageId: 'client-1', mentionedUserIds: ['u3'],
    });
    // Typing told the others, then stopped on send.
    expect(mockClient.post).toHaveBeenCalledWith('/api/v1/groups/g1/typing', { typing: true }, AUTH);
    expect(mockClient.post).toHaveBeenCalledWith('/api/v1/groups/g1/typing', { typing: false }, AUTH);
  });

  it('replies from the long-press menu', async () => {
    sendImpl = (body) => Promise.resolve(message({ id: 'm6', sequenceNo: 6, sender: me, body: String(body.body) }));
    await mount();
    await fireEvent(bubble('Dawit Bekele', 'Where do we meet\\?'), 'longPress');
    await fireEvent.press(screen.getByLabelText('Reply'));
    expect(screen.getByText('Replying to Dawit Bekele')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Message input'), 'At the library');
    await fireEvent.press(screen.getByLabelText('Send message'));
    await waitFor(() => expect(sendCalls()).toHaveLength(1));
    expect(sendCalls()[0][1]).toMatchObject({ body: 'At the library', replyToMessageId: 'm3' });
    expect(screen.queryByText('Replying to Dawit Bekele')).toBeNull();
  });

  it('lets me delete my own message after confirming, and report others', async () => {
    await mount();
    await fireEvent(ownBubble('Running late'), 'longPress');
    expect(screen.queryByLabelText('Report')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Delete'));
    expect(screen.getByText('Delete this message for everyone?')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Delete'));
    await waitFor(() => expect(mockClient.delete).toHaveBeenCalledWith('/api/v1/groups/g1/messages/m5', AUTH));

    await fireEvent(bubble('Hana Tesfaye', 'Thanks @Dawit'), 'longPress');
    // Not an admin: no Delete on someone else's message.
    expect(screen.queryByLabelText('Delete')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Report'));
    expect(await screen.findByText('Report message')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Spam'));
    await fireEvent.press(screen.getByLabelText('Send report'));
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledWith(
      '/api/v1/groups/g1/messages/m4/report', { reason: 'SPAM' }, AUTH));
  });

  it('lets an admin delete anyone\'s message', async () => {
    groupDetail = detail({ myRole: 'ADMIN' });
    await mount();
    await fireEvent(bubble('Hana Tesfaye', 'Thanks @Dawit'), 'longPress');
    expect(screen.getByLabelText('Delete')).toBeTruthy();
    expect(screen.getByLabelText('Report')).toBeTruthy();
  });

  it('shows who has seen my latest message, and who has not', async () => {
    await mount();
    await fireEvent.press(await screen.findByLabelText('Seen by 1'));
    expect(screen.getAllByText('Seen by 1').length).toBeGreaterThan(1);
    expect(screen.getAllByText('Hana Tesfaye').length).toBeGreaterThan(1);
    expect(screen.getByText('Not seen yet by Dawit')).toBeTruthy();
  });

  it('shows who is typing until they stop or their message arrives', async () => {
    await mount();
    await publish({ type: 'GROUP_TYPING_STARTED', groupId: 'g1', userId: 'u3' });
    expect(screen.getByLabelText('Dawit is typing')).toBeTruthy();
    // Someone typing in another group doesn't show here.
    await publish({ type: 'GROUP_TYPING_STARTED', groupId: 'g2', userId: 'u2' });
    expect(screen.queryByLabelText('Hana is typing')).toBeNull();

    serverPage = [message({ id: 'm6', sequenceNo: 6, sender: dawit, body: 'At the café' }), ...baseMessages];
    await publish({ type: 'GROUP_MESSAGE_CREATED', groupId: 'g1', messageId: 'm6', sequenceNo: 6, senderId: 'u3', eventId: 'e2' });
    expect(await screen.findByText('At the café')).toBeTruthy();
    expect(screen.queryByLabelText('Dawit is typing')).toBeNull();
  });

  it('replaces the composer with a note when only admins can send', async () => {
    groupDetail = detail({ adminsOnlySend: true });
    await mount();
    expect(screen.getByText('Only admins can send messages in this group.')).toBeTruthy();
    expect(screen.queryByLabelText('Message input')).toBeNull();
    // No Reply either, but reporting still works.
    await fireEvent(bubble('Hana Tesfaye', 'Thanks @Dawit'), 'longPress');
    expect(screen.queryByLabelText('Reply')).toBeNull();
    expect(screen.getByLabelText('Report')).toBeTruthy();
  });

  it('keeps the composer for admins of an admins-only group', async () => {
    groupDetail = detail({ adminsOnlySend: true, myRole: 'ADMIN' });
    await mount();
    expect(screen.getByLabelText('Message input')).toBeTruthy();
  });

  it('reloads the messages after a reconnect', async () => {
    await mount();
    await waitFor(() => expect(liveClient()).toBeTruthy());
    const pages = () => mockClient.get.mock.calls.filter((c) => String(c[0]).startsWith('/api/v1/groups/g1/messages?')).length;
    await act(async () => liveClient()?.setState('connected'));
    const before = pages();
    serverPage = [message({ id: 'm6', sequenceNo: 6, sender: hana, body: 'Missed while away' }), ...baseMessages];
    await act(async () => {
      liveClient()?.setState('disconnected');
      liveClient()?.setState('connected');
    });
    await waitFor(() => expect(pages()).toBeGreaterThan(before));
    expect(await screen.findByText('Missed while away')).toBeTruthy();
  });

  it('says so and goes back when I am removed', async () => {
    await mount();
    await publish({ type: 'GROUP_MEMBERSHIP_CHANGED', groupId: 'g1', status: 'REMOVED', eventId: 'e3' });
    expect(await screen.findByText("You're no longer in this group")).toBeTruthy();
    expect(router.back).toHaveBeenCalled();
    expect(screen.queryByLabelText('Message input')).toBeNull();
  });

  it('opens the invite instead when I am only invited', async () => {
    groupDetail = new ApiError({ code: 'NOT_FOUND', httpStatus: 404, backendCode: 'GROUP_NOT_FOUND' } as never);
    invites = [{ groupId: 'g1' }];
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <GroupThreadScreen />
      </SafeAreaProvider>,
    );
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(app)/groups/invite/g1'));
  });
});
