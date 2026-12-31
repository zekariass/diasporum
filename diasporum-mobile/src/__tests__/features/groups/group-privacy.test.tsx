/**
 * Privacy settings: "People I follow can add me to groups without asking"
 * (allowGroupAddByFollowing, on unless the server says otherwise) saves
 * through the privacy endpoint and puts itself back if the server refuses.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ApiError } from '@/core/api/api-error';
import { ContactPrivacySection } from '@/features/settings/components/contact-privacy-section';

const mockClient = { get: jest.fn(), patch: jest.fn() };

jest.mock('@/global.css', () => ({}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = jest.requireActual('react');
    useEffect(() => cb(), [cb]);
  },
}));
jest.mock('@/core/session/session-provider', () => ({
  useSession: () => ({ session: { activeCommunityId: 'c1' }, apiClient: mockClient }),
}));

const LABEL = 'People I follow can add me to groups without asking';
const base = { allowMatchmakingDiscovery: false, allowFollowers: true, allowMessageRequests: true, dmPermission: 'INTERACTED_USERS' };

function mockPrivacy(privacy: Record<string, unknown>) {
  mockClient.get.mockImplementation((path: string) =>
    Promise.resolve(path.endsWith('/privacy-settings') ? privacy : {}));
}

const mount = () => render(
  <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <ContactPrivacySection />
  </SafeAreaProvider>,
);

const toggle = () => screen.getByLabelText(LABEL);
const isOn = () => toggle().props.accessibilityState?.checked ?? toggle().props.value;

beforeEach(() => jest.clearAllMocks());

describe('Group add privacy', () => {
  it('is on by default and turns off through the privacy endpoint', async () => {
    mockPrivacy(base);
    mockClient.patch.mockResolvedValue({});
    await mount();
    await screen.findByText("People I've dealt with");
    expect(isOn()).toBe(true);
    await fireEvent.press(toggle());
    await waitFor(() => expect(mockClient.patch).toHaveBeenCalledWith(
      '/api/v1/me/privacy-settings', { allowGroupAddByFollowing: false }, { authenticated: true }));
    expect(isOn()).toBe(false);
  });

  it('shows the saved value and puts it back when the server refuses', async () => {
    mockPrivacy({ ...base, allowGroupAddByFollowing: false });
    mockClient.patch.mockRejectedValue(new ApiError({ code: 'SERVER_ERROR', httpStatus: 500 } as never));
    await mount();
    await screen.findByText("People I've dealt with");
    expect(isOn()).toBe(false);
    await fireEvent.press(toggle());
    await waitFor(() => expect(mockClient.patch).toHaveBeenCalledWith(
      '/api/v1/me/privacy-settings', { allowGroupAddByFollowing: true }, { authenticated: true }));
    await waitFor(() => expect(isOn()).toBe(false));
  });
});
