/**
 * "Continue with Apple / Google" buttons and the "or" divider.
 * Apple is only offered where native Sign in with Apple is available (iOS).
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Path } from 'react-native-svg';

import { GlobePalette } from '@/constants/colors';
import { AccentColors } from '@/constants/theme';
import { t } from '@/core/i18n';
import { GlobeOutlineButton } from '@/features/globe/components/globe-controls';
import { GlobeText } from '@/features/globe/components/globe-text';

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

/** Apple and Google side by side; Google alone spells out what it does. */
export function SocialAuthButtons({
  appleAvailable,
  onApple,
  onGoogle,
  disabled,
}: {
  appleAvailable: boolean;
  onApple: () => void;
  onGoogle: () => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.row}>
      {appleAvailable ? (
        <View style={styles.provider}>
          <GlobeOutlineButton
            label="Apple"
            accessibilityLabel={t('auth.continueWithApple')}
            icon={<Ionicons name="logo-apple" size={20} color={GlobePalette.white} />}
            onPress={onApple}
            disabled={disabled}
          />
        </View>
      ) : null}
      <View style={styles.provider}>
        <GlobeOutlineButton
          label={appleAvailable ? 'Google' : t('auth.continueWithGoogle')}
          accessibilityLabel={t('auth.continueWithGoogle')}
          icon={<GoogleGlyph size={18} />}
          onPress={onGoogle}
          disabled={disabled}
        />
      </View>
    </View>
  );
}

export function OrDivider({ label = t('auth.or') }: { label?: string }) {
  return (
    <View style={styles.dividerRow} accessibilityElementsHidden importantForAccessibility="no">
      <View style={styles.line} />
      <GlobeText style={styles.dividerText}>{label}</GlobeText>
      <View style={styles.line} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  provider: { flex: 1 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  line: { flex: 1, height: 1, backgroundColor: GlobePalette.idle },
  dividerText: { fontSize: 13, lineHeight: 18, color: GlobePalette.mutedText },
});
