/**
 * A group in the inbox, in the conversation row's style: the stacked
 * avatar, name and time, "Sender: preview" (system events as text), an @
 * badge when the viewer was mentioned, and the unread count. With
 * notifications Off the row shows the muted icon and a grey count.
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { t } from '@/core/i18n';
import { useTheme } from '@/hooks/use-theme';
import { useNow } from '@/hooks/use-now';
import { timeAgo } from '@/features/feed/utils/time-ago';
import { CountBadge } from '@/shared/components/screen-states';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { GroupAvatar } from './group-avatar';
import { lastMessagePreview } from '../utils/group-text';
import type { GroupSummary } from '../types/group-types';

/** Spoken summary: group, unread, mention, muted, last line. */
export function groupRowLabel(group: GroupSummary, preview: string): string {
  const parts = [t('groups.rowLabel', { name: group.name })];
  if (group.unreadCount > 0) parts.push(t('groups.rowUnread', { count: group.unreadCount }));
  if (group.unreadMentionCount > 0) parts.push(t('groups.rowMentioned'));
  if (group.notificationLevel === 'OFF') parts.push(t('groups.muted'));
  parts.push(preview);
  return parts.join(', ');
}

function MutedCount({ count }: { count: number }) {
  const theme = useTheme();
  if (count <= 0) return null;
  return (
    <View style={[styles.badge, { backgroundColor: theme.selected }]} testID="group-muted-count">
      <ThemedText style={styles.badgeText} themeColor="textSecondary" maxFontSizeMultiplier={1.2}>
        {count > 99 ? '99+' : count}
      </ThemedText>
    </View>
  );
}

function MentionBadge() {
  const theme = useTheme();
  return (
    <View style={[styles.badge, styles.mention, { backgroundColor: theme.brand }]} testID="group-mention-badge">
      <ThemedText style={[styles.badgeText, styles.at, { color: theme.textOnBrand }]} maxFontSizeMultiplier={1.2}>
        @
      </ThemedText>
    </View>
  );
}

export function GroupRow({ group, viewerId }: { group: GroupSummary; viewerId: string }) {
  const theme = useTheme();
  const now = useNow();
  const off = group.notificationLevel === 'OFF';
  const unread = group.unreadCount > 0;
  const loud = unread && !off;
  const preview = lastMessagePreview(group.lastMessage, viewerId);
  const when = group.lastActivityAt ?? group.lastMessage?.createdAt;
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.pressed }]}
      onPress={() => router.push(`/(app)/groups/${group.id}` as never)}
      accessibilityRole="button"
      accessibilityLabel={groupRowLabel(group, preview)}
    >
      <GroupAvatar people={group.avatarPeople ?? []} size={52} />
      <View style={styles.body}>
        <View style={styles.line}>
          <ThemedText style={[styles.name, loud && styles.nameUnread]} numberOfLines={1}>
            {group.name}
          </ThemedText>
          <View style={styles.meta}>
            {off ? (
              <Ionicons name="notifications-off-outline" size={13} color={theme.textSecondary}
                accessibilityLabel={t('groups.muted')} />
            ) : null}
            {when ? (
              <ThemedText style={TextStyles.caption} themeColor={loud ? 'textBrand' : 'textSecondary'}>
                {timeAgo(when, now)}
              </ThemedText>
            ) : null}
          </View>
        </View>
        <View style={styles.line}>
          <ThemedText
            style={[styles.preview, loud && styles.previewUnread]}
            themeColor={loud ? undefined : 'textSecondary'}
            numberOfLines={1}
          >
            {preview}
          </ThemedText>
          <View style={styles.badges}>
            {group.unreadMentionCount > 0 ? <MentionBadge /> : null}
            {off ? <MutedCount count={group.unreadCount} /> : <CountBadge count={group.unreadCount} />}
          </View>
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
  body: { flex: 1, gap: 3 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  name: { ...TextStyles.name, flexShrink: 1 },
  nameUnread: { fontWeight: '800' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  preview: { ...TextStyles.secondary, flexShrink: 1 },
  previewUnread: { fontWeight: '600' },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badge: {
    minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: BorderRadius.full,
    alignItems: 'center', justifyContent: 'center',
  },
  mention: { paddingHorizontal: 0, width: 22 },
  badgeText: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  at: { fontWeight: '800' },
});
