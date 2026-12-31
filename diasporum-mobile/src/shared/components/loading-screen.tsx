import React from 'react';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';
import { ThemedText } from '@/components/themed-text';
import { t } from "@/core/i18n";

interface LoadingScreenProps {
  message?: string;
  style?: StyleProp<ViewStyle>;
}

export function LoadingScreen({ message, style }: LoadingScreenProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.background,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
        style,
      ]}
      accessibilityRole="progressbar"
      accessibilityLabel={message ?? t('common.loading')}>
      <ActivityIndicator
        size="large"
        color={theme.text}
        accessibilityLabel={t("common.loadingIndicator")}
      />
      {message ? (
        <ThemedText style={styles.message} themeColor="textSecondary">
          {message}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  message: {
    fontSize: 14,
    textAlign: 'center',
  },
});
