/**
 * BusinessRatingSummary — two-column "Ratings & Reviews" block: big average
 * with gold stars on the left, the per-star distribution bars on the right.
 * Data comes from GET /businesses/{id}/rating; a failed or missing response
 * shows only the left aggregate (bars hidden, never fabricated).
 */
import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { createDirectoryApi } from "../services/directory-api";
import type { RatingSummary } from "../types/directory-types";
import { RatingStars } from "./directory-ui";

export function BusinessRatingSummary({
  businessId,
  /** Refresh trigger — incremented after a review mutation. */
  refreshKey = 0,
}: {
  businessId: string;
  refreshKey?: number;
}) {
  const theme = useTheme();
  const { apiClient } = useSession();
  const [summary, setSummary] = useState<RatingSummary | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    createDirectoryApi(apiClient)
      .rating(businessId)
      .then((result) => {
        if (active) {
          setSummary(result);
          setFailed(false);
        }
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [apiClient, businessId, refreshKey]);

  if (!summary && failed) return null;
  const average = summary ? Number(summary.averageRating ?? 0) : null;
  const count = summary?.reviewCount ?? 0;

  return (
    <View style={styles.row}>
      <View style={styles.left}>
        <ThemedText style={styles.average}>
          {average != null ? average.toFixed(1) : "–"}
        </ThemedText>
        {average != null ? <RatingStars rating={average} size={16} /> : null}
        <ThemedText type="small" themeColor="textSecondary">
          {`(${count} review${count === 1 ? "" : "s"})`}
        </ThemedText>
      </View>
      <View style={styles.bars}>
        {!summary ? (
          <ActivityIndicator size="small" color={theme.primary} />
        ) : (
          [5, 4, 3, 2, 1].map((star) => {
            const n = summary.distribution?.[String(star)] ?? 0;
            const share = count > 0 ? n / count : 0;
            return (
              <View key={star} style={styles.barRow}>
                <ThemedText style={styles.starNo}>{star}</ThemedText>
                <View style={[styles.track, { backgroundColor: theme.border }]}>
                  <View
                    style={[
                      styles.fill,
                      {
                        backgroundColor: theme.primary,
                        width: `${share * 100}%` as never,
                      },
                    ]}
                  />
                </View>
                <ThemedText style={styles.pct} themeColor="textSecondary">
                  {`${Math.round(share * 100)}%`}
                </ThemedText>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.four },
  left: { alignItems: "center", gap: 4, minWidth: 96 },
  average: { fontSize: 38, lineHeight: 44, fontWeight: "800" },
  bars: { flex: 1, gap: 5, justifyContent: "center" },
  barRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  starNo: { width: 12, fontSize: 12, lineHeight: 15, fontWeight: "700", textAlign: "center" },
  track: { flex: 1, height: 7, borderRadius: BorderRadius.full, overflow: "hidden" },
  fill: { height: 7, borderRadius: BorderRadius.full },
  pct: { width: 34, fontSize: 11, lineHeight: 15, textAlign: "right" },
});
