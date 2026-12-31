/**
 * New group, step 2 — name and settings, a preview of who's in it (invited
 * people with a dashed ring, and a line saying who gets an invite), then
 * Create. Success replaces the whole New group flow with the conversation.
 * Stage 1 has no group photo, so there's no photo picker.
 */
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { t } from '@/core/i18n';
import { useSession } from '@/core/session/session-provider';
import { useTheme } from '@/hooks/use-theme';
import { KeyboardAwareScrollView } from '@/shared/components/keyboard-aware-scroll-view';
import { PrimaryButton } from '@/shared/components/primary-button';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { PersonAvatar } from '../components/group-avatar';
import { GroupScreenHeader } from '../components/group-screen-header';
import {
  GroupSettingsForm,
  isValidGroupName,
  type GroupSettingsValue,
} from '../components/group-settings-form';
import { createGroupsApi } from '../services/groups-api';
import { groupErrorMessage } from '../utils/group-errors';
import { firstName, joinNames } from '../utils/group-text';
import { newGroupDraft } from '../utils/new-group-draft';

/** Avatars shown in the members preview before "+N". */
const PREVIEW_MAX = 6;

export default function NewGroupDetailsScreen() {
  const theme = useTheme();
  const { apiClient } = useSession();
  const [chosen] = useState(() => newGroupDraft.get());
  const [value, setValue] = useState<GroupSettingsValue>({
    name: '', description: '', membersCanAdd: true, adminsOnlySend: false,
  });
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const invited = chosen.filter((c) => c.addMode === 'INVITE');
  const invitedNames = joinNames(invited.map((c) => firstName(c.person.displayName)));
  const shown = chosen.slice(0, PREVIEW_MAX - 1);
  const more = chosen.length - shown.length;

  const create = async () => {
    if (creating) return;
    if (!isValidGroupName(value.name)) {
      setError(t('groups.nameRequired'));
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const description = value.description.trim();
      const result = await createGroupsApi(apiClient).create({
        name: value.name.trim(),
        ...(description ? { description } : {}),
        membersCanAdd: value.membersCanAdd,
        adminsOnlySend: value.adminsOnlySend,
        memberIds: chosen.map((c) => c.person.userId),
      });
      newGroupDraft.clear();
      router.replace(`/(app)/groups/${result.group.id}` as never);
    } catch (err) {
      setError(groupErrorMessage(err));
      setCreating(false);
    }
  };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        <GroupScreenHeader title={t('groups.title')} subtitle={t('groups.nameAndSettings')} />
        <KeyboardAwareScrollView contentContainerStyle={styles.content}>
          <GroupSettingsForm value={value} onChange={(next) => { setValue(next); setError(null); }} />
          <View style={styles.members}>
            <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">
              {t('groups.membersCount', { count: chosen.length + 1 })}
            </ThemedText>
            <View style={styles.avatars} importantForAccessibility="no-hide-descendants">
              <View style={[styles.you, { backgroundColor: theme.brandSubtle }]}>
                <ThemedText style={[TextStyles.labelSmall, { color: theme.textOnBrandSubtle }]}>
                  {t('groups.you')}
                </ThemedText>
              </View>
              {shown.map((c) => (
                <PersonAvatar key={c.person.userId} person={c.person} size={40} dashed={c.addMode === 'INVITE'} />
              ))}
              {more > 0 ? (
                <View style={[styles.you, { backgroundColor: theme.surface }]}>
                  <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">{`+${more}`}</ThemedText>
                </View>
              ) : null}
            </View>
            {invited.length > 0 ? (
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                {invited.length === 1
                  ? t('groups.inviteNoteOne', { names: invitedNames })
                  : t('groups.inviteNoteMany', { names: invitedNames })}
              </ThemedText>
            ) : null}
          </View>
          {error ? (
            <ThemedText style={TextStyles.secondary} themeColor="danger" accessibilityRole="alert">{error}</ThemedText>
          ) : null}
        </KeyboardAwareScrollView>
        <View style={[styles.footer, { borderTopColor: theme.borderSubtle }]}>
          <PrimaryButton label={t('groups.create')} onPress={() => void create()} loading={creating}
            disabled={!isValidGroupName(value.name)} />
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: Spacing.three, gap: Spacing.three },
  members: { gap: Spacing.two },
  avatars: { flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' },
  you: { width: 40, height: 40, borderRadius: BorderRadius.full, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three - 4, borderTopWidth: StyleSheet.hairlineWidth },
});
