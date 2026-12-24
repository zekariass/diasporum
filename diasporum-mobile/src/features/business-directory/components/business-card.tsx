import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { Business } from "../types/directory-types";
import { cardOpenStatus, formatDistance } from "../utils/directory-format";
import { BusinessImage } from "./business-image";
import { StatusBadge } from "./directory-ui";

const THUMB = 64;

/** Where a row sits in its grouped card; "single" is a card on its own. */
export type RowPosition = "single" | "first" | "middle" | "last";

/** "Restaurants · Berlin · 0.8 km away" — only what the profile has. */
function metaLine(business: Business): string {
  return [
    business.category?.name ?? "Uncategorised",
    business.primaryCity?.trim(),
    formatDistance(business.distanceMeters),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Star rating with its count, then the server-computed opening status. */
function RatingLine({ business }: { business: Business }) {
  const theme = useTheme();
  const openStatus = cardOpenStatus(business);
  const hasReviews = business.reviewCount > 0;
  if (!hasReviews && !openStatus) return null;
  return (
    <View style={styles.ratingRow}>
      {hasReviews ? (
        <View
          style={styles.inline}
          accessible
          accessibilityLabel={`Rated ${Number(business.averageRating ?? 0).toFixed(1)} from ${business.reviewCount} reviews`}
        >
          <Ionicons name="star-outline" size={14} color={theme.warning} />
          <ThemedText style={TextStyles.labelSmall}>
            {Number(business.averageRating ?? 0).toFixed(1)}
          </ThemedText>
          <ThemedText style={TextStyles.caption} themeColor="textMuted">
            ({business.reviewCount})
          </ThemedText>
        </View>
      ) : null}
      {hasReviews && openStatus ? (
        <ThemedText style={TextStyles.caption} themeColor="textMuted">
          ·
        </ThemedText>
      ) : null}
      {openStatus ? (
        <ThemedText
          style={[TextStyles.caption, styles.shrink]}
          themeColor={openStatus.open ? "success" : "danger"}
          numberOfLines={1}
        >
          {openStatus.label}
        </ThemedText>
      ) : null}
    </View>
  );
}

function NameLine({ business, large = false }: { business: Business; large?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.inline}>
      <ThemedText style={[large ? TextStyles.title : TextStyles.headline, styles.shrink]} numberOfLines={1}>
        {business.name}
      </ThemedText>
      {business.verificationStatus === "VERIFIED" ? (
        <Ionicons
          name="checkmark-circle"
          size={large ? 18 : 16}
          color={theme.info}
          accessibilityLabel="Verified business"
        />
      ) : null}
    </View>
  );
}

function saveLabel(business: Business) {
  return business.saved ? `Unsave ${business.name}` : `Save ${business.name}`;
}

/**
 * Directory row: square photo, name + verified mark, category · city ·
 * distance, rating and opening status, then a save bookmark (or a chevron
 * when saving isn't offered). Consecutive rows join into one grouped card via
 * `position`; `showStatus` keeps the lifecycle badges for manager lists.
 */
export function BusinessCard({
  business,
  onPress,
  onToggleSave,
  showStatus = false,
  position = "single",
}: {
  business: Business;
  onPress: () => void;
  /** Bookmark tap — save/unsave; when absent a chevron is shown instead. */
  onToggleSave?: () => void;
  showStatus?: boolean;
  position?: RowPosition;
}) {
  const theme = useTheme();
  const top = position === "single" || position === "first";
  const bottom = position === "single" || position === "last";
  const verified = business.verificationStatus === "VERIFIED";
  return (
    <View
      style={[
        styles.shell,
        { backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle },
        top && styles.shellTop,
        bottom && styles.shellBottom,
      ]}
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Open ${business.name}`}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.pressed }]}
      >
        <View style={[styles.thumb, { backgroundColor: theme.surface }]}>
          <BusinessImage
            businessId={business.id}
            mediaId={business.logoMediaId ?? business.coverMediaId}
            label={`${business.name} photo`}
            iconSize={24}
          />
        </View>
        <View
          style={[
            styles.rowBody,
            !bottom && [styles.divider, { borderBottomColor: theme.borderSubtle }],
          ]}
        >
          <View style={styles.copy}>
            {business.sponsored ? (
              <ThemedText style={TextStyles.badge} themeColor="warning">
                SPONSORED
              </ThemedText>
            ) : null}
            <NameLine business={business} />
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
              {metaLine(business)}
            </ThemedText>
            <RatingLine business={business} />
            {showStatus || business.status !== "PUBLISHED" ? (
              <View style={styles.badges}>
                <StatusBadge status={business.status} />
                {showStatus && business.verificationStatus !== "UNVERIFIED" && !verified ? (
                  <StatusBadge status={business.verificationStatus} />
                ) : null}
              </View>
            ) : null}
          </View>
          {onToggleSave ? (
            <SaveButton business={business} onToggleSave={onToggleSave} />
          ) : (
            <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
          )}
        </View>
      </Pressable>
    </View>
  );
}

function SaveButton({
  business,
  onToggleSave,
  overlay = false,
}: {
  business: Business;
  onToggleSave: () => void;
  overlay?: boolean;
}) {
  const theme = useTheme();
  if (overlay) {
    return (
      <RoundIconButton
        icon={business.saved ? "bookmark" : "bookmark-outline"}
        label={saveLabel(business)}
        variant="overlay"
        size={36}
        onPress={onToggleSave}
      />
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={saveLabel(business)}
      accessibilityState={{ selected: business.saved }}
      hitSlop={8}
      onPress={onToggleSave}
      style={({ pressed }) => [styles.save, pressed && styles.pressed]}
    >
      <Ionicons
        name={business.saved ? "bookmark" : "bookmark-outline"}
        size={20}
        color={business.saved ? theme.textBrand : theme.textMuted}
      />
    </Pressable>
  );
}

/** A sponsored business as a large card: cover photo, badge and save on top. */
export function FeaturedBusinessCard({
  business,
  onPress,
  onToggleSave,
}: {
  business: Business;
  onPress: () => void;
  onToggleSave?: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.featured,
        { backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle },
        Elevation[1],
      ]}
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Open ${business.name}`}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <View style={[styles.cover, { backgroundColor: theme.surface }]}>
          <BusinessImage
            businessId={business.id}
            mediaId={business.coverMediaId ?? business.logoMediaId}
            label={`${business.name} photo`}
            iconSize={40}
          />
        </View>
        <View style={styles.featuredBody}>
          <NameLine business={business} large />
          <ThemedText style={TextStyles.secondary} themeColor="textSecondary" numberOfLines={1}>
            {metaLine(business)}
          </ThemedText>
          <RatingLine business={business} />
        </View>
      </Pressable>
      <View style={styles.coverTop} pointerEvents="box-none">
        <View style={[styles.featuredBadge, { backgroundColor: theme.surfaceRaised }]}>
          <ThemedText style={TextStyles.badge}>Sponsored</ThemedText>
        </View>
        {onToggleSave ? <SaveButton business={business} onToggleSave={onToggleSave} overlay /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },
  shrink: { flexShrink: 1 },
  inline: { flexDirection: "row", alignItems: "center", gap: 4 },
  shell: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  shellTop: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: BorderRadius.lg,
    borderTopRightRadius: BorderRadius.lg,
  },
  shellBottom: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomLeftRadius: BorderRadius.lg,
    borderBottomRightRadius: BorderRadius.lg,
  },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.three, paddingLeft: Spacing.three },
  thumb: { width: THUMB, height: THUMB, borderRadius: BorderRadius.md, overflow: "hidden" },
  rowBody: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingVertical: 14,
    paddingRight: Spacing.three,
  },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth },
  copy: { flex: 1, gap: 2 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 1 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  save: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  featured: {
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  cover: { height: 132, width: "100%" },
  featuredBody: { padding: Spacing.three, gap: 3 },
  coverTop: {
    position: "absolute",
    top: Spacing.three,
    left: Spacing.three,
    right: Spacing.three,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  featuredBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
  },
});
