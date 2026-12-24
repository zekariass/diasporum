/**
 * Conversation thread header (concept style): round back button, the other
 * side's avatar and name, and a status line — "Active now" with a presence
 * dot while they are online, otherwise who they are (business / via).
 */

import React from 'react';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { safeBack } from '@/core/navigation/safe-back';
import { Avatar } from '@/features/feed/components/avatar';
import { DatingAvatar } from '@/features/matchmaking/components/dating-avatar';
import { useTheme } from '@/hooks/use-theme';
import { RoundIconButton } from '@/shared/components/concept-kit';
import { MatchedBadge } from '@/shared/components/matched-badge';
import { Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { PresenceDot } from './presence-dot';
import type { ConversationView } from '../types/messaging-types';

const AVATAR = 44;

function HeaderAvatar({ conversation, title }: { conversation: ConversationView; title: string }) {
  const theme = useTheme();
  const { other } = conversation;
  if (other.business) {
    return other.avatarUrl ? (
      <Image source={{ uri: other.avatarUrl }} style={styles.avatar} />
    ) : (
      <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: theme.brandSubtle }]}>
        <Ionicons name="storefront-outline" size={20} color={theme.brand} />
      </View>
    );
  }
  if (other.avatarKey) {
    return <DatingAvatar photoUrl={other.avatarUrl} avatarKey={other.avatarKey} name={title} size={AVATAR} />;
  }
  return <Avatar name={title} userId={other.userId} size={AVATAR} />;
}

export function ThreadHeader({ conversation, title, online, subtitle, onOpen }: {
  conversation: ConversationView | null;
  title: string;
  online: boolean;
  /** Identity line shown while the other side is offline. */
  subtitle: string | null;
  /** Opens the other side's profile / business / match; null when there is nowhere to go. */
  onOpen: (() => void) | null;
}) {
  const theme = useTheme();
  const other = conversation?.other;
  const status = online ? 'Active now' : subtitle;
  return (
    <View style={[styles.header, { borderBottomColor: theme.borderSubtle }]}>
      <RoundIconButton icon="chevron-back" label="Back" onPress={safeBack} />
      {conversation ? (
        <Pressable
          onPress={onOpen ?? undefined}
          disabled={!onOpen}
          accessibilityRole={onOpen ? 'link' : undefined}
          accessibilityLabel={`Open ${title}`}
        >
          <HeaderAvatar conversation={conversation} title={title} />
        </Pressable>
      ) : null}
      <View style={styles.body}>
        <View style={styles.nameRow}>
          <ThemedText style={[TextStyles.headline, styles.name]} numberOfLines={1}>{title}</ThemedText>
          {other?.business && other.verified ? (
            <Ionicons name="checkmark-circle" size={15} color={theme.brand}
              accessibilityLabel="Verified business" />
          ) : null}
          {conversation?.matched ? <MatchedBadge compact /> : null}
        </View>
        {status ? (
          <View style={styles.statusRow}>
            {online ? <PresenceDot online size={8} /> : null}
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
              {status}
            </ThemedText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.two,
    paddingHorizontal: Spacing.three, paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2 },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
