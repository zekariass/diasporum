/** Who a boost is shown to. The server lists the audiences, from the post's own community outwards. */
import React from "react";
import { StyleSheet, View } from "react-native";
import type { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { BoostAudience, BoostAudienceKey } from "../types/advertiser-types";
import { audienceDetail, audienceTitle } from "../utils/boost-plan";
import { ChoiceRow } from "./choice-row";

const ICONS: Record<BoostAudienceKey, React.ComponentProps<typeof Ionicons>["name"]> = {
  COMMUNITY: "people-outline",
  ORIGIN: "globe-outline",
  COUNTRY: "location-outline",
};

export function BoostAudiencePicker({
  audiences,
  selected,
  onSelect,
}: {
  audiences: BoostAudience[];
  selected: BoostAudienceKey;
  onSelect: (key: BoostAudienceKey) => void;
}) {
  return (
    <View style={styles.root}>
      <ThemedText style={TextStyles.overline} themeColor="textSecondary">
        WHO SEES IT
      </ThemedText>
      <View style={styles.list} accessibilityRole="radiogroup">
        {audiences.map((a) => (
          <ChoiceRow
            key={a.key}
            icon={ICONS[a.key]}
            title={audienceTitle(a)}
            detail={audienceDetail(a)}
            selected={selected === a.key}
            onPress={() => onSelect(a.key)}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.two + 4 },
  list: { gap: Spacing.two },
});
