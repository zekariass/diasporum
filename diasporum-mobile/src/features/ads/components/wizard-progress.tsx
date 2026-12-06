/**
 * WizardProgress — numbered step header and progress indicator for the
 * campaign creation flow.
 */

import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function WizardProgress({
  step,
  total,
  title,
  heading,
  subtitle,
}: {
  step: number;
  total: number;
  title: string;
  /** Large question or name of the step, shown under the progress bar. */
  heading?: string;
  subtitle?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.root}>
      <View
        style={styles.segments}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: total, now: step }}
      >
        {Array.from({ length: total }, (_, index) => (
          <View
            key={index}
            style={[
              styles.segment,
              { backgroundColor: index < step ? theme.brand : theme.selected },
            ]}
          />
        ))}
      </View>
      <ThemedText style={TextStyles.secondary} themeColor="textSecondary" accessibilityRole="header">
        {`Step ${step} of ${total} · ${title}`}
      </ThemedText>
      {heading ? <ThemedText style={TextStyles.title}>{heading}</ThemedText> : null}
      {subtitle ? (
        <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
          {subtitle}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.two },
  segments: { flexDirection: "row", gap: Spacing.two },
  segment: { flex: 1, height: 4, borderRadius: 2 },
});
