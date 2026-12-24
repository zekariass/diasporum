/**
 * Dating top bar in the concept style: round back button, the title (with an
 * optional subtitle) beside it, and round actions on the right. Section index
 * screens (Discover, Matches) pass `navMenu` to keep the app-drawer button
 * beside Back, as every pushed feature index does.
 */
import React from "react";
import { StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { safeBackOrHome } from "@/core/navigation/safe-back";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

export function DatingHeader({
  title,
  subtitle,
  actions,
  onBack = safeBackOrHome,
  navMenu = false,
}: {
  title: string;
  subtitle?: string | null;
  /** Typically RoundIconButtons. */
  actions?: React.ReactNode;
  onBack?: () => void;
  /** Adds the global navigation-menu button next to Back. */
  navMenu?: boolean;
}) {
  const { openLeft } = useNavigationDrawers();
  return (
    <View style={styles.bar}>
      <View style={styles.leading}>
        <RoundIconButton variant="raised" icon="chevron-back" label="Back" onPress={onBack} />
        {navMenu ? (
          <RoundIconButton
            variant="raised"
            icon="menu-outline"
            label="Open navigation menu"
            onPress={openLeft}
          />
        ) : null}
      </View>
      <View style={styles.copy}>
        <ThemedText style={TextStyles.title} accessibilityRole="header" numberOfLines={1}>
          {title}
        </ThemedText>
        {subtitle ? (
          <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
            {subtitle}
          </ThemedText>
        ) : null}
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
    paddingBottom: Spacing.three,
  },
  leading: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  copy: { flex: 1 },
  actions: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
});
