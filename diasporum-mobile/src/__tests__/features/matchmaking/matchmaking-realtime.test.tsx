import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useMatchmakingRealtime } from '@/features/matchmaking/hooks/use-matchmaking-realtime';
import { messagingRealtime } from '@/features/messaging/services/realtime-service';
import { __live as liveClient, __state as centrifugeState, realtimeToken } from '../../../../__mocks__/centrifuge';

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };

jest.mock('centrifuge');
jest.mock('@/core/session/session-provider', () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: 'u1', email: 'u1@test.com' } },
  }),
}));

function emit(type: string, eventId: string) {
  liveClient()?.publish('user:u1', { type, eventId, matchId: 'match-1' });
}

beforeEach(() => {
  jest.clearAllMocks();
  messagingRealtime.disconnect();
  centrifugeState.instances.length = 0;
  mockClient.post.mockResolvedValue(realtimeToken());
});

afterEach(() => messagingRealtime.disconnect());

it('deduplicates events and debounces Matchmaking REST invalidation', async () => {
  const invalidate = jest.fn();
  const hook = await renderHook(() => useMatchmakingRealtime(invalidate));
  await waitFor(() => expect(liveClient()?.listenerCount('publication')).toBe(1));

  await act(async () => {
    emit('MATCHMAKING_MATCHED', 'event-1');
    emit('MATCHMAKING_MATCHED', 'event-1');
    emit('MATCHMAKING_UNMATCHED', 'event-2');
  });
  await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)); });
  expect(invalidate).toHaveBeenCalledTimes(1);

  await hook.unmount();
  expect(centrifugeState.instances[0].listenerCount('publication')).toBe(0);
  expect(centrifugeState.instances[0].disconnected).toBe(true);
});
