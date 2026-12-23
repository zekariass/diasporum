/**
 * Cursor-paged public review list (product or shop reviews) with a
 * "Load more" button — rendered inline inside a parent ScrollView.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Image } from "expo-image";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { RatingStars, SectionTitle } from "./shop-ui";
import type { MediaItem, Page, Review } from "../types/shop-types";

const THUMB = 64;

/** Photo thumbnails attached to a product review (shop reviews have none). */
export function ReviewPhotos({ media }: { media: readonly MediaItem[] | null | undefined }) {
  const theme = useTheme();
  const photos = [...(media ?? [])]
    .filter((m) => !!m.url)
    .sort((a, b) => a.displayOrder - b.displayOrder);
  if (photos.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}
      accessibilityLabel={`${photos.length} review photo${photos.length === 1 ? "" : "s"}`}>
      {photos.map((m) => (
        <Image transition={150} key={m.mediaId} source={{ uri: m.url! }} accessibilityLabel={m.altText ?? "Review photo"}
          style={{ width: THUMB, height: THUMB, borderRadius: 8, backgroundColor: theme.backgroundSelected }} />
      ))}
    </ScrollView>
  );
}

export function ReviewCard({ review, showProduct }: { review: Review; showProduct?: boolean }) {
  const theme = useTheme();
  return (
    <View style={{ backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 12, gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }} numberOfLines={1}>
          {review.reviewerDisplayName}
        </ThemedText>
        <ThemedText type="small" style={{ color: theme.textMuted }}>{review.createdAt.slice(0, 10)}</ThemedText>
      </View>
      <RatingStars rating={review.rating} />
      {showProduct && review.productName ? (
        <ThemedText type="small" style={{ color: theme.textSecondary }}>{review.productName}</ThemedText>
      ) : null}
      {review.text ? <ThemedText style={{ color: theme.text }}>{review.text}</ThemedText> : null}
      <ReviewPhotos media={review.media} />
      {review.sellerResponse ? (
        <View style={{ borderLeftWidth: 2, borderLeftColor: theme.brand, paddingLeft: 8 }}>
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Seller: {review.sellerResponse}
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

export function ReviewList({
  title = "Reviews",
  loadPage,
  showProduct,
}: {
  title?: string;
  /** Must be stable (useCallback) — a new function reloads the list. */
  loadPage: (cursor?: string) => Promise<Page<Review>>;
  showProduct?: boolean;
}) {
  const theme = useTheme();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const load = useCallback(async (next?: string) => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const page = await loadPage(next);
      setReviews((current) => {
        if (!next) return page.items;
        const ids = new Set(current.map((r) => r.id));
        return [...current, ...page.items.filter((r) => !ids.has(r.id))];
      });
      setCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load reviews.");
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [loadPage]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  return (
    <View style={{ gap: 8 }}>
      <SectionTitle title={title} />
      {reviews.map((review) => <ReviewCard key={review.id} review={review} showProduct={showProduct} />)}
      {loading ? <ActivityIndicator color={theme.textSecondary} /> : null}
      {!loading && error ? (
        <Pressable onPress={() => void load(reviews.length ? cursor ?? undefined : undefined)}>
          <ThemedText type="small" style={{ color: theme.error }}>{error} Tap to retry.</ThemedText>
        </Pressable>
      ) : null}
      {!loading && !error && reviews.length === 0 ? (
        <ThemedText type="small" style={{ color: theme.textMuted }}>No reviews yet.</ThemedText>
      ) : null}
      {!loading && !error && cursor ? (
        <Pressable onPress={() => void load(cursor)} accessibilityRole="button"
          style={{ alignSelf: "center", paddingVertical: 6 }}>
          <ThemedText style={{ color: theme.brand }}>Load more reviews</ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}
