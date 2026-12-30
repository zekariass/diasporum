/**
 * HomeFeedScreen — the Home tab, laid out as concept "02 · Home": the
 * community header (switcher, home time, search, notifications) stays fixed;
 * "Happening now" events, the one chip row (feed scope, then category) and the
 * flat timeline of posts and events scroll beneath it on the warm `surface`
 * background. Posting lives on the tab bar's Create.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { PostItem } from "../components/post-item";
import { EventCard } from "../components/event-card";
import { FeedHeader } from "../components/feed-header";
import { PremiumPostingBanner } from "../components/premium-posting-banner";
import { FeedFilterChips } from "../components/feed-controls";
import { HappeningNow } from "../components/happening-now";
import { FeedSkeleton, FeedEmpty, FeedError } from "../components/feed-states";
import { useFeed } from "../hooks/use-feed";
import { useFeedCatchUp } from "../hooks/use-feed-catch-up";
import { CaughtUpDivider, NewPostsPill } from "../components/feed-catch-up";
import { caughtUpIndex } from "../utils/feed-last-visit";
import { FEATURE_FLAGS } from "@/core/config/feature-flags";
import { useHappeningNow } from "../hooks/use-happening-now";
import { useEventInterest } from "../hooks/use-event-interest";
import { arrangeEvents } from "../utils/feed-events";
import { useViewingAll } from "../hooks/use-viewing-all";
import { createFeedApi } from "../services/feed-api";
import { subscribePostCreated } from "../utils/feed-updates";
import { openPostDetail } from "../utils/post-detail-seed";
import { useSession } from "@/core/session/session-provider";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useTheme } from "@/hooks/use-theme";
import type { FeedItem, Poll, ReportReason } from "../types/feed-types";
import { ApiError } from "@/core/api/api-error";
import { SponsoredCard } from "@/features/ads/components/sponsored-card";
import { NetworkAdPost } from "@/features/ads/components/network-ad-post";
import { useNetworkAds } from "@/features/ads/hooks/use-network-ads";
import { useSponsoredSlots } from "@/features/ads/hooks/use-sponsored-slots";
import { nativeAdUnitId } from "@/features/ads/network/admob-units";
import {
  adKey,
  interleaveAds,
  type SponsoredRow,
} from "@/features/ads/utils/sponsored-rows";
import { PulseCard } from "../components/pulse-card";
import { useCommunityPulse } from "../hooks/use-community-pulse";
import { appAlert } from "@/shared/components/alert-host";
import { ReportSheet } from "@/shared/components/report-sheet";
import { REPORT_REASON_LABELS } from "../strings";
import { t, type TranslationKey } from "@/core/i18n";

type FeedRow =
  | SponsoredRow<FeedItem>
  /** A slot members' ads left empty, for a Google ad when one loads. */
  | { kind: "networkAd"; key: string }
  | { kind: "pulse"; key: string }
  | { kind: "caughtUp"; key: string };

/** Sponsored slots requested per feed load (backend clamps to 1..5). */
const FEED_AD_SLOTS = 3;

/**
 * The community pulse sits midway between the first two sponsored slots
 * (after posts 3, 11…), so the timeline never shows two non-post cards within
 * four posts of each other.
 */
const PULSE_AFTER = 7;

/** Report reasons in the shape the shared ReportSheet takes. */
const POST_REPORT_REASONS = REPORT_REASON_LABELS.map((r) => ({
  code: r.reason,
  label: r.label,
}));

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
  {
    title: TranslationKey;
    body: TranslationKey;
    cta: TranslationKey;
    icon: "hand-left-outline" | "stats-chart-outline";
    route: string;
  }
> = {
  HELP: {
    title: "home.helpIntroTitle",
    body: "home.helpIntroBody",
    cta: "home.askForHelp",
    icon: "hand-left-outline",
    route: "/(app)/posts/create?categoryCode=HELP",
  },
  POLL: {
    title: "home.pollIntroTitle",
    body: "home.pollIntroBody",
    cta: "home.createPoll",
    icon: "stats-chart-outline",
    route: "/(app)/posts/create?categoryCode=POLL",
  },
};

export default function HomeFeedScreen() {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const router = useRouter();
  const { session, apiClient } = useSession();
  const feed = useFeed();
  const viewingAll = useViewingAll();
  const feedApi = React.useMemo(() => createFeedApi(apiClient), [apiClient]);

  // Catch-up aids, only in the time-ordered feeds (Latest, Following): the
  // "↑ N new posts" pill and the "You're all caught up" divider.
  const catchUp = useFeedCatchUp({
    enabled:
      FEATURE_FLAGS.feedCatchUp &&
      (feed.mode === "LATEST" || feed.mode === "FOLLOWING") &&
      feed.postType == null,
    userId: session?.me.id ?? null,
    feedKey:
      feed.mode === "FOLLOWING"
        ? "FOLLOWING"
        : `${feed.mode}:${viewingAll ? "*" : (session?.activeCommunityId ?? "")}`,
    hasItems: feed.items.length > 0,
    peekNewer: feed.peekNewer,
  });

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
        appAlert(
          t("feed.couldNotClosePoll"),
          ApiError.isApiError(cause) ? cause.userMessage : t("feed.tryAgain"),
        );
      }
    },
    [feedApi, updatePoll],
  );

  // Report opens the shared reason sheet (a native alert can't list nine
  // reasons: Android shows at most three buttons).
  const [reporting, setReporting] = useState<FeedItem | null>(null);
  const reportPost = useCallback((item: FeedItem) => setReporting(item), []);
  // Read the report target only through optional chaining. A `reporting!.x`
  // access (even inside a callback) lets the React Compiler assume `reporting`
  // is non-null and hoist an unguarded `reporting.contentType` into render,
  // which crashes the feed while nothing is being reported.
  const reportingSourceId = reporting?.sourceId ?? null;
  const reportingIsPoll = reporting?.contentType === "POLL";

  // ── Feed content ──────────────────────────────────────────────────────────

  // Refetch the last opened post on return — picks up comments/likes/saves
  // made on the detail screen so counts stay current without a full refresh.
  const openedPostRef = useRef<string | null>(null);
  const openedEventRef = useRef<FeedItem | null>(null);
  const { updatePost } = feed;
  const { toggleInterested, refreshEvent } = useEventInterest(updatePost);
  useFocusEffect(
    useCallback(() => {
      const event = openedEventRef.current;
      if (event) {
        openedEventRef.current = null;
        void refreshEvent(event);
      }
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
    }, [feedApi, updatePost, refreshEvent]),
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
  const networkSlots = feed.postType == null ? ads.networkSlots : 0;
  const networkAds = useNetworkAds(networkSlots);
  const adUnitId = nativeAdUnitId();
  const { clearNewer } = catchUp;
  const onRefresh = useCallback(() => {
    setAdsReloadKey((k) => k + 1);
    clearNewer();
    feed.refresh();
  }, [feed, clearNewer]);
  const showNewer = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    onRefresh();
  }, [onRefresh]);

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
  // ── Happening now ─────────────────────────────────────────────────────────
  // Upcoming events of the browsed community(ies) above the chips.
  const happening = useHappeningNow({ viewingAll, reloadKey: adsReloadKey });

  // Latest promises strict time order, so only For you spaces its events out.
  const timeline = useMemo(
    () =>
      arrangeEvents(feed.items, {
        shownAbove: happening && new Set(happening.map((e) => e.event.id)),
        spaced: feed.mode === "FOR_YOU",
        hasMore: feed.hasMore,
      }),
    [feed.items, feed.mode, feed.hasMore, happening],
  );

  // Sponsored + pulse rows only in the unfiltered timeline, not Help / Polls.
  const rows = useMemo(() => {
    // Members' ads take the first slots; Google ads only fill the rest.
    const slots: FeedRow[] = [
      ...(feed.postType == null ? ads.slots : []).map(
        (slot): FeedRow => ({ kind: "ad", key: adKey(slot), slot }),
      ),
      ...Array.from({ length: networkSlots }, (_, i): FeedRow => ({ kind: "networkAd", key: `network-ad:${i}` })),
    ];
    const base = interleaveAds(timeline, slots, (i) => i.itemId, (row) => row) as FeedRow[];
    const withPulse =
      !showPulse || timeline.length === 0 || pulse == null || viewingAll
        ? base
        : // A small community still gets its pulse, after its last post.
          insertAfterContent(base, Math.min(PULSE_AFTER, timeline.length), {
            kind: "pulse",
            key: "pulse",
          });
    // The caught-up divider goes above the first post that was already here
    // on the last visit.
    const first = caughtUpIndex(timeline, catchUp.since);
    if (first < 0) return withPulse;
    const at = withPulse.findIndex(
      (r) => r.kind === "content" && r.item.itemId === timeline[first].itemId,
    );
    if (at < 0) return withPulse;
    const next = [...withPulse];
    next.splice(at, 0, { kind: "caughtUp", key: "caught-up" });
    return next;
  }, [timeline, feed.postType, ads.slots, networkSlots, showPulse, pulse, viewingAll, catchUp.since]);

  const hasCaughtUpDivider = rows.some((r) => r.kind === "caughtUp");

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
            myRsvp={item.payload.myRsvp}
            onPress={() => {
              openedEventRef.current = item;
              router.push(`/(app)/events/${item.sourceId}` as never);
            }}
            onToggleInterested={() => void toggleInterested(item)}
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
          variant="thread"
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
                appAlert(t("feed.couldNotDelete"), t("feed.restored"));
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
      toggleInterested,
      updatePoll,
      viewableIds,
    ],
  );

  const renderFeedItem = useCallback(
    ({ item: row }: { item: FeedRow }) => {
      if (row.kind === "ad") {
        return (
          <SponsoredCard
            slot={row.slot}
            onPress={openAd}
            variant="post"
            style={styles.cardRow}
          />
        );
      }
      if (row.kind === "networkAd") {
        return adUnitId ? (
          <NetworkAdPost
            adUnitId={adUnitId}
            ready={networkAds.ready}
            personalised={networkAds.personalised}
            style={styles.cardRow}
          />
        ) : null;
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
            style={styles.cardRow}
          />
        );
      }
      if (row.kind === "caughtUp") return <CaughtUpDivider />;
      if (row.kind !== "content") return null;
      const source = viewingAll ? row.item.payload.viaCommunity?.name : undefined;
      if (!source) return renderPost(row.item);
      return (
        <View>
          <ThemedText style={[TextStyles.overline, styles.source]} themeColor="textSecondary" numberOfLines={1}>
            {t("feed.from", { name: source })}
          </ThemedText>
          {renderPost(row.item)}
        </View>
      );
    },
    [
      viewingAll,
      styles,
      openAd,
      adUnitId,
      networkAds.ready,
      networkAds.personalised,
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

  // Everything but the header scrolls with the feed.
  const feedListHeader = (
    <View>
      <HappeningNow
        items={happening ?? []}
        onOpen={(eventId) => router.push(`/(app)/events/${eventId}` as never)}
        onSeeAll={() => router.push("/(app)/events" as never)}
      />
      <FeedFilterChips
        mode={feed.mode}
        onModeChange={feed.setMode}
        categories={feed.categories}
        categoriesLoading={feed.loading && feed.categories.length === 0}
        // Posting rules and categories belong to one community.
        showCategories={!viewingAll}
        selectedCategoryId={feed.categoryId}
        onCategoryChange={feed.setCategory}
      />
      {viewingAll ? null : <PremiumPostingBanner />}
      {intro ? (
        <View style={[styles.filterIntro, styles.cardRow]}>
          <View
            style={[
              styles.filterIcon,
              { backgroundColor: theme.brandSubtle },
            ]}
          >
            <Ionicons name={intro.icon} size={20} color={theme.brand} />
          </View>
          <View style={styles.filterCopy}>
            <ThemedText style={styles.filterTitle}>{t(intro.title)}</ThemedText>
            <ThemedText style={styles.filterBody} themeColor="textSecondary">
              {t(intro.body)}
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
            accessibilityLabel={t(intro.cta)}
          >
            <Ionicons name="add" size={16} color={theme.textOnBrand} />
            <ThemedText style={styles.filterCtaText}>{t(intro.cta)}</ThemedText>
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  // ── render ────────────────────────────────────────────────────────────────

  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]}>
      <AppStatusBar />
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        <FeedHeader />

        <View style={styles.content}>
          <FlatList
              ref={listRef}
              data={rows}
              renderItem={renderFeedItem}
              keyExtractor={keyExtractor}
              style={[
                styles.feedList,
                { backgroundColor: theme.surface },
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
                    {t("feed.pullToRetry", { message: feed.error })}
                  </ThemedText>
                ) : !feed.hasMore && feed.items.length > 0 ? (
                  <ThemedText
                    style={[styles.footerText, { color: theme.textSecondary }]}
                  >
                    {/* The caught-up divider already says it higher up. */}
                    {hasCaughtUpDivider ? t("feed.endOfFeed") : t("feed.caughtUp")}
                  </ThemedText>
                ) : (
                  <View style={styles.footer} />
                )
              }
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            />
          <NewPostsPill posts={catchUp.newer} onPress={showNewer} />
        </View>
      </SafeAreaView>
      <ReportSheet
        visible={reporting != null}
        title={reportingIsPoll ? t("report.titlePoll") : t("report.titlePost")}
        reasons={POST_REPORT_REASONS}
        onClose={() => setReporting(null)}
        onSubmit={({ reason, details }) =>
          reportingSourceId == null
            ? Promise.resolve()
            : feedApi.reportPost(reportingSourceId, {
                reason: reason as ReportReason,
                ...(details ? { details } : {}),
              })
        }
      />
    </View>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  content: { flex: 1 },
  feedList: { flex: 1 },
  source: {
    paddingHorizontal: Spacing.three + Spacing.one,
    paddingBottom: Spacing.one + Spacing.half,
  },
  // Non-post rows (sponsored, pulse, filter intro) are
  // the only blocks in the thread-style feed: inset raised cards, so they read
  // as different from people's posts.
  cardRow: {
    width: "auto",
    alignSelf: "stretch",
    marginHorizontal: Spacing.three,
    marginVertical: Spacing.two,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.borderSubtle,
    backgroundColor: theme.surfaceRaised,
    overflow: "hidden",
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
    padding: Spacing.three,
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
