/**
 * One inbox row — avatar, name, time, optional marketplace source line
 * (chip + product/event/business title), preview and unread badge.
 */

import React from 'react';
import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { MatchedBadge } from '@/shared/components/matched-badge';
import { CountBadge } from '@/shared/components/screen-states';
import { DatingAvatar } from '@/features/matchmaking/components/dating-avatar';
import { timeAgo } from '@/features/feed/utils/time-ago';
import { marketplaceKindOf, MARKETPLACE_KIND_META } from '../utils/conversation-section';
import { SourceChip } from './source-chip';
import type { ConversationView, ParticipantView } from '../types/messaging-types';
import { useNow } from "@/hooks/use-now";

/**
 * Inbox avatar: the participant's public image when available — a business
 * shows its logo/cover, a person their profile photo — with a storefront
 * fallback for business sides and an initial for personal sides. A dating match
 * shows their photo when revealed, otherwise the avatar they chose.
 */
export function ParticipantAvatar({ participant }: { participant: ParticipantView }) {
  const theme = useTheme();
  const { displayName, business, avatarUrl, avatarKey } = participant;
  if (avatarKey) {
    return <DatingAvatar photoUrl={avatarUrl} avatarKey={avatarKey} name={displayName} size={48} />;
  }
  const initial = (displayName || '?').trim().charAt(0).toUpperCase();
  return (
    <View style={[styles.avatar, { backgroundColor: business ? theme.brandSubtle : theme.backgroundElement }]}>
      {avatarUrl ? (
        <Image transition={150} source={{ uri: avatarUrl }} style={styles.avatarImage} />
      ) : business ? (
        <Ionicons name="storefront-outline" size={22} color={theme.brand} />
      ) : (
        <ThemedText style={[styles.avatarText, { color: theme.textSecondary }]}>{initial}</ThemedText>
      )}
    </View>
  );
}

/** Small verified mark shown next to verified business names. */
export function VerifiedBadge() {
  const theme = useTheme();
  return (
    <Ionicons name="checkmark-circle" size={14} color={theme.brand}
      accessibilityLabel="Verified business" />
  );
}

function isMuted(item: ConversationView): boolean {
  return !!item.mutedUntil && Date.parse(item.mutedUntil) > Date.now();
}

/** Spoken summary: who, where it is from, how much is unread, last line. */
export function conversationLabel(item: ConversationView, preview: string): string {
  const kind = marketplaceKindOf(item);
  const parts = [`Conversation with ${item.other.displayName}`];
  if (kind) {
    parts.push(`from ${MARKETPLACE_KIND_META[kind].label}${item.contextTitle ? `, ${item.contextTitle}` : ''}`);
  }
  if (item.unreadCount > 0) parts.push(`${item.unreadCount} unread`);
  parts.push(preview);
  return parts.join(', ');
}

export function ConversationRow({ item }: { item: ConversationView }) {
  const theme = useTheme();
  const now = useNow();
  const pending = item.status === 'REQUESTED';
  const preview = pending
    ? item.pendingRequestDirection === 'OUTGOING' ? 'Request sent' : 'Message request'
    : item.lastMessagePreview ?? 'No messages yet';
  const when = item.lastMessageAt ?? item.createdAt;
  const unread = item.unreadCount > 0;
  const kind = marketplaceKindOf(item);
  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.border },
        pressed && { backgroundColor: theme.backgroundElement },
      ]}
      onPress={() => router.push(`/messages/${item.id}` as never)}
      accessibilityRole="button"
      accessibilityLabel={conversationLabel(item, preview)}
    >
      <ParticipantAvatar participant={item.other} />
      <View style={styles.rowBody}>
        <View style={styles.rowTop}>
          <ThemedText style={[styles.rowName, unread && styles.rowNameUnread]} numberOfLines={1}>
            {item.other.displayName}
          </ThemedText>
          {item.other.business && item.other.verified ? <VerifiedBadge /> : null}
          {item.matched ? <MatchedBadge compact /> : null}
          <View style={styles.rowMeta}>
            {isMuted(item) ? (
              <Ionicons name="notifications-off-outline" size={13} color={theme.textSecondary}
                accessibilityLabel="Muted" />
            ) : null}
            <ThemedText style={[styles.rowTime, unread && { color: theme.brand }]}
              themeColor={unread ? undefined : 'textSecondary'}>
              {timeAgo(when, now)}
            </ThemedText>
          </View>
        </View>
        {kind ? (
          <View style={styles.sourceLine}>
            <SourceChip kind={kind} />
            {item.contextTitle ? (
              <ThemedText style={styles.contextTitle} themeColor="textSecondary" numberOfLines={1}>
                {item.contextTitle}
              </ThemedText>
            ) : null}
          </View>
        ) : null}
        <View style={styles.rowTop}>
          <ThemedText
            style={[styles.rowPreview, pending && { fontStyle: 'italic' }, unread && styles.rowPreviewUnread]}
            themeColor={pending || !unread ? 'textSecondary' : undefined}
            numberOfLines={1}
          >
            {preview}
          </ThemedText>
          <CountBadge count={item.unreadCount} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start',
    paddingHorizontal: Spacing.three, paddingVertical: 14, minHeight: 76,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: 48, height: 48, borderRadius: 24 },
  avatarText: { fontSize: 18, fontWeight: '700' },
  rowBody: { flex: 1, gap: 3 },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  rowName: { ...TextStyles.name, flexShrink: 1, flexGrow: 1 },
  rowNameUnread: { fontWeight: '800' },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowTime: { ...TextStyles.caption },
  sourceLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  contextTitle: { ...TextStyles.caption, flexShrink: 1 },
  rowPreview: { ...TextStyles.secondary, flexShrink: 1 },
  rowPreviewUnread: { fontWeight: '600' },
});
