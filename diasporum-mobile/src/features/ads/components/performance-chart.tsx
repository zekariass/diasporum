/**
 * PerformanceChart — lightweight line/area chart for backend metric series.
 * Uses react-native-svg directly so the ads feature does not need another
 * charting dependency.
 */

import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";

export interface ChartPoint {
  label: string;
  value: number;
}

const WIDTH = 320;
const HEIGHT = 150;
const PAD_X = 12;
const PAD_TOP = 12;
const PAD_BOTTOM = 20;
const PLOT_HEIGHT = HEIGHT - PAD_TOP - PAD_BOTTOM;
const PLOT_WIDTH = WIDTH - PAD_X * 2;

function pointString(points: { x: number; y: number }[]): string {
  return points.map((p, index) => `${index === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
}

export function PerformanceChart({
  points,
  emptyLabel = "No delivery data for this period.",
}: {
  points: ChartPoint[];
  emptyLabel?: string;
}) {
  const theme = useTheme();
  const geometry = useMemo(() => {
    const clean = points.filter((point) => Number.isFinite(point.value));
    if (clean.length === 0) return null;
    const values = clean.map((point) => point.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const spread = max - min;
    const lower = spread === 0 ? Math.max(0, min - 1) : min;
    const upper = spread === 0 ? max + 1 : max;
    const range = upper - lower || 1;
    const step = clean.length > 1 ? PLOT_WIDTH / (clean.length - 1) : 0;
    const coords = clean.map((point, index) => {
      const x = clean.length === 1 ? PAD_X + PLOT_WIDTH / 2 : PAD_X + step * index;
      const y = PAD_TOP + (1 - (point.value - lower) / range) * PLOT_HEIGHT;
      return { x, y, point };
    });
    const line = pointString(coords);
    const baseline = PAD_TOP + PLOT_HEIGHT;
    const area = `${line} L${coords[coords.length - 1].x},${baseline} L${coords[0].x},${baseline} Z`;
    return { coords, line, area, min, max, baseline };
  }, [points]);

  if (!geometry) {
    return (
      <View style={[styles.empty, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}>
        <ThemedText themeColor="textSecondary" style={styles.emptyText}>
          {emptyLabel}
        </ThemedText>
      </View>
    );
  }

  const first = points[0]?.label ?? "";
  const middle = points[Math.floor((points.length - 1) / 2)]?.label ?? "";
  const last = points[points.length - 1]?.label ?? "";

  return (
    <View
      style={[styles.card, { borderColor: theme.border, backgroundColor: theme.background }]}
      accessibilityRole="image"
      accessibilityLabel={`Performance chart from ${first} to ${last}`}
    >
      <Svg width="100%" height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none">
        {[0.25, 0.5, 0.75].map((ratio) => {
          const y = PAD_TOP + PLOT_HEIGHT * ratio;
          return (
            <Line
              key={ratio}
              x1={PAD_X}
              x2={WIDTH - PAD_X}
              y1={y}
              y2={y}
              stroke={theme.border}
              strokeWidth={1}
              strokeDasharray="3 5"
            />
          );
        })}
        <Path d={geometry.area} fill={theme.primarySurface} opacity={0.9} />
        <Path
          d={geometry.line}
          fill="none"
          stroke={theme.primary}
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {geometry.coords.map((coord, index) => (
          <Circle
            key={`${coord.point.label}-${index}`}
            cx={coord.x}
            cy={coord.y}
            r={index === geometry.coords.length - 1 ? 4 : 2.5}
            fill={theme.primary}
            stroke={theme.background}
            strokeWidth={1.5}
          />
        ))}
      </Svg>
      <View style={styles.labels}>
        <ThemedText style={styles.axisLabel} themeColor="textSecondary" numberOfLines={1}>
          {first}
        </ThemedText>
        {points.length > 2 ? (
          <ThemedText style={styles.axisLabel} themeColor="textSecondary" numberOfLines={1}>
            {middle}
          </ThemedText>
        ) : <View />}
        <ThemedText style={styles.axisLabel} themeColor="textSecondary" numberOfLines={1}>
          {last}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    paddingTop: Spacing.two,
    overflow: "hidden",
  },
  labels: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
    gap: Spacing.two,
  },
  axisLabel: { flex: 1, fontSize: 11, lineHeight: 14, textAlign: "center" },
  empty: {
    minHeight: 140,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.three,
  },
  emptyText: { textAlign: "center", fontSize: 13, lineHeight: 18 },
});
