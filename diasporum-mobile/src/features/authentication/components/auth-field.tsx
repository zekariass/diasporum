/**
 * Auth / onboarding text field — label above the box, focus ring in the brand
 * colour, optional password visibility toggle. On the auth backdrop the box is
 * a raised tile with a thicker focus ring; elsewhere it is filled.
 */

import React, { forwardRef, useCallback, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { useOnAuthBackdrop } from '@/features/authentication/components/auth-screen';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';

/** Imperative handle of the underlying TextInput (focus/blur). */
export type AuthFieldHandle = React.ComponentRef<typeof TextInput>;

export interface AuthFieldProps extends Omit<TextInputProps, 'placeholder'> {
  /** Shown above the field and used as the accessibility label. */
  label: string;
  error?: string | null;
  hint?: React.ReactNode;
  password?: boolean;
}

export const AuthField = forwardRef<AuthFieldHandle, AuthFieldProps>(function AuthField(
  { label, error, hint, password = false, style, onFocus, onBlur, ...props },
  ref,
) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const raised = useOnAuthBackdrop();
  const borderColor = error ? theme.error : focused ? theme.brand : theme.border;
  const ring = raised && (focused || Boolean(error));

  // The bordered row is larger than the TextInput's own touch area (icon,
  // padding, vertical centering). Tapping anywhere in it should focus the
  // input — and calling focus() also re-shows the IME when Android has the
  // field focused but the keyboard suppressed.
  const innerRef = useRef<AuthFieldHandle>(null);
  const setRefs = useCallback(
    (node: AuthFieldHandle | null) => {
      innerRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );

  return (
    <View style={styles.container}>
      <ThemedText
        style={styles.label}
        themeColor="textSecondary"
        accessibilityElementsHidden
        importantForAccessibility="no">
        {label}
      </ThemedText>
      <Pressable
        onPress={() => innerRef.current?.focus()}
        style={[
          styles.field,
          { borderColor, backgroundColor: raised ? theme.surfaceRaised : theme.surface },
          ring && styles.ring,
        ]}>
        <TextInput
          ref={setRefs}
          {...props}
          accessibilityLabel={label}
          secureTextEntry={password && !visible}
          autoCapitalize={password ? 'none' : props.autoCapitalize}
          autoCorrect={password ? false : props.autoCorrect}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
          style={[styles.input, { color: theme.text }, style]}
        />
        {password ? (
          <Pressable
            onPress={() => setVisible((v) => !v)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={visible ? 'Hide password' : 'Show password'}>
            <Ionicons
              name={visible ? 'eye-outline' : 'eye-off-outline'}
              size={20}
              color={theme.textSecondary}
            />
          </Pressable>
        ) : null}
      </Pressable>
      {error ? (
        <ThemedText
          style={[styles.message, { color: theme.error }]}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      ) : typeof hint === 'string' ? (
        <ThemedText style={styles.message} themeColor="textSecondary">{hint}</ThemedText>
      ) : (
        hint ?? null
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: { gap: 6 },
  label: { fontSize: 13, fontWeight: '600', lineHeight: 18 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 4,
    minHeight: 52,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
  },
  // Thicker border, padding trimmed to match so the text does not shift.
  ring: { borderWidth: 1.5, paddingHorizontal: Spacing.three - 0.5 },
  input: { flex: 1, fontSize: 15, paddingVertical: Spacing.three - 2 },
  message: { fontSize: 12, lineHeight: 16, marginLeft: 2 },
});
