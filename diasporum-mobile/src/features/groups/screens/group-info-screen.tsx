/**
 * Group info (route `groups/[id]/info`): who's in the group, your
 * notification level (All messages / Mentions and replies / Off), the group
 * settings (admins edit the name, description and the two switches), the
 * members with Admin labels and pending invites, Add people, and Leave group
 * and Report group — both behind a confirmation.
 *
 * Tapping a member opens their actions: Message and View profile for
 * everyone; Make / Remove admin and Remove from group for admins; Cancel
 * invite for admins and for whoever sent the invite.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { t } from '@/core/i18n';
import { useSession } from '@/core/session/session-provider';
import { useTheme } from '@/hooks/use-theme';
import { appAlert } from '@/shared/components/alert-host';
import { PrimaryButton } from '@/shared/components/primary-button';
import { ReportSheet } from '@/shared/components/report-sheet';
import { RowSkeleton, StateView } from '@/shared/components/screen-states';
import { Sheet } from '@/shared/components/sheet';
import { ActionSheet, type ActionSheetItem } from '@/shared/components/social/action-sheet';
import { useToast } from '@/shared/components/social/toast';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { messagingErrorMessage } from '@/features/messaging/utils/messaging-errors';
import { openDirectConversation } from '@/features/messaging/utils/open-direct-conversation';
import { GroupAvatar, PersonAvatar } from '../components/group-avatar';
import { GroupScreenHeader, HeaderQuietPill } from '../components/group-screen-header';
import {
  GroupSettingsForm,
  isValidGroupName,
  type GroupSettingsValue,
} from '../components/group-settings-form';
import { useGroup } from '../hooks/use-group';
import { memberNote } from '../utils/group-text';
import type {
  GroupDetail,
  GroupMember,
  NotificationLevel,
  UpdateGroupRequest,
} from '../types/group-types';

const INBOX = '/(app)/(tabs)/messages';

const LEVELS: { level: NotificationLevel; label: 'groups.levelAll' | 'groups.levelMentions' | 'groups.levelOff';
  detail: 'groups.levelAllDetail' | 'groups.levelMentionsDetail' | 'groups.levelOffDetail' }[] = [
  { level: 'ALL', label: 'groups.levelAll', detail: 'groups.levelAllDetail' },
  { level: 'MENTIONS', label: 'groups.levelMentions', detail: 'groups.levelMentionsDetail' },
  { level: 'OFF', label: 'groups.levelOff', detail: 'groups.levelOffDetail' },
];

function settingsSummary(group: GroupDetail): string {
  const add = group.membersCanAdd ? t('groups.summaryMembersAdd') : t('groups.summaryAdminsAdd');
  const send = group.adminsOnlySend ? t('groups.summaryAdminsSend') : t('groups.summaryEveryoneSends');
  return `${add} · ${send}`;
}

/** What changed between the group and the edited form (PATCH body). */
export function settingsChanges(group: GroupDetail, value: GroupSettingsValue): UpdateGroupRequest {
  const changes: UpdateGroupRequest = {};
  if (value.name.trim() !== group.name) changes.name = value.name.trim();
  if (value.description.trim() !== (group.description ?? '')) changes.description = value.description.trim();
  if (value.membersCanAdd !== group.membersCanAdd) changes.membersCanAdd = value.membersCanAdd;
  if (value.adminsOnlySend !== group.adminsOnlySend) changes.adminsOnlySend = value.adminsOnlySend;
  return changes;
}

function MemberRow({ member, viewerId, createdById, onPress }: {
  member: GroupMember;
  viewerId: string;
  createdById: string | null;
  onPress: () => void;
}) {
  const theme = useTheme();
  const self = member.person.userId === viewerId;
  const name = self ? t('groups.you') : member.person.displayName;
  const note = memberNote(member, viewerId, createdById);
  return (
    <Pressable
      onPress={onPress}
      disabled={self}
      accessibilityRole={self ? undefined : 'button'}
      accessibilityLabel={[name, member.role === 'ADMIN' ? t('groups.admin') : null, note].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.member, pressed && { opacity: 0.7 }]}
    >
      <PersonAvatar person={member.person} size={40} dashed={member.status === 'INVITED'} />
      <View style={styles.memberBody}>
        <ThemedText style={TextStyles.name} numberOfLines={1}>{name}</ThemedText>
        {note ? <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>{note}</ThemedText> : null}
      </View>
      {member.role === 'ADMIN' && member.status === 'ACTIVE' ? (
        <View style={[styles.adminTag, { backgroundColor: theme.brandSubtle }]}>
          <ThemedText style={[TextStyles.badge, { color: theme.textOnBrandSubtle }]}>{t('groups.admin')}</ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

function EditSheet({ group, visible, onClose, onSave }: {
  group: GroupDetail;
  visible: boolean;
  onClose: () => void;
  onSave: (changes: UpdateGroupRequest) => Promise<void>;
}) {
  const initial = (): GroupSettingsValue => ({
    name: group.name, description: group.description ?? '',
    membersCanAdd: group.membersCanAdd, adminsOnlySend: group.adminsOnlySend,
  });
  const [value, setValue] = useState<GroupSettingsValue>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Every open starts from the group as it is now.
  const [wasVisible, setWasVisible] = useState(visible);
  if (wasVisible !== visible) {
    setWasVisible(visible);
    if (visible) {
      setValue(initial());
      setError(null);
    }
  }
  const changes = settingsChanges(group, value);
  const dirty = Object.keys(changes).length > 0;
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(changes);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.somethingWentWrong'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Sheet visible={visible} title={t('groups.editTitle')} onClose={onClose}
      footer={<PrimaryButton label={t('groups.save')} onPress={() => void save()} loading={saving}
        disabled={!dirty || !isValidGroupName(value.name)} />}>
      <GroupSettingsForm value={value} onChange={setValue} />
      {error ? <ThemedText style={TextStyles.secondary} themeColor="danger" accessibilityRole="alert">{error}</ThemedText> : null}
    </Sheet>
  );
}

export default function GroupInfoScreen() {
  const theme = useTheme();
  const toast = useToast();
  const focused = useIsFocused();
  const { session, apiClient } = useSession();
  const viewerId = session?.me.id ?? '';
  const params = useLocalSearchParams<{ id: string }>();
  const groupId = String(params.id);
  const detail = useGroup(groupId);
  const { group, gone } = detail;
  const [selected, setSelected] = useState<GroupMember | null>(null);
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leaving = useRef(false);

  // Removed while looking at the info: say so and go back to the inbox.
  useEffect(() => {
    if (!gone || !focused || leaving.current) return;
    leaving.current = true;
    toast.show(t('groups.removedTitle'));
    router.dismissTo(INBOX as never);
  }, [gone, focused, toast]);

  if (gone) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root} edges={['top']}>
          <GroupScreenHeader title={t('groups.infoTitle')} divider={false} />
          <StateView icon="exit-outline" title={t('groups.removedTitle')} body={t('groups.removedBody')}
            actionLabel={t('groups.backToInbox')} onAction={() => router.dismissTo(INBOX as never)} />
        </SafeAreaView>
      </ThemedView>
    );
  }
  if (!group) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root} edges={['top']}>
          <GroupScreenHeader title={t('groups.infoTitle')} divider={false} />
          {detail.error ? (
            <StateView icon="cloud-offline-outline" tone="error" title={t('groups.loadFailed')} body={detail.error}
              actionLabel={t('common.retry')} actionIcon="refresh" onAction={() => void detail.reload()} />
          ) : <RowSkeleton rows={6} avatarSize={40} label={t('common.loading')} />}
        </SafeAreaView>
      </ThemedView>
    );
  }

  const isAdmin = group.myRole === 'ADMIN';
  const active = group.members.filter((m) => m.status === 'ACTIVE');
  const invitedCount = group.members.length - active.length;
  const createdById = group.createdBy?.userId ?? null;
  const faces = active.filter((m) => m.person.userId !== viewerId).slice(0, 2).map((m) => m.person);
  const createdLine = group.createdBy
    ? group.createdBy.userId === viewerId ? t('groups.createdByYou') : t('groups.createdBy', { name: group.createdBy.displayName })
    : null;
  const heroLine = [group.memberCount === 1 ? t('groups.heroMembersOne') : t('groups.heroMembers', { count: group.memberCount }),
    createdLine].filter(Boolean).join(' · ');
  const membersHeader = [active.length === 1 ? t('groups.membersHeaderOne') : t('groups.membersHeader', { count: active.length }),
    invitedCount > 0 ? t('groups.invitedSuffix', { count: invitedCount }) : null].filter(Boolean).join(' · ');
  const canAdd = isAdmin || group.membersCanAdd;
  // Admins first, then members, then people invited but not joined yet.
  const rank = (m: GroupMember) => (m.status !== 'ACTIVE' ? 2 : m.role === 'ADMIN' ? 0 : 1);
  const ordered = group.members.map((m, i) => ({ m, i }))
    .sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i).map(({ m }) => m);

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.somethingWentWrong'));
    }
  };

  const pickLevel = (level: NotificationLevel) => {
    if (level === group.notificationLevel) return;
    void run(() => detail.setNotificationLevel(level));
  };

  const message = async (userId: string) => {
    try {
      const conversationId = await openDirectConversation(apiClient, userId);
      router.push(`/(app)/messages/${conversationId}` as never);
    } catch (err) {
      appAlert("Can't start a conversation", messagingErrorMessage(err, t('common.somethingWentWrong')));
    }
  };

  const memberActions = (m: GroupMember): ActionSheetItem[][] => {
    const name = m.person.displayName;
    const invitedByMe = m.invitedBy?.userId === viewerId;
    return [
      [
        { key: 'message', label: t('groups.message'), icon: 'chatbubble-outline', onPress: () => void message(m.person.userId) },
        { key: 'profile', label: t('groups.viewProfile'), icon: 'person-outline',
          onPress: () => router.push(`/(app)/people/${m.person.userId}` as never) },
      ],
      isAdmin && m.status === 'ACTIVE' ? [
        m.role === 'ADMIN'
          ? { key: 'demote', label: t('groups.removeAdmin'), icon: 'shield-outline',
            onPress: () => void run(() => detail.setRole(m.person.userId, 'MEMBER')) }
          : { key: 'promote', label: t('groups.makeAdmin'), icon: 'shield-checkmark-outline',
            onPress: () => void run(() => detail.setRole(m.person.userId, 'ADMIN')) },
        { key: 'remove', label: t('groups.removeMember'), icon: 'person-remove-outline', destructive: true,
          confirm: { message: t('groups.removeConfirm', { name }), confirmLabel: t('groups.removeMember') },
          onPress: () => void run(() => detail.removeMember(m.person.userId)) },
      ] : [],
      m.status === 'INVITED' && (isAdmin || invitedByMe) ? [
        { key: 'cancel-invite', label: t('groups.cancelInvite'), icon: 'close-circle-outline', destructive: true,
          confirm: { message: t('groups.cancelInviteConfirm', { name }), confirmLabel: t('groups.cancelInvite') },
          onPress: () => void run(() => detail.removeMember(m.person.userId)) },
      ] : [],
    ];
  };

  const confirmLeave = () => {
    appAlert(t('groups.leaveTitle', { name: group.name }), t('groups.leaveBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('groups.leave'), style: 'destructive',
        onPress: () => void run(async () => {
          leaving.current = true;
          try {
            await detail.leave();
          } catch (err) {
            leaving.current = false;
            throw err;
          }
          toast.show(t('groups.leftToast', { name: group.name }));
          router.dismissTo(INBOX as never);
        }),
      },
    ]);
  };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={['top']}>
        <GroupScreenHeader
          title={t('groups.infoTitle')}
          divider={false}
          trailing={isAdmin ? <HeaderQuietPill label={t('groups.edit')} onPress={() => setEditing(true)} /> : undefined}
        />
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.hero}>
            <View style={styles.heroAvatar}><GroupAvatar people={faces} size={88} /></View>
            <ThemedText style={[TextStyles.title, styles.center]} accessibilityRole="header">{group.name}</ThemedText>
            <ThemedText style={[TextStyles.caption, styles.center]} themeColor="textSecondary">{heroLine}</ThemedText>
            {group.description ? (
              <ThemedText style={[TextStyles.secondary, styles.center, styles.description]} themeColor="textSecondary">
                {group.description}
              </ThemedText>
            ) : null}
          </View>

          {error ? (
            <ThemedText style={TextStyles.secondary} themeColor="danger" accessibilityRole="alert">{error}</ThemedText>
          ) : null}

          <View style={styles.section}>
            <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">{t('groups.notifications')}</ThemedText>
            <View accessibilityRole="radiogroup" accessibilityLabel={t('groups.notifications')}
              style={[styles.card, { backgroundColor: theme.surface }]}>
              {LEVELS.map((o, i) => {
                const on = group.notificationLevel === o.level;
                return (
                  <Pressable
                    key={o.level}
                    onPress={() => pickLevel(o.level)}
                    accessibilityRole="radio"
                    accessibilityLabel={t(o.label)}
                    accessibilityState={{ checked: on }}
                    style={[styles.option, i > 0 && { borderTopColor: theme.borderSubtle, borderTopWidth: StyleSheet.hairlineWidth }]}
                  >
                    <View style={styles.optionCopy}>
                      <ThemedText style={TextStyles.name}>{t(o.label)}</ThemedText>
                      <ThemedText style={TextStyles.caption} themeColor="textSecondary">{t(o.detail)}</ThemedText>
                    </View>
                    <View style={[styles.radio, { borderColor: on ? theme.brand : theme.borderStrong }]}>
                      {on ? <View style={[styles.radioDot, { backgroundColor: theme.brand }]} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            <Pressable
              onPress={isAdmin ? () => setEditing(true) : undefined}
              disabled={!isAdmin}
              accessibilityRole={isAdmin ? 'button' : undefined}
              accessibilityLabel={`${t('groups.groupSettings')}, ${settingsSummary(group)}`}
              style={styles.cardRow}
            >
              <Ionicons name="settings-outline" size={20} color={theme.textPrimary} />
              <View style={styles.optionCopy}>
                <ThemedText style={TextStyles.body}>{t('groups.groupSettings')}</ThemedText>
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">{settingsSummary(group)}</ThemedText>
              </View>
              {isAdmin ? <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} /> : null}
            </Pressable>
          </View>

          <View style={styles.section}>
            <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">{membersHeader}</ThemedText>
            {canAdd ? (
              <Pressable
                onPress={() => router.push(`/(app)/groups/${groupId}/add` as never)}
                accessibilityRole="button"
                accessibilityLabel={t('groups.addPeople')}
                style={({ pressed }) => [styles.member, pressed && { opacity: 0.7 }]}
              >
                <View style={[styles.addIcon, { backgroundColor: theme.brandSubtle }]}>
                  <Ionicons name="person-add-outline" size={18} color={theme.textOnBrandSubtle} />
                </View>
                <ThemedText style={TextStyles.name} themeColor="textBrand">{t('groups.addPeople')}</ThemedText>
              </Pressable>
            ) : null}
            {ordered.map((m) => (
              <MemberRow key={m.person.userId} member={m} viewerId={viewerId} createdById={createdById}
                onPress={() => setSelected(m)} />
            ))}
          </View>

          <View style={[styles.card, { backgroundColor: theme.surface }]}>
            <Pressable onPress={confirmLeave} accessibilityRole="button" accessibilityLabel={t('groups.leave')}
              style={styles.cardRow}>
              <Ionicons name="exit-outline" size={20} color={theme.danger} />
              <ThemedText style={[TextStyles.name, { color: theme.danger }]}>{t('groups.leave')}</ThemedText>
            </Pressable>
            <Pressable onPress={() => setReporting(true)} accessibilityRole="button" accessibilityLabel={t('groups.reportGroup')}
              style={[styles.cardRow, { borderTopColor: theme.borderSubtle, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <Ionicons name="flag-outline" size={20} color={theme.danger} />
              <ThemedText style={[TextStyles.name, { color: theme.danger }]}>{t('groups.reportGroup')}</ThemedText>
            </Pressable>
          </View>
        </ScrollView>
      </SafeAreaView>

      <ActionSheet
        visible={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? t('groups.memberOptions', { name: selected.person.displayName }) : undefined}
        groups={selected ? memberActions(selected) : []}
      />
      <EditSheet group={group} visible={editing} onClose={() => setEditing(false)}
        onSave={async (changes) => {
          await detail.update(changes);
          toast.show(t('groups.saved'));
        }} />
      <ReportSheet visible={reporting} title={t('groups.reportGroup')} onClose={() => setReporting(false)}
        onSubmit={(input) => detail.report(input.reason, input.details)} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: Spacing.three, paddingTop: Spacing.two, gap: Spacing.four - 4, paddingBottom: Spacing.six },
  hero: { alignItems: 'center', gap: Spacing.one },
  heroAvatar: { marginBottom: Spacing.two },
  center: { textAlign: 'center' },
  description: { marginTop: 6 },
  section: { gap: Spacing.two },
  card: { borderRadius: BorderRadius.lg },
  option: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three - 4, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56 },
  optionCopy: { flex: 1, gap: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three - 4, paddingHorizontal: 14, minHeight: 52 },
  member: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three - 4, minHeight: 56 },
  memberBody: { flex: 1, minWidth: 0, gap: 1 },
  addIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  adminTag: { paddingHorizontal: Spacing.two, paddingVertical: 3, borderRadius: 6 },
});
