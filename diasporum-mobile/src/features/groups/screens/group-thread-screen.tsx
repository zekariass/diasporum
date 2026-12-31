/**
 * A group conversation (route `groups/[id]`), in the DM thread's layout:
 *  - header: stacked avatar, name and "N members · tap for group info";
 *  - inverted message list with day pills, centred system lines, sender name
 *    and avatar on others' runs, reply quotes, highlighted @mentions and
 *    "Message deleted";
 *  - "Seen by N" under your latest message (opens who has and hasn't);
 *  - the typing line ("Dawit is typing", "2 people are typing");
 *  - the composer with @mention suggestions, or a read-only bar when only
 *    admins can send; long-press a message to reply, delete or report.
 * Messages are marked read while the screen is in view. If the viewer is
 * removed (or the group 404s) it says so and goes back; a 404 for someone
 * who is only invited opens the invite instead.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { t } from '@/core/i18n';
import { safeBackOrHome } from '@/core/navigation/safe-back';
import { useSession } from '@/core/session/session-provider';
import { useTheme } from '@/hooks/use-theme';
import { RoundIconButton } from '@/shared/components/concept-kit';
import { ReportSheet } from '@/shared/components/report-sheet';
import { StateView } from '@/shared/components/screen-states';
import { ActionSheet, type ActionSheetItem } from '@/shared/components/social/action-sheet';
import { useToast } from '@/shared/components/social/toast';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { TypingIndicator } from '@/features/messaging/components/typing-indicator';
import { formatDayLabel, isSameDay } from '@/features/messaging/utils/conversation-section';
import { GroupAvatar, PersonAvatar } from '../components/group-avatar';
import { GroupComposer } from '../components/group-composer';
import { DayPill, GroupBubble, SystemLine } from '../components/group-message';
import { SeenSheet } from '../components/seen-sheet';
import { useGroup } from '../hooks/use-group';
import { useGroupMessages, type GroupThreadItem } from '../hooks/use-group-messages';
import { createGroupsApi } from '../services/groups-api';
import { systemEventText, typingLabel } from '../utils/group-text';
import type { GroupDetail, GroupMessage, Person } from '../types/group-types';

const createdAtOf = (item: GroupThreadItem) =>
  item.kind === 'server' ? item.message.createdAt : item.pending.createdAt;

/** Who wrote a row; pending rows are always the viewer's. */
const senderOf = (item: GroupThreadItem, viewerId: string): string | null =>
  item.kind === 'pending' ? viewerId
    : item.message.type === 'SYSTEM' ? null : item.message.sender?.userId ?? null;

/** Two rows in one run: same sender, same day, neither a system line. */
function sameRun(a: GroupThreadItem | undefined, b: GroupThreadItem | undefined, viewerId: string): boolean {
  if (!a || !b) return false;
  const sa = senderOf(a, viewerId);
  return !!sa && sa === senderOf(b, viewerId) && isSameDay(createdAtOf(a), createdAtOf(b));
}

/** The header's two faces: recent speakers first, then other members. */
function headerPeople(group: GroupDetail | null, messages: GroupMessage[], viewerId: string): Person[] {
  if (!group) return [];
  const active = group.members.filter((m) => m.status === 'ACTIVE' && m.person.userId !== viewerId);
  const byId = new Map(active.map((m) => [m.person.userId, m.person]));
  const out: Person[] = [];
  for (const m of messages) {
    const id = m.sender?.userId;
    if (id && byId.has(id) && !out.some((p) => p.userId === id)) out.push(byId.get(id)!);
    if (out.length === 2) return out;
  }
  for (const m of active) {
    if (!out.some((p) => p.userId === m.person.userId)) out.push(m.person);
    if (out.length === 2) break;
  }
  return out;
}

function ThreadHeader({ group, people, onOpen }: {
  group: GroupDetail | null;
  people: Person[];
  onOpen: () => void;
}) {
  const theme = useTheme();
  const members = group?.memberCount ?? 0;
  return (
    <View style={[styles.header, { borderBottomColor: theme.borderSubtle }]}>
      <RoundIconButton icon="chevron-back" label="Back" onPress={safeBackOrHome} />
      {group ? (
        <Pressable onPress={onOpen} style={styles.headerMain} accessibilityRole="button"
          accessibilityLabel={`${group.name}, ${t('groups.openInfo')}`}>
          <GroupAvatar people={people} size={44} />
          <View style={styles.headerText}>
            <ThemedText style={TextStyles.headline} numberOfLines={1}>{group.name}</ThemedText>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
              {members === 1 ? t('groups.membersLineOne') : t('groups.membersLine', { count: members })}
            </ThemedText>
          </View>
        </Pressable>
      ) : <View style={styles.headerMain} />}
    </View>
  );
}

export default function GroupThreadScreen() {
  const theme = useTheme();
  const toast = useToast();
  const focused = useIsFocused();
  const { session, apiClient } = useSession();
  const viewerId = session?.me.id ?? '';
  const params = useLocalSearchParams<{ id: string }>();
  const groupId = String(params.id);

  const detail = useGroup(groupId);
  const { group } = detail;
  /** After a 404: 'none' once we know there's no pending invite either. */
  const [invite, setInvite] = useState<'none' | null>(null);
  const goneRaw = detail.gone ?? null;
  const thread = useGroupMessages(groupId, viewerId, { active: focused && !goneRaw });
  const gone = goneRaw ?? (thread.gone ? 'NOT_FOUND' : null);

  const [replyTo, setReplyTo] = useState<GroupMessage | null>(null);
  const [menuFor, setMenuFor] = useState<GroupMessage | null>(null);
  const [reporting, setReporting] = useState<GroupMessage | null>(null);
  const [seenOpen, setSeenOpen] = useState(false);

  // A 404 for someone who is only invited: show the invite instead.
  const checkingInvite = gone === 'NOT_FOUND' && !group && invite === null;
  const inviteAsked = useRef(false);
  useEffect(() => {
    if (!checkingInvite || inviteAsked.current) return;
    inviteAsked.current = true;
    createGroupsApi(apiClient).invites()
      .then((invites) => {
        if (Array.isArray(invites) && invites.some((i) => i.groupId === groupId)) {
          router.replace(`/(app)/groups/invite/${groupId}` as never);
        } else {
          setInvite('none');
        }
      })
      .catch(() => setInvite('none'));
  }, [checkingInvite, apiClient, groupId]);

  // Removed (or the group is gone): say so and leave, once, while in view.
  const left = useRef(false);
  const removed = !!gone && !checkingInvite;
  useEffect(() => {
    if (!removed || !focused || left.current) return;
    left.current = true;
    toast.show(t('groups.removedTitle'));
    safeBackOrHome();
  }, [removed, focused, toast]);

  const activeOthers = useMemo(
    () => (group?.members ?? []).filter((m) => m.status === 'ACTIVE' && m.person.userId !== viewerId)
      .map((m) => m.person),
    [group, viewerId],
  );
  const names = useMemo(() => new Map((group?.members ?? [])
    .map((m) => [m.person.userId, m.person.displayName])), [group]);
  const people = useMemo(() => headerPeople(group, thread.messages, viewerId),
    [group, thread.messages, viewerId]);

  const isAdmin = group?.myRole === 'ADMIN';
  const readOnly = !!group?.adminsOnlySend && !isAdmin;
  const typingNames = thread.typingUserIds.map((id) => names.get(id) ?? t('groups.someone'));
  const typer = thread.typingUserIds.length === 1
    ? group?.members.find((m) => m.person.userId === thread.typingUserIds[0])?.person : undefined;
  const latestOwnId = thread.latestOwn?.id ?? null;
  const seenCount = thread.seen?.seenBy.length ?? 0;

  const openInfo = () => router.push(`/(app)/groups/${groupId}/info` as never);

  if (removed) {
    return (
      <ThemedView style={styles.root}>
        <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
          <ThreadHeader group={null} people={[]} onOpen={openInfo} />
          <StateView icon="exit-outline" title={t('groups.removedTitle')} body={t('groups.removedBody')}
            actionLabel={t('groups.backToInbox')} onAction={() => router.dismissTo('/(app)/(tabs)/messages' as never)}
            style={styles.flex} />
        </SafeAreaView>
      </ThemedView>
    );
  }

  const menuItems: ActionSheetItem[][] = menuFor ? [
    readOnly ? [] : [{ key: 'reply', label: t('groups.reply'), icon: 'arrow-undo-outline',
      onPress: () => setReplyTo(menuFor) }],
    (menuFor.sender?.userId === viewerId || isAdmin) ? [{
      key: 'delete', label: t('groups.deleteMessage'), icon: 'trash-outline', destructive: true,
      confirm: { message: t('groups.deleteConfirm'), confirmLabel: t('groups.deleteMessage') },
      onPress: () => void thread.deleteMessage(menuFor.id),
    }] : [],
    menuFor.sender?.userId !== viewerId ? [{
      key: 'report', label: t('groups.report'), icon: 'flag-outline', destructive: true,
      onPress: () => setReporting(menuFor),
    }] : [],
  ] : [];

  const renderItem = ({ item, index }: { item: GroupThreadItem; index: number }) => {
    const older = thread.items[index + 1];
    const newer = thread.items[index - 1];
    const startsDay = !older || !isSameDay(createdAtOf(older), createdAtOf(item));
    let row: React.ReactNode;
    if (item.kind === 'pending') {
      const p = item.pending;
      row = (
        <GroupBubble mine sender={null} body={p.body} deleted={false} mentions={p.mentions} replyTo={p.replyTo}
          createdAt={p.createdAt} showName={false} showAvatar={false} status={p.status}
          onPress={p.status === 'failed' ? () => void thread.retry(p.localId) : undefined} />
      );
    } else if (item.message.type === 'SYSTEM') {
      row = <SystemLine text={systemEventText(item.message.systemEvent, viewerId, names)} />;
    } else {
      const m = item.message;
      const mine = m.sender?.userId === viewerId;
      const canAct = !m.deleted;
      row = (
        <View>
          <GroupBubble mine={mine} sender={m.sender} body={m.body} deleted={m.deleted} mentions={m.mentions ?? []}
            replyTo={m.replyTo} createdAt={m.createdAt}
            showName={!sameRun(item, older, viewerId)} showAvatar={!sameRun(item, newer, viewerId)}
            onLongPress={canAct ? () => setMenuFor(m) : undefined} />
          {m.id === latestOwnId && thread.seen ? (
            <Pressable onPress={() => setSeenOpen(true)} accessibilityRole="button" style={styles.seen}
              accessibilityLabel={seenCount > 0 ? t('groups.seenBy', { count: seenCount }) : t('groups.notSeenYet')}>
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                {seenCount > 0 ? t('groups.seenBy', { count: seenCount }) : t('groups.notSeenYet')}
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
      );
    }
    // One View per cell keeps the day pill above its row in an inverted list.
    return (
      <View>
        {startsDay ? <DayPill label={formatDayLabel(createdAtOf(item))} /> : null}
        {row}
      </View>
    );
  };

  const loadingFirst = (detail.loading || thread.loading) && !group && thread.items.length === 0;
  const error = thread.error ?? (group ? null : detail.error);

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <ThreadHeader group={group} people={people} onOpen={openInfo} />
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          {loadingFirst || checkingInvite ? (
            <View style={styles.center}><ActivityIndicator color={theme.brand} /></View>
          ) : !group && detail.error ? (
            <StateView icon="cloud-offline-outline" tone="error" title={t('groups.loadFailed')} body={detail.error}
              actionLabel={t('common.retry')} actionIcon="refresh"
              onAction={() => { void detail.reload(); void thread.reload(); }} style={styles.flex} />
          ) : (
            <FlatList
              data={thread.items}
              inverted
              style={styles.flex}
              keyExtractor={(item) => (item.kind === 'server' ? item.message.id : item.pending.localId)}
              renderItem={renderItem}
              onEndReached={() => void thread.loadOlder()}
              onEndReachedThreshold={0.4}
              contentContainerStyle={styles.list}
              ListFooterComponent={thread.loadingOlder
                ? <ActivityIndicator color={theme.brand} style={styles.older} /> : undefined}
              ListHeaderComponent={
                <TypingIndicator visible={typingNames.length > 0} label={typingLabel(typingNames)}
                  leading={typer ? <PersonAvatar person={typer} size={28} /> : undefined} />
              }
            />
          )}

          {error && group ? (
            <Pressable onPress={thread.dismissError} accessibilityRole="alert"
              accessibilityHint={t('common.dismissAlert')}
              style={[styles.errorBanner, { backgroundColor: theme.errorSurface }]}>
              <Ionicons name="alert-circle" size={16} color={theme.error} />
              <ThemedText style={[styles.errorText, { color: theme.error }]}>{error}</ThemedText>
              <Ionicons name="close" size={16} color={theme.error} />
            </Pressable>
          ) : null}

          {!group ? null : readOnly ? (
            <View style={[styles.readOnly, { borderTopColor: theme.borderSubtle }]}>
              <Ionicons name="megaphone-outline" size={16} color={theme.textSecondary} />
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">{t('groups.adminsOnlyBar')}</ThemedText>
            </View>
          ) : (
            <GroupComposer
              members={activeOthers}
              replyTo={replyTo}
              onCancelReply={() => setReplyTo(null)}
              onTyping={thread.notifyTyping}
              onSend={(body, mentions) => {
                const reply = replyTo;
                setReplyTo(null);
                void thread.send(body, { replyTo: reply, mentions });
              }}
            />
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>

      <ActionSheet visible={!!menuFor} onClose={() => setMenuFor(null)} groups={menuItems}
        title={menuFor?.body ?? undefined} />
      <ReportSheet
        visible={!!reporting}
        title={t('groups.reportMessage')}
        onClose={() => setReporting(null)}
        onSubmit={(input) => thread.report(reporting!.id, input.reason, input.details)}
      />
      <SeenSheet visible={seenOpen} seen={thread.seen} onClose={() => setSeenOpen(false)} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.two,
    paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerText: { flex: 1, minWidth: 0 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  older: { marginVertical: Spacing.three },
  seen: { alignSelf: 'flex-end', paddingHorizontal: 2, paddingVertical: Spacing.one, minHeight: 24 },
  readOnly: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.two,
    paddingHorizontal: Spacing.three, paddingVertical: Spacing.three, borderTopWidth: StyleSheet.hairlineWidth,
  },
  errorBanner: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginHorizontal: Spacing.three,
    marginBottom: Spacing.two, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two,
    borderRadius: BorderRadius.md,
  },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600' },
});
