/**
 * MatchGrid — the two-column grid of mutual matches. A card shows the photo,
 * or the avatar while photos are private, and a pill that says when a photo
 * request is waiting.
 * Tapping a card opens the existing match detail route.
 */

import React from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { type ThemeTokens, StaticColors, blackAlpha, whiteAlpha } from '@/constants/theme';
import { Spacing } from "@/shared/theme/spacing";
import { placeOf } from "../utils/person-meta";
import { DatingAvatar } from "./dating-avatar";
import type { MatchView } from "../types/matchmaking-types";

/** What is worth knowing at a glance: an open photo request beats "Match". */
function revealBadge(match: MatchView): {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
} {
  switch (match.reveal?.state) {
    case "REQUEST_RECEIVED":
      return { icon: "images", label: "Wants to swap photos" };
    case "REQUEST_SENT":
      return { icon: "time", label: "Photo request sent" };
    default:
      return { icon: "heart", label: "Match" };
  }
}

function MatchCard({ match }: { match: MatchView }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const [failedPhoto, setFailedPhoto] = React.useState<string | null>(null);
  const { other } = match;
  const place = placeOf(other);
  const badge = revealBadge(match);
  const open = () =>
    router.push(`/(app)/matchmaking/matches/${match.id}` as never);

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}
    >
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`View match with ${other.displayName}${badge.label === "Match" ? "" : `. ${badge.label}`}`}
        style={({ pressed }) => [styles.photoButton, pressed && styles.pressed]}
      >
        {other.photoUrl && failedPhoto !== other.photoUrl ? (
          <Image
            source={{ uri: other.photoUrl }}
            style={styles.photo}
            contentFit="cover"
            transition={180}
            cachePolicy="memory-disk"
            onError={() => setFailedPhoto(other.photoUrl)}
            accessibilityLabel={`${other.displayName} profile photo`}
          />
        ) : (
          <View
            style={[
              styles.photo,
              styles.photoFallback,
              { backgroundColor: theme.brandSubtle },
            ]}
          >
            <DatingAvatar
              avatarKey={other.avatarKey}
              name={other.displayName}
              size={108}
            />
          </View>
        )}
        <View style={styles.matchBadge} pointerEvents="none">
          <Ionicons name={badge.icon} size={11} color={theme.brand} />
          <ThemedText style={styles.matchBadgeText}>{badge.label}</ThemedText>
        </View>
        <LinearGradient
          colors={[StaticColors.transparent, blackAlpha(0.45), blackAlpha(0.88)]}
          locations={[0.4, 0.7, 1]}
          style={styles.scrim}
          pointerEvents="none"
        />
        <View style={styles.cardInfo} pointerEvents="none">
          <View style={styles.nameRow}>
            <ThemedText style={styles.name} numberOfLines={1}>
              {other.displayName}
              {other.age ? `, ${other.age}` : ""}
            </ThemedText>
            {other.verificationStatus === "VERIFIED" ? (
              <Ionicons
                name="checkmark-circle"
                size={16}
                color={theme.categoryServices}
                accessibilityLabel="Verified"
              />
            ) : null}
          </View>
          {place ? (
            <View style={styles.locationRow}>
              <Ionicons
                name="location-sharp"
                size={11}
                color={whiteAlpha(0.88)}
              />
              <ThemedText style={styles.meta} numberOfLines={1}>
                {place}
              </ThemedText>
            </View>
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

export function MatchGrid({
  items,
  refreshing,
  loadingMore,
  onRefresh,
  onLoadMore,
  empty,
}: {
  items: MatchView[];
  refreshing: boolean;
  loadingMore: boolean;
  onRefresh: () => void;
  onLoadMore: () => void;
  empty?: React.ReactElement;
}) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  return (
    <FlatList
      style={styles.listSurface}
      data={items}
      numColumns={2}
      columnWrapperStyle={styles.row}
      keyExtractor={(item) => item.id}
      contentContainerStyle={[
        styles.list,
        items.length === 0 && styles.emptyList,
      ]}
      renderItem={({ item }) => (
        <View style={styles.cardWrap}>
          <MatchCard match={item} />
        </View>
      )}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={theme.primary}
        />
      }
      onEndReached={onLoadMore}
      onEndReachedThreshold={0.35}
      ListEmptyComponent={empty}
      ListFooterComponent={
        loadingMore ? (
          <View style={styles.footer}>
            <ActivityIndicator color={theme.primary} size="small" />
          </View>
        ) : undefined
      }
      showsVerticalScrollIndicator={false}
      initialNumToRender={6}
      windowSize={7}
    />
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  listSurface: { flex: 1 },
  list: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
  },
  emptyList: { flexGrow: 1 },
  row: { gap: Spacing.two },
  cardWrap: { flex: 1, maxWidth: "50%", marginBottom: Spacing.two },
  card: {
    width: "100%",
    borderRadius: 20,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: StaticColors.black,
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 3,
  },
  pressed: { opacity: 0.94 },
  photoButton: { width: "100%", aspectRatio: 0.75 },
  photo: { width: "100%", height: "100%" },
  photoFallback: {
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
  },
  matchBadge: {
    position: "absolute",
    top: 10,
    left: 10,
    zIndex: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    backgroundColor: whiteAlpha(0.94),
  },
  matchBadgeText: {
    color: theme.brand,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "800",
  },
  scrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "52%",
  },
  cardInfo: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    padding: Spacing.two,
    gap: 3,
  },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  name: {
    color: StaticColors.white,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "800",
    flexShrink: 1,
  },
  locationRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  meta: { color: whiteAlpha(0.9), fontSize: 11, fontWeight: "500" },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    paddingVertical: Spacing.three,
  },
});
