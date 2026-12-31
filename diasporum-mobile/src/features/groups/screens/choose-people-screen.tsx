/**
 * New group, step 1 — choose people (also "Add people" from Group info).
 *
 * Candidates are the people you follow, your followers and your recent DM
 * partners. Each row says what adding them does (`addMode`, decided again by
 * the server on add): people who follow you join straight away, others get an
 * invite, and people who don't take messages from you can't be chosen. The
 * chosen people sit in a row of chips under the search; the header counts
 * the group against its 50-person limit (you included).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { t, type TranslationKey } from '@/core/i18n';
import { safeBackOrHome } from '@/core/navigation/safe-back';
import { useTheme } from '@/hooks/use-theme';
import { SearchPill, SectionOverline } from '@/shared/components/concept-kit';
import { StateView } from '@/shared/components/screen-states';
import { useToast } from '@/shared/components/social/toast';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { PersonAvatar } from '../components/group-avatar';
import { GroupScreenHeader, HeaderPill } from '../components/group-screen-header';
import { useGroup } from '../hooks/use-group';
import { useGroupCandidates } from '../hooks/use-group-candidates';
import { firstName } from '../utils/group-text';
import { newGroupDraft } from '../utils/new-group-draft';
import {
  GROUP_MAX_MEMBERS,
  type CandidateReason,
  type GroupCandidate,
} from '../types/group-types';

const REASON_NOTE: Record<CandidateReason, TranslationKey> = {
  FOLLOWS_YOU: 'groups.reasonFollowsYou',
  NEEDS_INVITE: 'groups.reasonNeedsInvite',
  NOT_ACCEPTING: 'groups.reasonNotAccepting',
  ALREADY_MEMBER: 'groups.reasonAlreadyMember',
  INVITE_PENDING: 'groups.reasonInvitePending',
};

/** What the row says about adding this person. */
export function candidateNote(c: GroupCandidate): string {
  const key = REASON_NOTE[c.reason]
    ?? (c.addMode === 'DIRECT' ? 'groups.reasonFollowsYou'
      : c.addMode === 'INVITE' ? 'groups.reasonNeedsInvite' : 'groups.reasonNotAccepting');
  return t(key);
}

/** Only DIRECT and INVITE people who aren't in (or invited to) the group yet. */
export function isChoosable(c: GroupCandidate): boolean {
  return c.addMode !== 'NOT_ALLOWED' && c.reason !== 'ALREADY_MEMBER' && c.reason !== 'INVITE_PENDING';
}

function CandidateRow({ candidate, selected, disabled, onToggle }: {
  candidate: GroupCandidate;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const theme = useTheme();
  const note = candidateNote(candidate);
  return (
    <Pressable
      onPress={onToggle}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityLabel={`${candidate.person.displayName}, ${note}`}
      accessibilityState={{ checked: selected, disabled }}
      style={({ pressed }) => [styles.row, { opacity: disabled ? 0.45 : 1 },
        pressed && { backgroundColor: theme.pressed }]}
    >
      <PersonAvatar person={candidate.person} size={44} />
      <View style={styles.rowBody}>
        <ThemedText style={styles.rowName} numberOfLines={1}>{candidate.person.displayName}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>{note}</ThemedText>
      </View>
      {selected ? (
        <View style={[styles.check, { backgroundColor: theme.brand }]}>
          <Ionicons name="checkmark" size={16} color={theme.textOnBrand} />
        </View>
      ) : isChoosable(candidate) ? (
        <View style={[styles.check, styles.ring, { borderColor: theme.borderStrong }]} />
      ) : null}
    </Pressable>
  );
}

function ChosenChip({ candidate, onRemove }: { candidate: GroupCandidate; onRemove: () => void }) {
  const theme = useTheme();
  const name = candidate.person.displayName;
  return (
    <View style={styles.chip}>
      <PersonAvatar person={candidate.person} size={48} />
      <Pressable
        onPress={onRemove}
        accessibilityRole="button"
        accessibilityLabel={t('groups.removeNamed', { name })}
        hitSlop={6}
        style={[styles.chipRemove, { backgroundColor: theme.borderStrong, borderColor: theme.canvas }]}
      >
        <Ionicons name="close" size={12} color={theme.textPrimary} />
      </Pressable>
      <ThemedText style={styles.chipName} themeColor="textSecondary" numberOfLines={1}>
        {firstName(name)}
      </ThemedText>
    </View>
  );
}

export default function ChoosePeopleScreen({ groupId }: {
  /** Set to add people to an existing group; unset for a new group. */
  groupId?: string;
}) {
  const theme = useTheme();
  const toast = useToast();
  const adding = !!groupId;
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<GroupCandidate[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { candidates, loading, error: loadError, retry } = useGroupCandidates(query, groupId);
  const existing = useGroup(groupId ?? '', { enabled: adding });
  const group = adding ? existing.group : null;

  // A new flow starts with nobody chosen.
  useEffect(() => {
    if (!adding) newGroupDraft.clear();
  }, [adding]);

  // You count in a new group; an existing one counts its members and invites.
  const base = adding ? (group?.members.length ?? 0) : 1;
  const room = GROUP_MAX_MEMBERS - base;
  const full = chosen.length >= room;
  const chosenIds = useMemo(() => new Set(chosen.map((c) => c.person.userId)), [chosen]);

  const toggle = (c: GroupCandidate) => {
    setError(null);
    setChosen((prev) => (prev.some((p) => p.person.userId === c.person.userId)
      ? prev.filter((p) => p.person.userId !== c.person.userId)
      : prev.length >= room ? prev : [...prev, c]));
  };

  const next = async () => {
    if (chosen.length === 0) return;
    if (!adding) {
      newGroupDraft.set(chosen);
      router.push('/(app)/groups/new/details' as never);
      return;
    }
    setSaving(true);
    try {
      await existing.addMembers(chosen.map((c) => c.person.userId));
      toast.show(t('groups.addedToast'));
      safeBackOrHome();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.somethingWentWrong'));
    } finally {
      setSaving(false);
    }
  };

  const needle = query.trim();
  const empty = loading ? (
    <ActivityIndicator color={theme.brand} style={styles.loading} accessibilityLabel={t('common.loading')} />
  ) : loadError ? (
    <StateView icon="cloud-offline-outline" tone="error" title={loadError}
      actionLabel={t('common.retry')} actionIcon="refresh" onAction={retry} />
  ) : needle ? (
    <StateView icon="search-outline" title={t('groups.noMatches', { query: needle })} />
  ) : (
    <StateView icon="people-outline" title={t('groups.noCandidatesTitle')} body={t('groups.noCandidatesBody')} />
  );

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <GroupScreenHeader
          title={adding ? t('groups.addTitle') : t('groups.title')}
          subtitle={t('groups.countLabel', { count: base + chosen.length, max: GROUP_MAX_MEMBERS })}
          trailing={
            <HeaderPill label={adding ? t('groups.add') : t('groups.next')} onPress={() => void next()}
              disabled={chosen.length === 0} busy={saving} />
          }
        />
        <View style={styles.top}>
          <SearchPill placeholder={t('groups.searchPeople')} value={query} onChangeText={setQuery} />
          {chosen.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}
              keyboardShouldPersistTaps="handled">
              {chosen.map((c) => (
                <ChosenChip key={c.person.userId} candidate={c} onRemove={() => toggle(c)} />
              ))}
            </ScrollView>
          ) : null}
          <View style={[styles.note, { backgroundColor: theme.surface }]}>
            <Ionicons name="information-circle-outline" size={18} color={theme.textSecondary} />
            <ThemedText style={[TextStyles.caption, styles.noteText]} themeColor="textSecondary">
              {t('groups.addRule')}
            </ThemedText>
          </View>
          {full ? (
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" accessibilityLiveRegion="polite">
              {t('groups.limitReached', { max: GROUP_MAX_MEMBERS })}
            </ThemedText>
          ) : null}
          {error ? (
            <ThemedText style={TextStyles.caption} themeColor="danger" accessibilityRole="alert">{error}</ThemedText>
          ) : null}
        </View>
        <FlatList
          data={candidates}
          keyExtractor={(c) => c.person.userId}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={candidates.length > 0
            ? <SectionOverline>{t('groups.peopleYouCanMessage')}</SectionOverline> : undefined}
          renderItem={({ item }) => {
            const selected = chosenIds.has(item.person.userId);
            return (
              <CandidateRow candidate={item} selected={selected}
                disabled={!isChoosable(item) || (!selected && full)} onToggle={() => toggle(item)} />
            );
          }}
          ListEmptyComponent={empty}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three, gap: Spacing.three },
  chips: { gap: Spacing.three, paddingTop: Spacing.one },
  chip: { width: 56, alignItems: 'center', gap: 4 },
  chipRemove: {
    position: 'absolute', top: -4, right: -2, width: 24, height: 24, borderRadius: 12,
    borderWidth: 2, alignItems: 'center', justifyContent: 'center',
  },
  chipName: { fontSize: 12, lineHeight: 16, maxWidth: 56 },
  note: {
    flexDirection: 'row', gap: 10, paddingHorizontal: 14, paddingVertical: Spacing.three - 4,
    borderRadius: BorderRadius.md + 2,
  },
  noteText: { flex: 1 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.three - 4,
    paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, minHeight: 62,
  },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
  rowName: { ...TextStyles.name, fontSize: 16 },
  check: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  ring: { borderWidth: 2 },
  loading: { marginTop: Spacing.five },
});
