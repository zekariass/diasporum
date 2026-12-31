/**
 * Header of the pushed group screens (mock style): round back button, a
 * title with an optional subtitle, and an optional trailing action.
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { safeBackOrHome } from '@/core/navigation/safe-back';
import { useTheme } from '@/hooks/use-theme';
import { RoundIconButton } from '@/shared/components/concept-kit';
import { Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';

export function GroupScreenHeader({ title, subtitle, trailing, onBack = safeBackOrHome, divider = true }: {
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
  onBack?: () => void;
  divider?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.header, divider && { borderBottomColor: theme.borderSubtle, borderBottomWidth: StyleSheet.hairlineWidth }]}>
      <RoundIconButton icon="chevron-back" label="Back" onPress={onBack} />
      <View style={styles.body}>
        <ThemedText style={TextStyles.headline} accessibilityRole="header" numberOfLines={1}>{title}</ThemedText>
        {subtitle ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>{subtitle}</ThemedText>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}

/** Brand pill action for the header ("Next", "Add"). */
export function HeaderPill({ label, onPress, disabled = false, busy = false }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  const theme = useTheme();
  const off = disabled || busy;
  return (
    <RoundPill label={label} onPress={onPress} disabled={off}
      background={theme.brand} color={theme.textOnBrand} />
  );
}

/** Quiet surface pill action ("Edit"). */
export function HeaderQuietPill({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return <RoundPill label={label} onPress={onPress} background={theme.surface} color={theme.textPrimary} />;
}

function RoundPill({ label, onPress, disabled = false, background, color }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  background: string;
  color: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.pill, { backgroundColor: background, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }]}
    >
      <ThemedText style={[TextStyles.button, { color }]}>{label}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.two,
    paddingHorizontal: Spacing.three, paddingVertical: Spacing.two,
  },
  body: { flex: 1, minWidth: 0 },
  pill: {
    minHeight: 44, paddingHorizontal: 18, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
  },
});
