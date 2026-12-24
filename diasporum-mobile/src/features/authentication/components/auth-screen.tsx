/**
 * Shared layout for the unauthenticated screens: keyboard-safe scroll
 * container on the warm surface backdrop, round back button, heading block,
 * inline error banner and the brand tile.
 */

import React, { createContext, useContext } from 'react';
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
import { SolidMark } from '@/shared/components/brand-art';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';

/**
 * True inside `AuthScreen`, whose backdrop is the tinted surface: fields and
 * buttons then sit on it as raised (white in light mode) tiles. Elsewhere
 * (welcome, onboarding) they keep their look on the plain canvas.
 */
const OnAuthBackdrop = createContext(false);

export function useOnAuthBackdrop() {
  return useContext(OnAuthBackdrop);
}

export function AuthScreen({
  children,
  onBack,
}: {
  children: React.ReactNode;
  onBack?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]}>
      <StatusBar style="auto" />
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
                  hitSlop={4}
                  style={({ pressed }) => [
                    styles.back,
                    { backgroundColor: theme.surfaceRaised },
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Go back">
                  <Ionicons name="chevron-back" size={22} color={theme.textPrimary} />
                </Pressable>
              ) : null}
            </View>
            <OnAuthBackdrop value>
              <View style={styles.body}>{children}</View>
            </OnAuthBackdrop>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

export function AuthHeading({
  title,
  subtitle,
  centered = false,
}: {
  title: string;
  subtitle?: string;
  centered?: boolean;
}) {
  return (
    <View style={styles.heading}>
      <ThemedText style={[TextStyles.largeTitle, centered && styles.centered]} accessibilityRole="header">
        {title}
      </ThemedText>
      {subtitle ? (
        <ThemedText style={[styles.subtitle, centered && styles.centered]} themeColor="textSecondary">
          {subtitle}
        </ThemedText>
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

/** The app mark on a rounded brand tile (log in heading). Decorative. */
export function BrandTile() {
  const theme = useTheme();
  return (
    <View
      style={[styles.tile, { backgroundColor: theme.brand }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <SolidMark height={28} color={theme.textOnBrand} />
    </View>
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
        <ThemedText style={[styles.footerText, styles.footerAction, { color: theme.brand }]}>
          {action}
        </ThemedText>
      </ThemedText>
    </Pressable>
  );
}

export const authStyles = StyleSheet.create({
  /** Full-width pill CTA used across auth + onboarding. */
  cta: { borderRadius: BorderRadius.full, minHeight: 52, alignSelf: 'stretch' },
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
  header: { minHeight: 60, justifyContent: 'flex-end' },
  back: {
    alignSelf: 'flex-start',
    marginLeft: -Spacing.two,
    width: 44,
    height: 44,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  body: {
    flex: 1,
    gap: Spacing.four,
    paddingTop: Spacing.five,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  heading: { gap: Spacing.two },
  centered: { textAlign: 'center' },
  subtitle: { fontSize: 15, lineHeight: 22 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three - 4,
    borderRadius: BorderRadius.md,
  },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '500' },
  tile: {
    width: 56,
    height: 56,
    borderRadius: BorderRadius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerLink: { alignSelf: 'center', marginTop: 'auto', paddingVertical: Spacing.two },
  footerText: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  footerAction: { fontWeight: '700' },
});
