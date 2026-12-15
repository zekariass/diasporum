/**
 * ReasonSheet — bottom sheet that collects a reason / note before a money
 * action (refund an order, reject a refund or payout, record a transfer).
 * `onSubmit` resolves to an error message to show, or null to close.
 */

import React, { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";

export interface ReasonPrompt {
  title: string;
  label: string;
  confirmLabel: string;
  required: boolean;
  /** Short explanation shown above the field (what will happen). */
  description?: string;
  /** Use the danger style for the confirm button (cancel an event, reject a refund). */
  destructive?: boolean;
  /** Single-line input (e.g. a transfer reference) instead of a paragraph. */
  singleLine?: boolean;
  placeholder?: string;
  maxLength?: number;
  onSubmit: (text: string) => Promise<string | null>;
}

export function ReasonSheet({ prompt, onClose }: { prompt: ReasonPrompt; onClose: () => void }) {
  const theme = useTheme();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const value = text.trim();
    if (prompt.required && !value) {
      setError(prompt.singleLine ? `Please add the ${prompt.label.toLowerCase()}.` : "Please add a reason.");
      return;
    }
    setSaving(true);
    setError(null);
    const failure = await prompt.onSubmit(value);
    setSaving(false);
    if (failure) setError(failure);
    else onClose();
  };

  return (
    <Sheet
      visible
      title={prompt.title}
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          {error ? (
            <ThemedText style={[styles.error, { color: theme.error }]} accessibilityRole="alert">
              {error}
            </ThemedText>
          ) : null}
          <PrimaryButton
            label={prompt.confirmLabel}
            onPress={() => void submit()}
            loading={saving}
            variant={prompt.destructive ? "danger" : "primary"}
          />
        </View>
      }
    >
      {prompt.description ? (
        <ThemedText style={styles.description} themeColor="textSecondary">
          {prompt.description}
        </ThemedText>
      ) : null}
      <ThemedText style={styles.label}>{prompt.label}</ThemedText>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline={!prompt.singleLine}
        maxLength={prompt.maxLength ?? 2000}
        placeholder={prompt.placeholder}
        autoCapitalize={prompt.singleLine ? "characters" : "sentences"}
        accessibilityLabel={prompt.label}
        placeholderTextColor={theme.textMuted}
        style={[
          prompt.singleLine ? styles.lineInput : styles.input,
          { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
        ]}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  footer: { gap: Spacing.two },
  error: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 15, fontWeight: "700" },
  description: { fontSize: 14, lineHeight: 20 },
  input: {
    marginTop: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
    minHeight: 96,
    textAlignVertical: "top",
    fontSize: 15,
  },
  lineInput: {
    marginTop: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    minHeight: 48,
    fontSize: 15,
  },
});
