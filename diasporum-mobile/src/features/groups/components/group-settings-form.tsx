/**
 * Name, description and the two group switches — shared by "New group"
 * (step 2) and the admin's Group settings sheet.
 */
import React, { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Fonts } from '@/constants/theme';
import { t } from '@/core/i18n';
import { useTheme } from '@/hooks/use-theme';
import { Toggle } from '@/shared/components/toggle';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';
import { GROUP_DESCRIPTION_MAX, GROUP_NAME_MAX } from '../types/group-types';

export interface GroupSettingsValue {
  name: string;
  description: string;
  membersCanAdd: boolean;
  adminsOnlySend: boolean;
}

/** A name is 1–60 characters once trimmed. */
export function isValidGroupName(name: string): boolean {
  const n = name.trim().length;
  return n >= 1 && n <= GROUP_NAME_MAX;
}

function Field({ label, optional = false, value, onChangeText, maxLength, multiline = false }: {
  label: string;
  optional?: boolean;
  value: string;
  onChangeText: (text: string) => void;
  maxLength: number;
  multiline?: boolean;
}) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">
        {label}
        {optional ? <ThemedText style={TextStyles.caption} themeColor="textMuted">{` ${t('groups.optional')}`}</ThemedText> : null}
      </ThemedText>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        maxLength={maxLength}
        multiline={multiline}
        accessibilityLabel={label}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholderTextColor={theme.textMuted}
        style={[styles.input, multiline && styles.multiline, {
          backgroundColor: theme.surface,
          color: theme.textPrimary,
          borderColor: focused ? theme.brand : theme.surface,
        }]}
      />
    </View>
  );
}

function SwitchRow({ title, detail, value, onChange }: {
  title: string;
  detail: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.switchRow}>
      <View style={styles.switchCopy}>
        <ThemedText style={TextStyles.name}>{title}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">{detail}</ThemedText>
      </View>
      <Toggle value={value} onValueChange={onChange} accessibilityLabel={title} />
    </View>
  );
}

export function GroupSettingsForm({ value, onChange }: {
  value: GroupSettingsValue;
  onChange: (next: GroupSettingsValue) => void;
}) {
  const theme = useTheme();
  const set = (patch: Partial<GroupSettingsValue>) => onChange({ ...value, ...patch });
  return (
    <View style={styles.form}>
      <Field label={t('groups.name')} value={value.name} maxLength={GROUP_NAME_MAX}
        onChangeText={(name) => set({ name })} />
      <Field label={t('groups.description')} optional value={value.description} multiline
        maxLength={GROUP_DESCRIPTION_MAX} onChangeText={(description) => set({ description })} />
      <View style={[styles.card, { backgroundColor: theme.surface }]}>
        <SwitchRow title={t('groups.membersCanAdd')} detail={t('groups.membersCanAddDetail')}
          value={value.membersCanAdd} onChange={(membersCanAdd) => set({ membersCanAdd })} />
        <View style={[styles.divider, { backgroundColor: theme.borderSubtle }]} />
        <SwitchRow title={t('groups.adminsOnlySend')} detail={t('groups.adminsOnlySendDetail')}
          value={value.adminsOnlySend} onChange={(adminsOnlySend) => set({ adminsOnlySend })} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: Spacing.three },
  field: { gap: 6 },
  input: {
    minHeight: 48, paddingHorizontal: Spacing.three, borderRadius: BorderRadius.md + 2, borderWidth: 1,
    fontFamily: Fonts.regular, fontSize: 16,
  },
  multiline: { minHeight: 72, paddingTop: 12, paddingBottom: 12, fontSize: 15, textAlignVertical: 'top' },
  card: { borderRadius: BorderRadius.lg },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three - 4, paddingHorizontal: 14, paddingVertical: 12 },
  switchCopy: { flex: 1, gap: 2 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 14 },
});
