/**
 * Messages tab — the conversation inbox backed by the messaging module.
 *
 * The personal inbox (`MessagesScreen`) has a search field and filter chips
 * under the title:
 *  - All: every conversation except dating, plus message requests, with
 *    group chats merged in by last activity (see `mergeInboxRows`);
 *  - Unread: the conversations and groups with unread messages, plus requests;
 *  - Groups: the group chats, plus pending group invites;
 *  - Social: member chats, message requests, community help chats;
 *  - Marketplace: shop, event, business and service enquiries, each row
 *    labelled with its source and the product / event / business name.
 * Dating chats keep their own inbox (`InboxScreen` with the DATING filter);
 * business workspaces use `BusinessInboxScreen`. No fake data.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppStatusBar } from '@/shared/components/app-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { RowSkeleton, StateView } from '@/shared/components/screen-states';
import {
  FilterChipRow,
  LargeTitleHeader,
  RoundIconButton,
  SearchPill,
  SectionOverline,
  type FilterChipOption,
} from '@/shared/components/concept-kit';
import { useConversations } from '../hooks/use-conversations';
import { useInboxUnread } from '../hooks/use-inbox-unread';
import { ConversationRow } from '../components/conversation-row';
import { RequestsEntry, RequestsSheet } from '../components/message-requests';
import { sectionOf } from '../utils/conversation-section';
import type {
  ConversationSection,
  ConversationView,
  MailboxFilter,
} from '../types/messaging-types';
import { t } from '@/core/i18n';
import { FEATURE_FLAGS } from '@/core/config/feature-flags';
import { useSession } from '@/core/session/session-provider';
import { GroupRow } from '@/features/groups/components/group-row';
import { NewChatSheet } from '@/features/groups/components/new-chat-sheet';
import { useGroupInvites, useGroups } from '@/features/groups/hooks/use-groups';
import { lastMessagePreview } from '@/features/groups/utils/group-text';
import {
  groupMatches,
  groupsBadgeCount,
  mergeInboxRows,
  type InboxRow,
} from '@/features/groups/utils/inbox-merge';
import type { GroupInvite, GroupSummary } from '@/features/groups/types/group-types';

// Module-level so the hook keys on stable values. Dating chats have their own
// inbox, so All and Social leave them out (the chip counts match the tab-bar
// Messages badge, which also excludes dating).
const SOCIAL_FILTER: MailboxFilter = { section: 'SOCIAL', excludeMailbox: ['DATING'] };
const MARKETPLACE_FILTER: MailboxFilter = { section: 'MARKETPLACE' };
const ALL_FILTER: MailboxFilter = { excludeMailbox: ['DATING'] };
/** While searching or showing Unread: page until this many rows match… */
const SCAN_TARGET_ROWS = 12;
/** …or this many conversations are loaded. */
const SCAN_MAX_ITEMS = 200;

type EmptyCopy = {
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  body: string;
  actionLabel?: string;
  actionIcon?: React.ComponentProps<typeof Ionicons>['name'];
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
};

const openInvite = (groupId: string) =>
  router.push(`/(app)/groups/invite/${groupId}` as never);

/**
 * The list body shared by every inbox: skeleton / error / rows / empty state,
 * the message-requests entry + sheet, pull to refresh and paging. The
 * personal inbox passes its groups (already narrowed by chip and search) and
 * pending group invites; groups are merged into the DM rows by activity.
 */
function ConversationList({ inbox, section, empty, rowFilter, sectionLabel, hideRequests = false,
    groups = NO_GROUPS, invites = NO_INVITES, viewerId = '', onRefreshGroups }: {
  inbox: ReturnType<typeof useConversations>;
  /** Drops rows of another tab if an older server ignored the section filter. */
  section?: ConversationSection;
  empty: EmptyCopy;
  /** Client-side narrowing of the loaded rows (search, Unread). */
  rowFilter?: (c: ConversationView) => boolean;
  /** Overline above the rows (personal inbox only). */
  sectionLabel?: string;
  /** Hides the requests entry (while searching). */
  hideRequests?: boolean;
  groups?: GroupSummary[];
  invites?: GroupInvite[];
  viewerId?: string;
  onRefreshGroups?: () => void;
}) {
  const theme = useTheme();
  const [requestsOpen, setRequestsOpen] = useState(false);
  const {
    items, loaded, refreshing, error, requests, actingOnRequest, hasMore, loadingMore,
    refresh, loadMore, respondToRequest,
  } = inbox;
  const dmRows = useMemo(
    () => items.filter((c) => (!section || sectionOf(c) === section) && (!rowFilter || rowFilter(c))),
    [items, section, rowFilter],
  );
  const rows = useMemo(() => mergeInboxRows(dmRows, groups, hasMore), [dmRows, groups, hasMore]);

  // Search and Unread only see loaded pages, and a page with no matches never
  // reaches the list end to page further. While narrowing, keep fetching older
  // pages until a screenful matches (capped, so a rare match can't drain the
  // whole history).
  const scanning = !!rowFilter && hasMore && !error
    && rows.length < SCAN_TARGET_ROWS && items.length < SCAN_MAX_ITEMS;
  useEffect(() => {
    if (scanning && loaded && !loadingMore) loadMore();
  }, [scanning, loaded, loadingMore, loadMore]);

  // The sheet closes itself once the last request is answered.
  const answer = (requestId: string, accept: boolean) => {
    if (requests.length <= 1) setRequestsOpen(false);
    return respondToRequest(requestId, accept);
  };

  const shownRequests = hideRequests ? [] : requests;
  const shownInvites = hideRequests ? NO_INVITES : invites;
  const isEmpty = loaded && rows.length === 0 && shownRequests.length === 0
    && shownInvites.length === 0 && !scanning;
  const openRequests = () => {
    // A lone invite opens straight away; otherwise the sheet lists them all.
    if (shownRequests.length === 0 && shownInvites.length === 1) openInvite(shownInvites[0].groupId);
    else setRequestsOpen(true);
  };
  const pullToRefresh = () => {
    refresh();
    onRefreshGroups?.();
  };

  if (!loaded && items.length === 0 && !error) {
    return <RowSkeleton rows={7} avatarSize={48} label="Loading conversations" />;
  }
  if (error && items.length === 0) {
    return (
      <StateView
        icon="cloud-offline-outline"
        tone="error"
        title="Couldn't load messages"
        body={error}
        actionLabel="Try again"
        actionIcon="refresh"
        onAction={refresh}
      />
    );
  }
  return (
    <>
      <FlatList<InboxRow>
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item: row }) => row.kind === 'group'
          ? <GroupRow group={row.group} viewerId={viewerId} />
          : <ConversationRow item={row.conversation} />}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={pullToRefresh}
            tintColor={theme.brand} colors={[theme.brand]} />
        }
        onEndReached={loadMore}
        onEndReachedThreshold={0.3}
        ListHeaderComponent={
          <>
            <RequestsEntry requests={shownRequests} invites={shownInvites} onPress={openRequests} />
            {sectionLabel && rows.length > 0 ? <SectionOverline>{sectionLabel}</SectionOverline> : null}
          </>
        }
        ListEmptyComponent={
          isEmpty ? (
            <StateView
              icon={empty.icon ?? 'chatbubbles-outline'}
              tone="primary"
              title={empty.title}
              body={empty.body}
              actionLabel={empty.actionLabel}
              actionIcon={empty.actionIcon}
              onAction={empty.onAction}
              secondaryLabel={empty.secondaryLabel}
              onSecondary={empty.onSecondary}
            />
          ) : undefined
        }
        ListFooterComponent={
          rows.length > 0 && error ? (
            <ThemedText style={styles.footerError} themeColor="error">
              {error}
            </ThemedText>
          ) : scanning ? (
            <ActivityIndicator color={theme.brand} style={styles.scanning}
              accessibilityLabel="Looking through older conversations" />
          ) : undefined
        }
      />
      <RequestsSheet
        visible={requestsOpen && requests.length + shownInvites.length > 0}
        requests={requests}
        invites={shownInvites}
        actingOnRequest={actingOnRequest}
        onClose={() => setRequestsOpen(false)}
        onRespond={answer}
        onOpenInvite={(groupId) => {
          setRequestsOpen(false);
          openInvite(groupId);
        }}
      />
    </>
  );
}

const NO_GROUPS: GroupSummary[] = [];
const NO_INVITES: GroupInvite[] = [];

/** The Groups chip: every group chat, newest activity first, and the invites. */
function GroupList({ groups, invites, viewerId, loaded, empty, onRefresh }: {
  groups: GroupSummary[];
  invites: GroupInvite[];
  viewerId: string;
  loaded: boolean;
  empty: EmptyCopy;
  onRefresh: () => Promise<void>;
}) {
  const theme = useTheme();
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  if (!loaded) return <RowSkeleton rows={5} avatarSize={48} label="Loading groups" />;
  const pull = async () => {
    setRefreshing(true);
    try { await onRefresh(); } finally { setRefreshing(false); }
  };
  return (
    <>
      <FlatList
        data={groups}
        keyExtractor={(g) => g.id}
        renderItem={({ item }) => <GroupRow group={item} viewerId={viewerId} />}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void pull()}
            tintColor={theme.brand} colors={[theme.brand]} />
        }
        ListHeaderComponent={
          <>
            <RequestsEntry requests={[]} invites={invites} onPress={() => {
              if (invites.length === 1) openInvite(invites[0].groupId);
              else setRequestsOpen(true);
            }} />
            {groups.length > 0 ? <SectionOverline>Recent</SectionOverline> : null}
          </>
        }
        ListEmptyComponent={invites.length === 0 ? (
          <StateView
            icon={empty.icon ?? 'people-outline'}
            tone="primary"
            title={empty.title}
            body={empty.body}
            actionLabel={empty.actionLabel}
            actionIcon={empty.actionIcon}
            onAction={empty.onAction}
            secondaryLabel={empty.secondaryLabel}
            onSecondary={empty.onSecondary}
          />
        ) : undefined}
      />
      <RequestsSheet
        visible={requestsOpen && invites.length > 0}
        requests={[]}
        invites={invites}
        actingOnRequest={null}
        onClose={() => setRequestsOpen(false)}
        onRespond={() => {}}
        onOpenInvite={(groupId) => {
          setRequestsOpen(false);
          openInvite(groupId);
        }}
      />
    </>
  );
}

/**
 * Flat conversation inbox — a business workspace's inbox
 * (`businessAccountId`) or a section mailbox (`filter` — e.g. the dating
 * inbox shows DATING only). The backend scopes business-filtered lists to
 * messaging-capable members only.
 */
export function InboxScreen({ businessAccountId, filter, title, subtitle,
    header, footer, emptyState }: {
  businessAccountId?: string;
  /** Derived-mailbox filter applied server-side to list + requests. */
  filter?: MailboxFilter;
  title: string;
  subtitle?: string;
  /** Replaces the default title block (section inboxes bring their own header). */
  header?: React.ReactNode;
  /** Pinned below the list — e.g. the dating bottom navigation. */
  footer?: React.ReactNode;
  /** Empty-state copy/action override for section inboxes. */
  emptyState?: EmptyCopy;
}) {
  const inbox = useConversations(businessAccountId, filter);
  const { revalidate } = inbox;
  useFocusEffect(useCallback(() => { revalidate(); }, [revalidate]));

  const empty: EmptyCopy = emptyState ?? (businessAccountId
    ? {
      title: 'No enquiries yet',
      body: 'When customers message this business, their conversations appear here.',
    }
    : {
      title: 'No conversations yet',
      body: 'Message someone from People or their profile, or wait for someone to reach out.',
    });

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        {header ?? (
          <View style={styles.header}>
              <View>
                <ThemedText style={styles.title}>{title}</ThemedText>
                {subtitle ? (
                  <ThemedText style={styles.headerSub} themeColor="textSecondary">
                    {subtitle}
                  </ThemedText>
                ) : null}
              </View>
          </View>
        )}
        <ConversationList inbox={inbox} empty={empty} />
        {footer}
      </SafeAreaView>
    </ThemedView>
  );
}

type InboxChip = 'ALL' | 'UNREAD' | 'GROUPS' | 'SOCIAL' | 'MARKETPLACE';

/** Case-insensitive match on who, what it is about and the last line. */
function matchesQuery(c: ConversationView, query: string): boolean {
  return [c.other.displayName, c.contextTitle, c.lastMessagePreview]
    .some((field) => field?.toLocaleLowerCase().includes(query));
}

/**
 * Personal inbox: search plus All / Unread / Social / Marketplace filter
 * chips. All and Unread share one list (everything but dating — Unread keeps
 * the rows with unread messages); Social and Marketplace ask the server for
 * their section. Only the visible list fetches and listens; the others catch
 * up when opened. The header has no drawer button — the navigation drawer
 * stays reachable from Home, Discover and the edge swipe.
 */
export default function MessagesScreen() {
  const [chip, setChip] = useState<InboxChip>('ALL');
  const [query, setQuery] = useState('');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const { session } = useSession();
  const viewerId = session?.me.id ?? '';
  const counts = useInboxUnread();
  const groupsOn = FEATURE_FLAGS.groupChats;
  const { groups, loaded: groupsLoaded, refresh: refreshGroups } = useGroups();
  const { invites, refresh: refreshInvites } = useGroupInvites();
  const groupCount = groupsBadgeCount(groups, invites);
  const all = useConversations(undefined, ALL_FILTER,
    { enabled: chip === 'ALL' || chip === 'UNREAD' });
  const social = useConversations(undefined, SOCIAL_FILTER,
    { enabled: chip === 'SOCIAL' });
  const marketplace = useConversations(undefined, MARKETPLACE_FILTER,
    { enabled: chip === 'MARKETPLACE', requests: false });
  const active = chip === 'SOCIAL' ? social : chip === 'MARKETPLACE' ? marketplace : all;
  const { revalidate } = active;
  useFocusEffect(useCallback(() => {
    revalidate();
    void refreshGroups();
    void refreshInvites();
  }, [revalidate, refreshGroups, refreshInvites]));
  const refreshAllGroups = useCallback(
    () => Promise.all([refreshGroups(), refreshInvites()]).then(() => undefined),
    [refreshGroups, refreshInvites]);

  const options: FilterChipOption<InboxChip>[] = [
    { value: 'ALL', label: 'All' },
    { value: 'UNREAD', label: 'Unread', count: counts.SOCIAL + counts.MARKETPLACE + groupCount },
    ...(groupsOn ? [{ value: 'GROUPS' as const, label: t('groups.chip'), count: groupCount }] : []),
    { value: 'SOCIAL', label: 'Social', count: counts.SOCIAL },
    { value: 'MARKETPLACE', label: 'Marketplace', count: counts.MARKETPLACE },
  ];

  const needle = query.trim().toLocaleLowerCase();
  const rowFilter = useMemo(() => {
    if (!needle && chip !== 'UNREAD') return undefined;
    return (c: ConversationView) => (chip !== 'UNREAD' || c.unreadCount > 0)
      && (!needle || matchesQuery(c, needle));
  }, [chip, needle]);
  const shownGroups = useMemo(() => groups.filter((g) => (chip !== 'UNREAD' || g.unreadCount > 0)
    && (!needle || groupMatches(g, needle, lastMessagePreview(g.lastMessage, viewerId)))),
  [groups, chip, needle, viewerId]);

  const findPeople = () => router.push('/(app)/people' as never);
  const newGroup = () => router.push('/(app)/groups/new' as never);
  const empty: EmptyCopy = needle
    ? {
      icon: 'search-outline',
      title: 'No matching conversations',
      body: `Nothing in your inbox matches "${query.trim()}".`,
      secondaryLabel: 'Clear search',
      onSecondary: () => setQuery(''),
    }
    : chip === 'UNREAD'
      ? {
        icon: 'checkmark-done-outline',
        title: 'No unread messages',
        body: "You're all caught up.",
        secondaryLabel: 'Show all',
        onSecondary: () => setChip('ALL'),
      }
      : chip === 'GROUPS'
        ? {
          icon: 'people-outline',
          title: t('groups.noGroupsTitle'),
          body: t('groups.noGroupsBody'),
          actionLabel: t('groups.newGroup'),
          actionIcon: 'add',
          onAction: newGroup,
        }
      : chip === 'MARKETPLACE'
        ? {
          icon: 'storefront-outline',
          title: 'No marketplace messages yet',
          body: 'Chats with sellers, event organisers and businesses show up here.',
          actionLabel: 'Browse shops',
          actionIcon: 'bag-outline',
          onAction: () => router.push('/(app)/shop' as never),
          secondaryLabel: 'Find businesses',
          onSecondary: () => router.push('/(app)/businesses' as never),
        }
        : {
          title: chip === 'SOCIAL' ? 'No social messages yet' : 'No conversations yet',
          body: 'Message someone from People or their profile, or wait for someone to reach out.',
          actionLabel: 'Find people',
          actionIcon: 'people-outline',
          onAction: findPeople,
        };

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <LargeTitleHeader
          title={t('tabs.inbox')}
          actions={groupsOn
            ? <RoundIconButton icon="add" label={t('groups.newChat')} onPress={() => setNewChatOpen(true)} />
            : <RoundIconButton icon="add" label="New message" onPress={findPeople} />}
        />
        <View style={styles.search}>
          <SearchPill placeholder="Search conversations" value={query} onChangeText={setQuery} />
        </View>
        <View style={styles.chips}>
          <FilterChipRow options={options} value={chip} onChange={setChip} />
        </View>
        {chip === 'SOCIAL' ? (
          <ConversationList key="SOCIAL" inbox={social} section="SOCIAL" empty={empty}
            rowFilter={rowFilter} sectionLabel="Recent" hideRequests={!!needle} />
        ) : chip === 'MARKETPLACE' ? (
          <ConversationList key="MARKETPLACE" inbox={marketplace} section="MARKETPLACE"
            empty={empty} rowFilter={rowFilter} sectionLabel="Recent" />
        ) : chip === 'GROUPS' ? (
          <GroupList key="GROUPS" groups={shownGroups} invites={needle ? NO_INVITES : invites}
            viewerId={viewerId} loaded={groupsLoaded} empty={empty} onRefresh={refreshAllGroups} />
        ) : (
          <ConversationList key="ALL" inbox={all} empty={empty} rowFilter={rowFilter}
            sectionLabel={chip === 'UNREAD' ? 'Unread' : 'Recent'} hideRequests={!!needle}
            groups={shownGroups} invites={invites} viewerId={viewerId}
            onRefreshGroups={() => void refreshAllGroups()} />
        )}
        {groupsOn ? (
          <NewChatSheet visible={newChatOpen} onClose={() => setNewChatOpen(false)}
            onNewMessage={findPeople} onNewGroup={newGroup} />
        ) : null}
      </SafeAreaView>
    </ThemedView>
  );
}

/**
 * Business workspace inbox — only the conversations where this Business
 * Account is a side; customers appear under their personal identity.
 */
export function BusinessInboxScreen({ accountId, accountName }: {
  accountId: string;
  accountName?: string;
}) {
  return (
    <InboxScreen
      businessAccountId={accountId}
      title={accountName ? `${accountName}` : 'Business inbox'}
      subtitle="Business inbox"
    />
  );
}

const styles = StyleSheet.create({
  scanning: { paddingVertical: 24 },
  root: { flex: 1 },
  safeArea: { flex: 1 },
  header: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.three },
  title: { ...TextStyles.largeTitle },
  headerSub: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  search: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  chips: { paddingBottom: Spacing.one },
  footerError: { textAlign: 'center', padding: Spacing.three, fontSize: 13 },
});
