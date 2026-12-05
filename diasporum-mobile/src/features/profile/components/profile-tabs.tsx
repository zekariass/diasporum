/** Posts / Replies / Listings underline tabs (Figma "Profile"). */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { PROFILE_TABS, type ProfileTabKey } from "../types/profile-content";

export function ProfileTabs({
  active,
  onSelect,
}: {
  active: ProfileTabKey;
  onSelect: (key: ProfileTabKey) => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.row, { borderBottomColor: theme.divider }]} accessibilityRole="tablist">
      {PROFILE_TABS.map((tab) => {
        const selected = tab.key === active;
        return (
          <Pressable
            key={tab.key}
            onPress={() => onSelect(tab.key)}
            hitSlop={{ top: 8, bottom: 4, left: 6, right: 6 }}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected }}
            style={[styles.tab, selected && { borderBottomColor: theme.text }]}
          >
            <ThemedText style={TextStyles.name} themeColor={selected ? "text" : "textSecondary"}>
              {tab.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 20,
    height: 44,
    marginTop: Space.xs,
    paddingHorizontal: Space.lg,
    borderBottomWidth: 1,
  },
  tab: { paddingBottom: Space.sm, borderBottomWidth: 2, borderBottomColor: "transparent" },
});
