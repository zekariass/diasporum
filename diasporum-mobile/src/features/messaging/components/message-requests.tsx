/**
 * Message requests live in the Social tab: one entry card at the top of the
 * list (always easy to find, shows the count) that opens a bottom sheet with
 * the requests and their Accept / Decline actions.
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

export function RequestsEntry({ requests, onPress }: {
  requests: MessageRequestView[];
  onPress: () => void;
}) {
  const theme = useTheme();
  if (requests.length === 0) return null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Message requests, ${requests.length} pending`}
      style={({ pressed }) => [
        styles.entry,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.entryIcon, { backgroundColor: theme.primarySurface }]}>
        <Ionicons name="mail-unread-outline" size={22} color={theme.primary} />
      </View>
      <View style={styles.entryBody}>
        <ThemedText style={TextStyles.name}>Message requests</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
          {requestSummary(requests)}
        </ThemedText>
      </View>
      <CountBadge count={requests.length} testID="requests-count" />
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
            style={({ pressed }) => [styles.btn, { backgroundColor: theme.primary }, (pressed || acting) && styles.pressed]}
            onPress={() => onRespond(true)}
            disabled={acting}
            accessibilityRole="button"
            accessibilityLabel={`Accept request from ${item.sender.displayName}`}
          >
            <ThemedText style={[TextStyles.buttonSmall, { color: theme.onPrimary }]}>Accept</ThemedText>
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

export function RequestsSheet({ visible, requests, actingOnRequest, onClose, onRespond }: {
  visible: boolean;
  requests: MessageRequestView[];
  actingOnRequest: string | null;
  onClose: () => void;
  onRespond: (requestId: string, accept: boolean) => void;
}) {
  return (
    <Sheet visible={visible} title="Message requests" onClose={onClose}>
      {requests.map((r) => (
        <RequestRow key={r.id} item={r} acting={actingOnRequest === r.id}
          onRespond={(accept) => onRespond(r.id, accept)} />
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
  actions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.two },
  btn: {
    minHeight: 44, paddingHorizontal: Spacing.four, borderRadius: BorderRadius.full,
    alignItems: 'center', justifyContent: 'center',
  },
});
