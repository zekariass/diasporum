import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import type { Business } from "../types/directory-types";
import { cardOpenStatus, formatDistance } from "../utils/directory-format";
import { BusinessImage } from "./business-image";
import { cardShadow, StatusBadge, useBrandFill } from "./directory-ui";
import { blackAlpha, StaticColors } from '@/constants/theme';

const IMAGE_WIDTH = 112;

/**
 * Discovery card: cover image with a save bookmark on the left, business info on
 * the right — sponsored badge, name + verified mark, category, rating +
 * distance, and the server-computed opening status. `showStatus` keeps the
 * lifecycle badges for manager lists.
 */
export function BusinessCard({
  business,
  onPress,
  onToggleSave,
  showStatus = false,
}: {
  business: Business;
  onPress: () => void;
  /** Bookmark tap — save/unsave; when absent the bookmark is hidden. */
  onToggleSave?: () => void;
  showStatus?: boolean;
}) {
  const theme = useTheme();
  const brandFill = useBrandFill();
  // Distance when a search origin is set; otherwise the storefront city.
  const place = formatDistance(business.distanceMeters) ?? business.primaryCity?.trim() ?? null;
  const verified = business.verificationStatus === "VERIFIED";
  const openStatus = cardOpenStatus(business);
  const hasReviews = business.reviewCount > 0;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Open ${business.name}`}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.elevated, borderColor: theme.border, ...cardShadow },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.imageWrap}>
        <BusinessImage
          businessId={business.id}
          mediaId={business.coverMediaId ?? business.logoMediaId}
          label={`${business.name} photo`}
          iconSize={26}
          style={styles.image}
        />
        {onToggleSave ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={business.saved ? `Unsave ${business.name}` : `Save ${business.name}`}
            accessibilityState={{ selected: business.saved }}
            hitSlop={8}
            onPress={(event) => {
              event.stopPropagation();
              onToggleSave();
            }}
            style={({ pressed }) => [
              styles.save,
              { backgroundColor: business.saved ? brandFill : blackAlpha(0.42) },
              pressed && styles.savePressed,
            ]}
          >
            <Ionicons
              name={business.saved ? "bookmark" : "bookmark-outline"}
              size={16}
              color={StaticColors.white}
            />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.copy}>
        {business.sponsored ? (
          <View style={[styles.sponsored, { backgroundColor: theme.warningSurface }]}>
            <Ionicons name="ribbon" size={11} color={theme.warning} />
            <ThemedText style={[styles.sponsoredText, { color: theme.warning }]}>
              Sponsored
            </ThemedText>
          </View>
        ) : null}

        <View style={styles.nameRow}>
          <ThemedText style={styles.name} numberOfLines={1}>
            {business.name}
          </ThemedText>
          {verified ? (
            <Ionicons
              name="checkmark-circle"
              size={16}
              color={theme.info}
              accessibilityLabel="Verified business"
            />
          ) : null}
        </View>

        <ThemedText style={styles.category} themeColor="textSecondary" numberOfLines={1}>
          {business.category?.name ?? "Uncategorised"}
        </ThemedText>

        {hasReviews || place ? (
          <View style={styles.metaRow}>
            {hasReviews ? (
              <>
                <Ionicons name="star" size={13} color={theme.warning} />
                <ThemedText style={styles.metaText}>
                  {Number(business.averageRating ?? 0).toFixed(1)} ({business.reviewCount})
                </ThemedText>
              </>
            ) : null}
            {place ? (
              <>
                <Ionicons name="location-outline" size={13} color={theme.textSecondary} />
                <ThemedText style={[styles.metaText, styles.metaPlace]} themeColor="textSecondary" numberOfLines={1}>
                  {place}
                </ThemedText>
              </>
            ) : null}
          </View>
        ) : null}

        {openStatus ? (
          <View style={styles.metaRow}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: openStatus.open ? theme.success : theme.error },
              ]}
            />
            <ThemedText
              style={[
                styles.statusText,
                { color: openStatus.open ? theme.success : theme.error },
              ]}
              numberOfLines={1}
            >
              {openStatus.label}
            </ThemedText>
          </View>
        ) : null}

        {showStatus || business.status !== "PUBLISHED" ? (
          <View style={styles.badges}>
            <StatusBadge status={business.status} />
            {showStatus && business.verificationStatus !== "UNVERIFIED" && !verified ? (
              <StatusBadge status={business.verificationStatus} />
            ) : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.995 }] },
  imageWrap: { width: IMAGE_WIDTH, minHeight: 118 },
  image: { flex: 1, width: "100%", height: "100%" },
  save: {
    position: "absolute",
    top: Spacing.two,
    right: Spacing.two,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  savePressed: { opacity: 0.75 },
  copy: {
    flex: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    gap: 4,
    justifyContent: "center",
  },
  sponsored: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    borderRadius: BorderRadius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginBottom: 1,
  },
  sponsoredText: { fontSize: 10, lineHeight: 14, fontWeight: "800" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  name: { flexShrink: 1, fontSize: 16, lineHeight: 21, fontWeight: "800" },
  category: { fontSize: 13, lineHeight: 18 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 12, lineHeight: 17, fontWeight: "600" },
  metaPlace: { flexShrink: 1 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 11, lineHeight: 15, fontWeight: "700", flexShrink: 1 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
});
