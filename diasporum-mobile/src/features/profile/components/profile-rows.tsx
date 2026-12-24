/** Rows of the Profile "Replies" and "Listings" tabs. */
import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";

import { ThemedText } from "@/components/themed-text";
import type { FeedReply } from "@/features/feed/types/feed-types";
import { timeAgo } from "@/features/feed/utils/time-ago";
import { formatMoney, StatusPill } from "@/features/shop/components/shop-ui";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Space } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import type { ProfileListing } from "../types/profile-content";
import { useNow } from "@/hooks/use-now";

export function ReplyRow({ reply, onPress }: { reply: FeedReply; onPress?: () => void }) {
  const theme = useTheme();
  const now = useNow();
  const context = reply.post;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed }) => [styles.reply, { borderBottomColor: theme.divider }, pressed && styles.pressed]}
    >
      <ThemedText style={TextStyles.caption} themeColor="textSecondary">
        {context ? `Replying to ${context.authorName ?? "a member"}` : "The post is no longer available"}
        {` · ${timeAgo(reply.createdAt, now)}`}
      </ThemedText>
      <ThemedText style={TextStyles.body}>{reply.body}</ThemedText>
      {context?.excerpt ? (
        <View style={[styles.quote, { borderLeftColor: theme.borderDefault }]}>
          <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
            {context.excerpt}
          </ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

export function ListingRow({ listing, onPress }: { listing: ProfileListing; onPress: () => void }) {
  const theme = useTheme();
  const { product, shopName } = listing;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={product.name}
      style={({ pressed }) => [styles.listing, { borderBottomColor: theme.divider }, pressed && styles.pressed]}
    >
      <Image
        source={product.imageUrl ? { uri: product.imageUrl } : undefined}
        style={[styles.image, { backgroundColor: theme.mediaPlaceholder }]}
        contentFit="cover"
      />
      <View style={styles.copy}>
        <ThemedText style={TextStyles.name} numberOfLines={1}>{product.name}</ThemedText>
        <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
          {[product.price ? formatMoney(product.price) : null, shopName].filter(Boolean).join(" · ")}
        </ThemedText>
      </View>
      <View>
        <StatusPill status={product.status} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  reply: { gap: 4, paddingHorizontal: Space.lg, paddingVertical: Space.md, borderBottomWidth: 1 },
  quote: { borderLeftWidth: 2, paddingLeft: Space.sm, marginTop: 2 },
  listing: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
    borderBottomWidth: 1,
  },
  image: { width: 56, height: 56, borderRadius: BorderRadius.md },
  copy: { flex: 1, gap: 2 },
  pressed: { opacity: 0.6 },
});
