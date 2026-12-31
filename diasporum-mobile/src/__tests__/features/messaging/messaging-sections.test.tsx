/**
 * Messages inbox — All / Unread / Social / Marketplace filter chips, search,
 * source labels, unread counts on the chips, requests entry, per-chip empty
 * states and the header (no drawer hamburger, a new-message button).
 * Session/apiClient and expo-router are mocked; no network.
 */

import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { router } from 'expo-router';

import MessagesScreen, { BusinessInboxScreen } from '@/features/messaging/screens/messages-screen';
import { mergeFirstPage } from '@/features/messaging/hooks/use-conversations';
import {
  formatClockTime,
  marketplaceKindOf,
  sectionOf,
} from '@/features/messaging/utils/conversation-section';
import type { ConversationView } from '@/features/messaging/types/messaging-types';

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };

jest.mock('@/global.css', () => ({}));
jest.mock('@/core/config/env', () => ({ appConfig: { apiBaseUrl: 'http://localhost:8080' } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('centrifuge');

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
      const social = opts.social ?? [];
      const marketplace = opts.marketplace ?? [];
      const items = path.includes('section=MARKETPLACE') ? marketplace
        : path.includes('section=SOCIAL') ? social : [...social, ...marketplace];
      return Promise.resolve({ items, nextCursor: null });
    }
    if (path.startsWith('/api/v1/message-requests')) return Promise.resolve(opts.requests ?? []);
    if (path === '/api/v1/groups' || path === '/api/v1/groups/invites') return Promise.resolve([]);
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

  it('formats bubble times as a clock, leaving the date to day separators', () => {
    expect(formatClockTime('2026-11-05T09:05:00')).toMatch(/9|09/);
    expect(formatClockTime('2026-11-01T09:05:00')).not.toMatch(/Nov/);
    expect(formatClockTime('not a date')).toBe('');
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
  it('has no drawer hamburger: the title, a new-chat button, search and the filter chips', async () => {
    mockApi();
    await mount(<MessagesScreen />);
    expect(await screen.findByText('Inbox')).toBeTruthy();
    expect(screen.queryByLabelText('Open navigation menu')).toBeNull();
    expect(screen.getByLabelText('Search conversations')).toBeTruthy();
    for (const name of ['All', 'Unread', 'Groups', 'Social', 'Marketplace']) {
      expect(screen.getByRole('tab', { name })).toBeTruthy();
    }
    // "+" opens a sheet: a one-to-one message or a new group.
    await fireEvent.press(screen.getByLabelText('New chat'));
    await fireEvent.press(await screen.findByText('New message'));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith('/(app)/people');
  });

  it('gives the business inbox its title and no hamburger either', async () => {
    mockApi();
    await mount(<BusinessInboxScreen accountId="biz-1" accountName="Selam Crafts" />);
    expect(await screen.findByText('Selam Crafts')).toBeTruthy();
    expect(screen.queryByLabelText('Open navigation menu')).toBeNull();
  });
});

const unreadSocial = conversation({ id: 'conv-unread', other: participant('u5', 'Liya Bekele'), unreadCount: 4,
  lastMessagePreview: 'Are you coming?' });

describe('Messages screen — filter chips', () => {
  it('opens on All: one list of everything but dating', async () => {
    mockApi({ social: [conversation()], marketplace: [shopRow] });
    await mount(<MessagesScreen />);
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
    expect(screen.getByText('Selam Crafts')).toBeTruthy();
    expect(screen.getByText('RECENT')).toBeTruthy();
    const first = listCalls()[0];
    expect(first).toContain('excludeMailbox=DATING');
    expect(first).not.toContain('section=');
    // The hidden Social / Marketplace lists do not fetch until opened.
    expect(listCalls().some((p) => p.includes('section='))).toBe(false);
    expect(screen.getByRole('tab', { name: 'All', selected: true })).toBeTruthy();
  });

  it('Social asks the server for the social section without dating', async () => {
    mockApi({ social: [conversation()], marketplace: [shopRow] });
    await mount(<MessagesScreen />);
    await screen.findByText('Selam Crafts');
    await fireEvent.press(screen.getByRole('tab', { name: 'Social' }));
    await waitFor(() => expect(screen.queryByText('Selam Crafts')).toBeNull());
    expect(screen.getByText('Ada Lovelace')).toBeTruthy();
    const social = listCalls().find((p) => p.includes('section=SOCIAL'));
    expect(social).toContain('excludeMailbox=DATING');
  });

  it('shows marketplace rows with a source chip, context title and no social rows', async () => {
    mockApi({ social: [conversation()], marketplace: [shopRow, eventRow] });
    await mount(<MessagesScreen />);
    await screen.findByText('Ada Lovelace');
    await fireEvent.press(screen.getByRole('tab', { name: 'Marketplace' }));

    await waitFor(() => expect(screen.queryByText('Ada Lovelace')).toBeNull());
    expect(screen.getByText('Selam Crafts')).toBeTruthy();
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

  it('Unread keeps only the conversations with unread messages, without another fetch', async () => {
    mockApi({ social: [conversation(), unreadSocial], marketplace: [shopRow, eventRow] });
    await mount(<MessagesScreen />);
    await screen.findByText('Ada Lovelace');
    const before = listCalls().length;
    await fireEvent.press(screen.getByRole('tab', { name: 'Unread' }));
    await waitFor(() => expect(screen.queryByText('Ada Lovelace')).toBeNull());
    expect(screen.getByText('Liya Bekele')).toBeTruthy();
    expect(screen.getByText('Selam Crafts')).toBeTruthy();
    expect(screen.queryByText('Timkat Committee')).toBeNull();
    expect(listCalls().length).toBe(before);
  });

  it('Unread with nothing unread says so and offers All', async () => {
    mockApi({ social: [conversation()] });
    await mount(<MessagesScreen />);
    await screen.findByText('Ada Lovelace');
    await fireEvent.press(screen.getByRole('tab', { name: 'Unread' }));
    expect(await screen.findByText('No unread messages')).toBeTruthy();
    await fireEvent.press(screen.getByText('Show all'));
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
  });

  it('keeps each list loaded: switching back does not refetch', async () => {
    mockApi({ social: [conversation()], marketplace: [shopRow] });
    await mount(<MessagesScreen />);
    await screen.findByText('Ada Lovelace');
    await fireEvent.press(screen.getByRole('tab', { name: 'Marketplace' }));
    await waitFor(() => expect(screen.queryByText('Ada Lovelace')).toBeNull());
    const allFetches = () => listCalls().filter((p) => !p.includes('section=')).length;
    const before = allFetches();
    await fireEvent.press(screen.getByRole('tab', { name: 'All' }));
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
    expect(allFetches()).toBe(before);
  });

  it('drops rows of the other section when an older server ignores the section param', async () => {
    mockClient.get.mockImplementation((path: string) => {
      if (path.startsWith('/api/v1/conversations/unread-count')) {
        return Promise.resolve({ messages: 0, pendingRequests: 0, total: 0 });
      }
      if (path.startsWith('/api/v1/conversations?')) {
        return Promise.resolve({ items: [conversation(), shopRow], nextCursor: null });
      }
      if (path.startsWith('/api/v1/message-requests')) return Promise.resolve([]);
      return Promise.reject(new Error('unexpected ' + path));
    });
    await mount(<MessagesScreen />);
    await screen.findByText('Selam Crafts');
    await fireEvent.press(screen.getByRole('tab', { name: 'Social' }));
    await waitFor(() => expect(screen.queryByText('Selam Crafts')).toBeNull());
    expect(screen.getByText('Ada Lovelace')).toBeTruthy();
  });

  it('shows the unread counts on the chips', async () => {
    mockApi({ social: [conversation()], unread: { SOCIAL: 3, MARKETPLACE: 7 } });
    await mount(<MessagesScreen />);
    expect(await screen.findByRole('tab', { name: 'Unread · 10' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Social · 3' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Marketplace · 7' })).toBeTruthy();
    const unreadCalls = mockClient.get.mock.calls.map((c: unknown[]) => c[0] as string)
      .filter((p) => p.startsWith('/api/v1/conversations/unread-count'));
    expect(unreadCalls.some((p) => p.includes('section=SOCIAL') && p.includes('excludeMailbox=DATING'))).toBe(true);
    expect(unreadCalls.some((p) => p.includes('section=MARKETPLACE'))).toBe(true);
  });

  it('shows a different empty state per chip', async () => {
    mockApi();
    await mount(<MessagesScreen />);
    expect(await screen.findByText('No conversations yet')).toBeTruthy();
    await fireEvent.press(screen.getByText('Find people'));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith('/(app)/people');

    await fireEvent.press(screen.getByRole('tab', { name: 'Social' }));
    expect(await screen.findByText('No social messages yet')).toBeTruthy();

    await fireEvent.press(screen.getByRole('tab', { name: 'Marketplace' }));
    expect(await screen.findByText('No marketplace messages yet')).toBeTruthy();
    expect(screen.queryByText('No social messages yet')).toBeNull();
    await fireEvent.press(screen.getByText('Browse shops'));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith('/(app)/shop');
  });

  it('fetches the visible list exactly once on open', async () => {
    mockApi({ social: [conversation()] });
    await mount(<MessagesScreen />);
    await screen.findByText('Ada Lovelace');
    expect(listCalls()).toHaveLength(1);
  });
});

describe('Messages screen — search', () => {
  it('narrows the loaded conversations by name, context title or last message', async () => {
    mockApi({ social: [conversation(), unreadSocial], marketplace: [shopRow] });
    await mount(<MessagesScreen />);
    await screen.findByText('Ada Lovelace');
    await fireEvent.changeText(screen.getByLabelText('Search conversations'), 'basket');
    await waitFor(() => expect(screen.queryByText('Ada Lovelace')).toBeNull());
    expect(screen.getByText('Selam Crafts')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Search conversations'), 'LIYA');
    expect(await screen.findByText('Liya Bekele')).toBeTruthy();
    expect(screen.queryByText('Selam Crafts')).toBeNull();
  });

  it('says when nothing matches and clears the search', async () => {
    mockApi({ social: [conversation()] });
    await mount(<MessagesScreen />);
    await screen.findByText('Ada Lovelace');
    await fireEvent.changeText(screen.getByLabelText('Search conversations'), 'zzz');
    expect(await screen.findByText('No matching conversations')).toBeTruthy();
    await fireEvent.press(screen.getByText('Clear search'));
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
  });
});

describe('Messages screen — search beyond the first page', () => {
  it('pages older conversations while searching until something matches', async () => {
    mockApi();
    const base = mockClient.get.getMockImplementation() as (p: string) => Promise<unknown>;
    mockClient.get.mockImplementation((path: string) => {
      if (path.startsWith('/api/v1/conversations?')) {
        return Promise.resolve(path.includes('cursor=page-2')
          ? { items: [shopRow], nextCursor: null }
          : { items: [conversation()], nextCursor: 'page-2' });
      }
      return base(path);
    });
    await mount(<MessagesScreen />);
    await screen.findByText('Ada Lovelace');
    await fireEvent.changeText(screen.getByLabelText('Search conversations'), 'basket');
    expect(await screen.findByText('Selam Crafts')).toBeTruthy();
    expect(screen.queryByText('No matching conversations')).toBeNull();
    expect(listCalls().some((p) => p.includes('cursor=page-2'))).toBe(true);
  });
});

describe('Messages screen — message requests', () => {
  const request = {
    id: 'req-1', conversationId: 'conv-9', status: 'REQUESTED',
    sender: participant('u9', 'Grace Hopper'), recipient: participant('u1', 'Me'),
    initialMessage: 'Saw your post!', createdAt: '2026-11-01T09:00:00Z', respondedAt: null,
  };

  it('keeps pending requests on one entry at the top of the inbox, with a count', async () => {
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
