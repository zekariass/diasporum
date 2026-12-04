/**
 * BrowseGrid — the two-column discovery feed over the same queue as
 * SwipeDeck. Compact cards show photo, presence (when supported), name, age
 * and location; the outline-heart button sends a Like through the shared
 * discovery action while the rest of the card opens the full profile.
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
import { Spacing } from "@/shared/theme/spacing";
import type { PublicMatchmakingProfile } from "../types/matchmaking-types";
import { PresenceBadge } from "./presence-badge";
import { StaticColors, blackAlpha, whiteAlpha } from '@/constants/theme';

function BrowseProfileCard({
  profile,
  likePending = false,
  likeDisabled = false,
  onLike,
}: {
  profile: PublicMatchmakingProfile;
  /** This card's Like request is in flight — shows a spinner instead. */
  likePending?: boolean;
  /** Another discovery action is in flight — blocks duplicate requests. */
  likeDisabled?: boolean;
  onLike?: (profile: PublicMatchmakingProfile) => void;
}) {
  const theme = useTheme();
  const [failedPhoto, setFailedPhoto] = React.useState<string | null>(null);
  const open = () =>
    router.push(`/(app)/matchmaking/profile/${profile.userId}` as never);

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
        accessibilityLabel={`View ${profile.displayName}'s profile`}
        style={({ pressed }) => [styles.photoButton, pressed && styles.pressed]}
      >
        {profile.photoUrl && failedPhoto !== profile.photoUrl ? (
          <Image
            source={{ uri: profile.photoUrl }}
            style={styles.photo}
            contentFit="cover"
            transition={180}
            cachePolicy="memory-disk"
            onError={() => setFailedPhoto(profile.photoUrl)}
            accessibilityLabel={`${profile.displayName} profile photo`}
          />
        ) : (
          <View
            style={[
              styles.photo,
              styles.photoFallback,
              { backgroundColor: theme.primarySurface },
            ]}
            accessibilityLabel={`${profile.displayName} photo hidden`}
          >
            <View
              style={[
                styles.fallbackIcon,
                { backgroundColor: theme.backgroundElement },
              ]}
            >
              <Ionicons name="person" size={38} color={theme.primary} />
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              Photo kept private
            </ThemedText>
          </View>
        )}
        <View style={styles.presenceSlot} pointerEvents="none">
          <PresenceBadge
            online={profile.online}
            lastActiveAt={profile.lastActiveAt}
          />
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
              {profile.displayName}
              {profile.age ? `, ${profile.age}` : ""}
            </ThemedText>
            {profile.verificationStatus === "VERIFIED" ? (
              <Ionicons
                name="checkmark-circle"
                size={16}
                color={theme.categoryServices}
                accessibilityLabel="Verified"
              />
            ) : null}
          </View>
          {profile.publicLocation ? (
            <View style={styles.locationRow}>
              <Ionicons
                name="location-sharp"
                size={11}
                color={whiteAlpha(0.88)}
              />
              <ThemedText style={styles.meta} numberOfLines={1}>
                {profile.publicLocation}
              </ThemedText>
            </View>
          ) : null}
        </View>
      </Pressable>
      {onLike ? (
        <Pressable
          onPress={(event) => {
            event.stopPropagation();
            onLike(profile);
          }}
          disabled={likeDisabled || likePending}
          accessibilityRole="button"
          accessibilityLabel={`Like ${profile.displayName}`}
          accessibilityState={{ disabled: likeDisabled || likePending }}
          hitSlop={6}
          style={({ pressed }) => [
            styles.likeButton,
            (pressed || likeDisabled) && styles.likePressed,
          ]}
        >
          {likePending ? (
            <ActivityIndicator size="small" color={StaticColors.white} />
          ) : (
            <Ionicons name="heart-outline" size={18} color={StaticColors.white} />
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

export function BrowseGrid({
  items,
  refreshing,
  loadingMore,
  onRefresh,
  onLoadMore,
  onLike,
  actingId = null,
  empty,
}: {
  items: PublicMatchmakingProfile[];
  refreshing: boolean;
  loadingMore: boolean;
  onRefresh: () => void;
  onLoadMore: () => void;
  /** Sends the shared Like action for a card — the screen owns the request. */
  onLike?: (profile: PublicMatchmakingProfile) => void;
  /** userId currently being acted on (any discovery action). */
  actingId?: string | null;
  empty?: React.ReactElement;
}) {
  const theme = useTheme();

  return (
    <FlatList
      style={styles.listSurface}
      data={items}
      numColumns={2}
      columnWrapperStyle={styles.row}
      keyExtractor={(item) => item.userId}
      contentContainerStyle={[
        styles.list,
        items.length === 0 && styles.emptyList,
      ]}
      renderItem={({ item }) => (
        <View style={styles.cardWrap}>
          <BrowseProfileCard
            profile={item}
            onLike={onLike}
            likePending={actingId === item.userId}
            likeDisabled={actingId !== null && actingId !== item.userId}
          />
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
            <ThemedText type="small" themeColor="textSecondary">
              Finding more compatible profiles…
            </ThemedText>
          </View>
        ) : undefined
      }
      showsVerticalScrollIndicator={false}
      initialNumToRender={6}
      windowSize={7}
    />
  );
}

const styles = StyleSheet.create({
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
  fallbackIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  presenceSlot: {
    position: "absolute",
    top: 10,
    left: 10,
    zIndex: 2,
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
    paddingRight: 44,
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
  likeButton: {
    position: "absolute",
    right: 9,
    bottom: 9,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: blackAlpha(0.4),
    borderWidth: 1,
    borderColor: whiteAlpha(0.55),
  },
  likePressed: { opacity: 0.55 },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    paddingVertical: Spacing.three,
  },
});
