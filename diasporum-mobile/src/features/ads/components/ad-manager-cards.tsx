/**
 * Reusable Ad Manager cards and badges used by the dashboard, campaign and
 * creative lists. All figures are supplied by the backend; these components
 * only format and arrange them.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { MediaImage } from "@/features/feed/components/media-image";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { CampaignView, CreativeView } from "../types/advertiser-types";
import { formatMinor } from "../utils/ad-money";
import { campaignStatusInfo, creativeStatusInfo } from "../utils/campaign-status";
import { FORMAT_LABELS } from "../utils/creative-form";
import { sourceIcon } from "../utils/ad-labels";
import { StatusPill, type IconName } from "./ads-ui";

export function CampaignStatusBadge({ status }: { status: string }) {
  const info = campaignStatusInfo(status);
  return <StatusPill label={info.label} tone={info.tone} />;
}

export function CreativeStatusBadge({ status }: { status: string }) {
  const info = creativeStatusInfo(status);
  return <StatusPill label={info.label} tone={info.tone} />;
}

export function MetricCard({
  label,
  value,
  caption,
  icon,
}: {
  label: string;
  value: string;
  caption?: string;
  icon?: IconName;
}) {
  const theme = useTheme();
  return (
    <View
      style={[styles.metricCard, { backgroundColor: theme.surface, borderColor: theme.borderDefault }]}
    >
      <View style={styles.metricHead}>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
          {label}
        </ThemedText>
        {icon ? <Ionicons name={icon} size={15} color={theme.textTertiary} /> : null}
      </View>
      <ThemedText
        style={[TextStyles.title, styles.metricValue]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </ThemedText>
      {caption ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
          {caption}
        </ThemedText>
      ) : null}
    </View>
  );
}

function compactNumber(value: number): string {
  return value >= 10_000
    ? new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value)
    : value.toLocaleString();
}

export function creativeVisualMediaId(creative: CreativeView | undefined): string | null {
  if (!creative) return null;
  for (const role of ["PRIMARY_IMAGE", "THUMBNAIL", "CAROUSEL_IMAGE", "LOGO"] as const) {
    const hit = creative.assets
      .filter((asset) => asset.role === role)
      .sort((a, b) => a.displayOrder - b.displayOrder)[0];
    if (hit) return hit.mediaId;
  }
  return null;
}

function Thumb({
  mediaId,
  icon,
  label,
  size = 62,
}: {
  mediaId: string | null;
  icon: IconName;
  label: string;
  size?: number;
}) {
  const theme = useTheme();
  const shape = { width: size, height: size, borderRadius: BorderRadius.md };
  if (mediaId) {
    return (
      <MediaImage
        mediaId={mediaId}
        accessibilityLabel={label}
        style={{ ...shape, aspectRatio: 1, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border }}
      />
    );
  }
  return (
    <View
      style={[
        shape,
        styles.thumbFallback,
        { backgroundColor: theme.brandSubtle, borderColor: theme.borderDefault },
      ]}
    >
      <Ionicons name={icon} size={24} color={theme.primary} />
    </View>
  );
}

export function CampaignCard({
  campaign,
  onPress,
  onMore,
}: {
  campaign: CampaignView;
  onPress: () => void;
  onMore?: () => void;
}) {
  const theme = useTheme();
  const status = campaignStatusInfo(campaign.status);
  const creative = campaign.creatives.find((item) => item.status !== "ARCHIVED");
  const mediaId = creativeVisualMediaId(creative);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${campaign.name}, ${status.label}`}
      style={({ pressed }) => [
        styles.rowCard,
        { backgroundColor: theme.surface, borderColor: theme.borderDefault },
        pressed && { backgroundColor: theme.pressed },
      ]}
    >
      <Thumb
        mediaId={mediaId}
        icon={campaign.businessAccountId ? "storefront-outline" : "megaphone-outline"}
        label={`${campaign.name} creative image`}
      />
      <View style={styles.rowBody}>
        <View style={styles.rowTitleLine}>
          <ThemedText style={[TextStyles.name, styles.flex]} numberOfLines={1}>
            {campaign.name}
          </ThemedText>
          <CampaignStatusBadge status={campaign.status} />
        </View>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
          {campaign.objective.charAt(0) + campaign.objective.slice(1).toLowerCase()} ·{" "}
          {formatMinor(campaign.totalSpendMinor, campaign.currencyCode)} spent
        </ThemedText>
        <View style={styles.statsLine}>
          <InlineStat icon="eye-outline" value={`${compactNumber(campaign.totalImpressions)} views`} />
          <InlineStat icon="open-outline" value={`${compactNumber(campaign.totalClicks)} clicks`} />
        </View>
      </View>
      {onMore ? (
        <Pressable
          onPress={onMore}
          accessibilityRole="button"
          accessibilityLabel={`More actions for ${campaign.name}`}
          hitSlop={10}
          style={styles.moreButton}
        >
          <Ionicons name="ellipsis-vertical" size={18} color={theme.textSecondary} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

export function CreativeCard({
  creative,
  campaignName,
  onPress,
  onMore,
}: {
  creative: CreativeView;
  campaignName?: string;
  onPress: () => void;
  onMore?: () => void;
}) {
  const theme = useTheme();
  const mediaId = creativeVisualMediaId(creative);
  const promoted = creative.creativeType === "PROMOTED_CONTENT";
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${creative.name}, ${creativeStatusInfo(creative.status).label}`}
      style={({ pressed }) => [
        styles.rowCard,
        { backgroundColor: theme.surface, borderColor: theme.borderDefault },
        pressed && { backgroundColor: theme.pressed },
      ]}
    >
      <Thumb
        mediaId={mediaId}
        icon={promoted ? sourceIcon(creative.sourceType) : "image-outline"}
        label={`${creative.name} image`}
        size={56}
      />
      <View style={styles.rowBody}>
        <View style={styles.rowTitleLine}>
          <ThemedText style={[TextStyles.name, styles.flex]} numberOfLines={1}>
            {creative.name}
          </ThemedText>
          <CreativeStatusBadge status={creative.status} />
        </View>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
          {campaignName ? `${campaignName} · ` : ""}
          {FORMAT_LABELS[creative.format] ?? creative.format} ·{" "}
          {promoted ? "Promoted content" : "Dedicated creative"}
        </ThemedText>
        {creative.status === "REJECTED" && creative.rejectionReason ? (
          <ThemedText style={[TextStyles.caption, { color: theme.error }]} numberOfLines={1}>
            {creative.rejectionReason}
          </ThemedText>
        ) : null}
      </View>
      {onMore ? (
        <Pressable
          onPress={onMore}
          accessibilityRole="button"
          accessibilityLabel={`More actions for ${creative.name}`}
          hitSlop={10}
          style={styles.moreButton}
        >
          <Ionicons name="ellipsis-vertical" size={18} color={theme.textSecondary} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

function InlineStat({ icon, value }: { icon: IconName; value: string }) {
  const theme = useTheme();
  return (
    <View style={styles.inlineStat}>
      <Ionicons name={icon} size={13} color={theme.textTertiary} />
      <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
        {value}
      </ThemedText>
    </View>
  );
}

export function AttentionCard({
  icon,
  title,
  message,
  actionLabel,
  onPress,
}: {
  icon: IconName;
  title: string;
  message: string;
  actionLabel?: string;
  onPress?: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={title}
      style={({ pressed }) => [
        styles.attention,
        { backgroundColor: theme.warningSubtle, borderColor: theme.warning },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={22} color={theme.warning} />
      <View style={styles.flex}>
        <ThemedText style={TextStyles.name}>{title}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {message}
        </ThemedText>
      </View>
      {actionLabel ? (
        <ThemedText style={[TextStyles.buttonSmall, { color: theme.textBrand }]}>
          {actionLabel}
        </ThemedText>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  metricCard: {
    flexBasis: "47%",
    flexGrow: 1,
    minHeight: 92,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three - 2,
    gap: 3,
  },
  metricHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  metricValue: { fontVariant: ["tabular-nums"] },
  rowCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.two + 2,
  },
  thumbFallback: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  rowBody: { flex: 1, gap: 3, minWidth: 0 },
  rowTitleLine: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  statsLine: { flexDirection: "row", alignItems: "center", gap: Spacing.three, marginTop: 1 },
  inlineStat: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 },
  moreButton: { alignSelf: "flex-start", padding: 4 },
  attention: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three - 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three - 2,
  },
  pressed: { opacity: 0.75 },
});
