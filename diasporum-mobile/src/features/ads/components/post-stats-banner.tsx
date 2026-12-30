/**
 * How the viewer's own post is doing, under the post: views and engagement,
 * where people saw it (a Premium benefit), and a way to boost it.
 */

import React, { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { Fonts } from "@/constants/theme";
import { t } from "@/core/i18n";
import { useSession } from "@/core/session/session-provider";
import { PremiumTeaser } from "@/features/billing/components/premium-teaser";
import { createFeedApi } from "@/features/feed/services/feed-api";
import type { PostStats, ViewShare } from "@/features/feed/types/feed-types";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";

interface Props {
  postId: string;
  postTitle?: string;
  reactionCount: number;
  commentCount: number;
  shareCount: number;
  canBoost?: boolean;
}

const SHOWN = 5;

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${value} ${label}`}>
      <ThemedText style={styles.statValue}>{compact(value)}</ThemedText>
      <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
        {label}
      </ThemedText>
    </View>
  );
}

function Breakdown({ title, rows }: { title: string; rows: ViewShare[] }) {
  const theme = useTheme();
  const most = Math.max(...rows.map((r) => r.views), 1);
  return (
    <View style={styles.breakdown}>
      <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary" accessibilityRole="header">
        {title}
      </ThemedText>
      {rows.slice(0, SHOWN).map((row) => (
        <View
          key={row.id}
          style={styles.breakdownRow}
          accessible
          accessibilityLabel={`${row.name}, ${row.views} ${t(row.views === 1 ? "postStats.viewsOne" : "postStats.views")}`}
        >
          <View style={styles.breakdownText}>
            <ThemedText style={[TextStyles.secondary, styles.breakdownName]} numberOfLines={1}>
              {row.name}
            </ThemedText>
            <ThemedText style={TextStyles.labelSmall}>{compact(row.views)}</ThemedText>
          </View>
          <View style={[styles.track, { backgroundColor: theme.borderSubtle }]}>
            <View
              style={[styles.fill, { backgroundColor: theme.brand, width: `${Math.max(3, (row.views / most) * 100)}%` }]}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

export function PostStatsBanner({
  postId,
  postTitle,
  reactionCount,
  commentCount,
  shareCount,
  canBoost = true,
}: Props) {
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createFeedApi(apiClient), [apiClient]);
  const [stats, setStats] = useState<PostStats | null>(null);

  useEffect(() => {
    let current = true;
    // The counts below come with the post, so a failed load only hides the views.
    api
      .postStats(postId)
      .then((s) => current && setStats(s))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [api, postId]);

  const doingWell = canBoost && (reactionCount >= 5 || shareCount >= 2);

  const openBoost = () =>
    router.push({
      pathname: "/(app)/ads/boost",
      params: { postId, ...(postTitle ? { postTitle } : {}) },
    } as never);

  return (
    <View style={[styles.root, { borderColor: theme.borderDefault }]}>
      <View style={styles.stats}>
        {stats ? (
          <Stat value={stats.views} label={t(stats.views === 1 ? "postStats.viewsOne" : "postStats.views")} />
        ) : null}
        <Stat value={reactionCount} label={t("postStats.reactions")} />
        <Stat value={commentCount} label={t("postStats.comments")} />
        <Stat value={shareCount} label={t("postStats.shares")} />
      </View>
      {stats && stats.boostViews > 0 ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {t("postStats.fromBoost", { count: stats.boostViews.toLocaleString() })}
        </ThemedText>
      ) : null}

      {stats?.breakdownIncluded && stats.communities.length > 0 ? (
        <Breakdown title={t("postStats.byCommunity")} rows={stats.communities} />
      ) : null}
      {stats?.breakdownIncluded && stats.countries.length > 0 ? (
        <Breakdown title={t("postStats.byCountry")} rows={stats.countries} />
      ) : null}
      {stats && !stats.breakdownIncluded && stats.views > 0 ? (
        <PremiumTeaser title={t("postStats.teaserTitle")} body={t("postStats.teaserBody")} />
      ) : null}

      {doingWell ? (
        <Pressable
          onPress={openBoost}
          accessibilityRole="button"
          accessibilityLabel={`${t("postStats.boostDoingWell")}. ${t("postStats.boostDoingWellBody")}`}
          style={({ pressed }) => [
            styles.suggestion,
            { backgroundColor: theme.brandSubtle },
            pressed && styles.pressed,
          ]}
        >
          <Ionicons name="rocket-outline" size={20} color={theme.brand} />
          <View style={styles.suggestionText}>
            <ThemedText style={TextStyles.name}>{t("postStats.boostDoingWell")}</ThemedText>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">
              {t("postStats.boostDoingWellBody")}
            </ThemedText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.brand} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.two + 4,
    marginTop: Spacing.two,
    paddingVertical: Spacing.three - 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  stats: { flexDirection: "row", gap: Spacing.two },
  stat: { flex: 1, minWidth: 0 },
  statValue: { fontFamily: Fonts.semiBold, fontSize: 17, lineHeight: 22 },
  breakdown: { gap: Spacing.two },
  breakdownRow: { gap: 4 },
  breakdownText: { flexDirection: "row", alignItems: "baseline", gap: Spacing.two },
  breakdownName: { flex: 1, minWidth: 0 },
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  fill: { height: 4, borderRadius: 2 },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 4,
    paddingVertical: Spacing.two + 4,
    paddingHorizontal: Spacing.three - 2,
    borderRadius: BorderRadius.lg,
  },
  suggestionText: { flex: 1, gap: 2 },
  pressed: { opacity: 0.8 },
});
