/**
 * Translate UI shared by feed rows, post detail and sponsored posts, all
 * driven by `usePostTranslation`:
 *
 * - `TranslationStatus`  the line under the post text: translating…, the
 *   "Translated from X · Show original" caption, the already-in-this-language
 *   note and the gentle failed-with-Retry row.
 * - `TranslateGlyph`     the action-row icon (spinner while translating).
 * - `translateButtonProps` press / long-press / accessibility for the action.
 * - `TranslationSheet`   the language sheet, mounted only once first opened.
 */

import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type {
  PostTranslation,
  TranslationFailure,
} from "../hooks/use-post-translation";
import { LanguagePickerSheet } from "./language-picker-sheet";

const FAILURE_MESSAGE: Record<TranslationFailure, string> = {
  failed: "Couldn’t translate. Check your connection.",
  unavailable: "Translation isn’t available right now.",
  tooLong: "This post is too long to translate.",
  rateLimited: "You’ve reached the hourly translation limit. Try again later.",
  busy: "Translation is busy. Try again in a moment.",
  timeout: "Translating took too long. Try again.",
};

function TextLink({
  label,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <ThemedText style={[TextStyles.labelSmall, { color: theme.textBrand }]}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

export function TranslationStatus({
  tx,
  style,
}: {
  tx: PostTranslation;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const name = tx.languageName;

  switch (tx.phase) {
    case "loading": {
      const label = name ? `Translating to ${name}…` : "Translating…";
      return (
        <View
          style={[styles.line, style]}
          accessibilityLiveRegion="polite"
          accessible
          accessibilityLabel={label}
          testID="translation-status"
        >
          <ActivityIndicator
            size="small"
            color={theme.brand}
            style={styles.spinner}
          />
          <ThemedText style={TextStyles.caption} themeColor="textMuted">
            {label}
          </ThemedText>
        </View>
      );
    }
    case "failed": {
      const message = FAILURE_MESSAGE[tx.failure ?? "failed"];
      return (
        <View
          style={[
            styles.card,
            { backgroundColor: theme.dangerSubtle },
            style,
          ]}
          accessibilityLiveRegion="polite"
          testID="translation-status"
        >
          <Ionicons name="alert-circle-outline" size={18} color={theme.danger} />
          <ThemedText style={[TextStyles.caption, styles.flex]}>
            {message}
          </ThemedText>
          {tx.canRetry ? (
            <Pressable
              onPress={tx.retry}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Retry translation"
              style={({ pressed }) => [
                styles.retry,
                { backgroundColor: theme.canvas, borderColor: theme.borderDefault },
                pressed && styles.pressed,
              ]}
            >
              <ThemedText
                style={[TextStyles.labelSmall, { color: theme.textBrand }]}
              >
                Retry
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
      );
    }
    case "same":
      return (
        <View
          style={[styles.card, { backgroundColor: theme.surface }, style]}
          accessibilityLiveRegion="polite"
          testID="translation-status"
        >
          <Ionicons name="language" size={16} color={theme.textSecondary} />
          <View style={styles.flex}>
            <ThemedText style={TextStyles.caption}>
              {`This post is already in ${name}`}
            </ThemedText>
            <TextLink
              label="Choose another language"
              onPress={tx.openSheet}
            />
          </View>
        </View>
      );
    case "translated":
    case "original": {
      const original = tx.phase === "original";
      return (
        <View style={[styles.line, style]} testID="translation-status">
          <Ionicons
            name="language"
            size={14}
            color={original ? theme.textMuted : theme.textBrand}
          />
          <ThemedText style={TextStyles.caption} themeColor="textSecondary">
            {original
              ? "Showing original"
              : tx.sourceLanguageName
                ? `Translated from ${tx.sourceLanguageName}`
                : "Translated"}
          </ThemedText>
          <ThemedText style={TextStyles.caption} themeColor="textMuted">
            ·
          </ThemedText>
          <TextLink
            label={original ? "Show translation" : "Show original"}
            accessibilityLabel={
              original ? `Show ${name} translation` : "Show original post"
            }
            onPress={tx.toggleOriginal}
          />
        </View>
      );
    }
    default:
      return null;
  }
}

/** Action-row icon: the language glyph, a spinner while translating. */
export function TranslateGlyph({
  tx,
  size = 20,
}: {
  tx: PostTranslation;
  size?: number;
}) {
  const theme = useTheme();
  if (tx.busy) {
    return (
      <View style={{ width: size, height: size }} testID="translate-spinner">
        <ActivityIndicator size="small" color={theme.brand} />
      </View>
    );
  }
  return (
    <Ionicons
      name="language"
      size={size}
      color={tx.phase === "translated" ? theme.brand : theme.textSecondary}
    />
  );
}

/** Press / long-press / accessibility for the translate action button. */
export function translateButtonProps(tx: PostTranslation): PressableProps {
  const hint =
    tx.phase === "failed"
      ? "Tries translating again"
      : tx.phase === "idle"
        ? "Translates this post into your language. Long press to choose a language."
        : "Choose another language";
  return {
    onPress: tx.press,
    onLongPress: tx.openSheet,
    delayLongPress: 350,
    accessibilityRole: "button",
    accessibilityLabel: "Translate post",
    accessibilityHint: hint,
    accessibilityState: { busy: tx.busy, selected: tx.phase === "translated" },
    accessibilityActions: [{ name: "longpress", label: "Choose language" }],
    onAccessibilityAction: (e) => {
      if (e.nativeEvent.actionName === "longpress") tx.openSheet();
    },
    testID: "translate-button",
  };
}

/** The language sheet — not mounted until the member first opens it. */
export function TranslationSheet({ tx }: { tx: PostTranslation }) {
  if (!tx.sheetUsed) return null;
  return (
    <LanguagePickerSheet
      visible={tx.sheetOpen}
      languages={tx.languages ?? []}
      selectedCode={tx.selected}
      preferredCode={tx.preferredCode}
      onSelect={tx.select}
      onClose={tx.closeSheet}
      loading={tx.listLoading}
      error={tx.listError}
      onRetry={tx.loadLanguages}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  line: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: 6,
    rowGap: 2,
    marginTop: 6,
  },
  spinner: { width: 14, height: 14, transform: [{ scale: 0.7 }] },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 8,
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: BorderRadius.lg - 4,
  },
  retry: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
