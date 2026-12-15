/**
 * HomeFeedScreen — the Home tab, laid out as Figma "Home Feed": community
 * header and feed modes stay fixed; category chips, the composer and the
 * timeline scroll beneath them.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { PostItem } from "../components/post-item";
import { EventCard } from "../components/event-card";
import { FeedHeader } from "../components/feed-header";
import { PremiumPostingBanner } from "../components/premium-posting-banner";
import { CategoryFilterBar } from "../components/category-filter-bar";
import { ComposerBar } from "../components/composer-bar";
import { FeedModeTabs } from "../components/feed-controls";
import { FeedSkeleton, FeedEmpty, FeedError } from "../components/feed-states";
import { useFeed } from "../hooks/use-feed";
import { useViewingAll } from "../hooks/use-viewing-all";
import { createFeedApi } from "../services/feed-api";
import { subscribePostCreated } from "../utils/feed-updates";
import { openPostDetail } from "../utils/post-detail-seed";
import { useSession } from "@/core/session/session-provider";
import { Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import type {
  FeedItem,
  Poll,
  ReportReason,
} from "../types/feed-types";
import { ApiError } from "@/core/api/api-error";
import { SponsoredCard } from "@/features/ads/components/sponsored-card";
import { useSponsoredSlots } from "@/features/ads/hooks/use-sponsored-slots";
import {
  interleaveSponsored,
  type SponsoredRow,
} from "@/features/ads/utils/sponsored-rows";
import { BackHomeStrip } from "../components/back-home-strip";
import { PulseCard } from "../components/pulse-card";
import { useCommunityPulse } from "../hooks/use-community-pulse";
import { FeaturePreviewCard } from "../components/feature-preview-card";
import {
  useFeedPreviews,
  type FeaturePreview,
} from "../hooks/use-feature-previews";

type FeedRow =
  | SponsoredRow<FeedItem>
  | { kind: "home-time"; key: string }
  | { kind: "pulse"; key: string }
  | { kind: "preview"; key: string; preview: FeaturePreview };

/** Sponsored slots requested per feed load (backend clamps to 1..5). */
const FEED_AD_SLOTS = 3;

/** Pulse row lands after the 6th organic post — past the first ad slot. */
const PULSE_AFTER_ITEMS = 1;

/** Feature previews only on feeds with enough content to interleave into. */
const PREVIEW_MIN_ITEMS = 4;

/** Inserts `row` after the `nth` content row; appends when the feed is shorter. */
function insertAfterContent(rows: FeedRow[], nth: number, row: FeedRow): FeedRow[] {
  let seen = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].kind === "content" && ++seen === nth) {
      const next = [...rows];
      next.splice(i + 1, 0, row);
      return next;
    }
  }
  return [...rows, row];
}

const FILTER_INTRO: Record<
  "HELP" | "POLL",
  { title: string; body: string; cta: string; icon: "hand-left-outline" | "stats-chart-outline"; route: string }
> = {
  HELP: {
    title: "Community help",
    body: "Requests and offers from people in your community.",
    cta: "Ask for help",
    icon: "hand-left-outline",
    route: "/(app)/posts/create?categoryCode=HELP",
  },
  POLL: {
    title: "Polls",
    body: "Vote on what your community is deciding.",
    cta: "Create a poll",
    icon: "stats-chart-outline",
    route: "/(app)/posts/create?categoryCode=POLL",
  },
};

const REPORT_REASONS: ReportReason[] = [
  "SPAM",
  "SCAM",
  "HARASSMENT",
  "HATE",
  "SEXUAL_MISCONDUCT",
  "MISINFORMATION",
  "IMPERSONATION",
  "PRIVACY",
  "OTHER",
];

export default function HomeFeedScreen() {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const router = useRouter();
  const { session, apiClient } = useSession();
  const feed = useFeed();
  const viewingAll = useViewingAll();
  const feedApi = React.useMemo(() => createFeedApi(apiClient), [apiClient]);


  // Smooth cross-fade — useState initializer avoids the react-hooks/refs lint error
  const [fadeAnim] = useState(() => new Animated.Value(1));

  const updatePoll = useCallback(
    (item: FeedItem, poll: Poll) => {
      feed.updatePost(item.sourceId, {
        payload: { ...item.payload, poll },
      });
    },
    [feed],
  );

  const closePoll = useCallback(
    async (item: FeedItem) => {
      try {
        const updated = await feedApi.closePoll(item.sourceId);
        updatePoll(item, updated);
      } catch (cause) {
        Alert.alert(
          "Could not close poll",
          ApiError.isApiError(cause) ? cause.userMessage : "Please try again.",
        );
      }
    },
    [feedApi, updatePoll],
  );

  const reportPost = useCallback(
    (item: FeedItem) => {
      const kind = item.contentType === "POLL" ? "poll" : "post";
      Alert.alert(`Report ${kind}`, `Why are you reporting this ${kind}?`, [
        ...REPORT_REASONS.map((reason) => ({
          text: reason.toLowerCase().replaceAll("_", " "),
          onPress: () => {
            void feedApi
              .reportPost(item.sourceId, { reason })
              .then(() =>
                Alert.alert(
                  "Report submitted",
                  "Our moderation team will review it.",
                ),
              )
              .catch((cause) =>
                Alert.alert(
                  `Could not report ${kind}`,
                  ApiError.isApiError(cause)
                    ? cause.userMessage
                    : "Please try again.",
                ),
              );
          },
        })),
        { text: "Cancel", style: "cancel" as const },
      ]);
    },
    [feedApi],
  );

  // ── Feed content ──────────────────────────────────────────────────────────

  // Refetch the last opened post on return — picks up comments/likes/saves
  // made on the detail screen so counts stay current without a full refresh.
  const openedPostRef = useRef<string | null>(null);
  const { updatePost } = feed;
  useFocusEffect(
    useCallback(() => {
      const postId = openedPostRef.current;
      if (!postId) return;
      openedPostRef.current = null;
      void feedApi
        .getPost(postId)
        .then((detail) =>
          updatePost(postId, {
            commentCount: detail.post.commentCount,
            reactionCount: detail.post.reactionCount,
            shareCount: detail.post.shareCount,
          }),
        )
        .catch(() => {});
    }, [feedApi, updatePost]),
  );

  const openPost = useCallback(
    (item: FeedItem) => {
      openedPostRef.current = item.sourceId;
      openPostDetail(router, item);
    },
    [router],
  );

  // useFeed reloads after the viewer posts; the new post lands at the top.
  const listRef = useRef<FlatList<FeedRow>>(null);
  useEffect(
    () =>
      subscribePostCreated(apiClient, (created) => {
        if (created !== "REEL")
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
      }),
    [apiClient],
  );

  // ── Sponsored slots ───────────────────────────────────────────────────────
  // Reloaded on pull-to-refresh; scoped to the community being browsed.
  const [adsReloadKey, setAdsReloadKey] = useState(0);
  const ads = useSponsoredSlots("FEED_NATIVE", session?.activeCommunityId, {
    limit: FEED_AD_SLOTS,
    reloadKey: adsReloadKey,
    enabled: feed.postType == null && feed.categoryId == null,
  });
  const { reportImpression, open: openAd } = ads;
  const onRefresh = useCallback(() => {
    setAdsReloadKey((k) => k + 1);
    feed.refresh();
  }, [feed]);

  // ── Community pulse ───────────────────────────────────────────────────────
  const showPulse = feed.postType == null;
  // The pulse describes one community, so it has no place in the merged view.
  const {
    pulse,
    refreshing,
    refresh,
    followedIds,
    followBusyId,
    follow,
  } = useCommunityPulse(session?.activeCommunityId, {
    reloadKey: adsReloadKey,
    enabled: showPulse && !viewingAll,
  });
  // ── Feature previews ──────────────────────────────────────────────────────
  // "Upcoming events" / "Jobs for you" cards, same gate as pulse.
  const previews = useFeedPreviews({
    enabled: showPulse,
    reloadKey: adsReloadKey,
  });

  // Sponsored + pulse rows only in the unfiltered timeline, not Help / Polls.
  const rows = useMemo(() => {
    const base = interleaveSponsored(
      feed.items,
      feed.postType == null ? ads.slots : [],
      (i) => i.itemId,
    );
    if (!showPulse || feed.items.length === 0) {
      return base as FeedRow[];
    }
    let next = base as FeedRow[];
    // The home-country clock sits below the first post, with the other ambient rows.
    next = insertAfterContent(next, PULSE_AFTER_ITEMS, { kind: "home-time", key: "home-time" });
    // Pulse lands after the first content row — right below the top post,
    // whatever the feed length (never past a pulse-less empty list).
    if (pulse != null && !viewingAll) {
      next = insertAfterContent(next, PULSE_AFTER_ITEMS, {
        kind: "pulse",
        key: "pulse",
      });
    }
    if (feed.items.length >= PREVIEW_MIN_ITEMS) {
      for (const preview of previews) {
        next = insertAfterContent(next, preview.afterContent, {
          kind: "preview",
          key: `preview:${preview.key}`,
          preview,
        });
      }
    }
    return next;
  }, [feed.items, feed.postType, ads.slots, showPulse, pulse, previews, viewingAll]);

  // Rows currently ≥50% visible — drives muted video autoplay in PostItem.
  const [viewableIds, setViewableIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const viewableRef = useRef<Set<string>>(new Set());

  const renderPost = useCallback(
    (item: FeedItem) => {
      if (item.contentType === "EVENT_REFERENCE") {
        // A reference whose payload never hydrated must not fall through
        // to PostItem and render as a broken card — skip it entirely.
        if (!item.payload.event) {
          return null;
        }
        return (
          <EventCard
            eventSummary={item.payload.event}
            publishedAt={item.publishedAt}
            onPress={() =>
              router.push(`/(app)/events/${item.sourceId}` as never)
            }
          />
        );
      }
      const isOwner = item.author?.id === session?.me.id;
      const canManage =
        isOwner ||
        session?.memberships.some(
          (membership) =>
            membership.communityId === item.communityId &&
            (membership.role === "MODERATOR" ||
              membership.role === "COMMUNITY_ADMIN"),
        );
      return (
        <PostItem
          item={item}
          isOwner={isOwner}
          isViewable={viewableIds.has(item.sourceId)}
          canManage={canManage}
          onPress={() => openPost(item)}
          onComment={() => openPost(item)}
          onReact={(r) => void feed.react(item.sourceId, r)}
          onSave={() => void feed.toggleSave(item.sourceId)}
          onEdit={() =>
            router.push(`/(app)/posts/edit/${item.sourceId}` as never)
          }
          onDelete={() =>
            void feed.deletePost(item.sourceId).then((ok) => {
              if (!ok) {
                Alert.alert(
                  "Couldn't delete post",
                  "It has been restored. Please try again.",
                );
              }
            })
          }
          onPollVote={item.contentType === "POLL" ? feedApi.vote : undefined}
          onPollChange={(poll) => updatePoll(item, poll)}
          onClosePoll={() => void closePoll(item)}
          onReport={() => reportPost(item)}
        />
      );
    },
    [
      closePoll,
      feed,
      feedApi,
      openPost,
      reportPost,
      router,
      session?.me.id,
      session?.memberships,
      updatePoll,
      viewableIds,
    ],
  );

  const renderFeedItem = useCallback(
    ({ item: row }: { item: FeedRow }) => {
      if (row.kind === "ad") {
        return (
          <SponsoredCard slot={row.slot} onPress={openAd} variant="post" />
        );
      }
      if (row.kind === "home-time") {
        return <BackHomeStrip />;
      }
      if (row.kind === "pulse" && pulse != null) {
        return (
          <PulseCard
            pulse={pulse}
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            followedIds={followedIds}
            followBusyId={followBusyId}
            onFollow={(userId) => void follow(userId)}
          />
        );
      }
      if (row.kind === "preview") {
        return <FeaturePreviewCard preview={row.preview} />;
      }
      if (row.kind !== "content") return null;
      const source = viewingAll ? row.item.payload.viaCommunity?.name : undefined;
      if (!source) return renderPost(row.item);
      return (
        <View>
          <ThemedText style={styles.source} themeColor="textSecondary" numberOfLines={1}>
            From {source}
          </ThemedText>
          {renderPost(row.item)}
        </View>
      );
    },
    [
      viewingAll,
      styles,
      openAd,
      renderPost,
      pulse,
      refreshing,
      refresh,
      followedIds,
      followBusyId,
      follow,
    ],
  );

  const keyExtractor = useCallback((row: FeedRow) => row.key, []);

  const viewedRef = useRef(new Set<string>());
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { item: unknown }[] }) => {
      const next = new Set<string>();
      for (const token of viewableItems) {
        const row = token.item as FeedRow;
        if (row.kind === "ad") {
          reportImpression(row.slot);
          continue;
        }
        if (row.kind !== "content") continue;
        const item = row.item;
        next.add(item.sourceId);
        if (!viewedRef.current.has(item.sourceId)) {
          viewedRef.current.add(item.sourceId);
          void feedApi.recordView(
            item.contentType === "EVENT_REFERENCE" ? "EVENT" : "FEED_POST",
            item.sourceId,
          );
        }
      }
      const prev = viewableRef.current;
      if (next.size !== prev.size || [...next].some((id) => !prev.has(id))) {
        viewableRef.current = next;
        setViewableIds(next);
      }
    },
    [feedApi, reportImpression],
  );
  // Stable identity — a new object each render would make FlatList rebuild
  // its ViewabilityHelper every pass.
  const [viewabilityConfig] = useState({ itemVisiblePercentThreshold: 50 });

  const selectedCategory = feed.categoryId
    ? feed.categories.find((c) => c.id === feed.categoryId)
    : undefined;
  const filterKind =
    selectedCategory?.categoryCode === "HELP"
      ? "HELP"
      : selectedCategory?.categoryCode === "POLL"
        ? "POLL"
        : null;
  const intro = filterKind ? FILTER_INTRO[filterKind] : null;

  // Chips and composer scroll with the feed; header and feed modes stay fixed.
  const feedListHeader = (
    <View>
      {/* Posting rules and categories belong to one community. */}
      {viewingAll ? null : (
        <>
          <PremiumPostingBanner />
          <CategoryFilterBar
            categories={feed.categories}
            loading={feed.loading && feed.categories.length === 0}
            selectedCategoryId={feed.categoryId}
            onSelect={feed.setCategory}
          />
        </>
      )}
      {intro ? (
        <View
          style={[
            styles.filterIntro,
            { borderBottomColor: theme.border },
          ]}
        >
          <View
            style={[
              styles.filterIcon,
              { backgroundColor: theme.primarySurface },
            ]}
          >
            <Ionicons name={intro.icon} size={20} color={theme.primary} />
          </View>
          <View style={styles.filterCopy}>
            <ThemedText style={styles.filterTitle}>{intro.title}</ThemedText>
            <ThemedText style={styles.filterBody} themeColor="textSecondary">
              {intro.body}
            </ThemedText>
          </View>
          <Pressable
            onPress={() => router.push(intro.route as never)}
            style={({ pressed }) => [
              styles.filterCta,
              { backgroundColor: theme.brand },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={intro.cta}
          >
          <Ionicons name="add" size={16} color={theme.textOnBrand} />
          <ThemedText style={styles.filterCtaText}>{intro.cta}</ThemedText>
        </Pressable>
        </View>
      ) : (
        <ComposerBar
          displayName={session?.profile?.displayName}
          avatarMediaId={session?.profile?.avatarMediaId}
        />
      )}
    </View>
  );

  // ── render ────────────────────────────────────────────────────────────────

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        <FeedHeader />
        <FeedModeTabs mode={feed.mode} onChange={feed.setMode} />

        {/* Animated container cross-fades between content experiences */}
        <Animated.View style={[styles.content, { opacity: fadeAnim }]}>
          <FlatList
              ref={listRef}
              data={rows}
              renderItem={renderFeedItem}
              keyExtractor={keyExtractor}
              style={[
                styles.feedList,
                { backgroundColor: theme.background },
              ]}
              contentContainerStyle={styles.feedContent}
              ListHeaderComponent={feedListHeader}
              onEndReached={feed.loadMore}
              onEndReachedThreshold={0.4}
              onViewableItemsChanged={onViewableItemsChanged}
              viewabilityConfig={viewabilityConfig}
              initialNumToRender={8}
              maxToRenderPerBatch={8}
              windowSize={9}
              updateCellsBatchingPeriod={50}
              removeClippedSubviews
              refreshControl={
                <RefreshControl
                  refreshing={feed.refreshing}
                  onRefresh={onRefresh}
                  tintColor={theme.textSecondary}
                  colors={[theme.text]}
                />
              }
              ListEmptyComponent={
                feed.loading ? (
                  <FeedSkeleton />
                ) : feed.error ? (
                  <FeedError message={feed.error} onRetry={feed.refresh} />
                ) : (
                  <FeedEmpty
                    kind={filterKind === "HELP" ? "help" : filterKind === "POLL" ? "poll" : undefined}
                    onCreateKind={
                      intro ? () => router.push(intro.route as never) : undefined
                    }
                    following={feed.mode === "FOLLOWING"}
                    onFindPeople={() => router.push("/(app)/people" as never)}
                    filtered={feed.categoryId != null}
                    onCreate={() => router.push("/(app)/posts/create" as never)}
                    onClear={() => feed.setCategory(null)}
                  />
                )
              }
              ListFooterComponent={
                feed.loadingMore ? (
                  <ActivityIndicator
                    style={styles.footer}
                    color={theme.textSecondary}
                  />
                ) : feed.error && feed.items.length > 0 ? (
                  <ThemedText
                    style={[styles.footerText, { color: theme.textSecondary }]}
                  >
                    {feed.error} Pull to retry.
                  </ThemedText>
                ) : !feed.hasMore && feed.items.length > 0 ? (
                  <ThemedText
                    style={[styles.footerText, { color: theme.textSecondary }]}
                  >
                    You&apos;re all caught up
                  </ThemedText>
                ) : (
                  <View style={styles.footer} />
                )
              }
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            />
        </Animated.View>
      </SafeAreaView>
    </ThemedView>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  content: { flex: 1 },
  feedList: { flex: 1 },
  source: {
    fontSize: 12,
    fontWeight: "700",
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
  },
  feedContent: { paddingBottom: Spacing.six, flexGrow: 1 },
  footer: { paddingVertical: Spacing.four },
  footerText: {
    textAlign: "center",
    paddingVertical: Spacing.three,
    fontSize: 13,
  },
  filterIntro: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  filterIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  filterCopy: { flex: 1, minWidth: 0, gap: 2 },
  filterTitle: { fontSize: 15, fontWeight: "700" },
  filterBody: { fontSize: 13, lineHeight: 18 },
  filterCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 40,
    paddingHorizontal: Spacing.three,
    borderRadius: 20,
  },
  filterCtaText: { color: theme.textOnBrand, fontSize: 13, fontWeight: "700" },
  pressed: { opacity: 0.7 },
});
