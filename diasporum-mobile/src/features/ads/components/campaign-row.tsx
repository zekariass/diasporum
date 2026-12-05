/** Figma "Campaign Row": thumbnail, name and status, audience, budget bar and spend. */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { MediaImage } from "@/features/feed/components/media-image";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { CampaignView } from "../types/advertiser-types";
import { budgetLine, campaignMeta, spentFraction } from "../utils/campaign-summary";
import { campaignStatusInfo } from "../utils/campaign-status";
import { creativeVisualMediaId, CampaignStatusBadge } from "./ad-manager-cards";

const THUMB = 48;

export function CampaignRow({
  campaign,
  names,
  onPress,
}: {
  campaign: CampaignView;
  /** Community and country names by id, as far as they are known. */
  names: Readonly<Record<string, string>>;
  onPress: () => void;
}) {
  const theme = useTheme();
  const mediaId = creativeVisualMediaId(campaign.creatives.find((c) => c.status !== "ARCHIVED"));
  const spent = spentFraction(campaign);
  const shape = { width: THUMB, height: THUMB, borderRadius: BorderRadius.sm };
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${campaign.name}, ${campaignStatusInfo(campaign.status).label}`}
      style={({ pressed }) => [styles.row, { borderBottomColor: theme.divider }, pressed && styles.pressed]}
    >
      {mediaId ? (
        <MediaImage mediaId={mediaId} accessibilityLabel={`${campaign.name} creative image`} style={{ ...shape, aspectRatio: 1 }} />
      ) : (
        <View style={[shape, styles.placeholder, { backgroundColor: theme.brandSubtle }]}>
          <Ionicons name="megaphone-outline" size={20} color={theme.brand} />
        </View>
      )}
      <View style={styles.body}>
        <View style={styles.titleRow}>
          <ThemedText style={[TextStyles.name, styles.flex]}>{campaign.name}</ThemedText>
          <CampaignStatusBadge status={campaign.status} />
        </View>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
          {campaignMeta(campaign, names)}
        </ThemedText>
        <View style={[styles.track, { backgroundColor: theme.backgroundSelected }]}>
          <View style={[styles.fill, { backgroundColor: theme.brand, width: `${Math.round(spent * 100)}%` }]} />
        </View>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
          {budgetLine(campaign)}
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 12, paddingHorizontal: Spacing.three, paddingVertical: 12, borderBottomWidth: 1 },
  placeholder: { alignItems: "center", justifyContent: "center" },
  body: { flex: 1, gap: 4 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  flex: { flex: 1 },
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  fill: { height: 4 },
  pressed: { opacity: 0.7 },
});
