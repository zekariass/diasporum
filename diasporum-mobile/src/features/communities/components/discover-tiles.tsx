/**
 * DiscoverTiles — the bento grid of feature shortcuts at the top of Discover.
 * The first entry leads as a tall tile, the next two stack beside it and the
 * rest share a row underneath. Each tile takes its feature's category colour;
 * a feature that is off in the active community renders dimmed and disabled.
 */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import type { ThemeTokens } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { ExploreEntry } from "../utils/explore-entries";

type ColorToken = keyof ThemeTokens;

/** Ink / tint token pair per entry key; anything unlisted falls back to the brand pair. */
const TILE_TONE: Record<string, { ink: ColorToken; tint: ColorToken }> = {
  events: { ink: "categoryEvents", tint: "categoryEventsSubtle" },
  shop: { ink: "categoryShop", tint: "categoryShopSubtle" },
  dating: { ink: "categoryPolls", tint: "categoryPollsSubtle" },
  businesses: { ink: "categoryProperty", tint: "categoryPropertySubtle" },
  people: { ink: "categoryQuestions", tint: "categoryQuestionsSubtle" },
  clips: { ink: "categoryHelp", tint: "categoryHelpSubtle" },
};
const BRAND_TONE = { ink: "brand", tint: "brandSubtle" } as const;

export function DiscoverTiles({
  entries,
  isEnabled,
  onOpen,
}: {
  entries: readonly ExploreEntry[];
  isEnabled: (entry: ExploreEntry) => boolean;
  onOpen: (entry: ExploreEntry) => void;
}) {
  const [lead, ...others] = entries;
  if (!lead) return null;
  const stacked = others.slice(0, 2);
  const rest = others.slice(2);
  const tile = (entry: ExploreEntry, size: "lead" | "stack" | "row") => (
    <Tile key={entry.key} entry={entry} size={size} enabled={isEnabled(entry)} onPress={() => onOpen(entry)} />
  );
  return (
    <View style={styles.grid}>
      <View style={styles.topRow}>
        {tile(lead, "lead")}
        {stacked.length > 0 ? <View style={styles.stack}>{stacked.map((e) => tile(e, "stack"))}</View> : null}
      </View>
      {rest.length > 0 ? <View style={styles.row}>{rest.map((e) => tile(e, "row"))}</View> : null}
    </View>
  );
}

function Tile({
  entry,
  size,
  enabled,
  onPress,
}: {
  entry: ExploreEntry;
  size: "lead" | "stack" | "row";
  enabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const tone = TILE_TONE[entry.key] ?? BRAND_TONE;
  const ink = theme[tone.ink];
  const lead = size === "lead";
  const icon = (
    <View style={[styles.icon, lead && styles.iconLead, { backgroundColor: theme.surfaceRaised }]}>
      <Ionicons name={entry.icon} size={lead ? 24 : 20} color={ink} />
    </View>
  );
  const text = (
    <View style={styles.text}>
      <ThemedText style={lead ? TextStyles.title : TextStyles.headline} numberOfLines={2}>
        {entry.label}
      </ThemedText>
      <ThemedText style={[TextStyles.caption, { color: ink }]} numberOfLines={2}>
        {entry.blurb}
      </ThemedText>
    </View>
  );
  return (
    <Pressable
      onPress={onPress}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityLabel={entry.label}
      accessibilityHint={enabled ? entry.blurb : "Not available in the community you\u2019re viewing"}
      accessibilityState={{ disabled: !enabled }}
      style={({ pressed }) => [
        styles.tile,
        size === "lead" && styles.tileLead,
        size === "stack" && styles.tileStack,
        size === "row" && styles.tileRow,
        { backgroundColor: theme[tone.tint] },
        !enabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {size === "stack" ? (
        <View style={styles.stackInner}>
          {icon}
          {text}
        </View>
      ) : (
        <>
          {icon}
          {text}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { paddingHorizontal: Spacing.three, gap: 12 },
  topRow: { flexDirection: "row", gap: 12, minHeight: 196 },
  stack: { flex: 1, gap: 12 },
  row: { flexDirection: "row", gap: 12 },
  tile: { borderRadius: BorderRadius.lg + 4, padding: Spacing.three },
  tileLead: { flex: 1.1, justifyContent: "space-between" },
  tileStack: { flex: 1, justifyContent: "center" },
  tileRow: { flex: 1, minHeight: 112, justifyContent: "space-between", gap: Spacing.two },
  stackInner: { flexDirection: "row", alignItems: "center", gap: 12 },
  icon: { width: 40, height: 40, borderRadius: BorderRadius.full, alignItems: "center", justifyContent: "center" },
  iconLead: { width: 48, height: 48 },
  text: { flexShrink: 1, gap: 2 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.85 },
});
