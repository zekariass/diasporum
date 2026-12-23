/**
 * ReportSheet — the one report flow for posts, products, shops and events:
 * a radio list of human-readable reasons, optional details, Send.
 *
 * Success closes the sheet and confirms with a toast; a failure stays inside
 * the sheet next to what the person chose and typed. A duplicate report
 * (409 REPORT_DUPLICATE) closes it with "You've already reported this."
 */
import React, { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Sheet } from "@/shared/components/sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useToast } from "@/shared/components/social/toast";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { haptic } from "@/shared/utils/haptics";
import { t } from "@/core/i18n";

export interface ReportReasonOption {
  code: string;
  label: string;
}

/** The backend's shared ReportReason enum, with the copy people see. */
export const REPORT_REASONS: readonly ReportReasonOption[] = [
  { code: "SPAM", label: "Spam" },
  { code: "SCAM", label: "Scam or fraud" },
  { code: "HARASSMENT", label: "Harassment or bullying" },
  { code: "HATE", label: "Hate speech" },
  { code: "SEXUAL_MISCONDUCT", label: "Sexual content" },
  { code: "MISINFORMATION", label: "False information" },
  { code: "IMPERSONATION", label: "Impersonation" },
  { code: "PRIVACY", label: "Private information" },
  { code: "OTHER", label: "Something else" },
];

export interface ReportInput {
  reason: string;
  details?: string;
}

export function reportErrorMessage(cause: unknown): string {
  if (ApiError.isApiError(cause)) {
    if (cause.backendCode === "REPORT_DUPLICATE") return t("report.duplicate");
    return cause.userMessage;
  }
  return t("report.failed");
}

const DETAILS_MAX = 1000;

export function ReportSheet({
  visible,
  title,
  onClose,
  onSubmit,
  reasons = REPORT_REASONS,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  onSubmit: (input: ReportInput) => Promise<unknown>;
  reasons?: readonly ReportReasonOption[];
}) {
  const theme = useTheme();
  const toast = useToast();
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setReason(null);
    setDetails("");
    setError(null);
  };
  const close = () => {
    if (sending) return;
    reset();
    onClose();
  };

  const submit = async () => {
    if (!reason || sending) return;
    setSending(true);
    setError(null);
    try {
      const trimmed = details.trim();
      await onSubmit({ reason, ...(trimmed ? { details: trimmed } : {}) });
      haptic.success();
      reset();
      onClose();
      toast.show(t("report.sent"));
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.backendCode === "REPORT_DUPLICATE") {
        reset();
        onClose();
        toast.show(t("report.duplicate"));
      } else {
        haptic.error();
        setError(reportErrorMessage(cause));
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      title={title}
      onClose={close}
      footer={
        <PrimaryButton
          label={t("report.send")}
          loading={sending}
          disabled={!reason}
          onPress={() => void submit()}
        />
      }
    >
      <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
        {t("report.intro")}
      </ThemedText>
      <View accessibilityRole="radiogroup" style={styles.list}>
        {reasons.map((r) => {
          const selected = reason === r.code;
          return (
            <Pressable
              key={r.code}
              onPress={() => {
                haptic.selection();
                setReason(r.code);
                setError(null);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={r.label}
              style={({ pressed }) => [styles.option, pressed && styles.pressed]}
            >
              <Ionicons
                name={selected ? "radio-button-on" : "radio-button-off"}
                size={22}
                color={selected ? theme.brand : theme.textMuted}
              />
              <ThemedText style={TextStyles.body}>{r.label}</ThemedText>
            </Pressable>
          );
        })}
      </View>
      <TextInput
        value={details}
        onChangeText={setDetails}
        multiline
        maxLength={DETAILS_MAX}
        placeholder={t("report.detailsPlaceholder")}
        placeholderTextColor={theme.textMuted}
        accessibilityLabel={t("report.detailsLabel")}
        style={[
          styles.details,
          TextStyles.body,
          { borderColor: theme.border, color: theme.text },
        ]}
      />
      {error ? (
        <ThemedText
          style={TextStyles.secondary}
          themeColor="danger"
          accessibilityRole="alert"
        >
          {error}
        </ThemedText>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: Space.xxs },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    minHeight: 44,
  },
  pressed: { opacity: 0.6 },
  details: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    minHeight: 88,
    textAlignVertical: "top",
  },
});
