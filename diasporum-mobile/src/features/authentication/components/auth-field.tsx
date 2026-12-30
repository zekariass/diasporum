/** Email and password fields: the globe field with an error line and a show-password button. */

import React, { useState } from 'react';
import { Pressable, StyleSheet, View, type TextInputProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { GlobePalette } from '@/constants/colors';
import { GlobeField, type GlobeFieldHandle } from '@/features/globe/components/globe-controls';
import { GlobeText } from '@/features/globe/components/globe-text';

export type AuthFieldHandle = GlobeFieldHandle;

export interface AuthFieldProps extends Omit<TextInputProps, 'placeholder' | 'style'> {
  ref?: React.Ref<AuthFieldHandle>;
  /** Shown above the field and used as the accessibility label. */
  label: string;
  error?: string | null;
  hint?: React.ReactNode;
  password?: boolean;
}

export function AuthField({ label, error, hint, password = false, ...props }: AuthFieldProps) {
  const [visible, setVisible] = useState(false);
  const secret = password ? { autoCapitalize: 'none' as const, autoCorrect: false } : null;

  return (
    <View>
      <GlobeField
        {...props}
        {...secret}
        label={label}
        invalid={Boolean(error)}
        secureTextEntry={password && !visible}
        accessory={
          password ? (
            <Pressable
              onPress={() => setVisible((v) => !v)}
              style={styles.eye}
              accessibilityRole="button"
              accessibilityLabel={visible ? 'Hide password' : 'Show password'}>
              <Ionicons
                name={visible ? 'eye-outline' : 'eye-off-outline'}
                size={20}
                color={GlobePalette.mutedText}
              />
            </Pressable>
          ) : null
        }
      />
      {error ? (
        <GlobeText style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </GlobeText>
      ) : null}
      {hint ? <View style={styles.hint}>{hint}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  eye: { width: 48, height: 54, alignItems: 'center', justifyContent: 'center' },
  error: { marginTop: 6, fontSize: 13, lineHeight: 18, color: GlobePalette.danger },
  hint: { marginTop: 8 },
});
