/**
 * Shared layout for signing up, logging in and the email links: a form at the
 * foot of the night screen with the globe turning above it. While the keyboard
 * is up, or on a phone too short for both, the globe waits in the header.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { GlobePalette } from '@/constants/colors';
import { t, tParts } from '@/core/i18n';
import { BackButton } from '@/features/globe/components/back-button';
import { globeTextStyles } from '@/features/globe/components/globe-controls';
import { GlobeScreen } from '@/features/globe/components/globe-screen';
import { GlobeText } from '@/features/globe/components/globe-text';
import { Rise, type GlobeTransition } from '@/features/globe/components/motion';
import { useGlobeFrame } from '@/features/globe/hooks/use-globe-frame';
import { useKeyboardTop } from '@/features/globe/hooks/use-keyboard-top';
import { accountLayout, GLOBE_COLUMN, GLOBE_MARGIN, screenLayout } from '@/features/globe/layout';
import type { GlobeScene } from '@/features/globe/scenes';
import { useTheme } from '@/hooks/use-theme';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';

/** By then a large globe has mostly moved clear of the form. */
const ROWS_AFTER_MS = 420;

/** The rows follow the globe in, one after another; a row added later comes at once. */
function Rows({ children }: { children: React.ReactNode }) {
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setArrived(true), ROWS_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return React.Children.toArray(children).map((child, i) => (
    <Rise key={(child as React.ReactElement).key ?? i} delay={arrived ? 0 : ROWS_AFTER_MS + i * 60}>
      {child}
    </Rise>
  ));
}

export function AuthScreen({
  children,
  transition,
  onBack,
}: {
  children: React.ReactNode;
  transition: GlobeTransition;
  onBack?: () => void;
}) {
  const frame = useGlobeFrame();
  const calm = useReducedMotion();
  const typing = useKeyboardTop() !== null;
  const { headerTop, headerBottom, bottom } = screenLayout(frame);
  const [formHeight, setFormHeight] = useState<number | null>(null);
  const measured = formHeight !== null;
  const { gap } = accountLayout(frame, formHeight ?? 0, typing);

  // The form moves together with the globe when the keyboard or an error comes in.
  const space = useSharedValue(0);
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    if (!measured) return;
    if (placed) {
      space.set(withTiming(gap, { duration: calm ? 0 : 320, easing: Easing.inOut(Easing.cubic) }));
    } else {
      space.set(gap);
      // The first position is not an arrival: set it, then animate from there.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPlaced(true);
    }
  }, [measured, placed, gap, calm, space]);
  const spacer = useAnimatedStyle(() => ({ height: space.get() }));

  const scene = useMemo<GlobeScene | null>(
    () => (formHeight === null ? null : { kind: 'account', formHeight, typing }),
    [formHeight, typing],
  );

  return (
    <GlobeScreen scene={scene} transition={transition}>
      <KeyboardAvoidingView
        style={[styles.fill, { paddingTop: headerBottom }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentInsetAdjustmentBehavior="never"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.scroll, { paddingBottom: typing ? Spacing.two : bottom }]}>
          <Animated.View style={spacer} />
          <View
            style={styles.form}
            onLayout={(event) => setFormHeight(Math.round(event.nativeEvent.layout.height))}>
            <Rows>{children}</Rows>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      {onBack ? (
        <View style={[styles.back, { top: headerTop + 2 }]}>
          <BackButton onPress={onBack} />
        </View>
      ) : null}
    </GlobeScreen>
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
    <View>
      <GlobeText
        style={[globeTextStyles.title, centered && globeTextStyles.centred]}
        accessibilityRole="header">
        {title}
      </GlobeText>
      {subtitle ? (
        <GlobeText style={[styles.subtitle, centered && globeTextStyles.centred]}>{subtitle}</GlobeText>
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
      accessibilityHint={onDismiss ? t('auth.tapToDismiss') : undefined}
      style={[styles.banner, { backgroundColor: theme.errorSurface }]}>
      <Ionicons name="alert-circle" size={18} color={theme.error} />
      <ThemedText style={[styles.bannerText, { color: theme.error }]}>{message}</ThemedText>
    </Pressable>
  );
}

/** "Prompt? Action" line with the action in bold. */
export function AuthFooterLink({
  prompt,
  action,
  onPress,
}: {
  prompt: string;
  action: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={`${prompt} ${action}`}
      style={({ pressed }) => [styles.footerLink, pressed && styles.pressed]}>
      <GlobeText style={styles.footerText}>
        {prompt} <GlobeText style={styles.footerAction}>{action}</GlobeText>
      </GlobeText>
    </Pressable>
  );
}

export function LegalNote() {
  return (
    <GlobeText style={styles.legal}>
      {tParts('auth.legal', {
        terms: <GlobeText key="terms" style={styles.legalName}>{t('auth.terms')}</GlobeText>,
        privacy: <GlobeText key="privacy" style={styles.legalName}>{t('auth.privacy')}</GlobeText>,
      })}
    </GlobeText>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: GLOBE_MARGIN, alignItems: 'center' },
  form: { width: '100%', maxWidth: GLOBE_COLUMN, gap: 16 },
  back: { position: 'absolute', left: 14 },
  subtitle: { marginTop: 8, fontSize: 15, lineHeight: 22, color: GlobePalette.mutedText },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three - 4,
    borderRadius: BorderRadius.md,
  },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '500' },
  footerLink: { height: 44, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  footerText: { fontSize: 15, lineHeight: 22, textAlign: 'center', color: GlobePalette.mutedText },
  footerAction: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
  legal: { fontSize: 12, lineHeight: 16, textAlign: 'center', color: GlobePalette.mutedText },
  legalName: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
});
