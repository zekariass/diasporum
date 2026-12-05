/** Tickable community rows, in the order the user picked kept by the caller. */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import type { CommunityView } from "@/features/communities/types/community-types";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";

export function CommunityChoiceList({
  items,
  chosen,
  onToggle,
}: {
  items: readonly CommunityView[];
  chosen: readonly string[];
  onToggle: (id: string) => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.list}>
      {items.map((c) => {
        const ticked = chosen.includes(c.id);
        return (
          <Pressable
            key={c.id}
            onPress={() => onToggle(c.id)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: ticked }}
            accessibilityLabel={c.name}
            style={[styles.row, { borderColor: ticked ? theme.primary : theme.border }]}
          >
            <View style={styles.text}>
              <ThemedText style={styles.name}>{c.name}</ThemedText>
              {c.description ? (
                <ThemedText numberOfLines={2} style={styles.desc} themeColor="textSecondary">
                  {c.description}
                </ThemedText>
              ) : null}
            </View>
            <Ionicons
              name={ticked ? "checkmark-circle" : "ellipse-outline"}
              size={22}
              color={ticked ? theme.primary : theme.textSecondary}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.two },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.three - 4,
    minHeight: 56,
  },
  text: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: "700", lineHeight: 20 },
  desc: { fontSize: 13, lineHeight: 18 },
});
