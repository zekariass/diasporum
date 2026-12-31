/**
 * Message requests live in the Social tab: one entry card at the top of the
 * list (always easy to find, shows the count) that opens a bottom sheet with
 * the requests and their Accept / Decline actions. Pending group invites
 * share the entry ("Requests · 1 message · 1 group invite"); each opens its
 * invite screen.
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { CountBadge } from '@/shared/components/screen-states';
import { Sheet } from '@/shared/components/sheet';
import { t } from '@/core/i18n';
import { PersonAvatar } from '@/features/groups/components/group-avatar';
import type { GroupInvite } from '@/features/groups/types/group-types';
import { ParticipantAvatar } from './conversation-row';
import type { MessageRequestView } from '../types/messaging-types';

/** "Grace Hopper" / "Grace Hopper and Ada" / "Grace Hopper and 2 others". */
export function requestSummary(requests: MessageRequestView[]): string {
  const [first, ...rest] = requests;
  if (!first) return '';
  const name = first.sender.displayName;
  if (rest.length === 0) return `${name} wants to message you`;
  return rest.length === 1
    ? `${name} and 1 other want to message you`
    : `${name} and ${rest.length} others want to message you`;
}

/** "1 message · 2 group invites" / "Kidist invited you to Genna committee". */
export function inviteSummary(requests: MessageRequestView[], invites: GroupInvite[]): string {
  const messages = requests.length === 1
    ? t('groups.messagesOne') : t('groups.messagesMany', { count: requests.length });
  const groups = invites.length === 1
    ? t('groups.invitesOne') : t('groups.invitesMany', { count: invites.length });
  if (requests.length > 0) return `${messages} · ${groups}`;
  return invites.length === 1
    ? t('groups.inviteSummary', { name: invites[0].invitedBy.displayName, group: invites[0].name })
    : groups;
}

export function RequestsEntry({ requests, invites = [], onPress }: {
  requests: MessageRequestView[];
  /** Pending group invites, counted and listed with the message requests. */
  invites?: GroupInvite[];
  onPress: () => void;
}) {
  const theme = useTheme();
  const total = requests.length + invites.length;
  if (total === 0) return null;
  const withInvites = invites.length > 0;
  const title = !withInvites ? 'Message requests'
    : requests.length > 0 ? t('groups.requests') : t('groups.groupInvites');
  const summary = withInvites ? inviteSummary(requests, invites) : requestSummary(requests);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={withInvites
        ? t('groups.requestsLabel', { count: total })
        : `Message requests, ${requests.length} pending`}
      style={({ pressed }) => [
        styles.entry,
        { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.entryIcon, { backgroundColor: theme.brandSubtle }]}>
        <Ionicons name="mail-unread-outline" size={22} color={theme.brand} />
      </View>
      <View style={styles.entryBody}>
        <ThemedText style={TextStyles.name}>{title}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
          {summary}
        </ThemedText>
      </View>
      <CountBadge count={total} testID="requests-count" />
      <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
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
      <ParticipantAvatar participant={item.sender} />
      <View style={styles.entryBody}>
        <ThemedText style={TextStyles.name} numberOfLines={1}>{item.sender.displayName}</ThemedText>
        {!!item.initialMessage && (
          <ThemedText style={TextStyles.secondary} themeColor="textSecondary" numberOfLines={3}>
            {item.initialMessage}
          </ThemedText>
        )}
        <View style={styles.actions}>
          <Pressable
            style={({ pressed }) => [styles.btn, { backgroundColor: theme.brand }, (pressed || acting) && styles.pressed]}
            onPress={() => onRespond(true)}
            disabled={acting}
            accessibilityRole="button"
            accessibilityLabel={`Accept request from ${item.sender.displayName}`}
          >
            <ThemedText style={[TextStyles.buttonSmall, { color: theme.textOnBrand }]}>Accept</ThemedText>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.btn, { backgroundColor: theme.backgroundElement }, (pressed || acting) && styles.pressed]}
            onPress={() => onRespond(false)}
            disabled={acting}
            accessibilityRole="button"
            accessibilityLabel={`Decline request from ${item.sender.displayName}`}
          >
            <ThemedText style={TextStyles.buttonSmall}>Decline</ThemedText>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** A pending group invite: inviter, group, and a chevron to its invite screen. */
function InviteRow({ invite, onPress }: { invite: GroupInvite; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('groups.openInvite', { group: invite.name })}
      style={({ pressed }) => [styles.requestRow, styles.inviteRow, { borderBottomColor: theme.border },
        pressed && styles.pressed]}
    >
      <PersonAvatar person={invite.invitedBy} size={48} />
      <View style={styles.entryBody}>
        <ThemedText style={TextStyles.name} numberOfLines={1}>{invite.name}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
          {t('groups.invitedYou', { name: invite.invitedBy.displayName })}
        </ThemedText>
      </View>
      <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
    </Pressable>
  );
}

export function RequestsSheet({ visible, requests, invites = [], actingOnRequest, onClose, onRespond,
    onOpenInvite }: {
  visible: boolean;
  requests: MessageRequestView[];
  invites?: GroupInvite[];
  actingOnRequest: string | null;
  onClose: () => void;
  onRespond: (requestId: string, accept: boolean) => void;
  onOpenInvite?: (groupId: string) => void;
}) {
  const title = invites.length === 0 ? 'Message requests'
    : requests.length > 0 ? t('groups.requests') : t('groups.groupInvites');
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      {requests.map((r) => (
        <RequestRow key={r.id} item={r} acting={actingOnRequest === r.id}
          onRespond={(accept) => onRespond(r.id, accept)} />
      ))}
      {invites.map((invite) => (
        <InviteRow key={invite.groupId} invite={invite} onPress={() => onOpenInvite?.(invite.groupId)} />
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  entry: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.three,
    marginHorizontal: Spacing.three, marginBottom: Spacing.two,
    padding: Spacing.three, minHeight: 64,
    borderRadius: BorderRadius.lg, borderWidth: StyleSheet.hairlineWidth,
  },
  entryIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  entryBody: { flex: 1, gap: 2 },
  pressed: { opacity: 0.65 },
  requestRow: {
    flexDirection: 'row', gap: Spacing.three, paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  inviteRow: { alignItems: 'center' },
  actions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.two },
  btn: {
    minHeight: 44, paddingHorizontal: Spacing.four, borderRadius: BorderRadius.full,
    alignItems: 'center', justifyContent: 'center',
  },
});
