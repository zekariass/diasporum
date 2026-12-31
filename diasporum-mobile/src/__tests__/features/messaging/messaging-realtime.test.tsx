/**
 * Messaging realtime tests (M3) — connection init, user-channel
 * subscription, incoming-message merge, duplicate/out-of-order events,
 * reconnect reconcile, cleanup on unmount, and optimistic send dedupe.
 * The Centrifuge SDK is fully mocked; no network or socket is used.
 */

import React from 'react';
import { Text, Pressable } from 'react-native';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ConversationScreen from '@/features/messaging/screens/conversation-thread-screen';
import { useMessagingRealtime } from '@/features/messaging/hooks/use-realtime';
import { useThread } from '@/features/messaging/hooks/use-thread';
import { messagingRealtime } from '@/features/messaging/services/realtime-service';
import { ApiError } from '@/core/api/api-error';
import {
  __live as liveClient,
  __state as centrifugeState,
  realtimeToken,
  UnauthorizedError,
} from '../../../../__mocks__/centrifuge';

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };

jest.mock('@/global.css', () => ({}));
jest.mock('@/core/config/env', () => ({ appConfig: { apiBaseUrl: 'http://localhost:8080' } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'client-msg-rt' }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ id: 'conv-1' }),
}));

jest.mock('@/core/session/session-provider', () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: 'u1', email: 'u1@test.com' }, memberships: [], activeCommunityId: null },
  }),
}));

// ---- Centrifuge mock: the shared manual mock in __mocks__/centrifuge.ts
// records the clients the service creates — no real sockets. ----
jest.mock('centrifuge');

const TOKEN_PATH = '/api/v1/realtime/token';

/** Server-side publication on the user's own channel (data carries the type). */
function emitEvent(type: string, data: Record<string, unknown>, channel = 'user:u1') {
  liveClient()?.publish(channel, { type, ...data });
}

function emitState(state: 'connecting' | 'connected' | 'disconnected') {
  liveClient()?.setState(state);
}

/** apiClient.post answers the realtime token call, and `other` for the rest. */
function postWithToken(other: (path: string, body: unknown) => Promise<unknown>
    = path => Promise.reject(new Error('unexpected ' + path))) {
  mockClient.post.mockImplementation((path: string, body: unknown) =>
    path === TOKEN_PATH ? Promise.resolve(realtimeToken()) : other(path, body));
}

const tokenCalls = () => mockClient.post.mock.calls.filter(c => c[0] === TOKEN_PATH).length;

const unavailable = () => new ApiError({
  code: 'SERVER_ERROR', httpStatus: 503, backendCode: 'REALTIME_UNAVAILABLE',
});

const participant = (id: string, name: string, side: 'A' | 'B' = 'A') => ({
  side, userId: id, businessAccountId: null, displayName: name, business: false,
});

const conversation = (over: Record<string, unknown> = {}) => ({
  id: 'conv-1', contextType: 'GENERAL', contextId: null, status: 'ACCEPTED', matched: false,
  self: participant('u1', 'Me', 'A'), other: participant('u2', 'Ada Lovelace', 'B'),
  lastMessageSeq: 2, lastMessageAt: '2026-11-01T10:00:00Z',
  lastMessagePreview: 'See you then', unreadCount: 0,
  archivedAt: null, mutedUntil: null, pendingRequestId: null,
  pendingRequestDirection: null, createdAt: '2026-10-30T10:00:00Z',
  ...over,
});

const message = (seq: number, over: Record<string, unknown> = {}) => ({
  id: `m${seq}`, conversationId: 'conv-1', sequenceNo: seq,
  senderId: 'u2', senderBusinessAccountId: null, body: `msg ${seq}`,
  messageType: 'TEXT', replyToMessageId: null,
  createdAt: '2026-11-01T10:00:00Z', editedAt: null, ...over,
});

function threadMocks(items: ReturnType<typeof message>[]) {
  mockClient.get.mockImplementation((path: string) => {
    if (path === '/api/v1/conversations/conv-1') {
      return Promise.resolve({ conversation: conversation(), participants: [] });
    }
    if (path.startsWith('/api/v1/conversations/conv-1/messages')) {
      return Promise.resolve({ items, nextCursor: null });
    }
    return Promise.reject(new Error('unexpected ' + path));
  });
  postWithToken((path: string) =>
    path.endsWith('/read') ? Promise.resolve({ conversationId: 'conv-1', lastReadSeq: 1 }) : Promise.reject(new Error('unexpected ' + path)));
}

async function mount(ui: React.ReactElement) {
  return await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      {ui}
    </SafeAreaProvider>
  );
}

/** Minimal component exposing useThread state for assertions. */
function ThreadProbe() {
  const t = useThread('conv-1', 'u1');
  const server = t.items.filter(i => i.kind === 'server');
  return (
    <>
      <Text testID="seqs">
        {server.map(i => (i.kind === 'server' ? i.message.sequenceNo : -1))
          .join(',')}
      </Text>
      <Text testID="pending">{t.items.filter(i => i.kind === 'pending').length}</Text>
      {server.map(i => (i.kind === 'server'
        ? <Text key={i.message.id} testID={`body-${i.message.id}`}>{i.message.body}</Text>
        : null))}
      <Pressable testID="send" onPress={() => void t.send('hello there')} />
    </>
  );
}

jest.setTimeout(20000); // RNTL act flushing on the full screen is slow.

beforeEach(() => {
  jest.clearAllMocks();
  messagingRealtime.disconnect();
  centrifugeState.instances.length = 0;
  postWithToken();
});

afterEach(() => messagingRealtime.disconnect());

describe('realtime connection', () => {
  it('connects to the URL from the backend with its token', async () => {
    await renderHook(() => useMessagingRealtime());
    await waitFor(() => expect(centrifugeState.instances.length).toBe(1));
    const client = centrifugeState.instances[0];
    expect(mockClient.post).toHaveBeenCalledWith(TOKEN_PATH, {}, { authenticated: true });
    expect(client.endpoint).toBe('wss://rt.test/connection/websocket');
    expect(client.options.token).toBe('jwt-u1');
    expect(client.connectCalls).toBe(1);
    // The token subscribes the connection server-side: nothing to subscribe here.
    expect(client.listenerCount('publication')).toBe(1);
  });

  it('getToken fetches a fresh token from the backend', async () => {
    await renderHook(() => useMessagingRealtime());
    await waitFor(() => expect(centrifugeState.instances.length).toBe(1));
    mockClient.post.mockResolvedValueOnce({ ...realtimeToken(), token: 'jwt-u1-renewed' });
    await expect(centrifugeState.instances[0].options.getToken!({})).resolves.toBe('jwt-u1-renewed');
    expect(tokenCalls()).toBe(2);
  });

  it('getToken lets the SDK retry other failures', async () => {
    await renderHook(() => useMessagingRealtime());
    await waitFor(() => expect(centrifugeState.instances.length).toBe(1));
    const down = new ApiError({ code: 'NETWORK_ERROR' });
    mockClient.post.mockRejectedValueOnce(down);
    const renewal = centrifugeState.instances[0].options.getToken!({});
    await expect(renewal).rejects.toBe(down);
    await expect(centrifugeState.instances[0].options.getToken!({}))
      .resolves.toBe('jwt-u1');
    expect(centrifugeState.instances[0].disconnected).toBe(false);
  });

  it('does not connect or ask again while the server reports realtime unavailable', async () => {
    mockClient.post.mockRejectedValueOnce(unavailable());
    const first = await renderHook(() => useMessagingRealtime());
    await waitFor(() => expect(tokenCalls()).toBe(1));
    await act(async () => {});
    expect(centrifugeState.instances.length).toBe(0);

    // A screen mounting again inside the back-off window does not reconnect.
    await first.unmount();
    await renderHook(() => useMessagingRealtime());
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(tokenCalls()).toBe(1);
    expect(centrifugeState.instances.length).toBe(0);
  });

  it('stops the client when a renewal reports realtime unavailable', async () => {
    const first = await renderHook(() => useMessagingRealtime());
    await waitFor(() => expect(centrifugeState.instances.length).toBe(1));
    const client = centrifugeState.instances[0];
    mockClient.post.mockRejectedValueOnce(unavailable());
    // UnauthorizedError is what makes the SDK stop reconnecting.
    await expect(client.options.getToken!({})).rejects.toBeInstanceOf(UnauthorizedError);
    await waitFor(() => expect(client.disconnected).toBe(true));
    expect(client.listenerCount('publication')).toBe(0);
    expect(client.listenerCount('state')).toBe(0);

    await first.unmount();
    await renderHook(() => useMessagingRealtime());
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(centrifugeState.instances.length).toBe(1);
    expect(tokenCalls()).toBe(2);
  });

  it.each([
    ['401', new ApiError({ code: 'UNAUTHENTICATED', httpStatus: 401 })],
    ['403 ACCOUNT_NOT_ACTIVE', new ApiError({ code: 'FORBIDDEN', httpStatus: 403, backendCode: 'ACCOUNT_NOT_ACTIVE' })],
  ])('a %s on renewal stops the client too', async (_label, error) => {
    await renderHook(() => useMessagingRealtime());
    await waitFor(() => expect(centrifugeState.instances.length).toBe(1));
    mockClient.post.mockRejectedValueOnce(error);
    await expect(centrifugeState.instances[0].options.getToken!({}))
      .rejects.toBeInstanceOf(UnauthorizedError);
    await waitFor(() => expect(centrifugeState.instances[0].disconnected).toBe(true));
  });

  it('a token answer without a websocket URL leaves realtime off', async () => {
    mockClient.post.mockResolvedValueOnce({ token: 'jwt-u1' });
    const first = await renderHook(() => useMessagingRealtime());
    await waitFor(() => expect(tokenCalls()).toBe(1));
    await act(async () => {});
    expect(centrifugeState.instances.length).toBe(0);
    // Not retried in a loop: the next screen inside the back-off doesn't ask.
    await first.unmount();
    await renderHook(() => useMessagingRealtime());
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(tokenCalls()).toBe(1);
  });

  it('retries the first token when the backend cannot be reached', async () => {
    jest.useFakeTimers();
    try {
      mockClient.post.mockRejectedValueOnce(new ApiError({ code: 'NETWORK_ERROR' }));
      await renderHook(() => useMessagingRealtime());
      await act(async () => {});
      expect(tokenCalls()).toBe(1);
      expect(centrifugeState.instances.length).toBe(0);
      await act(async () => { jest.advanceTimersByTime(5_000); });
      await act(async () => {});
      expect(tokenCalls()).toBe(2);
      expect(centrifugeState.instances.length).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('unmount releases the connection (listeners removed + disconnect)', async () => {
    const hook = await renderHook(() => useMessagingRealtime());
    await waitFor(() => expect(centrifugeState.instances.length).toBe(1));
    await hook.unmount();
    expect(centrifugeState.instances[0].disconnected).toBe(true);
    expect(centrifugeState.instances[0].listenerCount('publication')).toBe(0);
  });

  it('only the release of the last consumer disconnects', async () => {
    const a = await renderHook(() => useMessagingRealtime());
    const b = await renderHook(() => useMessagingRealtime());
    await waitFor(() => expect(centrifugeState.instances.length).toBe(1));
    await a.unmount();
    expect(centrifugeState.instances[0].disconnected).toBe(false);
    await b.unmount();
    expect(centrifugeState.instances[0].disconnected).toBe(true);
    expect(centrifugeState.instances.length).toBe(1);
  });

  it('switching users tears the old connection down', async () => {
    await messagingRealtime.acquire(mockClient as never, 'u1');
    expect(centrifugeState.instances.length).toBe(1);
    await messagingRealtime.acquire(mockClient as never, 'u2');
    expect(centrifugeState.instances.length).toBe(2);
    expect(centrifugeState.instances[0].disconnected).toBe(true);
    expect(centrifugeState.instances[0].listenerCount('publication')).toBe(0);
    const seen = jest.fn();
    messagingRealtime.on('MESSAGE_CREATED', seen);
    centrifugeState.instances[1].publish('user:u1', { type: 'MESSAGE_CREATED' });
    expect(seen).not.toHaveBeenCalled();
    centrifugeState.instances[1].publish('user:u2', { type: 'MESSAGE_CREATED' });
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('realtime publications', () => {
  beforeEach(async () => {
    await messagingRealtime.acquire(mockClient as never, 'u1');
    expect(centrifugeState.instances.length).toBe(1);
  });

  it('dispatches by data.type', async () => {
    const created = jest.fn();
    const typing = jest.fn();
    messagingRealtime.on('MESSAGE_CREATED', created);
    messagingRealtime.on('TYPING_STARTED', typing);
    emitEvent('TYPING_STARTED', { conversationId: 'conv-1', userId: 'u2' });
    expect(typing).toHaveBeenCalledWith({
      type: 'TYPING_STARTED', conversationId: 'conv-1', userId: 'u2',
    });
    expect(created).not.toHaveBeenCalled();
  });

  it('dedupes outbox events by eventId', async () => {
    const created = jest.fn();
    messagingRealtime.on('MESSAGE_CREATED', created);
    emitEvent('MESSAGE_CREATED', { eventId: 'e1', conversationId: 'conv-1' });
    emitEvent('MESSAGE_CREATED', { eventId: 'e1', conversationId: 'conv-1' });
    emitEvent('MESSAGE_CREATED', { eventId: 'e2', conversationId: 'conv-1' });
    // Ephemeral events have no eventId and are never deduped.
    emitEvent('MESSAGE_CREATED', { conversationId: 'conv-1' });
    emitEvent('MESSAGE_CREATED', { conversationId: 'conv-1' });
    expect(created).toHaveBeenCalledTimes(4);
  });

  it('ignores publications on other channels', async () => {
    const created = jest.fn();
    messagingRealtime.on('MESSAGE_CREATED', created);
    emitEvent('MESSAGE_CREATED', { eventId: 'e1' }, 'user:u2');
    emitEvent('MESSAGE_CREATED', { eventId: 'e1' }, 'news');
    expect(created).not.toHaveBeenCalled();
    emitEvent('MESSAGE_CREATED', { eventId: 'e1' });
    expect(created).toHaveBeenCalledTimes(1);
  });

  it('survives malformed data and throwing handlers', async () => {
    const created = jest.fn();
    messagingRealtime.on('MESSAGE_CREATED', () => { throw new Error('consumer bug'); });
    messagingRealtime.on('MESSAGE_CREATED', created);
    const client = centrifugeState.instances[0];
    expect(() => {
      client.publish('user:u1', 'not json');
      client.publish('user:u1', null);
      client.publish('user:u1', [1, 2]);
      client.publish('user:u1', { conversationId: 'conv-1' });
      client.publish('user:u1', JSON.stringify({ type: 'MESSAGE_CREATED', eventId: 'e9' }));
      client.publish('user:u1', { type: 'MESSAGE_CREATED', eventId: 'e10' });
    }).not.toThrow();
    expect(created).toHaveBeenCalledTimes(2);
  });

  it('reports a reconnect as recovered', async () => {
    const seen: [boolean, boolean][] = [];
    messagingRealtime.onConnection((connected, recovered) => seen.push([connected, recovered]));
    emitState('connected');
    expect(messagingRealtime.isConnected()).toBe(true);
    emitState('connecting');
    expect(messagingRealtime.isConnected()).toBe(false);
    emitState('connected');
    expect(seen).toEqual([[true, false], [false, false], [true, true]]);
  });
});

describe('realtime events in the thread', () => {
  it('merges an incoming MESSAGE_CREATED via the REST page', async () => {
    threadMocks([message(2), message(1)]);
    await mount(<ConversationScreen />);
    expect(await screen.findByText('msg 2')).toBeTruthy();
    // Event arrives → mergeLatest refetches the newest page with m3.
    mockClient.get.mockImplementation((path: string) => {
      if (path.startsWith('/api/v1/conversations/conv-1/messages')) {
        return Promise.resolve({ items: [message(3), message(2), message(1)], nextCursor: null });
      }
      if (path === '/api/v1/conversations/conv-1') {
        return Promise.resolve({ conversation: conversation(), participants: [] });
      }
      return Promise.reject(new Error('unexpected ' + path));
    });
    await act(async () => emitEvent('MESSAGE_CREATED', {
      conversationId: 'conv-1', messageId: 'm3', sequenceNo: 3,
      senderId: 'u2', createdAt: '2026-11-01T10:01:00Z',
    }));
    expect(await screen.findByText('msg 3')).toBeTruthy();
    // Every message shown exactly once — merge deduped m1/m2 by id.
    expect(screen.getAllByText(/msg \d/).length).toBe(3);
  });

  it('events for other conversations are ignored', async () => {
    threadMocks([message(1)]);
    await mount(<ConversationScreen />);
    expect(await screen.findByText('msg 1')).toBeTruthy();
    await act(async () => { await new Promise(r => setTimeout(r, 100)); });
    const calls = mockClient.get.mock.calls.length;
    await act(async () => emitEvent('MESSAGE_CREATED', {
      conversationId: 'conv-9', messageId: 'm9', sequenceNo: 1,
      senderId: 'u2',
    }));
    await act(async () => { await new Promise(r => setTimeout(r, 100)); });
    // No message/detail fetch was triggered by the foreign-conversation event.
    expect(mockClient.get.mock.calls.length).toBe(calls);
  });

  it('keeps sequence order for out-of-order events', async () => {
    threadMocks([message(1)]);
    await mount(<ThreadProbe />);
    expect((await screen.findByTestId('seqs')).props.children).toBe('1');
    mockClient.get.mockImplementation((path: string) => {
      if (path.startsWith('/api/v1/conversations/conv-1/messages')) {
        return Promise.resolve({ items: [message(5), message(4)], nextCursor: null });
      }
      return Promise.resolve({ conversation: conversation(), participants: [] });
    });
    await act(async () => emitEvent('MESSAGE_CREATED', {
      conversationId: 'conv-1', messageId: 'm5', sequenceNo: 5, senderId: 'u2',
    }));
    await waitFor(() => expect(
      (screen.getByTestId('seqs').props.children as string).split(',').length)
      .toBe(3));
    expect((screen.getByTestId('seqs').props.children as string)).toBe('5,4,1');
  });

  it('reconnect after a drop reconciles via REST reload', async () => {
    threadMocks([message(1)]);
    await mount(<ThreadProbe />);
    expect((await screen.findByTestId('seqs')).props.children).toBe('1');
    mockClient.get.mockClear();
    await act(async () => {
      // Initial connect (real SDK fires this) → drop → re-establish.
      emitState('connected');
      emitState('connecting');
      emitState('connected');
    });
    await waitFor(() => expect(
      mockClient.get.mock.calls.some(c =>
        String(c[0]).includes('/messages'))).toBe(true));
  });

  it('MESSAGE_READ refreshes conversation detail', async () => {
    threadMocks([message(1)]);
    await mount(<ThreadProbe />);
    await waitFor(() => expect(mockClient.get).toHaveBeenCalled());
    mockClient.get.mockClear();
    await act(async () => emitEvent('MESSAGE_READ', {
      conversationId: 'conv-1', readerId: 'u2', lastReadSeq: 1,
    }));
    await waitFor(() => expect(
      mockClient.get.mock.calls.some(c => c[0] === '/api/v1/conversations/conv-1')).toBe(true));
  });

  it('removes the Matched badge after unmatch without closing the composer', async () => {
    let matched = true;
    mockClient.get.mockImplementation((path: string) => {
      if (path === '/api/v1/conversations/conv-1') {
        return Promise.resolve({ conversation: conversation({ matched }), participants: [] });
      }
      if (path.startsWith('/api/v1/conversations/conv-1/messages')) {
        return Promise.resolve({ items: [message(1)], nextCursor: null });
      }
      return Promise.reject(new Error('unexpected ' + path));
    });
    postWithToken(() => Promise.resolve({}));
    await mount(<ConversationScreen />);
    expect(await screen.findByTestId('matched-badge')).toBeTruthy();

    matched = false;
    await act(async () => emitEvent('MATCHMAKING_UNMATCHED', { matchId: 'match-1' }));
    await waitFor(() => expect(screen.queryByTestId('matched-badge')).toBeNull());
    expect(screen.getByLabelText('Message input')).toBeTruthy();
  });

  it('REST send + realtime echo of the same message show once', async () => {
    threadMocks([message(1)]);
    await mount(<ThreadProbe />);
    expect((await screen.findByTestId('seqs')).props.children).toBe('1');
    // Send — REST returns the persisted message.
    postWithToken((path: string, body: unknown) => {
      if (path.endsWith('/read')) {
        return Promise.resolve({ conversationId: 'conv-1', lastReadSeq: 2 });
      }
      if (path.endsWith('/messages')) {
        return Promise.resolve(message(2, { senderId: 'u1', body: (body as { body: string }).body }));
      }
      return Promise.reject(new Error('unexpected ' + path));
    });
    await fireEvent.press(screen.getByTestId('send'));
    await waitFor(() => expect(
      (screen.getByTestId('seqs').props.children as string)).toBe('2,1'));
    // The realtime echo for the same persisted message must not duplicate.
    mockClient.get.mockImplementation((path: string) => {
      if (path.startsWith('/api/v1/conversations/conv-1/messages')) {
        return Promise.resolve({
          items: [message(2, { senderId: 'u1', body: 'hello there' }), message(1)],
          nextCursor: null });
      }
      return Promise.resolve({ conversation: conversation(), participants: [] });
    });
    await act(async () => emitEvent('MESSAGE_CREATED', {
      conversationId: 'conv-1', messageId: 'm2', sequenceNo: 2,
      senderId: 'u1',
    }));
    await waitFor(() => expect(
      screen.getAllByTestId('body-m2').length).toBe(1));
    expect((screen.getByTestId('pending').props.children as number)).toBe(0);
  });
});
