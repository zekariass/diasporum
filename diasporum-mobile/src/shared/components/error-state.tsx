import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { PrimaryButton } from './primary-button';
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { Spacing } from '@/shared/theme/spacing';
import { t } from "@/core/i18n";

interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function ErrorState({ message, onRetry, retryLabel = t('common.retry'), style }: ErrorStateProps) {
  const styles = useThemedStyles(createStyles);
  return (
    <ThemedView style={[styles.container, style]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <View style={styles.iconWrap}>
        <ThemedText style={styles.icon}>!</ThemedText>
      </View>
      <ThemedText type="subtitle" style={styles.title}>Something went wrong</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.message}>
        {message}
      </ThemedText>
      {onRetry ? (
        <PrimaryButton label={retryLabel} onPress={onRetry} variant="secondary" />
      ) : null}
    </ThemedView>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
    gap: Spacing.three,
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.dangerSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    fontSize: 32,
    fontWeight: '700',
    color: theme.danger,
  },
  title: { textAlign: 'center' },
  message: { textAlign: 'center', maxWidth: 300 },
});
