/**
 * Event list states — a pulsing skeleton for loading, a friendly empty state
 * with a useful action, and an inline error with a retry. All colours come from
 * the theme and every line of text wraps between words at large font sizes.
 */

import React, { type ComponentProps } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { usePulse } from "@/shared/components/screen-states";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** Placeholder cards shaped like the real ones (a leading banner card, then rows). */
export function EventsSkeleton({ rows = 3 }: { rows?: number }) {
  const theme = useTheme();
  const pulse = usePulse();
  const block = { backgroundColor: theme.backgroundSelected };
  const card = { borderColor: theme.borderDefault, backgroundColor: theme.background };
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading events"
      style={{ opacity: pulse }}
    >
      <View style={[styles.skHero, card]}>
        <View style={[styles.skBanner, block]} />
        <View style={styles.skHeroBody}>
          <View style={[styles.skLine, block, { width: "34%" }]} />
          <View style={[styles.skLine, styles.skTitle, block, { width: "82%" }]} />
          <View style={[styles.skLine, block, { width: "56%" }]} />
          <View style={[styles.skLine, block, { width: "44%" }]} />
        </View>
      </View>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={[styles.skRow, card]}>
          <View style={[styles.skDate, block]} />
          <View style={styles.skRowBody}>
            <View style={[styles.skLine, block, { width: i % 2 ? "70%" : "86%" }]} />
            <View style={[styles.skLine, block, { width: "58%" }]} />
            <View style={[styles.skLine, block, { width: "36%" }]} />
          </View>
        </View>
      ))}
    </Animated.View>
  );
}

export function EventsEmpty({
  filtered,
  title,
  message,
  icon = "calendar-outline",
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
}: {
  filtered?: boolean;
  title?: string;
  message?: string;
  icon?: IconName;
  actionLabel?: string;
  onAction?: () => void;
  /** A quieter second action (e.g. "Clear filters" beside "Create an event"). */
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.state}>
      <View style={[styles.stateIcon, { backgroundColor: theme.categoryEventsSubtle }]}>
        <Ionicons name={icon} size={30} color={theme.categoryEvents} />
      </View>
      <ThemedText style={styles.stateTitle} accessibilityRole="header">
        {title ?? (filtered ? "No events match" : "No events yet")}
      </ThemedText>
      <ThemedText style={styles.stateBody} themeColor="textSecondary">
        {message ??
          (filtered
            ? "Try changing the filters or search."
            : "Events from your communities and country will appear here.")}
      </ThemedText>
      {actionLabel && onAction ? (
        <PrimaryButton label={actionLabel} onPress={onAction} style={styles.stateAction} />
      ) : null}
      {secondaryLabel && onSecondary ? (
        <PrimaryButton label={secondaryLabel} onPress={onSecondary} variant="secondary" style={styles.stateAction} />
      ) : null}
    </View>
  );
}

/** A load that failed: what happened in plain words, and a way to try again. */
export function EventsError({
  message,
  onRetry,
  title = "Couldn't load events",
  retryLabel = "Try again",
}: {
  message: string;
  onRetry: () => void;
  title?: string;
  retryLabel?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.state} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <View style={[styles.stateIcon, { backgroundColor: theme.dangerSubtle }]}>
        <Ionicons name="cloud-offline-outline" size={30} color={theme.danger} />
      </View>
      <ThemedText style={styles.stateTitle}>{title}</ThemedText>
      <ThemedText style={styles.stateBody} themeColor="textSecondary">
        {message}
      </ThemedText>
      <PrimaryButton
        label={retryLabel}
        onPress={onRetry}
        variant="secondary"
        style={styles.stateAction}
        accessibilityHint="Loads the list again"
      />
    </View>
  );
}

/** Bottom-of-list status: a spinner line while paging, or a retry when a page failed. */
export function EventsListFooter({
  loadingMore,
  failed,
  onRetry,
}: {
  loadingMore: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  if (failed) {
    return (
      <View style={styles.footer}>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          Couldn&apos;t load more events.
        </ThemedText>
        <PrimaryButton label="Try again" variant="ghost" onPress={onRetry} style={styles.compactButton} />
      </View>
    );
  }
  if (loadingMore) {
    return (
      <View style={styles.footer} accessibilityLiveRegion="polite">
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          Loading more…
        </ThemedText>
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  skHero: {
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
  },
  skBanner: { height: 150 },
  skHeroBody: { padding: Spacing.three, gap: 10 },
  skRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
  },
  skDate: { width: 48, height: 52, borderRadius: BorderRadius.sm },
  skRowBody: { flex: 1, gap: 8 },
  skLine: { height: 12, borderRadius: 6 },
  skTitle: { height: 16 },
  state: {
    alignItems: "center",
    paddingTop: Spacing.six,
    paddingHorizontal: Spacing.four,
    gap: Spacing.two,
  },
  stateIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.one,
  },
  stateTitle: { ...TextStyles.headline, textAlign: "center" },
  stateBody: { ...TextStyles.body, textAlign: "center", maxWidth: 320 },
  stateAction: { alignSelf: "stretch", marginTop: Spacing.one },
  compactButton: { minHeight: 44, minWidth: 0, paddingVertical: Spacing.two, paddingHorizontal: Spacing.three },
  footer: { alignItems: "center", paddingVertical: Spacing.three, gap: Spacing.one },
});
