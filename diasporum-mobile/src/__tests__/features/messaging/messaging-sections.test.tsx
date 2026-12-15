/**
 * Messages inbox tabs — Social / Marketplace split, source labels, per-tab
 * unread counts, requests entry, per-tab empty states and the header (no
 * drawer hamburger). Session/apiClient and expo-router are mocked; no network.
 */

import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { router } from 'expo-router';

import MessagesScreen, { BusinessInboxScreen } from '@/features/messaging/screens/messages-screen';
import { mergeFirstPage } from '@/features/messaging/hooks/use-conversations';
import {
  formatMessageTime,
  marketplaceKindOf,
  sectionOf,
} from '@/features/messaging/utils/conversation-section';
import type { ConversationView } from '@/features/messaging/types/messaging-types';

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };

jest.mock('@/global.css', () => ({}));
jest.mock('@/core/config/env', () => ({ appConfig: { apiBaseUrl: 'http://localhost:8080' } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('ably');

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

const participant = (id: string, name: string, business = false) => ({
  side: 'B', userId: id, businessAccountId: business ? 'biz-1' : null,
  displayName: name, business, avatarMediaId: null, avatarUrl: null,
  verified: false, publicProfileType: business ? 'SHOP' : 'USER', publicProfileId: id,
});

const conversation = (over: Partial<Record<string, unknown>> = {}): ConversationView => ({
  id: 'conv-1', contextType: 'GENERAL', contextId: null, status: 'ACCEPTED', matched: false,
  self: participant('u1', 'Me'), other: participant('u2', 'Ada Lovelace'),
  lastMessageSeq: 2, lastMessageAt: '2026-11-01T10:00:00Z',
  lastMessagePreview: 'See you then', unreadCount: 0,
  archivedAt: null, mutedUntil: null, pendingRequestId: null,
  pendingRequestDirection: null, createdAt: '2026-10-30T10:00:00Z',
  section: 'SOCIAL', marketplaceKind: null, contextTitle: null, contextSubtitle: null,
  ...over,
} as unknown as ConversationView);

const shopRow = conversation({
  id: 'conv-shop', contextType: 'SHOP_PRODUCT', contextId: 'p1',
  other: participant('u3', 'Selam Crafts', true), unreadCount: 2,
  lastMessagePreview: 'Yes, in stock', section: 'MARKETPLACE', marketplaceKind: 'SHOP',
  contextTitle: 'Handwoven basket',
});
const eventRow = conversation({
  id: 'conv-event', contextType: 'EVENT', contextId: 'e1',
  other: participant('u4', 'Timkat Committee', true),
  lastMessagePreview: 'Doors open at 6', section: 'MARKETPLACE', marketplaceKind: 'EVENT',
  contextTitle: 'Timkat Festival',
});

function mockApi(opts: {
  social?: ConversationView[];
  marketplace?: ConversationView[];
  requests?: unknown[];
  unread?: { SOCIAL: number; MARKETPLACE: number };
} = {}) {
  mockClient.get.mockImplementation((path: string) => {
    if (path.startsWith('/api/v1/conversations/unread-count')) {
      const u = opts.unread ?? { SOCIAL: 0, MARKETPLACE: 0 };
      const total = path.includes('section=MARKETPLACE') ? u.MARKETPLACE : u.SOCIAL;
      return Promise.resolve({ messages: total, pendingRequests: 0, total });
    }
    if (path.startsWith('/api/v1/conversations?')) {
      const items = path.includes('section=MARKETPLACE') ? opts.marketplace ?? [] : opts.social ?? [];
      return Promise.resolve({ items, nextCursor: null });
    }
    if (path.startsWith('/api/v1/message-requests')) return Promise.resolve(opts.requests ?? []);
    return Promise.reject(new Error('unexpected ' + path));
  });
}

async function mount(ui: React.ReactElement) {
  return await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      {ui}
    </SafeAreaProvider>
  );
}

const listCalls = () => mockClient.get.mock.calls
  .map((c: unknown[]) => c[0] as string)
  .filter((p) => p.startsWith('/api/v1/conversations?'));

beforeEach(() => jest.clearAllMocks());

describe('section classification helpers', () => {
  const cases: [string, ConversationView['section'] | undefined, string | null, 'SOCIAL' | 'MARKETPLACE'][] = [
    ['GENERAL', undefined, null, 'SOCIAL'],
    ['COMMUNITY_HELP_POST', undefined, null, 'SOCIAL'],
    ['SHOP', undefined, 'SHOP', 'MARKETPLACE'],
    ['SHOP_PRODUCT', undefined, 'SHOP', 'MARKETPLACE'],
    ['SHOP_ORDER', undefined, 'SHOP', 'MARKETPLACE'],
    ['EVENT', undefined, 'EVENT', 'MARKETPLACE'],
    ['BUSINESS_PROFILE', undefined, 'BUSINESS', 'MARKETPLACE'],
    ['SERVICE_REQUEST', undefined, 'SERVICE', 'MARKETPLACE'],
    ['PROPERTY_LISTING', undefined, 'PROPERTY', 'MARKETPLACE'],
    ['VEHICLE_LISTING', undefined, 'VEHICLE', 'MARKETPLACE'],
    ['JOB_LISTING', undefined, 'JOB', 'MARKETPLACE'],
    ['SPARE_BAG_CONTACT', undefined, 'SPARE_BAG', 'MARKETPLACE'],
  ];
  it.each(cases)('falls back to %s -> kind %s / %s when the server sends no section', (contextType, section, kind, expected) => {
    const c = { contextType, section, marketplaceKind: undefined } as never;
    expect(marketplaceKindOf(c)).toBe(kind);
    expect(sectionOf(c)).toBe(expected);
  });

  it('trusts the backend classification over the context type', () => {
    expect(sectionOf({ contextType: 'GENERAL', section: 'MARKETPLACE', marketplaceKind: 'SHOP' })).toBe('MARKETPLACE');
    expect(marketplaceKindOf({ contextType: 'SHOP', section: 'SOCIAL', marketplaceKind: null })).toBeNull();
  });

  it('formats bubble times as a clock for today and a date otherwise', () => {
    const now = new Date('2026-11-05T12:00:00').getTime();
    expect(formatMessageTime('2026-11-05T09:05:00')).toMatch(/9|09/);
    expect(formatMessageTime('2026-11-05T09:05:00', now)).not.toMatch(/Nov/);
    expect(formatMessageTime('2026-11-01T09:05:00', now)).toMatch(/Nov|11/);
    expect(formatMessageTime('not a date')).toBe('');
  });
});

describe('mergeFirstPage', () => {
  const c = (id: string, at: string) => conversation({ id, lastMessageAt: at, createdAt: at });
  it('keeps already-loaded older pages when page one is revalidated', () => {
    const prev = [c('a', '2026-11-05T10:00:00Z'), c('b', '2026-11-04T10:00:00Z'), c('c', '2026-11-03T10:00:00Z'), c('d', '2026-11-02T10:00:00Z')];
    const fresh = [c('b', '2026-11-05T11:00:00Z'), c('a', '2026-11-05T10:00:00Z')];
    const merged = mergeFirstPage(prev, fresh, 'prev-cursor', 'fresh-cursor');
    expect(merged.items.map((i) => i.id)).toEqual(['b', 'a', 'c', 'd']);
    expect(merged.cursor).toBe('prev-cursor');
  });
  it('takes the fresh page as is when nothing older was loaded', () => {
    const fresh = [c('a', '2026-11-05T10:00:00Z')];
    expect(mergeFirstPage(fresh, fresh, null, null)).toEqual({ items: fresh, cursor: null });
  });
  it('drops a loaded row that vanished from the head (archived elsewhere)', () => {
    const prev = [c('a', '2026-11-05T10:00:00Z'), c('x', '2026-11-05T09:00:00Z'), c('z', '2026-11-01T10:00:00Z')];
    const fresh = [c('a', '2026-11-05T10:00:00Z'), c('y', '2026-11-04T10:00:00Z')];
    expect(mergeFirstPage(prev, fresh, 'p', 'f').items.map((i) => i.id)).toEqual(['a', 'y', 'z']);
  });
});

describe('Messages screen — header', () => {
  it('has no drawer hamburger, only the title and the two tabs', async () => {
    mockApi();
    await mount(<MessagesScreen />);
    expect(await screen.findByText('Messages')).toBeTruthy();
    expect(screen.queryByLabelText('Open navigation menu')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Social' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Marketplace' })).toBeTruthy();
  });

  it('leaves the business inbox header (shared nav component) untouched', async () => {
    mockApi();
    await mount(<BusinessInboxScreen accountId="biz-1" accountName="Selam Crafts" />);
    expect(await screen.findByText('Selam Crafts')).toBeTruthy();
    expect(screen.getByLabelText('Open navigation menu')).toBeTruthy();
  });
});

describe('Messages screen — tabs', () => {
  it('opens on Social and asks the server for the social section without dating', async () => {
    mockApi({ social: [conversation()], marketplace: [shopRow] });
    await mount(<MessagesScreen />);
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
    expect(screen.queryByText('Handwoven basket')).toBeNull();
    const first = listCalls()[0];
    expect(first).toContain('section=SOCIAL');
    expect(first).toContain('excludeMailbox=DATING');
    // The hidden Marketplace tab does not fetch until it is opened.
    expect(listCalls().some((p) => p.includes('section=MARKETPLACE'))).toBe(false);
    expect(screen.getByRole('tab', { name: 'Social', selected: true })).toBeTruthy();
  });

  it('shows marketplace rows with a source chip, context title and no social rows', async () => {
    mockApi({ social: [conversation()], marketplace: [shopRow, eventRow] });
    await mount(<MessagesScreen />);
    await screen.findByText('Ada Lovelace');
    await fireEvent.press(screen.getByRole('tab', { name: 'Marketplace' }));

    expect(await screen.findByText('Selam Crafts')).toBeTruthy();
    expect(screen.queryByText('Ada Lovelace')).toBeNull();
    expect(screen.getByText('Handwoven basket')).toBeTruthy();
    expect(screen.getByText('Timkat Festival')).toBeTruthy();
    const chips = screen.getAllByTestId('source-chip');
    expect(chips).toHaveLength(2);
    expect(within(chips[0]).getByText('Shop')).toBeTruthy();
    expect(within(chips[1]).getByText('Events')).toBeTruthy();
    expect(listCalls().some((p) => p.includes('section=MARKETPLACE'))).toBe(true);
    // Spoken label names the source, the thing and the unread count.
    expect(screen.getByLabelText('Conversation with Selam Crafts, from Shop, Handwoven basket, 2 unread, Yes, in stock')).toBeTruthy();
  });

  it('keeps each tab loaded: switching back does not refetch the social list', async () => {
    mockApi({ social: [conversation()], marketplace: [shopRow] });
    await mount(<MessagesScreen />);
    await screen.findByText('Ada Lovelace');
    await fireEvent.press(screen.getByRole('tab', { name: 'Marketplace' }));
    await screen.findByText('Selam Crafts');
    const socialFetches = () => listCalls().filter((p) => p.includes('section=SOCIAL')).length;
    const before = socialFetches();
    await fireEvent.press(screen.getByRole('tab', { name: 'Social' }));
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
    expect(socialFetches()).toBe(before);
  });

  it('drops rows of the other tab when an older server ignores the section param', async () => {
    mockApi({ social: [conversation(), shopRow], marketplace: [] });
    await mount(<MessagesScreen />);
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
    expect(screen.queryByText('Selam Crafts')).toBeNull();
  });

  it('shows per-tab unread counts on the tabs', async () => {
    mockApi({ social: [conversation()], unread: { SOCIAL: 3, MARKETPLACE: 7 } });
    await mount(<MessagesScreen />);
    await waitFor(() => expect(screen.getByTestId('tab-count-SOCIAL')).toBeTruthy());
    expect(within(screen.getByTestId('tab-count-SOCIAL')).getByText('3')).toBeTruthy();
    expect(within(screen.getByTestId('tab-count-MARKETPLACE')).getByText('7')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Marketplace, 7 unread' })).toBeTruthy();
    const unreadCalls = mockClient.get.mock.calls.map((c: unknown[]) => c[0] as string)
      .filter((p) => p.startsWith('/api/v1/conversations/unread-count'));
    expect(unreadCalls.some((p) => p.includes('section=SOCIAL') && p.includes('excludeMailbox=DATING'))).toBe(true);
    expect(unreadCalls.some((p) => p.includes('section=MARKETPLACE'))).toBe(true);
  });

  it('shows a different empty state per tab', async () => {
    mockApi();
    await mount(<MessagesScreen />);
    expect(await screen.findByText('No social messages yet')).toBeTruthy();
    await fireEvent.press(screen.getByText('Find people'));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith('/(app)/people');

    await fireEvent.press(screen.getByRole('tab', { name: 'Marketplace' }));
    expect(await screen.findByText('No marketplace messages yet')).toBeTruthy();
    expect(screen.queryByText('No social messages yet')).toBeNull();
    await fireEvent.press(screen.getByText('Browse shops'));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith('/(app)/shop');
  });

  it('fetches the visible tab exactly once on open', async () => {
    mockApi({ social: [conversation()] });
    await mount(<MessagesScreen />);
    await screen.findByText('Ada Lovelace');
    expect(listCalls().filter((p) => p.includes('section=SOCIAL'))).toHaveLength(1);
  });
});

describe('Messages screen — message requests (Social)', () => {
  const request = {
    id: 'req-1', conversationId: 'conv-9', status: 'REQUESTED',
    sender: participant('u9', 'Grace Hopper'), recipient: participant('u1', 'Me'),
    initialMessage: 'Saw your post!', createdAt: '2026-11-01T09:00:00Z', respondedAt: null,
  };

  it('keeps pending requests on one entry at the top of Social, with a count', async () => {
    mockApi({ social: [conversation()], requests: [request, { ...request, id: 'req-2' }] });
    await mount(<MessagesScreen />);
    expect(await screen.findByText('Message requests')).toBeTruthy();
    expect(screen.getByText('Grace Hopper and 1 other want to message you')).toBeTruthy();
    expect(within(screen.getByTestId('requests-count')).getByText('2')).toBeTruthy();
  });

  it('does not load requests for the marketplace tab', async () => {
    mockApi({ requests: [request] });
    await mount(<MessagesScreen />);
    await screen.findByText('Message requests');
    const before = mockClient.get.mock.calls.filter((c: unknown[]) => String(c[0]).startsWith('/api/v1/message-requests')).length;
    await fireEvent.press(screen.getByRole('tab', { name: 'Marketplace' }));
    await screen.findByText('No marketplace messages yet');
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    const after = mockClient.get.mock.calls.filter((c: unknown[]) => String(c[0]).startsWith('/api/v1/message-requests')).length;
    expect(after).toBe(before);
    expect(screen.queryByText('Message requests')).toBeNull();
  });

  it('declines from the sheet', async () => {
    mockApi({ requests: [request] });
    mockClient.post.mockResolvedValue({});
    await mount(<MessagesScreen />);
    await fireEvent.press(await screen.findByLabelText('Message requests, 1 pending'));
    await fireEvent.press(await screen.findByLabelText('Decline request from Grace Hopper'));
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledWith(
      '/api/v1/message-requests/req-1/decline', {}, expect.anything()));
  });
});
