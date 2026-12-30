/** Buttons, fields and headings drawn for the night ground. */
import React, { useImperativeHandle, useRef } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Fonts } from '@/constants/theme';
import { GlobePalette } from '@/constants/colors';

import { GlobeText } from './globe-text';

export function GlobeButton({
  label,
  onPress,
  variant = 'solid',
  loading = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  variant?: 'solid' | 'plain';
  loading?: boolean;
  disabled?: boolean;
}) {
  const waiting = disabled && !loading;
  const plain = variant === 'plain';
  const ink = waiting ? GlobePalette.idleText : plain ? GlobePalette.white : GlobePalette.buttonText;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: loading, disabled: disabled || loading }}
      style={({ pressed }) => [
        styles.button,
        !plain && { backgroundColor: waiting ? GlobePalette.idle : GlobePalette.white },
        pressed && styles.pressed,
      ]}>
      {loading ? (
        <ActivityIndicator size="small" color={ink} />
      ) : (
        <GlobeText style={[styles.buttonText, { color: ink }]}>{label}</GlobeText>
      )}
    </Pressable>
  );
}

/** Outlined button with an icon: Apple and Google on the welcome screen. */
export function GlobeOutlineButton({
  label,
  accessibilityLabel,
  icon,
  onPress,
  disabled = false,
}: {
  label: string;
  accessibilityLabel: string;
  icon: React.ReactNode;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.button, styles.outline, (pressed || disabled) && styles.pressed]}>
      {icon}
      <GlobeText style={styles.buttonText} numberOfLines={1}>{label}</GlobeText>
    </Pressable>
  );
}

export function GlobeNote({ children, error = false }: { children: React.ReactNode; error?: boolean }) {
  return (
    <GlobeText
      style={[styles.note, error && { color: GlobePalette.danger }]}
      accessibilityRole={error ? 'alert' : undefined}>
      {children}
    </GlobeText>
  );
}

export interface GlobeFieldHandle {
  focus: () => void;
}

export function GlobeField({
  ref,
  label,
  invalid = false,
  accessory,
  ...input
}: Omit<TextInputProps, 'style'> & {
  ref?: React.Ref<GlobeFieldHandle>;
  label: string;
  invalid?: boolean;
  /** Button at the right end of the box, at most 48 wide. */
  accessory?: React.ReactNode;
}) {
  const inner = useRef<React.ComponentRef<typeof TextInput>>(null);
  useImperativeHandle(ref, () => ({ focus: () => inner.current?.focus() }), []);
  return (
    <View>
      <GlobeText style={styles.fieldLabel} accessible={false}>{label}</GlobeText>
      <View style={styles.box}>
        <TextInput
          ref={inner}
          accessibilityLabel={label}
          keyboardAppearance="dark"
          cursorColor={GlobePalette.light}
          selectionColor={GlobePalette.light}
          maxFontSizeMultiplier={1.2}
          style={[
            styles.field,
            invalid && { borderColor: GlobePalette.danger },
            accessory ? styles.withAccessory : null,
          ]}
          {...input}
        />
        {accessory ? <View style={styles.accessory}>{accessory}</View> : null}
      </View>
    </View>
  );
}

export function GlobeCheck() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Path
        d="M5 12.8l4.4 4.4L19 7.4"
        fill="none"
        stroke={GlobePalette.light}
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export const globeTextStyles = StyleSheet.create({
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.8 },
  centred: { textAlign: 'center' },
});

const styles = StyleSheet.create({
  button: {
    height: 52,
    borderRadius: 26,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  outline: { borderWidth: 1.5, borderColor: GlobePalette.border, backgroundColor: GlobePalette.ground },
  pressed: { opacity: 0.75 },
  buttonText: { fontSize: 16, lineHeight: 22, fontWeight: '600' },
  note: {
    marginTop: 10,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    color: GlobePalette.mutedText,
  },
  fieldLabel: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  box: { marginTop: 6 },
  withAccessory: { paddingRight: 48 },
  accessory: { position: 'absolute', right: 0, top: 0, bottom: 0, justifyContent: 'center' },
  field: {
    height: 54,
    borderWidth: 1.5,
    borderColor: GlobePalette.border,
    borderRadius: 16,
    paddingHorizontal: 16,
    backgroundColor: GlobePalette.body,
    color: GlobePalette.white,
    fontFamily: Fonts.medium,
    fontSize: 16,
  },
});
