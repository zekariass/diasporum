/**
 * BoostReachEstimate — a visual summary showing how many people the
 * boost will reach, the total cost, and the duration. Displayed as a
 * polished card at the bottom of the Boost screen before the user confirms.
 */

import React from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Fonts } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

interface Props {
  /** Formatted reach range, e.g. "2,000 – 3,500" */
  reachEstimate: string | null;
  /** Formatted cost, e.g. "$10.00" */
  totalCost: string | null;
  /** Duration label, e.g. "7 days" */
  durationLabel: string;
  /** Audience description, e.g. "Ethiopians everywhere" */
  audienceLabel: string;
  loading?: boolean;
}

function StatItem({
  icon,
  label,
  value,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  value: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.stat}>
      <View style={[styles.statIcon, { backgroundColor: theme.brandSubtle }]}>
        <Ionicons name={icon} size={18} color={theme.brand} />
      </View>
      <View style={styles.statText}>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {label}
        </ThemedText>
        <ThemedText style={styles.statValue} numberOfLines={1}>
          {value}
        </ThemedText>
      </View>
    </View>
  );
}

export function BoostReachEstimate({
  reachEstimate,
  totalCost,
  durationLabel,
  audienceLabel,
  loading,
}: Props) {
  const theme = useTheme();

  if (loading) {
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: theme.surface, borderColor: theme.borderDefault },
        ]}
      >
        <ThemedText style={TextStyles.body} themeColor="textSecondary">
          Calculating your boost…
        </ThemedText>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.surface, borderColor: theme.borderDefault },
      ]}
    >
      <ThemedText style={TextStyles.overline} themeColor="textSecondary">
        ESTIMATED RESULTS
      </ThemedText>

      {/* Big reach number */}
      {reachEstimate ? (
        <View style={styles.reachRow}>
          <Ionicons name="people" size={22} color={theme.brand} />
          <ThemedText style={[styles.reachNumber, { color: theme.brand }]}>
            {reachEstimate}
          </ThemedText>
          <ThemedText style={TextStyles.body} themeColor="textSecondary">
            people
          </ThemedText>
        </View>
      ) : null}

      {/* Stats grid */}
      <View style={styles.statsGrid}>
        {totalCost ? (
          <StatItem icon="wallet-outline" label="Total cost" value={totalCost} />
        ) : null}
        <StatItem icon="time-outline" label="Duration" value={durationLabel} />
        <StatItem icon="globe-outline" label="Audience" value={audienceLabel} />
      </View>

      <ThemedText
        style={[TextStyles.caption, { color: theme.textMuted }]}
      >
        Estimates are based on audience size and similar campaigns. Actual
        results may vary.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  reachRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
  },
  reachNumber: {
    fontFamily: Fonts.bold,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.4,
  },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.two + 4,
  },
  stat: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minWidth: "45%",
    flex: 1,
  },
  statIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  statText: { flex: 1, gap: 1 },
  statValue: {
    fontFamily: Fonts.semiBold,
    fontSize: 15,
    lineHeight: 20,
  },
});
