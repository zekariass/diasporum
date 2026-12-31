/**
 * New group: choosing people (what adding each one does, rows that can't be
 * chosen, the chips, the 50-person count and limit), then the name and
 * settings step (the members preview, the Create POST body and the jump to
 * the new thread), and "Add people" to an existing group.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { ApiError } from '@/core/api/api-error';
import ChoosePeopleScreen from '@/features/groups/screens/choose-people-screen';
import NewGroupDetailsScreen from '@/features/groups/screens/new-group-details-screen';
import type { GroupCandidate, GroupMember } from '@/features/groups/types/group-types';
import { newGroupDraft } from '@/features/groups/utils/new-group-draft';
import { messagingRealtime } from '@/features/messaging/services/realtime-service';

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };

jest.mock('@/global.css', () => ({}));
jest.mock('@/core/config/env', () => ({ appConfig: { apiBaseUrl: 'http://localhost:8080' } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('centrifuge');
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
}));
jest.mock('@/core/session/session-provider', () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { me: { id: 'u1', email: 'u1@test.com' }, memberships: [], activeCommunityId: null },
  }),
}));

const person = (userId: string, displayName: string) => ({ userId, displayName, avatarUrl: null });
const hana: GroupCandidate = { person: person('u2', 'Hana Tesfaye'), addMode: 'DIRECT', reason: 'FOLLOWS_YOU' };
const dawit: GroupCandidate = { person: person('u3', 'Dawit Bekele'), addMode: 'INVITE', reason: 'NEEDS_INVITE' };
const yonas: GroupCandidate = { person: person('u4', 'Yonas Haile'), addMode: 'NOT_ALLOWED', reason: 'NOT_ACCEPTING' };

const mount = (ui: React.ReactElement) => render(
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    {ui}
  </SafeAreaProvider>,
);

function mockCandidates(candidates: GroupCandidate[], extra: (path: string) => unknown = () => undefined) {
  mockClient.get.mockImplementation((path: string) => {
    if (path.startsWith('/api/v1/groups/candidates')) return Promise.resolve(candidates);
    const other = extra(path);
    return other !== undefined ? Promise.resolve(other) : Promise.reject(new Error('unexpected ' + path));
  });
  mockClient.post.mockRejectedValue(new Error('no socket in this test'));
}

const row = (name: string) => screen.getByRole('checkbox', { name: new RegExp(`^${name},`) });

beforeEach(() => {
  jest.clearAllMocks();
  newGroupDraft.clear();
  messagingRealtime.disconnect();
});
afterEach(() => messagingRealtime.disconnect());

describe('New group — choose people', () => {
  it('says what adding each person does and disables those who cannot be added', async () => {
    mockCandidates([hana, dawit, yonas]);
    await mount(<ChoosePeopleScreen />);
    expect(await screen.findByLabelText('Hana Tesfaye, Follows you · joins straight away')).toBeTruthy();
    expect(screen.getByLabelText('Dawit Bekele, Gets an invite')).toBeTruthy();
    expect(row('Yonas Haile').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('1 of 50 people')).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith('/api/v1/groups/candidates?limit=50', { authenticated: true });
  });

  it('collects choices in chips, counts you in, and goes on to the details', async () => {
    mockCandidates([hana, dawit, yonas]);
    await mount(<ChoosePeopleScreen />);
    await screen.findByText('Hana Tesfaye');
    await fireEvent.press(row('Hana Tesfaye'));
    await fireEvent.press(row('Dawit Bekele'));
    await fireEvent.press(row('Yonas Haile'));
    expect(screen.getByText('3 of 50 people')).toBeTruthy();
    expect(row('Hana Tesfaye').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByLabelText('Remove Dawit Bekele')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Remove Dawit Bekele'));
    expect(screen.getByText('2 of 50 people')).toBeTruthy();
    await fireEvent.press(row('Dawit Bekele'));

    await fireEvent.press(screen.getByText('Next'));
    expect(router.push).toHaveBeenCalledWith('/(app)/groups/new/details');
    expect(newGroupDraft.get().map((c) => c.person.userId)).toEqual(['u2', 'u3']);
  });

  it('stops at the 50-person limit when adding to a group', async () => {
    const members: GroupMember[] = Array.from({ length: 48 }, (_, i) => ({
      person: person(`m${i}`, `Member ${i}`), role: i === 0 ? 'ADMIN' : 'MEMBER', status: 'ACTIVE',
      addedBy: null, invitedBy: null, joinedAt: null,
    }));
    const selam: GroupCandidate = { person: person('u5', 'Selam Kidane'), addMode: 'DIRECT', reason: 'FOLLOWS_YOU' };
    mockCandidates([hana, dawit, selam], (path) => (path === '/api/v1/groups/g1' ? {
      id: 'g1', name: 'Book club', description: null, createdAt: '2026-11-01T10:00:00Z', createdBy: null,
      membersCanAdd: true, adminsOnlySend: false, myRole: 'MEMBER', notificationLevel: 'ALL',
      myLastReadSeq: 0, memberCount: 48, lastMessageSeq: 0, members,
    } : undefined));
    mockClient.post.mockImplementation((path: string) => (path === '/api/v1/groups/g1/members'
      ? Promise.resolve({ added: ['u2'], invited: ['u3'] }) : Promise.reject(new Error('unexpected ' + path))));
    await mount(<ChoosePeopleScreen groupId="g1" />);
    expect(await screen.findByText('48 of 50 people')).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith('/api/v1/groups/candidates?groupId=g1&limit=50', { authenticated: true });

    await fireEvent.press(row('Hana Tesfaye'));
    await fireEvent.press(row('Dawit Bekele'));
    expect(screen.getByText('50 of 50 people')).toBeTruthy();
    expect(screen.getByText('Groups can have up to 50 people.')).toBeTruthy();
    expect(row('Selam Kidane').props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(screen.getByText('Add'));
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(mockClient.post).toHaveBeenCalledWith('/api/v1/groups/g1/members', { userIds: ['u2', 'u3'] },
      { authenticated: true });
  });
});

describe('New group — name and settings', () => {
  it('previews the members, notes who gets an invite, and creates the group', async () => {
    newGroupDraft.set([hana, dawit]);
    mockClient.post.mockImplementation((path: string) => (path === '/api/v1/groups'
      ? Promise.resolve({ group: { id: 'g-new' }, added: ['u2'], invited: ['u3'] })
      : Promise.reject(new Error('unexpected ' + path))));
    await mount(<NewGroupDetailsScreen />);
    expect(screen.getByText('Members · 3')).toBeTruthy();
    expect(screen.getByText('Dawit gets an invite. They see no messages until they join.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Group name'), '  Book club ');
    await fireEvent.press(screen.getByLabelText('Only admins can send'));
    await fireEvent.press(screen.getByText('Create group'));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(app)/groups/g-new'));
    expect(mockClient.post).toHaveBeenCalledWith('/api/v1/groups', {
      name: 'Book club', membersCanAdd: true, adminsOnlySend: true, memberIds: ['u2', 'u3'],
    }, { authenticated: true });
    expect(newGroupDraft.get()).toEqual([]);
  });

  it('does not create a group without a name and explains a refused create', async () => {
    newGroupDraft.set([hana]);
    mockClient.post.mockRejectedValue(new ApiError({
      code: 'RATE_LIMITED', httpStatus: 429, backendCode: 'GROUP_CREATE_LIMIT',
    } as never));
    await mount(<NewGroupDetailsScreen />);
    await fireEvent.press(screen.getByText('Create group'));
    expect(mockClient.post).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Group name'), 'Runners');
    await fireEvent.press(screen.getByText('Create group'));
    expect(await screen.findByText("You've started a lot of groups today. Try again tomorrow.")).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });
});
