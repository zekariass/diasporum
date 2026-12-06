/** Tickable community rows, in the order the user picked kept by the caller. */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import type { CommunityView, CountryView } from "@/features/communities/types/community-types";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";

type Member = { originCountryId?: string | null; currentCountryId?: string | null } | null | undefined;

/** Why a community is relevant to this member, falling back to its description. */
function relation(c: CommunityView, countries: ReadonlyMap<string, CountryView>, member: Member): string | null {
  const destination = c.destinationCountryId ? countries.get(c.destinationCountryId) : undefined;
  if (destination && destination.id === member?.currentCountryId) return `Where you live: ${destination.name}`;
  const origin = countries.get(c.originCountryId);
  if (origin && origin.id === member?.originCountryId) return `Your roots: ${origin.name}`;
  return c.description;
}

export function CommunityChoiceList({
  items,
  chosen,
  onToggle,
  countries,
  member,
}: {
  items: readonly CommunityView[];
  chosen: readonly string[];
  onToggle: (id: string) => void;
  countries: ReadonlyMap<string, CountryView>;
  member: Member;
}) {
  const theme = useTheme();
  return (
    <View style={styles.list}>
      {items.map((c) => {
        const ticked = chosen.includes(c.id);
        const flag =
          countries.get(c.destinationCountryId ?? "")?.flagEmoji ?? countries.get(c.originCountryId)?.flagEmoji;
        const subtitle = relation(c, countries, member);
        return (
          <Pressable
            key={c.id}
            onPress={() => onToggle(c.id)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: ticked }}
            accessibilityLabel={c.name}
            style={[styles.row, { borderColor: ticked ? theme.primary : theme.border }]}
          >
            <View style={[styles.flag, { backgroundColor: theme.primarySurface }]}>
              <ThemedText style={styles.flagText}>{flag ?? "🌍"}</ThemedText>
            </View>
            <View style={styles.text}>
              <ThemedText style={styles.name}>{c.name}</ThemedText>
              {subtitle ? (
                <ThemedText numberOfLines={2} style={styles.desc} themeColor="textSecondary">
                  {subtitle}
                </ThemedText>
              ) : null}
            </View>
            <View
              style={[
                styles.check,
                ticked ? { backgroundColor: theme.primary } : { borderWidth: 1.5, borderColor: theme.border },
              ]}
            >
              {ticked ? <Ionicons name="checkmark" size={15} color={theme.textOnBrand} /> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.two + 2 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three - 2,
    minHeight: 68,
  },
  flag: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  flagText: { fontSize: 20, lineHeight: 28 },
  text: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: "700", lineHeight: 20 },
  desc: { fontSize: 13, lineHeight: 18 },
  check: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
