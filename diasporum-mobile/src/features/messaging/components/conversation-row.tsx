/**
 * One inbox row (concept style) — avatar, name with its marketplace source
 * chip, time, the product / event / business title when there is one,
 * preview and unread badge. Rows sit on the canvas without separators.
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
import { accentFor, twoInitials } from '@/shared/utils/identity-accent';
import { DatingAvatar } from '@/features/matchmaking/components/dating-avatar';
import { timeAgo } from '@/features/feed/utils/time-ago';
import { marketplaceKindOf, MARKETPLACE_KIND_META } from '../utils/conversation-section';
import { SourceChip } from './source-chip';
import type { ConversationView, ParticipantView } from '../types/messaging-types';
import { useNow } from "@/hooks/use-now";

/**
 * Inbox avatar: the participant's public image when available — a business
 * shows its logo/cover, a person their profile photo — with a storefront
 * fallback for business sides and coloured initials for personal sides. A
 * dating match shows their photo when revealed, otherwise the avatar they chose.
 */
export function ParticipantAvatar({ participant, size = 48 }: {
  participant: ParticipantView;
  size?: number;
}) {
  const theme = useTheme();
  const { displayName, business, avatarUrl, avatarKey, userId } = participant;
  if (avatarKey) {
    return <DatingAvatar photoUrl={avatarUrl} avatarKey={avatarKey} name={displayName} size={size} />;
  }
  const accent = accentFor(theme, userId || displayName);
  const shape = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View style={[styles.avatar, shape, { backgroundColor: business ? theme.brandSubtle : accent.bg }]}>
      {avatarUrl ? (
        <Image transition={150} source={{ uri: avatarUrl }} style={shape} />
      ) : business ? (
        <Ionicons name="storefront-outline" size={Math.round(size * 0.44)} color={theme.brand} />
      ) : (
        <ThemedText
          style={[styles.avatarText, { color: accent.fg, fontSize: Math.round(size * 0.36) }]}
          allowFontScaling={false}
        >
          {twoInitials(displayName)}
        </ThemedText>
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
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.pressed }]}
      onPress={() => router.push(`/messages/${item.id}` as never)}
      accessibilityRole="button"
      accessibilityLabel={conversationLabel(item, preview)}
    >
      <ParticipantAvatar participant={item.other} size={52} />
      <View style={styles.rowBody}>
        <View style={styles.rowTop}>
          <View style={styles.nameLine}>
            <ThemedText style={[styles.rowName, unread && styles.rowNameUnread]} numberOfLines={1}>
              {item.other.displayName}
            </ThemedText>
            {item.other.business && item.other.verified ? <VerifiedBadge /> : null}
            {item.matched ? <MatchedBadge compact /> : null}
            {kind ? <SourceChip kind={kind} /> : null}
          </View>
          <View style={styles.rowMeta}>
            {isMuted(item) ? (
              <Ionicons name="notifications-off-outline" size={13} color={theme.textSecondary}
                accessibilityLabel="Muted" />
            ) : null}
            <ThemedText style={TextStyles.caption} themeColor={unread ? 'textBrand' : 'textSecondary'}>
              {timeAgo(when, now)}
            </ThemedText>
          </View>
        </View>
        {kind && item.contextTitle ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
            {item.contextTitle}
          </ThemedText>
        ) : null}
        <View style={styles.rowTop}>
          <ThemedText
            style={[styles.rowPreview, pending && styles.rowPreviewPending, unread && styles.rowPreviewUnread]}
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
    flexDirection: 'row', gap: Spacing.three, alignItems: 'center',
    paddingHorizontal: Spacing.three, paddingVertical: Spacing.two + 2, minHeight: 76,
  },
  avatar: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarText: { fontWeight: '700' },
  rowBody: { flex: 1, gap: 3 },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  rowName: { ...TextStyles.name, flexShrink: 1 },
  rowNameUnread: { fontWeight: '800' },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowPreview: { ...TextStyles.secondary, flexShrink: 1 },
  rowPreviewPending: { fontStyle: 'italic' },
  rowPreviewUnread: { fontWeight: '600' },
});
