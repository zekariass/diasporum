/**
 * Auth / onboarding text field — leading icon, inline placeholder label,
 * focus ring in the brand colour, optional password visibility toggle.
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
import { BorderRadius, Spacing } from '@/shared/theme/spacing';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Imperative handle of the underlying TextInput (focus/blur). */
export type AuthFieldHandle = React.ComponentRef<typeof TextInput>;

export interface AuthFieldProps extends Omit<TextInputProps, 'placeholder'> {
  /** Shown as the placeholder and used as the accessibility label. */
  label: string;
  icon: IconName;
  /** Optional caption rendered above the field (onboarding forms). */
  caption?: string;
  error?: string | null;
  hint?: React.ReactNode;
  password?: boolean;
}

export const AuthField = forwardRef<AuthFieldHandle, AuthFieldProps>(function AuthField(
  { label, icon, caption, error, hint, password = false, style, onFocus, onBlur, ...props },
  ref,
) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const borderColor = error ? theme.error : focused ? theme.primary : theme.border;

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
      {caption ? <ThemedText style={styles.caption}>{caption}</ThemedText> : null}
      <Pressable
        onPress={() => innerRef.current?.focus()}
        style={[
          styles.field,
          { borderColor, backgroundColor: theme.background },
          focused && !error && { shadowColor: theme.primary, ...styles.focusShadow },
        ]}>
        <Ionicons name={icon} size={20} color={focused ? theme.primary : theme.textSecondary} />
        <TextInput
          ref={setRefs}
          {...props}
          placeholder={label}
          accessibilityLabel={label}
          placeholderTextColor={theme.textSecondary}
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
  caption: { fontSize: 14, fontWeight: '600', lineHeight: 20 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 4,
    minHeight: 54,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
  },
  focusShadow: {
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  input: { flex: 1, fontSize: 15, paddingVertical: Spacing.three - 2 },
  message: { fontSize: 12, lineHeight: 16, marginLeft: 2 },
});
