/**
 * FeaturePreviewCard — a feature's discovery preview inside the home feed
 * (same card language as PulseCard): a branded header, up to three compact
 * rows that deep-link into the feature, and a footer CTA to its index screen.
 */

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import type { FeaturePreview } from "../hooks/use-feature-previews";

export function FeaturePreviewCard({ preview }: { preview: FeaturePreview }) {
  const theme = useTheme();
  const router = useRouter();

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: theme.border,
          shadowColor: theme.text,
        },
      ]}
      testID={`preview-${preview.key}`}
    >
      <View style={styles.header}>
        <View style={[styles.headerIcon, { backgroundColor: theme.primarySurface }]}>
          <Ionicons name={preview.icon} size={22} color={theme.primary} />
        </View>
        <View style={styles.headerCopy}>
          <ThemedText style={styles.headerTitle}>{preview.title}</ThemedText>
          <ThemedText style={styles.headerSubtitle} themeColor="textSecondary">
            {preview.subtitle}
          </ThemedText>
        </View>
      </View>

      <View style={styles.rows}>
        {preview.rows.map((row, i) => (
          <Pressable
            key={row.id}
            onPress={() => router.push(row.route as never)}
            style={({ pressed }) => [
              styles.row,
              i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={row.title}
          >
            {row.badge ? (
              <View style={[styles.rowBadge, { backgroundColor: theme.primarySurface }]}>
                {row.badge.caption ? (
                  <ThemedText style={[styles.rowBadgeCaption, { color: theme.primary }]}>
                    {row.badge.caption}
                  </ThemedText>
                ) : null}
                <ThemedText
                  style={[styles.rowBadgeText, { color: theme.primary }]}
                  numberOfLines={1}
                >
                  {row.badge.text}
                </ThemedText>
              </View>
            ) : null}
            <View style={styles.rowCopy}>
              <ThemedText style={styles.rowTitle} numberOfLines={1}>
                {row.title}
              </ThemedText>
              {row.meta ? (
                <ThemedText
                  style={styles.rowMeta}
                  themeColor="textSecondary"
                  numberOfLines={1}
                >
                  {row.meta}
                </ThemedText>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
          </Pressable>
        ))}
      </View>

      <Pressable
        onPress={() => router.push(preview.route as never)}
        style={({ pressed }) => [
          styles.footerBtn,
          { backgroundColor: theme.primarySurface },
          pressed && styles.pressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={preview.ctaLabel}
      >
        <ThemedText style={[styles.footerLabel, { color: theme.primary }]}>
          {preview.ctaLabel}
        </ThemedText>
        <Ionicons name="arrow-forward" size={18} color={theme.primary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: Spacing.two,
    marginVertical: Spacing.two,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.two,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingBottom: Spacing.two,
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCopy: { flex: 1, minWidth: 0, gap: 2 },
  headerTitle: { fontSize: 17, fontWeight: "700", lineHeight: 21 },
  headerSubtitle: { fontSize: 13, lineHeight: 16 },
  rows: { paddingTop: 2 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingVertical: 10,
  },
  rowBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  rowBadgeCaption: { fontSize: 9, fontWeight: "800", letterSpacing: 0.6, lineHeight: 11 },
  rowBadgeText: { fontSize: 17, fontWeight: "800", lineHeight: 20 },
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: "600", lineHeight: 19 },
  rowMeta: { fontSize: 13, lineHeight: 16 },
  footerBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    paddingVertical: 13,
    marginTop: Spacing.two,
  },
  footerLabel: { fontSize: 15, fontWeight: "600", lineHeight: 19 },
  pressed: { opacity: 0.65 },
});
