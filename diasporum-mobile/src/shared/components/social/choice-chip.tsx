/** Selectable pill chip (Figma "Chip"): the selected chip inverts to ink. */
import React, { type ComponentProps } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { BorderRadius } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';

interface Props {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
  /** Icon after the label, e.g. a chevron on chips that open a menu. */
  trailingIcon?: ComponentProps<typeof Ionicons>['name'];
}

export function ChoiceChip({ label, selected, onPress, disabled, accessibilityLabel, icon, trailingIcon }: Props) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled: !!disabled }}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? theme.inverseBackground : 'transparent',
          borderColor: selected ? theme.inverseBackground : theme.borderDefault,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      {icon ? (
        <Ionicons name={icon} size={16} color={selected ? theme.inverseText : theme.textPrimary} />
      ) : null}
      <ThemedText
        style={[TextStyles.labelSmall, { color: selected ? theme.inverseText : theme.textPrimary }]}
      >
        {label}
      </ThemedText>
      {trailingIcon ? (
        <Ionicons name={trailingIcon} size={14} color={selected ? theme.inverseText : theme.textPrimary} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 12,
    minHeight: 32,
    paddingVertical: 6,
  },
});
