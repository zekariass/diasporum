/**
 * Group invite: who invited you and who you know there, the three privacy
 * notes, then Join (into the thread), Decline, or Report and decline, and an
 * invite that is no longer there.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { ApiError } from '@/core/api/api-error';
import GroupInviteScreen from '@/features/groups/screens/group-invite-screen';
import type { GroupInvite } from '@/features/groups/types/group-types';
import { messagingRealtime } from '@/features/messaging/services/realtime-service';

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };

jest.mock('@/global.css', () => ({}));
jest.mock('@/core/config/env', () => ({ appConfig: { apiBaseUrl: 'http://localhost:8080' } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('centrifuge');
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({ id: 'g1' }),
}));
jest.mock('@/core/session/session-provider', () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: 'u1', email: 'u1@test.com' }, memberships: [], activeCommunityId: null },
  }),
}));

const AUTH = { authenticated: true };
const person = (userId: string, displayName: string) => ({ userId, displayName, avatarUrl: null });
const invite: GroupInvite = {
  groupId: 'g1', name: 'Running buddies', description: 'Saturday 10k', memberCount: 6,
  invitedBy: person('u5', 'Selam Kidane'), knownMembers: [person('u2', 'Hana Tesfaye')],
  invitedAt: '2026-11-02T09:00:00Z',
};

let invites: GroupInvite[] = [invite];
let answer: (path: string, body: unknown) => Promise<unknown> = () => Promise.resolve(undefined);

const mount = async () => {
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <GroupInviteScreen />
    </SafeAreaProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  invites = [invite];
  answer = () => Promise.resolve(undefined);
  messagingRealtime.disconnect();
  mockClient.get.mockImplementation((path: string) => (path === '/api/v1/groups/invites'
    ? Promise.resolve(invites) : Promise.reject(new Error('unexpected GET ' + path))));
  mockClient.post.mockImplementation((path: string, body: unknown) => (path.startsWith('/api/v1/groups/g1/invite/')
    ? answer(path, body) : Promise.reject(new Error('unexpected POST ' + path))));
});
afterEach(() => messagingRealtime.disconnect());

describe('Group invite', () => {
  it('shows the group, the inviter, people you know and the privacy notes', async () => {
    await mount();
    expect(await screen.findByText('Running buddies')).toBeTruthy();
    expect(screen.getByText('Group · 6 members')).toBeTruthy();
    expect(screen.getByText('Saturday 10k')).toBeTruthy();
    expect(screen.getByText('Selam Kidane invited you')).toBeTruthy();
    expect(screen.getByText('You know Hana Tesfaye')).toBeTruthy();
    expect(screen.getByText("You can't see the messages until you join.")).toBeTruthy();
    expect(screen.getByText("Selam isn't told if you decline.")).toBeTruthy();
    await fireEvent.press(screen.getByText('Choose who can add you to groups in Settings › Privacy & safety.'));
    expect(router.push).toHaveBeenCalledWith('/(app)/settings/security');
  });

  it('joins and opens the chat', async () => {
    answer = () => Promise.resolve({ id: 'g1' });
    await mount();
    await fireEvent.press(await screen.findByText('Join group'));
    expect(await screen.findByText('You joined Running buddies.')).toBeTruthy();
    expect(mockClient.post).toHaveBeenCalledWith('/api/v1/groups/g1/invite/accept', {}, AUTH);
    await fireEvent.press(screen.getByText('Open the chat'));
    expect(router.replace).toHaveBeenCalledWith('/(app)/groups/g1');
  });

  it('declines without telling the inviter', async () => {
    await mount();
    await fireEvent.press(await screen.findByText('Decline'));
    expect(await screen.findByText("Invite declined. Selam isn't told.")).toBeTruthy();
    expect(mockClient.post).toHaveBeenCalledWith('/api/v1/groups/g1/invite/decline', {}, AUTH);
    await fireEvent.press(screen.getByText('Back to inbox'));
    expect(router.dismissTo).toHaveBeenCalledWith('/(app)/(tabs)/messages');
  });

  it('reports and declines in one go', async () => {
    await mount();
    await fireEvent.press(await screen.findByLabelText('Report and decline'));
    await fireEvent.press(screen.getByLabelText('Spam'));
    await fireEvent.press(screen.getByLabelText('Send report'));
    expect(await screen.findByText("Thanks. We'll review this group. You won't get invites from Selam again.")).toBeTruthy();
    expect(mockClient.post).toHaveBeenCalledWith('/api/v1/groups/g1/invite/decline', { report: true, reason: 'SPAM' }, AUTH);
  });

  it('says when the invite is no longer there', async () => {
    invites = [];
    await mount();
    expect(await screen.findByText('This invite is no longer available')).toBeTruthy();
  });

  it('says so when the invite was withdrawn before answering', async () => {
    answer = () => Promise.reject(new ApiError({ code: 'NOT_FOUND', httpStatus: 404, backendCode: 'INVITE_NOT_FOUND' } as never));
    await mount();
    await fireEvent.press(await screen.findByText('Join group'));
    await waitFor(() => expect(screen.getByText('This invite is no longer available')).toBeTruthy());
  });

  it('explains other refusals and stays on the invite', async () => {
    answer = () => Promise.reject(new ApiError({ code: 'CONFLICT', httpStatus: 409, backendCode: 'GROUP_FULL' } as never));
    await mount();
    await fireEvent.press(await screen.findByText('Join group'));
    expect(await screen.findByText('This group is full. Groups can have up to 50 people.')).toBeTruthy();
    expect(screen.getByText('Join group')).toBeTruthy();
  });
});
