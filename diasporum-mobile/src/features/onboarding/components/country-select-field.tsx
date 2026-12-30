/**
 * Country field (label, then flag, name and chevron) that opens the
 * `CountryPickerSheet` bottom sheet.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { t } from '@/core/i18n';
import { useTheme } from '@/hooks/use-theme';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import type { CountryView } from '@/features/communities/types/community-types';
import { CountryFlag, CountryPickerSheet } from './country-picker-sheet';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Small round flag used in pills and chips. */
export function FlagBadge({ emoji, size = 30 }: { emoji: string | null | undefined; size?: number }) {
  return <CountryFlag emoji={emoji} size={size} />;
}

export function CountrySelectField({
  caption,
  placeholder,
  sheetSubtitle,
  icon,
  countries,
  value,
  onChange,
  loading,
  error,
  loadError,
  onRetry,
}: {
  caption: string;
  placeholder: string;
  sheetSubtitle?: string;
  icon: IconName;
  countries: CountryView[];
  value: string | null;
  onChange: (countryId: string) => void;
  loading?: boolean;
  error?: string | null;
  loadError?: string | null;
  onRetry?: () => void;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const selected = countries.find((c) => c.id === value);

  return (
    <View style={styles.container}>
      <ThemedText style={styles.caption} themeColor="textSecondary">{caption}</ThemedText>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${caption}: ${selected?.name ?? t('common.notSelected')}`}
        accessibilityHint={t('onboarding.opensCountryList')}
        style={({ pressed }) => [
          styles.field,
          {
            borderColor: error ? theme.error : theme.border,
            backgroundColor: pressed ? theme.backgroundElement : theme.canvas,
          },
        ]}>
        <ThemedText style={styles.flag}>{selected?.flagEmoji ?? '🌍'}</ThemedText>
        <ThemedText
          numberOfLines={1}
          style={styles.value}
          themeColor={selected ? 'text' : 'textTertiary'}>
          {selected?.name ?? placeholder}
        </ThemedText>
        <Ionicons name="chevron-down" size={20} color={theme.textSecondary} />
      </Pressable>
      {error ? (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle" size={14} color={theme.error} />
          <ThemedText style={[styles.error, { color: theme.error }]} accessibilityRole="alert">
            {error}
          </ThemedText>
        </View>
      ) : null}

      <CountryPickerSheet
        visible={open}
        title={caption}
        subtitle={sheetSubtitle}
        icon={icon}
        countries={countries}
        selectedId={value}
        onSelect={(country) => onChange(country.id)}
        onClose={() => setOpen(false)}
        loading={loading}
        error={loadError}
        onRetry={onRetry}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 6 },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    minHeight: 60,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.three,
  },
  flag: { fontSize: 22, lineHeight: 30 },
  value: { flex: 1, fontSize: 17, lineHeight: 23 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 2 },
  error: { fontSize: 12, lineHeight: 16 },
});
