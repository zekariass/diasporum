/**
 * HomeFeedScreen — the "Posts" destination: the community timeline plus the
 * FeatureNav strip that switches between the four content experiences
 * (Feed, Clips, Help, Polls). Feature navigation lives in the left drawer;
 * community switching in the right drawer — both mounted at the (app) layout.
 */

import React, { useCallback, useMemo, useRef, useState } from "react";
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
import { BrandColors } from "@/shared/theme/colors";
import { PostItem } from "../components/post-item";
import { FeedHeader } from "../components/feed-header";
import { FeatureNav } from "../components/feature-nav";
import { ComposerBar } from "../components/composer-bar";
import { CategoryFilter, FeedModeTabs } from "../components/feed-controls";
import { FeedSkeleton, FeedEmpty, FeedError } from "../components/feed-states";
import { useFeed } from "../hooks/use-feed";
import { createFeedApi } from "../services/feed-api";
import { openPostDetail } from "../utils/post-detail-seed";
import { useSession } from "@/core/session/session-provider";
import { Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import type {
  FeedItem,
  FeedPostFilter,
  Poll,
  ReportReason,
} from "../types/feed-types";
import { ApiError } from "@/core/api/api-error";
import {
  FEATURE_MODULE_KEYS,
  isCommunityModuleEnabled,
} from "@/core/session/community-capabilities";
import { SponsoredCard } from "@/features/ads/components/sponsored-card";
import { useSponsoredSlots } from "@/features/ads/hooks/use-sponsored-slots";
import {
  interleaveSponsored,
  type SponsoredRow,
} from "@/features/ads/utils/sponsored-rows";

type FeedRow = SponsoredRow<FeedItem>;

/** Sponsored slots requested per feed load (backend clamps to 1..5). */
const FEED_AD_SLOTS = 3;

/** Content experiences that live on their own route rather than inline */
const ROUTE_FEATURES: Record<string, string> = {
  reels: "/(app)/reels",
};

/** Help / Polls tabs filter the same timeline by post type (server-side). */
const FEATURE_FILTERS: Record<string, FeedPostFilter | null> = {
  feed: null,
  help: "COMMUNITY_HELP",
  poll: "POLL",
};

const FILTER_INTRO: Record<
  "help" | "poll",
  { title: string; body: string; cta: string; icon: "hand-left-outline" | "stats-chart-outline"; route: string }
> = {
  help: {
    title: "Community help",
    body: "Requests and offers from people in your community.",
    cta: "Ask for help",
    icon: "hand-left-outline",
    route: "/(app)/posts/create?mode=help",
  },
  poll: {
    title: "Polls",
    body: "Vote on what your community is deciding.",
    cta: "Create a poll",
    icon: "stats-chart-outline",
    route: "/(app)/posts/create?mode=poll",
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
  const theme = useTheme();
  const router = useRouter();
  const { session, apiClient } = useSession();
  const feed = useFeed();
  const { setPostType } = feed;
  const feedApi = React.useMemo(() => createFeedApi(apiClient), [apiClient]);

  // Active feature key — 'feed' is the default and the safe capability fallback
  const [selectedFeature, setSelectedFeature] = useState("feed");
  const selectedModuleKey = FEATURE_MODULE_KEYS[selectedFeature];
  const activeFeature =
    selectedModuleKey &&
    !isCommunityModuleEnabled(session?.access, selectedModuleKey)
      ? "feed"
      : selectedFeature;

  // Smooth cross-fade — useState initializer avoids the react-hooks/refs lint error
  const [fadeAnim] = useState(() => new Animated.Value(1));

  const handleFeatureSelect = useCallback(
    (key: string) => {
      if (key === activeFeature) return;
      const moduleKey = FEATURE_MODULE_KEYS[key];
      if (moduleKey && !isCommunityModuleEnabled(session?.access, moduleKey))
        return;

      // Route-based features → navigate immediately (no panel swap)
      if (ROUTE_FEATURES[key]) {
        router.push(ROUTE_FEATURES[key] as never);
        return;
      }

      // Feed / Help / Polls share one list — swap the post-type filter under
      // a cross-fade instead of navigating to the create form.
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 90,
        useNativeDriver: true,
      }).start(() => {
        setSelectedFeature(key);
        setPostType(FEATURE_FILTERS[key] ?? null);
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 140,
          useNativeDriver: true,
        }).start();
      });
    },
    [activeFeature, fadeAnim, router, session?.access, setPostType],
  );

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

  // ── Sponsored slots ───────────────────────────────────────────────────────
  // Reloaded on pull-to-refresh; scoped to the community being browsed.
  const [adsReloadKey, setAdsReloadKey] = useState(0);
  const ads = useSponsoredSlots("FEED_NATIVE", session?.activeCommunityId, {
    limit: FEED_AD_SLOTS,
    reloadKey: adsReloadKey,
    enabled: activeFeature === "feed" && feed.postType == null,
  });
  const { reportImpression, open: openAd } = ads;
  const onRefresh = useCallback(() => {
    setAdsReloadKey((k) => k + 1);
    feed.refresh();
  }, [feed]);
  // Sponsored rows only in the unfiltered timeline, not in Help / Polls.
  const rows = useMemo(
    () =>
      interleaveSponsored(
        feed.items,
        feed.postType == null ? ads.slots : [],
        (i) => i.itemId,
      ),
    [feed.items, feed.postType, ads.slots],
  );

  const renderPost = useCallback(
    (item: FeedItem) => {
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
    ],
  );

  const renderFeedItem = useCallback(
    ({ item: row }: { item: FeedRow }) =>
      row.kind === "ad" ? (
        <SponsoredCard slot={row.slot} onPress={openAd} variant="post" />
      ) : (
        renderPost(row.item)
      ),
    [openAd, renderPost],
  );

  const keyExtractor = useCallback((row: FeedRow) => row.key, []);

  const viewedRef = useRef(new Set<string>());
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { item: unknown }[] }) => {
      for (const token of viewableItems) {
        const row = token.item as FeedRow;
        if (row.kind === "ad") {
          reportImpression(row.slot);
          continue;
        }
        const item = row.item;
        if (!viewedRef.current.has(item.sourceId)) {
          viewedRef.current.add(item.sourceId);
          void feedApi.recordView("FEED_POST", item.sourceId);
        }
      }
    },
    [feedApi, reportImpression],
  );
  // Stable identity — a new object each render would make FlatList rebuild
  // its ViewabilityHelper every pass.
  const [viewabilityConfig] = useState({ itemVisiblePercentThreshold: 50 });

  const filterKind =
    feed.postType === "COMMUNITY_HELP"
      ? "help"
      : feed.postType === "POLL"
        ? "poll"
        : null;
  const intro = filterKind ? FILTER_INTRO[filterKind] : null;

  const feedListHeader = intro ? (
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
          { backgroundColor: BrandColors.primary },
          pressed && styles.pressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={intro.cta}
      >
        <Ionicons name="add" size={16} color={BrandColors.white} />
        <ThemedText style={styles.filterCtaText}>{intro.cta}</ThemedText>
      </Pressable>
    </View>
  ) : (
    <View>
      <ComposerBar
        userName={session?.profile?.username}
        displayName={session?.profile?.displayName ?? session?.me.email}
        avatarMediaId={session?.profile?.avatarMediaId}
      />
      <FeedModeTabs mode={feed.mode} onChange={feed.setMode} />
      {feed.mode !== "FOLLOWING" ? (
        <CategoryFilter
          categories={feed.categories}
          selected={feed.categoryId}
          onSelect={feed.setCategory}
        />
      ) : null}
    </View>
  );

  // ── render ────────────────────────────────────────────────────────────────

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        <FeedHeader />

        {/* FeatureNav stays fixed — the Posts experiences (Feed/Clips/Help/Polls) */}
        <FeatureNav activeKey={activeFeature} onSelect={handleFeatureSelect} />

        {/* Animated container cross-fades between content experiences */}
        <Animated.View style={[styles.content, { opacity: fadeAnim }]}>
          {activeFeature !== "reels" ? (
            <FlatList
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
                    kind={filterKind ?? undefined}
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
          ) : null}
        </Animated.View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  content: { flex: 1 },
  feedList: { flex: 1 },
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
    paddingHorizontal: Spacing.three,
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
  filterCtaText: { color: BrandColors.white, fontSize: 13, fontWeight: "700" },
  pressed: { opacity: 0.7 },
});
