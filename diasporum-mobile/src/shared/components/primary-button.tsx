import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, ViewStyle } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { Fonts } from "@/constants/theme";

interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline' | 'tonal';
  style?: ViewStyle;
  /** Extra screen-reader context when the label alone is not enough. */
  accessibilityHint?: string;
}

export function PrimaryButton({
  label,
  onPress,
  loading = false,
  disabled = false,
  variant = 'primary',
  style,
  accessibilityHint,
}: PrimaryButtonProps) {
  const theme = useTheme();
  const isDisabled = disabled || loading;

  const colors: Record<string, { bg: string; text: string; border?: string }> = {
    primary: { bg: theme.brand, text: theme.textOnBrand },
    secondary: { bg: theme.brandSubtle, text: theme.textOnBrandSubtle, border: theme.brand },
    danger: { bg: theme.dangerSubtle, text: theme.danger },
    ghost: { bg: 'transparent', text: theme.brand },
    tonal: { bg: theme.brandSubtle, text: theme.textOnBrandSubtle },
    outline: { bg: theme.surfaceRaised, text: theme.textPrimary, border: theme.borderDefault },
  };
  const c = colors[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy: loading, disabled: isDisabled }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: c.bg, borderColor: c.border ?? c.bg },
        !!c.border && { borderWidth: 1 },
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}>
      {loading ? (
        <ActivityIndicator size="small" color={c.text} accessibilityLabel={`${label} — loading`} />
      ) : (
        <Text style={[styles.label, { color: c.text }]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.five,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    minWidth: 140,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  disabled: { opacity: 0.55 },
  label: { fontSize: 16, fontFamily: Fonts.semiBold, letterSpacing: 0.2, textAlign: "center" },
});
