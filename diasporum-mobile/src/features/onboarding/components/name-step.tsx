/** Onboarding step 1: name and username, with the result live above the fields. */
import React, { useEffect, useRef } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { GlobePalette } from '@/constants/colors';
import { t } from '@/core/i18n';
import {
  GlobeButton,
  GlobeField,
  GlobeNote,
  globeTextStyles,
  type GlobeFieldHandle,
} from '@/features/globe/components/globe-controls';
import { GlobeBlock } from '@/features/globe/components/globe-screen';
import { GlobeText } from '@/features/globe/components/globe-text';
import { Rise } from '@/features/globe/components/motion';
import { useGlobeFrame } from '@/features/globe/hooks/use-globe-frame';
import { nameLayout, screenLayout } from '@/features/globe/layout';

export type UsernameHint = { readonly text: string; readonly tone: 'plain' | 'good' | 'bad' };

const HINT_COLORS = {
  plain: GlobePalette.mutedText,
  good: GlobePalette.success,
  bad: GlobePalette.danger,
} as const;

export function NameStep({
  name,
  username,
  nameError,
  hint,
  suggestions,
  formHeight,
  keyboardTop,
  onName,
  onUsername,
  onSuggestion,
  onFormHeight,
  onContinue,
  waiting,
}: {
  name: string;
  username: string;
  nameError: string | null;
  hint: UsernameHint;
  suggestions: readonly string[];
  formHeight: number;
  keyboardTop: number | null;
  onName: (value: string) => void;
  onUsername: (value: string) => void;
  onSuggestion: (value: string) => void;
  onFormHeight: (height: number) => void;
  onContinue: () => void;
  waiting: boolean;
}) {
  const frame = useGlobeFrame();
  const calm = useReducedMotion();
  const { titleTop, bottom } = screenLayout(frame);
  const layout = nameLayout(frame, formHeight, keyboardTop);
  const usernameField = useRef<GlobeFieldHandle>(null);

  // The live name and the fields travel with the globe when the keyboard moves.
  const lift = useSharedValue(layout.lift);
  const titleShown = useSharedValue(layout.typing ? 0 : 1);
  const previewShown = useSharedValue(layout.showPreview ? 1 : 0);
  useEffect(() => {
    const timing = { duration: calm ? 0 : 320, easing: Easing.inOut(Easing.cubic) };
    lift.set(withTiming(layout.lift, timing));
    titleShown.set(withTiming(layout.typing ? 0 : 1, timing));
    previewShown.set(withTiming(layout.showPreview ? 1 : 0, timing));
  }, [calm, layout.lift, layout.typing, layout.showPreview, lift, titleShown, previewShown]);

  const lifted = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.get() }] }));
  const preview = useAnimatedStyle(() => ({ opacity: previewShown.get() }));
  const title = useAnimatedStyle(() => ({ opacity: titleShown.get() }));

  return (
    <>
      <Pressable style={StyleSheet.absoluteFill} onPress={Keyboard.dismiss} accessible={false} />
      <GlobeBlock top={titleTop}>
        <Animated.View style={title}>
          <Rise delay={100}>
            <GlobeText style={[globeTextStyles.title, globeTextStyles.centred]} accessibilityRole="header">
              {t('onboarding.nameTitle')}
            </GlobeText>
          </Rise>
        </Animated.View>
      </GlobeBlock>

      <Animated.View style={[StyleSheet.absoluteFill, lifted]} pointerEvents="box-none">
        <GlobeBlock top={layout.previewTop}>
          {/* The fields below say the same to screen readers. */}
          <Animated.View
            style={preview}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants">
            <Rise delay={250}>
              <GlobeText style={styles.name} numberOfLines={1}>{name.trim() || t('onboarding.nameLabel')}</GlobeText>
              <GlobeText style={styles.handle} numberOfLines={1}>@{username || t('onboarding.usernamePlaceholder')}</GlobeText>
            </Rise>
          </Animated.View>
        </GlobeBlock>

        <GlobeBlock top={layout.fieldsTop}>
          <Rise delay={350}>
            <View onLayout={(e) => onFormHeight(Math.round(e.nativeEvent.layout.height))}>
              <GlobeField
                label={t('onboarding.nameLabel')}
                value={name}
                onChangeText={onName}
                autoCapitalize="words"
                autoComplete="name"
                autoCorrect={false}
                maxLength={80}
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => usernameField.current?.focus()}
                invalid={Boolean(nameError)}
              />
              {nameError ? (
                <GlobeText style={[styles.hint, { color: GlobePalette.danger }]} accessibilityRole="alert">
                  {nameError}
                </GlobeText>
              ) : null}
              <View style={styles.second}>
                <GlobeField
                  ref={usernameField}
                  label={t('onboarding.usernameLabel')}
                  value={username}
                  onChangeText={onUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="username"
                  maxLength={20}
                  returnKeyType="go"
                  onSubmitEditing={onContinue}
                  invalid={hint.tone === 'bad'}
                />
              </View>
              <GlobeText
                style={[styles.hint, { color: HINT_COLORS[hint.tone] }]}
                accessibilityRole={hint.tone === 'bad' ? 'alert' : undefined}
                accessibilityLiveRegion="polite">
                {hint.text}
              </GlobeText>
              {/* Keeps its height while empty, so nothing jumps as ideas appear. */}
              <View style={styles.chips}>
                {suggestions.map((s) => (
                  <Pressable
                    key={s}
                    onPress={() => onSuggestion(s)}
                    accessibilityRole="button"
                    accessibilityLabel={t('onboarding.useUsername', { username: s })}
                    style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}>
                    <GlobeText style={styles.chipText} numberOfLines={1}>@{s}</GlobeText>
                  </Pressable>
                ))}
              </View>
            </View>
          </Rise>
        </GlobeBlock>
      </Animated.View>

      <GlobeBlock bottom={bottom}>
        <Rise delay={450}>
          <GlobeButton label={t('common.continue')} onPress={onContinue} loading={waiting} />
          <GlobeNote>{t('onboarding.changeBothLater')}</GlobeNote>
        </Rise>
      </GlobeBlock>
    </>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: 24, lineHeight: 30, fontWeight: '700', letterSpacing: -0.5, textAlign: 'center' },
  handle: { fontSize: 15, lineHeight: 22, textAlign: 'center', color: GlobePalette.mutedText },
  second: { marginTop: 14 },
  hint: { marginTop: 6, fontSize: 13, lineHeight: 18 },
  chips: { marginTop: 10, minHeight: 44, flexDirection: 'row', gap: 8 },
  chip: {
    height: 44,
    flexShrink: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: GlobePalette.border,
  },
  chipPressed: { backgroundColor: GlobePalette.activeRow },
  chipText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
});
