import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { passwordRules } from '@/features/authentication/utils/password-rules';

/** Live password requirement checklist shown under a new-password field. */
export function PasswordChecklist({ password, showUnmet }: { password: string; showUnmet?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      {passwordRules(password).map((rule) => {
        const color = rule.met
          ? theme.success
          : showUnmet ? theme.error : theme.textSecondary;
        return (
          <View
            key={rule.key}
            style={styles.item}
            accessible
            accessibilityLabel={`${rule.label}: ${rule.met ? 'met' : 'not met'}`}>
            <Ionicons
              name={rule.met ? 'checkmark-circle' : 'ellipse-outline'}
              size={14}
              color={color}
            />
            <ThemedText style={[styles.text, { color: rule.met ? theme.textSecondary : color }]}>
              {rule.label}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginLeft: 2 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  text: { fontSize: 12, lineHeight: 16 },
});
