/**
 * "Continue with Apple / Google" buttons and the "or continue with" divider.
 * Apple is only offered where native Sign in with Apple is available (iOS).
 */

import { AccentColors } from '@/constants/theme';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Path } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { useOnAuthBackdrop } from '@/features/authentication/components/auth-screen';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';

function GoogleGlyph({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill={AccentColors.google.red} d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <Path fill={AccentColors.google.blue} d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <Path fill={AccentColors.google.yellow} d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <Path fill={AccentColors.google.green} d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </Svg>
  );
}

function SocialButton({
  provider,
  compact,
  disabled,
  onPress,
}: {
  provider: 'apple' | 'google';
  /** Shares a row, so shows the provider name alone. */
  compact: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const raised = useOnAuthBackdrop();
  const name = provider === 'apple' ? 'Apple' : 'Google';
  const label = `Continue with ${name}`;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={({ pressed }) => [
        styles.button,
        compact ? styles.compact : styles.full,
        { borderColor: theme.border, backgroundColor: raised ? theme.surfaceRaised : theme.canvas },
        pressed && { backgroundColor: raised ? theme.selected : theme.backgroundElement },
        disabled && styles.disabled,
      ]}>
      {provider === 'apple' ? (
        <Ionicons name="logo-apple" size={18} color={theme.text} />
      ) : (
        <GoogleGlyph size={18} />
      )}
      <ThemedText numberOfLines={1} style={styles.label}>
        {compact ? name : label}
      </ThemedText>
    </Pressable>
  );
}

export function SocialAuthButtons({
  appleAvailable,
  onApple,
  onGoogle,
  disabled,
  compact = false,
}: {
  appleAvailable: boolean;
  onApple: () => void;
  onGoogle: () => void;
  disabled?: boolean;
  /** Side by side; a lone button (no Apple) keeps its full wording. */
  compact?: boolean;
}) {
  const shared = compact && appleAvailable;
  return (
    <View style={shared ? styles.row : styles.column}>
      {appleAvailable ? (
        <SocialButton provider="apple" compact={shared} disabled={disabled} onPress={onApple} />
      ) : null}
      <SocialButton provider="google" compact={shared} disabled={disabled} onPress={onGoogle} />
    </View>
  );
}

export function OrDivider({ label = 'or' }: { label?: string }) {
  const theme = useTheme();
  return (
    <View style={styles.dividerRow} accessibilityElementsHidden importantForAccessibility="no">
      <View style={[styles.line, { backgroundColor: theme.border }]} />
      <ThemedText style={styles.dividerText} themeColor="textSecondary">{label}</ThemedText>
      <View style={[styles.line, { backgroundColor: theme.border }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  column: { gap: Spacing.two + 2 },
  row: { flexDirection: 'row', gap: Spacing.two },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    minHeight: 52,
    gap: 10,
  },
  full: { paddingHorizontal: Spacing.three },
  compact: { flex: 1, paddingHorizontal: Spacing.two },
  disabled: { opacity: 0.55 },
  label: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  line: { flex: 1, height: StyleSheet.hairlineWidth },
  dividerText: { fontSize: 13, fontWeight: '500' },
});
