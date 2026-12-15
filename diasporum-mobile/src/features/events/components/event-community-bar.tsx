/**
 * The community picker at the top of Discover. Events are visible by the
 * viewer's own country and communities (the server never lists another
 * country's events), so there is no country picker here: the card shows what the
 * list is scoped to and lets the viewer narrow it to one of their communities.
 * Shares its look with the Shop home's pickers.
 */
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { OptionSheet, type OptionSheetOption } from "@/shared/components/option-sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { EventsCommunityChoice } from "../hooks/use-events-community";

const ALL = "__all__";

export function EventCommunityBar({
  communities,
  selectedId,
  onSelect,
}: {
  communities: readonly EventsCommunityChoice[];
  /** null = all my communities. */
  selectedId: string | null;
  onSelect: (communityId: string | null) => void;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const selected = communities.find((c) => c.id === selectedId) ?? null;
  const value = selected ? selected.name : "All my communities";
  const options = useMemo<OptionSheetOption[]>(
    () => [
      {
        id: ALL,
        label: "All my communities",
        sublabel: "Events from every community you belong to and your country",
        icon: "globe-outline",
      },
      ...communities.map((c) => ({
        id: c.id,
        label: c.name,
        sublabel: c.home ? "Your home community" : undefined,
        icon: (c.home ? "home-outline" : "people-outline") as OptionSheetOption["icon"],
      })),
    ],
    [communities],
  );

  // Nobody to choose between until the viewer belongs to a community.
  if (communities.length < 1) return null;

  return (
    <View style={styles.bar}>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Community: ${selected ? selected.name : "all my communities"}. Change community`}
        style={({ pressed }) => [
          styles.card,
          { backgroundColor: theme.surface, borderColor: theme.borderDefault },
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.leading}>
          <Ionicons
            name={selected ? (selected.home ? "home-outline" : "people-outline") : "globe-outline"}
            size={20}
            color={theme.brand}
          />
        </View>
        <View style={styles.text}>
          <ThemedText style={[TextStyles.overline, { color: theme.textSecondary }]} numberOfLines={1}>
            Community
          </ThemedText>
          <ThemedText style={[TextStyles.name, { color: theme.text }]} numberOfLines={2}>
            {value}
          </ThemedText>
        </View>
        <Ionicons name="chevron-down" size={16} color={theme.textSecondary} />
      </Pressable>
      <OptionSheet
        visible={open}
        title="Show events from"
        options={options}
        value={selectedId ?? ALL}
        searchable={options.length > 12}
        onSelect={(id) => {
          if (id) onSelect(id === ALL ? null : id);
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: Spacing.two,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
  },
  pressed: { opacity: 0.8 },
  leading: { width: 24, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, gap: 1 },
});
