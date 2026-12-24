/**
 * Messages tab — the conversation inbox backed by the messaging module.
 *
 * The personal inbox (`MessagesScreen`) has two tabs under the title:
 *  - Social: member chats, message requests, community help chats;
 *  - Marketplace: shop, event, business and service enquiries, each row
 *    labelled with its source and the product / event / business name.
 * Dating chats keep their own inbox (`InboxScreen` with the DATING filter);
 * business workspaces use `BusinessInboxScreen`. No fake data.
 */

import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { NavLeading } from '@/core/navigation/nav-drawer-button';
import { ThemedView } from '@/components/themed-view';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { RowSkeleton, StateView } from '@/shared/components/screen-states';
import { useConversations } from '../hooks/use-conversations';
import { useInboxUnread } from '../hooks/use-inbox-unread';
import { ConversationRow } from '../components/conversation-row';
import { InboxTabs } from '../components/inbox-tabs';
import { RequestsEntry, RequestsSheet } from '../components/message-requests';
import { sectionOf } from '../utils/conversation-section';
import type {
  ConversationSection,
  MailboxFilter,
} from '../types/messaging-types';
import { t } from '@/core/i18n';

// Module-level so the hook keys on stable values. Dating chats have their own
// inbox, so the Social tab leaves them out (the tab badges add up to the
// tab-bar Messages badge, which also excludes dating).
const SOCIAL_FILTER: MailboxFilter = { section: 'SOCIAL', excludeMailbox: ['DATING'] };
const MARKETPLACE_FILTER: MailboxFilter = { section: 'MARKETPLACE' };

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

/**
 * The list body shared by every inbox: skeleton / error / rows / empty state,
 * the message-requests entry + sheet, pull to refresh and paging.
 */
function ConversationList({ inbox, section, empty }: {
  inbox: ReturnType<typeof useConversations>;
  /** Drops rows of another tab if an older server ignored the section filter. */
  section?: ConversationSection;
  empty: EmptyCopy;
}) {
  const theme = useTheme();
  const [requestsOpen, setRequestsOpen] = useState(false);
  const {
    items, loaded, refreshing, error, requests, actingOnRequest,
    refresh, loadMore, respondToRequest,
  } = inbox;
  const rows = useMemo(
    () => (section ? items.filter((c) => sectionOf(c) === section) : items),
    [items, section],
  );

  // The sheet closes itself once the last request is answered.
  const answer = (requestId: string, accept: boolean) => {
    if (requests.length <= 1) setRequestsOpen(false);
    return respondToRequest(requestId, accept);
  };

  const isEmpty = loaded && rows.length === 0 && requests.length === 0;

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
      <FlatList
        data={rows}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <ConversationRow item={item} />}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh}
            tintColor={theme.brand} colors={[theme.brand]} />
        }
        onEndReached={loadMore}
        onEndReachedThreshold={0.3}
        ListHeaderComponent={
          <RequestsEntry requests={requests} onPress={() => setRequestsOpen(true)} />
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
          ) : undefined
        }
      />
      <RequestsSheet
        visible={requestsOpen && requests.length > 0}
        requests={requests}
        actingOnRequest={actingOnRequest}
        onClose={() => setRequestsOpen(false)}
        onRespond={answer}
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
  /** Replaces the default NavLeading title block (section inboxes bring their own header). */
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
      <StatusBar style="auto" />
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        {header ?? (
          <View style={styles.header}>
            <NavLeading>
              <View>
                <ThemedText style={styles.title}>{title}</ThemedText>
                {subtitle ? (
                  <ThemedText style={styles.headerSub} themeColor="textSecondary">
                    {subtitle}
                  </ThemedText>
                ) : null}
              </View>
            </NavLeading>
          </View>
        )}
        <ConversationList inbox={inbox} empty={empty} />
        {footer}
      </SafeAreaView>
    </ThemedView>
  );
}

/**
 * Personal inbox with Social / Marketplace tabs. Only the visible tab
 * fetches and listens; the other catches up when it is opened. The header
 * has no drawer button — the navigation drawer stays reachable from Home,
 * Discover and the edge swipe.
 */
export default function MessagesScreen() {
  const [section, setSection] = useState<ConversationSection>('SOCIAL');
  const counts = useInboxUnread();
  const social = useConversations(undefined, SOCIAL_FILTER,
    { enabled: section === 'SOCIAL' });
  const marketplace = useConversations(undefined, MARKETPLACE_FILTER,
    { enabled: section === 'MARKETPLACE', requests: false });
  const active = section === 'SOCIAL' ? social : marketplace;
  const { revalidate } = active;
  useFocusEffect(useCallback(() => { revalidate(); }, [revalidate]));

  const socialEmpty: EmptyCopy = {
    title: 'No social messages yet',
    body: 'Message someone from People or their profile, or wait for someone to reach out.',
    actionLabel: 'Find people',
    actionIcon: 'people-outline',
    onAction: () => router.push('/(app)/people' as never),
  };
  const marketplaceEmpty: EmptyCopy = {
    icon: 'storefront-outline',
    title: 'No marketplace messages yet',
    body: 'Chats with sellers, event organisers and businesses show up here.',
    actionLabel: 'Browse shops',
    actionIcon: 'bag-outline',
    onAction: () => router.push('/(app)/shop' as never),
    secondaryLabel: 'Find businesses',
    onSecondary: () => router.push('/(app)/businesses' as never),
  };

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.header}>
          <ThemedText style={styles.title} accessibilityRole="header">{t('tabs.inbox')}</ThemedText>
        </View>
        <View style={styles.tabs}>
          <InboxTabs value={section} onChange={setSection} counts={counts} />
        </View>
        {section === 'SOCIAL' ? (
          <ConversationList key="SOCIAL" inbox={social} section="SOCIAL" empty={socialEmpty} />
        ) : (
          <ConversationList key="MARKETPLACE" inbox={marketplace} section="MARKETPLACE"
            empty={marketplaceEmpty} />
        )}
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
  root: { flex: 1 },
  safeArea: { flex: 1 },
  header: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.three },
  title: { ...TextStyles.largeTitle },
  headerSub: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  tabs: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.three },
  footerError: { textAlign: 'center', padding: Spacing.three, fontSize: 13 },
});
