/**
 * Large country field (flag, label, name, chevron) that opens the
 * `CountryPickerSheet` bottom sheet. Used by the two country steps.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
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
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${caption}: ${selected?.name ?? 'not selected'}`}
        accessibilityHint="Opens the country list"
        style={({ pressed }) => [
          styles.field,
          {
            borderColor: error ? theme.error : selected ? theme.primary : theme.border,
            backgroundColor: pressed ? theme.backgroundElement : theme.background,
          },
          selected && !error && { shadowColor: theme.primary, ...styles.selectedShadow },
        ]}>
        {selected ? (
          <CountryFlag emoji={selected.flagEmoji} size={48} />
        ) : (
          <View
            style={[
              styles.placeholderIcon,
              { backgroundColor: error ? theme.errorSurface : theme.primarySurface },
            ]}>
            <Ionicons name={icon} size={22} color={error ? theme.error : theme.primary} />
          </View>
        )}
        <View style={styles.text}>
          <ThemedText style={styles.caption} themeColor="textSecondary">{caption}</ThemedText>
          <ThemedText
            numberOfLines={1}
            style={[styles.value, !selected && { color: theme.textSecondary, fontWeight: '500' }]}>
            {selected?.name ?? placeholder}
          </ThemedText>
        </View>
        <View style={[styles.chevron, { backgroundColor: selected ? theme.primarySurface : theme.backgroundElement }]}>
          <Ionicons
            name={selected ? 'swap-vertical' : 'chevron-down'}
            size={16}
            color={selected ? theme.primary : theme.textSecondary}
          />
        </View>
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
  container: { gap: Spacing.two },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    minHeight: 76,
    borderWidth: 1.5,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three - 2,
  },
  selectedShadow: {
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  placeholderIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  value: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  chevron: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 2 },
  error: { fontSize: 12, lineHeight: 16 },
});
