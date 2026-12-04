/** Selectable pill chip (Figma "Chip"): the selected chip inverts to ink. */
import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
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
}

export function ChoiceChip({ label, selected, onPress, disabled, accessibilityLabel }: Props) {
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
          backgroundColor: selected ? theme.inverseBackground : theme.surface,
          borderColor: selected ? theme.inverseBackground : theme.borderDefault,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <ThemedText
        style={[TextStyles.labelSmall, { color: selected ? theme.inverseText : theme.textPrimary }]}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
});
