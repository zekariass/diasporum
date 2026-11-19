/**
 * Report a product or shop — reason picker plus optional details. The parent
 * supplies `onSubmit` (api.reportProduct / api.reportShop); 409
 * REPORT_DUPLICATE is surfaced as "already reported".
 */
import React, { useState } from "react";
import { Alert, Pressable, TextInput } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Sheet } from "@/shared/components/sheet";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import type { ReportInput } from "../types/shop-types";

export const REPORT_REASONS: readonly { code: string; label: string }[] = [
  { code: "SPAM", label: "Spam" },
  { code: "SCAM", label: "Scam or fraud" },
  { code: "HARASSMENT", label: "Harassment" },
  { code: "HATE", label: "Hate speech" },
  { code: "SEXUAL_MISCONDUCT", label: "Sexual content" },
  { code: "MISINFORMATION", label: "Misleading information" },
  { code: "IMPERSONATION", label: "Impersonation" },
  { code: "PRIVACY", label: "Privacy violation" },
  { code: "OTHER", label: "Something else" },
];

export function reportErrorMessage(cause: unknown): string {
  if (ApiError.isApiError(cause)) {
    if (cause.backendCode === "REPORT_DUPLICATE") return "You've already reported this.";
    return cause.userMessage;
  }
  return "Could not send your report. Try again.";
}

export function ReportSheet({
  visible,
  title,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  onSubmit: (input: ReportInput) => Promise<unknown>;
}) {
  const theme = useTheme();
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);

  const close = () => {
    setReason(null);
    setDetails("");
    onClose();
  };

  const submit = async () => {
    if (!reason) return;
    setSending(true);
    try {
      await onSubmit({ reason, ...(details.trim() ? { details: details.trim() } : {}) });
      close();
      Alert.alert("Report sent", "Thanks — our moderators will review it.");
    } catch (cause) {
      const message = reportErrorMessage(cause);
      if (ApiError.isApiError(cause) && cause.backendCode === "REPORT_DUPLICATE") close();
      Alert.alert("Report", message);
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet visible={visible} title={title} onClose={close}
      footer={<PrimaryButton label="Send report" loading={sending} disabled={!reason}
        onPress={() => void submit()} />}>
      {REPORT_REASONS.map((r) => {
        const selected = reason === r.code;
        return (
          <Pressable key={r.code} onPress={() => setReason(r.code)}
            accessibilityRole="radio" accessibilityState={{ selected }}
            style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 }}>
            <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={20}
              color={selected ? theme.primary : theme.textMuted} />
            <ThemedText style={{ color: theme.text }}>{r.label}</ThemedText>
          </Pressable>
        );
      })}
      <TextInput value={details} onChangeText={setDetails} multiline maxLength={1000}
        placeholder="Add details (optional)" placeholderTextColor={theme.textMuted}
        style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 10, paddingHorizontal: 12,
          paddingVertical: 10, color: theme.text, minHeight: 80, textAlignVertical: "top" }} />
    </Sheet>
  );
}
