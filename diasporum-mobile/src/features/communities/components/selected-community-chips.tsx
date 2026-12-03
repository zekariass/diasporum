/**
 * Removable chips for the currently selected communities — shown under the
 * picker field and inside the selection sheet so selections stay visible
 * while search filters the list.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { CommunityRef } from "../types/community-targeting.types";

export function SelectedCommunityChips({
  communities,
  onRemove,
}: {
  communities: CommunityRef[];
  onRemove?: (community: CommunityRef) => void;
}) {
  const theme = useTheme();
  if (communities.length === 0) return null;
  return (
    <View style={styles.wrap}>
      {communities.map((community) => (
        <View
          key={community.id}
          style={[
            styles.chip,
            {
              borderColor: theme.primary,
              backgroundColor: theme.primarySurface,
            },
          ]}
        >
          <ThemedText
            style={[styles.chipText, { color: theme.primary }]}
            numberOfLines={1}
          >
            {community.name}
          </ThemedText>
          {onRemove ? (
            <Pressable
              onPress={() => onRemove(community)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${community.name}`}
            >
              <Ionicons name="close" size={14} color={theme.primary} />
            </Pressable>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  chip: {
    maxWidth: "100%",
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  chipText: { fontSize: 13, lineHeight: 18, fontWeight: "600", flexShrink: 1 },
});
