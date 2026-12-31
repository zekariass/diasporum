/**
 * Group info: notification level, the member list (admins first, notes),
 * member actions by role, group settings for admins, Add people, Leave
 * (behind a confirmation) and Report group.
 */
import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import GroupInfoScreen from '@/features/groups/screens/group-info-screen';
import type { GroupDetail, GroupMember, Person } from '@/features/groups/types/group-types';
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
  useIsFocused: () => true,
}));
jest.mock('@/core/session/session-provider', () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: 'u1', email: 'u1@test.com' }, memberships: [], activeCommunityId: null },
  }),
}));

const AUTH = { authenticated: true };
const person = (userId: string, displayName: string): Person => ({ userId, displayName, avatarUrl: null });
const me = person('u1', 'Me Myself');
const hana = person('u2', 'Hana Tesfaye');
const dawit = person('u3', 'Dawit Bekele');
const selam = person('u4', 'Selam Kidane');
const meron = person('u5', 'Meron Alemu');

const member = (p: Person, over: Partial<GroupMember> = {}): GroupMember => ({
  person: p, role: 'MEMBER', status: 'ACTIVE', addedBy: null, invitedBy: null, joinedAt: '2026-11-01T10:00:00Z', ...over,
});

function detail(myRole: 'ADMIN' | 'MEMBER', over: Partial<GroupDetail> = {}): GroupDetail {
  return {
    id: 'g1', name: 'Book club', description: 'Monthly reads', createdAt: '2026-11-01T10:00:00Z', createdBy: hana,
    membersCanAdd: false, adminsOnlySend: false, myRole, notificationLevel: 'ALL',
    myLastReadSeq: 0, memberCount: 3, lastMessageSeq: 4,
    members: [
      member(dawit, { addedBy: hana }),
      member(selam, { status: 'INVITED', invitedBy: hana, joinedAt: null }),
      member(me, { role: myRole, addedBy: hana }),
      member(hana, { role: 'ADMIN' }),
      member(meron, { status: 'INVITED', invitedBy: me, joinedAt: null }),
    ],
    ...over,
  };
}

let current: GroupDetail = detail('ADMIN');

function mockApi() {
  mockClient.get.mockImplementation((path: string) => (path === '/api/v1/groups/g1'
    ? Promise.resolve(current) : Promise.reject(new Error('unexpected GET ' + path))));
  mockClient.post.mockImplementation((path: string) => {
    if (path === '/api/v1/groups/g1/leave') return Promise.resolve(undefined);
    if (path === '/api/v1/groups/g1/report') return Promise.resolve({ id: 'r1' });
    if (path === '/api/v1/conversations') return Promise.resolve({ id: 'conv-9' });
    return Promise.reject(new Error('unexpected POST ' + path));
  });
  mockClient.put.mockResolvedValue(undefined);
  mockClient.patch.mockImplementation((_path: string, body: Partial<GroupDetail>) => Promise.resolve({ ...current, ...body }));
  mockClient.delete.mockResolvedValue(undefined);
}

const mount = async () => {
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <GroupInfoScreen />
    </SafeAreaProvider>,
  );
  await screen.findByText('Book club');
};

const memberRow = (name: string) => screen.getByLabelText(new RegExp(`^${name}, `));

beforeEach(() => {
  jest.clearAllMocks();
  current = detail('ADMIN');
  messagingRealtime.disconnect();
  mockApi();
});
afterEach(() => messagingRealtime.disconnect());

describe('Group info', () => {
  it('lists admins first, then members, then invites, with how each got in', async () => {
    await mount();
    expect(screen.getByText('Group · 3 members · created by Hana Tesfaye')).toBeTruthy();
    expect(screen.getByText('3 members · 2 invited')).toBeTruthy();
    const labels = screen.getAllByLabelText(/^(Hana Tesfaye|You|Dawit Bekele|Selam Kidane|Meron Alemu),/)
      .map((n) => n.props.accessibilityLabel as string);
    expect(labels).toEqual([
      'You, Admin, Added by Hana',
      'Hana Tesfaye, Admin, Created the group',
      'Dawit Bekele, Added by Hana',
      'Selam Kidane, Invited by Hana · not joined yet',
      'Meron Alemu, Invited by you · not joined yet',
    ]);
  });

  it('changes my notification level', async () => {
    await mount();
    await fireEvent.press(screen.getByRole('radio', { name: 'Mentions and replies' }));
    await waitFor(() => expect(mockClient.put).toHaveBeenCalledWith('/api/v1/groups/g1/notifications', { level: 'MENTIONS' }, AUTH));
    expect(screen.getByRole('radio', { name: 'Mentions and replies' }).props.accessibilityState).toMatchObject({ checked: true });
  });

  it('gives admins the member actions: message, profile, make admin, remove', async () => {
    await mount();
    await fireEvent.press(memberRow('Dawit Bekele'));
    expect(screen.getByText('Options for Dawit Bekele')).toBeTruthy();
    expect(screen.getByLabelText('Message')).toBeTruthy();
    expect(screen.getByLabelText('View profile')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Make admin'));
    await waitFor(() => expect(mockClient.put).toHaveBeenCalledWith('/api/v1/groups/g1/members/u3/role', { role: 'ADMIN' }, AUTH));

    await fireEvent.press(memberRow('Dawit Bekele'));
    await fireEvent.press(screen.getByLabelText('Remove from group'));
    expect(screen.getByText('Remove Dawit Bekele from the group?')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Remove from group'));
    await waitFor(() => expect(mockClient.delete).toHaveBeenCalledWith('/api/v1/groups/g1/members/u3', AUTH));

    await fireEvent.press(memberRow('Hana Tesfaye'));
    expect(screen.getByLabelText('Remove as admin')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('View profile'));
    expect(router.push).toHaveBeenCalledWith('/(app)/people/u2');
  });

  it('lets an admin cancel any invite', async () => {
    await mount();
    await fireEvent.press(memberRow('Selam Kidane'));
    expect(screen.queryByLabelText('Make admin')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Cancel invite'));
    await fireEvent.press(screen.getByLabelText('Cancel invite'));
    await waitFor(() => expect(mockClient.delete).toHaveBeenCalledWith('/api/v1/groups/g1/members/u4', AUTH));
  });

  it('gives members only Message and View profile, plus cancelling their own invites', async () => {
    current = detail('MEMBER');
    await mount();
    expect(screen.queryByText('Edit')).toBeNull();
    // Only admins add people unless the group lets members add.
    expect(screen.queryByLabelText('Add people')).toBeNull();
    await fireEvent.press(memberRow('Dawit Bekele'));
    expect(screen.getByLabelText('Message')).toBeTruthy();
    expect(screen.queryByLabelText('Make admin')).toBeNull();
    expect(screen.queryByLabelText('Remove from group')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Message'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/(app)/messages/conv-9'));

    await fireEvent.press(memberRow('Selam Kidane'));
    expect(screen.queryByLabelText('Cancel invite')).toBeNull();
    await fireEvent.press(screen.getByLabelText('View profile'));
    await fireEvent.press(memberRow('Meron Alemu'));
    expect(screen.getByLabelText('Cancel invite')).toBeTruthy();
  });

  it('opens Add people when members may add', async () => {
    current = detail('MEMBER', { membersCanAdd: true });
    await mount();
    await fireEvent.press(screen.getByLabelText('Add people'));
    expect(router.push).toHaveBeenCalledWith('/(app)/groups/g1/add');
  });

  it('lets an admin change the group settings, sending only what changed', async () => {
    await mount();
    await fireEvent.press(screen.getByText('Edit'));
    await fireEvent.press(screen.getByLabelText('Only admins can send'));
    await fireEvent.press(screen.getByText('Save'));
    await waitFor(() => expect(mockClient.patch).toHaveBeenCalledWith('/api/v1/groups/g1', { adminsOnlySend: true }, AUTH));
  });

  it('asks before leaving, then leaves and goes back to the inbox', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await mount();
    await fireEvent.press(screen.getByLabelText('Leave group'));
    expect(alert).toHaveBeenCalledWith('Leave Book club?', expect.stringContaining("You'll stop getting its messages"),
      expect.any(Array));
    expect(mockClient.post).not.toHaveBeenCalledWith('/api/v1/groups/g1/leave', expect.anything(), AUTH);
    const buttons = alert.mock.calls[0][2] as AlertButton[];
    await act(async () => buttons.find((b) => b.style === 'destructive')?.onPress?.());
    await waitFor(() => expect(router.dismissTo).toHaveBeenCalledWith('/(app)/(tabs)/messages'));
    expect(mockClient.post).toHaveBeenCalledWith('/api/v1/groups/g1/leave', {}, AUTH);
    alert.mockRestore();
  });

  it('reports the group', async () => {
    await mount();
    await fireEvent.press(screen.getByLabelText('Report group'));
    await fireEvent.press(screen.getByLabelText('Harassment or bullying'));
    await fireEvent.press(screen.getByLabelText('Send report'));
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledWith('/api/v1/groups/g1/report', { reason: 'HARASSMENT' }, AUTH));
  });
});
