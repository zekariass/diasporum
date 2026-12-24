/**
 * The Shop home's two pickers, side by side under the search box: Country (flag, name, currency) and
 * Community (name). Each opens a bottom sheet. Both are always visible so the buyer can see at a glance
 * which market and which community the grid is showing.
 */
import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { OptionSheet, type OptionSheetOption } from "@/shared/components/option-sheet";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { countryInSentence } from "../utils/country-grammar";
import { ALL_COMMUNITIES } from "../services/community-preference";
import type { CommunityChoice } from "../utils/browse-community";
import type { Market } from "../types/shop-types";
import { marketLabel } from "./market-picker";

/**
 * Below this width the two cards stack, so names are not squeezed into half a
 * narrow screen. At 360pt (common Android width) half a row leaves ~80pt of
 * text, too little for "United Kingdom" even across two lines.
 */
const STACK_BELOW_WIDTH = 380;
/** So do they at large text sizes, where half the screen can't hold a word like "communities". */
const STACK_ABOVE_FONT_SCALE = 1.2;

function PickerCard({
  caption,
  value,
  detail,
  leading,
  grow,
  accessibilityLabel,
  onPress,
}: {
  caption: string;
  value: string;
  /** Optional small line under the value (kept out of the caption so large text sizes don't cut it). */
  detail?: string;
  leading: React.ReactNode;
  /** Share of a side-by-side row (omit when stacked). Community names run longer than country names. */
  grow?: number;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.card,
        grow !== undefined && { flexBasis: 0, flexGrow: grow },
        { backgroundColor: theme.surface, borderColor: theme.borderSubtle },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.leading}>{leading}</View>
      <View style={styles.cardText}>
        <ThemedText style={[TextStyles.overline, { color: theme.textSecondary }]} numberOfLines={1}>
          {caption}
        </ThemedText>
        <ThemedText style={[TextStyles.name, { color: theme.text }]} numberOfLines={2}>
          {value}
        </ThemedText>
        {detail ? (
          <ThemedText style={[TextStyles.caption, { color: theme.textSecondary }]} numberOfLines={1}>
            {detail}
          </ThemedText>
        ) : null}
      </View>
      <Ionicons name="chevron-down" size={16} color={theme.textSecondary} />
    </Pressable>
  );
}

export function ShopLocationBar({
  market,
  markets,
  onSelectMarket,
  communities,
  selectedCommunityId,
  onSelectCommunity,
}: {
  market: Market;
  markets: readonly Market[];
  onSelectMarket: (countryId: string) => void;
  communities: readonly CommunityChoice[];
  /** null = "All communities". */
  selectedCommunityId: string | null;
  onSelectCommunity: (communityId: string | null) => void;
}) {
  const theme = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width < STACK_BELOW_WIDTH || fontScale > STACK_ABOVE_FONT_SCALE;
  const [countryOpen, setCountryOpen] = useState(false);
  const [communityOpen, setCommunityOpen] = useState(false);

  const countryOptions = useMemo<OptionSheetOption[]>(
    () => markets.map((m) => ({
      id: m.countryId,
      label: marketLabel(m),
      sublabel: [m.defaultCurrency, m.marketStatus === "BROWSING_ONLY" ? "Browsing only" : null]
        .filter(Boolean).join(" · "),
    })),
    [markets],
  );
  const communityOptions = useMemo<OptionSheetOption[]>(
    () => [
      {
        id: ALL_COMMUNITIES,
        label: "All communities",
        sublabel: `Every shop that sells in ${countryInSentence(market.countryName, market.iso2)}`,
        icon: "globe-outline",
      },
      ...communities.map((c) => ({
        id: c.id,
        label: c.name,
        sublabel: c.home ? "Your home community" : c.joined ? "Joined" : undefined,
        icon: (c.home ? "home-outline" : "people-outline") as OptionSheetOption["icon"],
      })),
    ],
    [communities, market.countryName, market.iso2],
  );
  const selected = communities.find((c) => c.id === selectedCommunityId) ?? null;

  return (
    <View style={[styles.bar, stacked && styles.barStacked]}>
      <PickerCard
        caption="Country"
        grow={stacked ? undefined : 1}
        value={market.countryName}
        detail={market.defaultCurrency ?? undefined}
        accessibilityLabel={`Shopping in ${countryInSentence(market.countryName, market.iso2)}. Change country`}
        onPress={() => setCountryOpen(true)}
        leading={market.flagEmoji
          ? <ThemedText style={styles.flag}>{market.flagEmoji}</ThemedText>
          : <Ionicons name="location-outline" size={20} color={theme.brand} />}
      />
      <PickerCard
        caption="Community"
        grow={stacked ? undefined : 1.3}
        value={selected ? selected.name : "All communities"}
        accessibilityLabel={`Community: ${selected ? selected.name : "all communities"}. Change community`}
        onPress={() => setCommunityOpen(true)}
        leading={<Ionicons
          name={selected ? (selected.home ? "home-outline" : "people-outline") : "globe-outline"}
          size={20}
          color={theme.brand}
        />}
      />
      <OptionSheet
        visible={countryOpen}
        title="Shop in"
        options={countryOptions}
        value={market.countryId}
        searchable={countryOptions.length > 12}
        onSelect={(id) => { if (id) onSelectMarket(id); setCountryOpen(false); }}
        onClose={() => setCountryOpen(false)}
      />
      <OptionSheet
        visible={communityOpen}
        title="Community"
        options={communityOptions}
        value={selectedCommunityId ?? ALL_COMMUNITIES}
        searchable={communityOptions.length > 12}
        onSelect={(id) => {
          if (id) onSelectCommunity(id === ALL_COMMUNITIES ? null : id);
          setCommunityOpen(false);
        }}
        onClose={() => setCommunityOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", gap: Spacing.two, paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  barStacked: { flexDirection: "column" },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
  },
  pressed: { opacity: 0.8 },
  leading: { width: 24, alignItems: "center", justifyContent: "center" },
  flag: { fontSize: 22, lineHeight: 28 },
  cardText: { flex: 1, gap: 1 },
});
