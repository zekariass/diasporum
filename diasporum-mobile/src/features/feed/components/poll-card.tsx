import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { TextStyles } from "@/shared/theme/text-styles";
import { fullTimestamp, userTextStyle } from "@/shared/utils/intl";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { Poll } from "../types/feed-types";
import { haptic } from "@/shared/utils/haptics";

interface PollCardProps {
  poll: Poll;
  onVote?: (optionId: string, withdraw: boolean) => Promise<Poll>;
  onChange?: (poll: Poll) => void;
  /** Drop the card chrome — the parent row already renders it (feed polls
   * sit inside the same lifted card as Community Pulse). */
  flat?: boolean;
}

export function PollCard({ poll, onVote, onChange, flat }: PollCardProps) {
  const theme = useTheme();
  const [selected, setSelected] = useState<string[]>(poll.myVotes);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const active = poll.status === "ACTIVE";
  const interactive = active && Boolean(onVote);

  // A mutation response is authoritative and replaces both results and selections.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setSelected(poll.myVotes), [poll.myVotes]);

  const additions = selected.filter((id) => !poll.myVotes.includes(id));
  const removals = poll.myVotes.filter((id) => !selected.includes(id));
  const hasChanges = additions.length > 0 || removals.length > 0;

  // An open poll is always updatable — the only locks are a closed poll or a
  // submission already in flight.
  function optionDisabled(): boolean {
    return !interactive || submitting;
  }

  function toggleOption(optionId: string) {
    const checked = selected.includes(optionId);
    if (optionDisabled()) return;
    setError(null);
    if (!poll.allowMultiple) {
      setSelected(checked ? [] : [optionId]);
      return;
    }
    setSelected((current) =>
      current.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId],
    );
  }

  async function submitVotes() {
    if (busyRef.current || !onVote || !active || !hasChanges) return;
    busyRef.current = true;
    setSubmitting(true);
    setError(null);
    let latest = poll;
    try {
      if (!poll.allowMultiple) {
        const next = selected[0];
        const current = poll.myVotes[0];
        if (next && next !== current) {
          latest = await onVote(next, false);
          onChange?.(latest);
        } else if (!next && current) {
          latest = await onVote(current, true);
          onChange?.(latest);
        }
      } else {
        const operations = [
          ...removals.map((optionId) => ({ optionId, withdraw: true })),
          ...additions.map((optionId) => ({ optionId, withdraw: false })),
        ];
        for (const operation of operations) {
          latest = await onVote(operation.optionId, operation.withdraw);
          onChange?.(latest);
        }
      }
      setSelected(latest.myVotes);
      haptic.success();
    } catch (cause) {
      haptic.error();
      setSelected(latest.myVotes);
      setError(
        ApiError.isApiError(cause)
          ? cause.userMessage
          : "Failed to update your vote. Please try again.",
      );
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  }

  // Leading option — the one with the highest vote count when results are shown.
  const maxVotes = poll.resultsVisible
    ? Math.max(0, ...poll.options.map((o) => o.voteCount ?? 0))
    : 0;

  const hiddenExplanation =
    poll.resultsVisibility === "AFTER_VOTING"
      ? "Results are visible after you vote."
      : poll.resultsVisibility === "AFTER_CLOSE"
        ? "Results are visible after the poll closes."
        : "Results are hidden.";

  // Social design system (SOCIAL_COMPONENT_GUIDELINES §7): a poll is an
  // attachment inside a normal post row — neutral option rows, result bars
  // fill behind the text, metadata collapses into one caption footer.
  const footer = [
    poll.resultsVisible
      ? `${poll.totalVoters ?? 0} voters · ${poll.totalVotes ?? 0} votes`
      : null,
    poll.anonymousVoting ? "Anonymous" : null,
    poll.closesAt
      ? `${active ? "Closes" : "Closed"} ${fullTimestamp(poll.closesAt)}`
      : poll.closedAt
        ? `Closed ${fullTimestamp(poll.closedAt)}`
        : null,
  ].filter(Boolean);

  return (
    // In the feed the poll is flat content on the row's Pulse-style card;
    // standalone (post detail) it keeps its own lifted surface and shadow.
    <View
      style={[
        styles.container,
        flat
          ? styles.containerFlat
          : {
              backgroundColor: theme.elevated,
              borderColor: theme.border,
              shadowColor: theme.text,
            },
      ]}
      testID="poll-card"
    >
      <ThemedText style={[TextStyles.postBody, userTextStyle(poll.question, 22)]}>
        {poll.question}
      </ThemedText>
      {!flat || poll.allowMultiple ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {poll.allowMultiple ? "Select one or more options" : "Select one option"}
        </ThemedText>
      ) : null}

      <View style={styles.options}>
        {poll.options.map((option) => {
          const checked = selected.includes(option.id);
          const disabled = optionDisabled();
          const percentage = Math.max(0, Math.min(100, option.percentage ?? 0));
          const mine = poll.myVotes.includes(option.id);
          const isLeading =
            poll.resultsVisible &&
            (option.voteCount ?? 0) > 0 &&
            option.voteCount === maxVotes;
          return (
            <Pressable
              key={option.id}
              onPress={() => toggleOption(option.id)}
              disabled={disabled}
              accessibilityRole={poll.allowMultiple ? "checkbox" : "radio"}
              accessibilityLabel={option.text}
              accessibilityState={{ checked, disabled }}
              accessibilityValue={
                poll.resultsVisible
                  ? { text: `${Math.round(percentage)} percent` }
                  : undefined
              }
              style={({ pressed }) => [
                styles.option,
                {
                  borderColor: checked ? theme.brand : theme.border,
                  backgroundColor:
                    !poll.resultsVisible && checked ? theme.brandSubtle : "transparent",
                },
                pressed && !disabled && styles.optionPressed,
              ]}
            >
              {/* Result fill — absolute layer behind all content */}
              {poll.resultsVisible && percentage > 0 ? (
                <View
                  style={[
                    styles.resultFill,
                    {
                      width: `${percentage}%`,
                      backgroundColor: mine || checked
                        ? theme.brandSubtle
                        : theme.backgroundSelected,
                    },
                  ]}
                />
              ) : null}

              {/* Checkbox / radio indicator — only while results are hidden */}
              {!poll.resultsVisible ? (
                <View
                  style={[
                    styles.indicator,
                    !poll.allowMultiple && styles.radioIndicator,
                    {
                      borderColor: checked ? theme.brand : theme.border,
                      backgroundColor: checked ? theme.brand : "transparent",
                    },
                  ]}
                >
                  {checked ? <Ionicons name="checkmark" size={12} color={theme.textOnBrand} /> : null}
                </View>
              ) : null}

              {/* Option label — bold for the viewer's choice and the leader */}
              <ThemedText
                style={[
                  TextStyles.body,
                  styles.optionText,
                  userTextStyle(option.text, 21),
                  (checked || isLeading) && styles.optionTextLeading,
                ]}
                numberOfLines={3}
              >
                {option.text}
              </ThemedText>

              {poll.resultsVisible && checked ? (
                <Ionicons name="checkmark-circle" size={16} color={theme.brand} />
              ) : null}
              {poll.resultsVisible ? (
                <ThemedText style={[TextStyles.labelSmall, styles.resultPct]}>
                  {`${Math.round(percentage)}%`}
                </ThemedText>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      {footer.length > 0 ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {footer.join(" · ")}
        </ThemedText>
      ) : null}
      {poll.resultsVisible && poll.totalVoters === 0 ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          No votes yet.
        </ThemedText>
      ) : null}
      {!poll.resultsVisible ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {hiddenExplanation}
        </ThemedText>
      ) : null}
      {!active ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {poll.status === "EXPIRED"
            ? "This poll has expired. Voting is closed."
            : "This poll is closed. Voting is closed."}
        </ThemedText>
      ) : null}
      {error ? (
        <ThemedText
          style={[TextStyles.caption, { color: theme.error }]}
          accessibilityRole="alert"
        >
          {error}
        </ThemedText>
      ) : null}
      {/* In the feed the button appears once there is something to send. */}
      {interactive && (!flat || hasChanges) ? (
        <PrimaryButton
          label={poll.myVotes.length > 0 ? "Update vote" : "Submit vote"}
          onPress={() => void submitVotes()}
          loading={submitting}
          disabled={submitting}
          style={styles.submit}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
    marginTop: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  containerFlat: {
    marginTop: Spacing.two,
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderWidth: 0,
    shadowOpacity: 0,
    elevation: 0,
  },
  options: { gap: Spacing.two, marginTop: Spacing.one },
  option: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    overflow: "hidden",
  },
  optionPressed: { opacity: 0.72 },
  resultFill: { position: "absolute", left: 0, top: 0, bottom: 0 },
  indicator: {
    width: 18,
    height: 18,
    borderWidth: 1.5,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  radioIndicator: { borderRadius: 9 },
  optionText: { flex: 1 },
  optionTextLeading: { fontFamily: TextStyles.name.fontFamily },
  resultPct: { flexShrink: 0, fontVariant: ["tabular-nums"] },
  submit: {
    alignSelf: "stretch",
    minHeight: 40,
    marginTop: 2,
    paddingVertical: Spacing.two,
    borderRadius: 9999,
  },
});
