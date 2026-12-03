import React, { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { Sheet } from "@/shared/components/sheet";
import { Spacing } from "@/shared/theme/spacing";
import { directoryErrorMessage } from "../utils/directory-errors";
import { TEXT_MAX } from "../utils/directory-validation";
import {
  ButtonRow,
  ChipWrap,
  DirectoryButton,
  DirectoryChip,
  Notice,
  TextField,
} from "./directory-ui";

/** Backend report reasons with the copy people see. */
export const REPORT_REASONS = [
  { value: "SPAM", label: "Spam" },
  { value: "SCAM", label: "Scam or fraud" },
  { value: "HARASSMENT", label: "Harassment" },
  { value: "HATE", label: "Hate speech" },
  { value: "SEXUAL_MISCONDUCT", label: "Sexual content" },
  { value: "MISINFORMATION", label: "False information" },
  { value: "IMPERSONATION", label: "Impersonation" },
  { value: "PRIVACY", label: "Privacy issue" },
  { value: "OTHER", label: "Something else" },
] as const;

/**
 * Report form: a reason, optional details, submit/cancel. `onSubmit` rejects
 * on failure; the friendly message is shown inside the form so it stays next
 * to what the person typed.
 */
export function ReportForm({
  onSubmit,
  onCancel,
  busy,
  subject = "this",
}: {
  onSubmit: (reason: string, details: string) => Promise<void>;
  onCancel: () => void;
  busy: boolean;
  /** "this business" / "this review" for the intro copy. */
  subject?: string;
}) {
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const submit = async () => {
    if (submittingRef.current || busy) return;
    if (!reason) {
      setError("Choose the reason that fits best.");
      return;
    }
    submittingRef.current = true;
    setError(null);
    try {
      await onSubmit(reason, details.trim());
    } catch (cause) {
      setError(directoryErrorMessage(cause, "Your report couldn't be sent. Try again."));
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <View style={styles.form}>
      <ThemedText type="small" themeColor="textSecondary">
        {`Tell our moderators what's wrong with ${subject}. Reports are confidential.`}
      </ThemedText>
      <View style={styles.reasons}>
        <ThemedText type="smallBold">Reason</ThemedText>
        <ChipWrap>
          {REPORT_REASONS.map((item) => (
            <DirectoryChip
              key={item.value}
              label={item.label}
              active={reason === item.value}
              onPress={() => {
                setReason(item.value);
                setError(null);
              }}
            />
          ))}
        </ChipWrap>
      </View>
      <TextField
        label="Details (optional)"
        value={details}
        onChangeText={setDetails}
        placeholder="Anything that helps moderators understand the problem"
        multiline
        maxLength={TEXT_MAX}
        showCount={details.length > TEXT_MAX * 0.8}
      />
      {error ? <Notice tone="error" body={error} /> : null}
      <ButtonRow>
        <DirectoryButton label="Cancel" accessibilityLabel="Cancel report" variant="outline" onPress={onCancel} disabled={busy} />
        <DirectoryButton label="Send report" accessibilityLabel="Submit report" variant="danger" loading={busy} onPress={() => void submit()} />
      </ButtonRow>
    </View>
  );
}

/** ReportForm in a bottom sheet. */
export function ReportSheet({
  visible,
  title,
  subject,
  busy,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  title: string;
  subject: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (reason: string, details: string) => Promise<void>;
}) {
  return (
    <Sheet visible={visible} title={title} onClose={busy ? () => undefined : onClose}>
      {visible ? <ReportForm subject={subject} busy={busy} onCancel={onClose} onSubmit={onSubmit} /> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  form: { gap: Spacing.three },
  reasons: { gap: Spacing.two },
});
