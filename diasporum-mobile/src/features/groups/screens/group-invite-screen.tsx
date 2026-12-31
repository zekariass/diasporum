/**
 * A pending group invite (route `groups/invite/[id]`): the group, who
 * invited you, people you know in it, and what joining or declining means —
 * you see no messages until you join, the inviter isn't told if you decline,
 * and Settings › Privacy decides who can add you. Join, Decline, or Report
 * and decline (which also stops invites from that person and files a report
 * on the group); each ends on a short result with the next step.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ApiError } from '@/core/api/api-error';
import { t } from '@/core/i18n';
import { useSession } from '@/core/session/session-provider';
import { useTheme } from '@/hooks/use-theme';
import { PrimaryButton } from '@/shared/components/primary-button';
import { ReportSheet } from '@/shared/components/report-sheet';
import { StateView } from '@/shared/components/screen-states';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { GroupAvatar, PersonAvatar } from '../components/group-avatar';
import { GroupScreenHeader } from '../components/group-screen-header';
import { useGroupInvites } from '../hooks/use-groups';
import { createGroupsApi } from '../services/groups-api';
import { groupErrorMessage } from '../utils/group-errors';
import { firstName } from '../utils/group-text';
import type { GroupInvite, Person } from '../types/group-types';

const INBOX = '/(app)/(tabs)/messages';

type Outcome = 'joined' | 'declined' | 'reported';
type IconName = React.ComponentProps<typeof Ionicons>['name'];

function PersonLine({ person, title, detail }: { person: Person; title: string; detail?: string }) {
  return (
    <View style={styles.personLine}>
      <PersonAvatar person={person} size={40} />
      <View style={styles.personCopy}>
        <ThemedText style={TextStyles.name}>{title}</ThemedText>
        {detail ? <ThemedText style={TextStyles.caption} themeColor="textSecondary">{detail}</ThemedText> : null}
      </View>
    </View>
  );
}

function Note({ icon, text, onPress }: { icon: IconName; text: string; onPress?: () => void }) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'link' : undefined}
      style={styles.note}>
      <Ionicons name={icon} size={18} color={theme.textSecondary} />
      <ThemedText style={[TextStyles.secondary, styles.noteText]} themeColor="textSecondary">{text}</ThemedText>
    </Pressable>
  );
}

export default function GroupInviteScreen() {
  const theme = useTheme();
  const { apiClient } = useSession();
  const params = useLocalSearchParams<{ id: string }>();
  const groupId = String(params.id);
  const { invites, loaded } = useGroupInvites();
  const [snapshot, setSnapshot] = useState<GroupInvite | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState<'join' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [reporting, setReporting] = useState(false);

  const live = invites.find((i) => i.groupId === groupId) ?? null;
  // Keep the invite once seen: answering it drops it from the list.
  if (live && live !== snapshot && !outcome) setSnapshot(live);
  const invite = live ?? snapshot;
  const api = createGroupsApi(apiClient);

  const fail = (err: unknown) => {
    if (ApiError.isApiError(err) && (err.backendCode === 'INVITE_NOT_FOUND' || err.backendCode === 'GROUP_NOT_FOUND')) {
      setGone(true);
    } else {
      setError(groupErrorMessage(err));
    }
  };

  const join = async () => {
    setBusy('join');
    setError(null);
    try {
      await api.acceptInvite(groupId);
      setOutcome('joined');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const decline = async () => {
    setBusy('decline');
    setError(null);
    try {
      await api.declineInvite(groupId);
      setOutcome('declined');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const reportAndDecline = async (reason: string, details?: string) => {
    await api.declineInvite(groupId, { report: true, reason, ...(details ? { details } : {}) });
    setOutcome('reported');
  };

  const header = <GroupScreenHeader title={t('groups.inviteTitle')} divider={false} />;

  if (!invite && (!loaded || busy)) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root} edges={['top']}>
          {header}
          <View style={styles.center}><ActivityIndicator color={theme.brand} accessibilityLabel={t('common.loading')} /></View>
        </SafeAreaView>
      </ThemedView>
    );
  }
  if (gone || !invite) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root} edges={['top']}>
          {header}
          <StateView icon="mail-open-outline" title={t('groups.inviteGoneTitle')} body={t('groups.inviteGoneBody')}
            actionLabel={t('groups.backToInbox')} onAction={() => router.dismissTo(INBOX as never)} />
        </SafeAreaView>
      </ThemedView>
    );
  }

  const inviter = invite.invitedBy;
  const inviterFirst = firstName(inviter.displayName);
  const faces = [...invite.knownMembers.slice(0, 1), inviter];
  const result = outcome === 'joined' ? t('groups.joinedText', { name: invite.name })
    : outcome === 'declined' ? t('groups.declinedText', { name: inviterFirst })
      : outcome === 'reported' ? t('groups.reportedText', { name: inviterFirst }) : null;

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        {header}
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.hero}>
            <View style={styles.heroAvatar}><GroupAvatar people={faces} size={88} /></View>
            <ThemedText style={[TextStyles.title, styles.centerText]} accessibilityRole="header">{invite.name}</ThemedText>
            <ThemedText style={[TextStyles.caption, styles.centerText]} themeColor="textSecondary">
              {invite.memberCount === 1 ? t('groups.heroMembersOne') : t('groups.heroMembers', { count: invite.memberCount })}
            </ThemedText>
            {invite.description ? (
              <ThemedText style={[TextStyles.secondary, styles.centerText, styles.description]} themeColor="textSecondary">
                {invite.description}
              </ThemedText>
            ) : null}
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            <PersonLine person={inviter} title={t('groups.invitedYou', { name: inviter.displayName })} />
            {invite.knownMembers.map((p) => (
              <View key={p.userId} style={{ borderTopColor: theme.borderSubtle, borderTopWidth: StyleSheet.hairlineWidth }}>
                <PersonLine person={p} title={t('groups.youKnow', { name: p.displayName })} detail={t('groups.alsoInGroup')} />
              </View>
            ))}
          </View>

          <View style={styles.notes}>
            <Note icon="eye-off-outline" text={t('groups.noteNoMessages')} />
            <Note icon="notifications-off-outline" text={t('groups.noteNotTold', { name: inviterFirst })} />
            <Note icon="shield-checkmark-outline" text={t('groups.notePrivacy')}
              onPress={() => router.push('/(app)/settings/security' as never)} />
          </View>
          {error ? (
            <ThemedText style={TextStyles.secondary} themeColor="danger" accessibilityRole="alert">{error}</ThemedText>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          {result ? (
            <>
              <View style={[styles.result, { backgroundColor: theme.surface }]} accessibilityLiveRegion="polite">
                <ThemedText style={[TextStyles.body, styles.centerText]}>{result}</ThemedText>
              </View>
              {outcome === 'joined' ? (
                <PrimaryButton label={t('groups.openChat')}
                  onPress={() => router.replace(`/(app)/groups/${groupId}` as never)} />
              ) : (
                <PrimaryButton label={t('groups.backToInbox')} onPress={() => router.dismissTo(INBOX as never)} />
              )}
            </>
          ) : (
            <>
              <PrimaryButton label={t('groups.join')} onPress={() => void join()} loading={busy === 'join'}
                disabled={!!busy} />
              <PrimaryButton label={t('groups.decline')} variant="outline" onPress={() => void decline()}
                loading={busy === 'decline'} disabled={!!busy} />
              <Pressable onPress={() => setReporting(true)} disabled={!!busy} accessibilityRole="button"
                accessibilityLabel={t('groups.reportDecline')} style={styles.reportBtn}>
                <ThemedText style={[TextStyles.button, { color: theme.danger }]}>{t('groups.reportDecline')}</ThemedText>
              </Pressable>
            </>
          )}
        </View>
      </SafeAreaView>
      <ReportSheet visible={reporting} title={t('groups.reportDecline')} onClose={() => setReporting(false)}
        onSubmit={(input) => reportAndDecline(input.reason, input.details)} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: Spacing.three, gap: Spacing.three },
  hero: { alignItems: 'center', gap: Spacing.one },
  heroAvatar: { marginBottom: Spacing.two },
  centerText: { textAlign: 'center' },
  description: { marginTop: 6 },
  card: { borderRadius: BorderRadius.lg },
  personLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three - 4, paddingHorizontal: 14, paddingVertical: 12 },
  personCopy: { flex: 1, gap: 2 },
  notes: { gap: 10 },
  note: { flexDirection: 'row', gap: 10 },
  noteText: { flex: 1 },
  footer: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three - 4, gap: 10 },
  result: { padding: 14, borderRadius: BorderRadius.lg },
  reportBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
