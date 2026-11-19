/**
 * Messages tab — real conversation inbox backed by the messaging module.
 * Shows incoming message requests (accept/decline) above the conversation
 * list; conversations render unread badges, pending-request labels and the
 * last-message preview. No fake data.
 */

import React from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { NavLeading } from "@/core/navigation/nav-drawer-button";
import { ThemedView } from '@/components/themed-view';
import { useTheme } from '@/hooks/use-theme';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { MatchedBadge } from '@/shared/components/matched-badge';
import { CountBadge, RowSkeleton, StateView } from '@/shared/components/screen-states';
import { BrandColors } from '@/shared/theme/colors';
import { useConversations } from '../hooks/use-conversations';
import { timeAgo } from '@/features/feed/utils/time-ago';
import type {
  ConversationView,
  MessageRequestView,
} from '../types/messaging-types';

function Avatar({ name, business }: { name: string; business: boolean }) {
  const theme = useTheme();
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  return (
    <View style={[styles.avatar, { backgroundColor: business ? theme.primarySurface : theme.backgroundElement }]}>
      {business ? (
        <Ionicons name="storefront-outline" size={20} color={theme.primary} />
      ) : (
        <ThemedText style={[styles.avatarText, { color: theme.textSecondary }]}>
          {initial}
        </ThemedText>
      )}
    </View>
  );
}

function ConversationRow({ item }: { item: ConversationView }) {
  const theme = useTheme();
  const pending = item.status === 'REQUESTED';
  const label = pending
    ? item.pendingRequestDirection === 'OUTGOING' ? 'Request sent' : 'Message request'
    : item.lastMessagePreview ?? 'No messages yet';
  const when = item.lastMessageAt ?? item.createdAt;
  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.border },
        pressed && { backgroundColor: theme.backgroundElement },
      ]}
      onPress={() => router.push(`/messages/${item.id}` as never)}
      accessibilityRole="button"
      accessibilityLabel={`Conversation with ${item.other.displayName}`}
    >
      <Avatar name={item.other.displayName} business={item.other.business} />
      <View style={styles.rowBody}>
        <View style={styles.rowTop}>
          <ThemedText
            style={[styles.rowName, item.unreadCount > 0 && styles.rowNameUnread]}
            numberOfLines={1}
          >
            {item.other.displayName}
          </ThemedText>
          {item.matched ? <MatchedBadge compact /> : null}
          <ThemedText style={styles.rowTime} themeColor="textSecondary">
            {timeAgo(when)}
          </ThemedText>
        </View>
        <View style={styles.rowTop}>
          <ThemedText
            style={[styles.rowPreview, pending && { fontStyle: 'italic' }]}
            themeColor={pending ? 'textSecondary' : undefined}
            numberOfLines={1}
          >
            {label}
          </ThemedText>
          <CountBadge count={item.unreadCount} />
        </View>
      </View>
    </Pressable>
  );
}

function RequestRow({ item, acting, onRespond }: {
  item: MessageRequestView;
  acting: boolean;
  onRespond: (accept: boolean) => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.requestRow, { borderBottomColor: theme.border }]}>
      <Avatar name={item.sender.displayName} business={item.sender.business} />
      <View style={styles.rowBody}>
        <ThemedText style={styles.rowName} numberOfLines={1}>
          {item.sender.displayName}
        </ThemedText>
        {!!item.initialMessage && (
          <ThemedText style={styles.rowPreview} themeColor="textSecondary" numberOfLines={2}>
            {item.initialMessage}
          </ThemedText>
        )}
        <View style={styles.requestActions}>
          <Pressable
            style={({ pressed }) => [styles.requestBtn, { backgroundColor: BrandColors.primary }, (pressed || acting) && styles.pressed]}
            onPress={() => onRespond(true)}
            disabled={acting}
            accessibilityRole="button"
            accessibilityLabel={`Accept request from ${item.sender.displayName}`}
          >
            <ThemedText style={styles.requestBtnTextAccept}>Accept</ThemedText>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.requestBtn, { backgroundColor: theme.backgroundElement }, (pressed || acting) && styles.pressed]}
            onPress={() => onRespond(false)}
            disabled={acting}
            accessibilityRole="button"
            accessibilityLabel={`Decline request from ${item.sender.displayName}`}
          >
            <ThemedText style={styles.requestBtnText}>
              Decline
            </ThemedText>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export default function MessagesScreen() {
  const {
    items, loading, refreshing, error, requests, actingOnRequest,
    refresh, loadMore, respondToRequest,
  } = useConversations();

  const empty = !loading && items.length === 0 && requests.length === 0;

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.header}>
          <NavLeading>
            <ThemedText style={styles.title}>Messages</ThemedText>
          </NavLeading>
        </View>

        {loading && items.length === 0 ? (
          <RowSkeleton rows={7} avatarSize={44} label="Loading conversations" />
        ) : error && items.length === 0 ? (
          <StateView
            icon="cloud-offline-outline"
            tone="error"
            title="Couldn't load messages"
            body={error}
            actionLabel="Try again"
            actionIcon="refresh"
            onAction={refresh}
          />
        ) : (
          <FlatList
            data={items}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => <ConversationRow item={item} />}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={refresh}
                tintColor={BrandColors.primary} colors={[BrandColors.primary]} />
            }
            onEndReached={loadMore}
            onEndReachedThreshold={0.3}
            ListHeaderComponent={
              requests.length > 0 ? (
                <View>
                  <ThemedText style={styles.sectionHeader} themeColor="textSecondary">
                    Message requests
                  </ThemedText>
                  {requests.map((r) => (
                    <RequestRow key={r.id} item={r}
                      acting={actingOnRequest === r.id}
                      onRespond={(accept) => respondToRequest(r.id, accept)} />
                  ))}
                  <ThemedText style={styles.sectionHeader} themeColor="textSecondary">
                    Conversations
                  </ThemedText>
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              empty ? (
                <StateView
                  icon="chatbubbles-outline"
                  tone="primary"
                  title="No conversations yet"
                  body="Message someone from People or their profile, or wait for someone to reach out."
                  actionLabel="Find people"
                  actionIcon="people-outline"
                  onAction={() => router.push('/(app)/people' as never)}
                />
              ) : undefined
            }
            ListFooterComponent={
              items.length > 0 && error ? (
                <ThemedText style={styles.footerError} themeColor="error">
                  {error}
                </ThemedText>
              ) : undefined
            }
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  header: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.three },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.5 },
  pressed: { opacity: 0.65 },
  sectionHeader: {
    paddingHorizontal: Spacing.three, paddingTop: Spacing.three,
    paddingBottom: Spacing.one, fontSize: 13, fontWeight: '700',
    textTransform: 'uppercase', letterSpacing: 0.4,
  },
  row: {
    flexDirection: 'row', gap: Spacing.three, alignItems: 'center',
    paddingHorizontal: Spacing.three, paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  requestRow: {
    flexDirection: 'row', gap: Spacing.three,
    paddingHorizontal: Spacing.three, paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 18, fontWeight: '700' },
  rowBody: { flex: 1, gap: 2 },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  rowName: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  rowNameUnread: { fontWeight: '800' },
  rowTime: { fontSize: 12 },
  rowPreview: { fontSize: 14, flexShrink: 1 },
  requestActions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.two },
  requestBtn: { paddingHorizontal: Spacing.four, paddingVertical: 8, borderRadius: BorderRadius.full },
  requestBtnTextAccept: { color: BrandColors.white, fontWeight: '700', fontSize: 13 },
  requestBtnText: { fontWeight: '700', fontSize: 13 },
  footerError: { textAlign: 'center', padding: Spacing.three, fontSize: 13 },
});
