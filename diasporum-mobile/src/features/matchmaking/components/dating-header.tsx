/**
 * Dating top bar in the concept style: round back button, the title with a
 * subtitle line under it, and round actions on the right. The subtitle is
 * plain text, or a control such as the discovery scope.
 */
import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function DatingHeader({
  title,
  subtitle,
  actions,
  onBack = safeBackOrHome,
}: {
  title: string;
  /** Real context only (e.g. who discovery shows), never invented counts. */
  subtitle?: React.ReactNode;
  /** Typically RoundIconButtons. */
  actions?: React.ReactNode;
  onBack?: () => void;
}) {
  return (
    <View style={styles.bar}>
      <RoundIconButton variant="raised" icon="chevron-back" label="Back" onPress={onBack} />
      <View style={styles.copy}>
        <ThemedText style={TextStyles.title} accessibilityRole="header" numberOfLines={1}>
          {title}
        </ThemedText>
        {typeof subtitle === "string" ? (
          subtitle ? (
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
              {subtitle}
            </ThemedText>
          ) : null
        ) : (
          subtitle ?? null
        )}
      </View>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 4,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two + 4,
  },
  // minWidth 0 lets a long subtitle shrink instead of pushing the actions off.
  copy: { flex: 1, minWidth: 0 },
  actions: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
});
