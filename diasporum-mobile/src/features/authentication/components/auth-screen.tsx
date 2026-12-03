/**
 * Shared layout for the unauthenticated screens: keyboard-safe scroll
 * container, brand header (optional back button), heading block, inline
 * error banner and a soft lavender wave along the bottom edge.
 */

import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { BrandLogo } from '@/features/authentication/components/brand-logo';
import { WaveEdge } from '@/shared/components/wave-edge';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';

export function AuthScreen({
  children,
  onBack,
  decoration = true,
}: {
  children: React.ReactNode;
  onBack?: () => void;
  /** Lavender wave along the bottom of the screen. */
  decoration?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <StatusBar style="auto" />
      {decoration ? (
        <WaveEdge
          color={theme.primarySurface}
          accent={theme.surface}
          height={56}
        />
      ) : null}
      <SafeAreaView style={styles.flex}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.header}>
              {onBack ? (
                <Pressable
                  onPress={onBack}
                  hitSlop={12}
                  style={({ pressed }) => [styles.back, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Go back">
                  <Ionicons name="arrow-back" size={24} color={theme.text} />
                </Pressable>
              ) : null}
              <BrandLogo />
            </View>
            <View style={styles.body}>{children}</View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

export function AuthHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={styles.heading}>
      <ThemedText style={styles.title} accessibilityRole="header">{title}</ThemedText>
      {subtitle ? (
        <ThemedText style={styles.subtitle} themeColor="textSecondary">{subtitle}</ThemedText>
      ) : null}
    </View>
  );
}

export function ErrorBanner({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onDismiss}
      accessibilityRole="alert"
      accessibilityHint={onDismiss ? 'Tap to dismiss' : undefined}
      style={[styles.banner, { backgroundColor: theme.errorSurface }]}>
      <Ionicons name="alert-circle" size={18} color={theme.error} />
      <ThemedText style={[styles.bannerText, { color: theme.error }]}>{message}</ThemedText>
    </Pressable>
  );
}

/** "Prompt? Action" footer line with a tappable brand-coloured action. */
export function AuthFooterLink({
  prompt,
  action,
  onPress,
}: {
  prompt: string;
  action: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={`${prompt} ${action}`}
      style={styles.footerLink}>
      <ThemedText style={styles.footerText} themeColor="textSecondary">
        {prompt}{' '}
        <ThemedText style={[styles.footerText, styles.footerAction, { color: theme.primary }]}>
          {action}
        </ThemedText>
      </ThemedText>
    </Pressable>
  );
}

export const authStyles = StyleSheet.create({
  /** Rounded-rectangle CTA shape used across auth + onboarding. */
  cta: { borderRadius: BorderRadius.md, minHeight: 52, alignSelf: 'stretch' },
  form: { gap: Spacing.three - 2 },
});

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.seven,
  },
  header: {
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.two,
  },
  back: { position: 'absolute', left: 0, padding: Spacing.one },
  pressed: { opacity: 0.5 },
  body: {
    flex: 1,
    gap: Spacing.four,
    paddingTop: Spacing.four,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  heading: { gap: Spacing.two },
  title: { fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.6 },
  subtitle: { fontSize: 15, lineHeight: 22 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three - 4,
    borderRadius: BorderRadius.md,
  },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '500' },
  footerLink: { alignSelf: 'center', paddingVertical: Spacing.two },
  footerText: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  footerAction: { fontWeight: '700' },
});
