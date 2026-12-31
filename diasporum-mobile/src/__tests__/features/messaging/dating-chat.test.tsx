/**
 * The chat of a dating match: nickname and avatar instead of the account,
 * the photo swap strip, and no way through to the social profile.
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ConversationRow } from '@/features/messaging/components/conversation-row';
import ConversationScreen from '@/features/messaging/screens/conversation-thread-screen';
import { messagingRealtime } from '@/features/messaging/services/realtime-service';
import type { ConversationView } from '@/features/messaging/types/messaging-types';
import { __live as liveClient, realtimeToken } from '../../../../__mocks__/centrifuge';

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
jest.mock('@/core/session/session-provider', () => {
  let value: unknown;
  return {
    useSession: () => (value ??= {
      apiClient: mockClient,
      session: { me: { id: 'u1', email: 'u1@test.com' }, memberships: [], activeCommunityId: null },
    }),
  };
});
jest.mock('centrifuge');

let status: string;
let photoUrl: string | null;
let revealState: string;

const conversation = () => ({
  id: 'conv-1', contextType: 'MATCHMAKING_MATCH', contextId: 'match-1', status, matched: true,
  mailbox: 'DATING', section: 'SOCIAL',
  self: {
    side: 'A', userId: 'u1', businessAccountId: null, displayName: 'Me', business: false,
    avatarMediaId: null, avatarUrl: null, verified: false, publicProfileType: null, publicProfileId: null,
  },
  other: {
    side: 'B', userId: 'handle-1', businessAccountId: null, displayName: 'Moon', business: false,
    avatarMediaId: null, avatarUrl: photoUrl, avatarKey: 'f01', verified: false,
    publicProfileType: 'MATCHMAKING_MATCH', publicProfileId: 'match-1',
  },
  lastMessageSeq: 1, lastMessageAt: '2026-11-01T10:00:00Z', lastMessagePreview: 'Hello', unreadCount: 0,
  archivedAt: null, mutedUntil: null, pendingRequestId: null,
  pendingRequestDirection: null, createdAt: '2026-10-30T10:00:00Z',
}) as unknown as ConversationView;

const match = () => ({
  id: 'match-1', status: 'MATCHED', matchedAt: '2026-10-30T10:00:00Z', closedAt: null, conversationId: 'conv-1',
  other: { userId: 'handle-1', displayName: 'Moon' },
  reveal: {
    state: revealState, requestedAt: null, revealedAt: null, lockedUntil: null, canHide: false,
    canRequest: revealState === 'NONE', blockedBy: null, nextRequestAt: null, lockSeconds: 86_400,
    ownPhotosPublic: false,
  },
});

async function mount(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      {ui}
    </SafeAreaProvider>
  );
}

jest.setTimeout(30_000);

beforeEach(() => {
  jest.clearAllMocks();
  messagingRealtime.disconnect();
  status = 'ACCEPTED';
  photoUrl = null;
  revealState = 'NONE';
  mockClient.get.mockImplementation((path: string) => {
    if (path === '/api/v1/conversations/conv-1') {
      return Promise.resolve({ conversation: conversation(), participants: [] });
    }
    if (path.startsWith('/api/v1/conversations/conv-1/messages')) {
      return Promise.resolve({ items: [], nextCursor: null });
    }
    if (path === '/api/v1/matchmaking/matches/match-1') return Promise.resolve(match());
    return Promise.reject(new Error('unexpected ' + path));
  });
  mockClient.post.mockImplementation((path: string) => Promise.resolve(
    path === '/api/v1/realtime/token' ? realtimeToken() : {}));
});

afterEach(() => messagingRealtime.disconnect());

describe('Dating chat', () => {
  it('shows nickname and avatar in the inbox, and the photo once revealed', async () => {
    const view = await mount(<ConversationRow item={conversation()} />);
    expect(screen.getByText('Moon')).toBeTruthy();
    expect(screen.getByLabelText('Moon avatar')).toBeTruthy();
    await view.unmount();

    photoUrl = 'https://img.test/moon.jpg';
    await mount(<ConversationRow item={conversation()} />);
    expect(screen.getByLabelText('Moon profile photo')).toBeTruthy();
  });

  it('opens the match from the header, never the social profile', async () => {
    await mount(<ConversationScreen />);
    expect(await screen.findByLabelText('Moon avatar')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Open Moon'));
    expect(router.push).toHaveBeenCalledWith('/(app)/matchmaking/matches/match-1');
    expect(jest.mocked(router.push).mock.calls.flat().join()).not.toContain('people');
  });

  it('offers the photo swap and follows the answer of the other person', async () => {
    await mount(<ConversationScreen />);
    expect(await screen.findByLabelText('Ask to swap photos')).toBeTruthy();

    revealState = 'REVEALED';
    photoUrl = 'https://img.test/moon.jpg';
    await act(async () => liveClient()?.publish(
      'user:u1', { type: 'MATCHMAKING_REVEAL_UPDATED', matchId: 'match-1' }));

    expect(await screen.findByLabelText('Moon profile photo')).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText('Ask to swap photos')).toBeNull());
  });

  it('has no photo swap once the chat is closed', async () => {
    status = 'CLOSED';
    await mount(<ConversationScreen />);
    expect(await screen.findByLabelText('Moon avatar')).toBeTruthy();
    expect(screen.queryByLabelText('Ask to swap photos')).toBeNull();
    expect(mockClient.get).not.toHaveBeenCalledWith('/api/v1/matchmaking/matches/match-1', expect.anything());
  });
});
