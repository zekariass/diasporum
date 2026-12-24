/**
 * The community picker under the Events title. Events are visible by the
 * viewer's own country and communities (the server never lists another
 * country's events), so there is no country picker here: the subtitle shows
 * what the list is scoped to and opens a sheet to narrow it to one community.
 */
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { OptionSheet, type OptionSheetOption } from "@/shared/components/option-sheet";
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
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Community: ${selected ? selected.name : "all my communities"}. Change community`}
        hitSlop={6}
        style={({ pressed }) => [styles.picker, pressed && styles.pressed]}
      >
        <Ionicons
          name={selected ? (selected.home ? "home-outline" : "people-outline") : "globe-outline"}
          size={14}
          color={theme.textSecondary}
        />
        <ThemedText style={[TextStyles.secondary, styles.text]} themeColor="textSecondary" numberOfLines={1}>
          {value}
        </ThemedText>
        <Ionicons name="chevron-down" size={14} color={theme.textSecondary} />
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
    </>
  );
}

const styles = StyleSheet.create({
  picker: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", minHeight: 24 },
  pressed: { opacity: 0.7 },
  text: { flexShrink: 1 },
});
