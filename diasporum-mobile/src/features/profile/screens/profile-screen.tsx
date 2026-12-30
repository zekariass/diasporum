/**
 * ProfileScreen (Figma "Profile"): header actions, identity and stats, subscription card,
 * communities, then the member's posts, replies and shop listings.
 *
 * A single FlatList provides the vertical scroll, pull-to-refresh and cursor
 * pagination. Each tab's collection loads when first opened and is kept, so
 * switching back is instant.
 */

import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, Share, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useFocusEffect, useRouter } from "expo-router";

import { ThemedView } from "@/components/themed-view";
import { ApiError } from "@/core/api/api-error";
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { useSession } from "@/core/session/session-provider";
import { SubscriptionEntryCard } from "@/features/billing/components/subscription-entry-card";
import { useSubscriptionSummary } from "@/features/billing/hooks/use-subscription-summary";
import { PostItem } from "@/features/feed/components/post-item";
import { createFeedApi } from "@/features/feed/services/feed-api";
import type { FeedItem, FeedReply, Poll } from "@/features/feed/types/feed-types";
import { openPostDetail } from "@/features/feed/utils/post-detail-seed";
import { createShopApi } from "@/features/shop/services/shop-api";
import { useTheme } from "@/hooks/use-theme";
import { RowSkeleton, StateView } from "@/shared/components/screen-states";
import { Spacing } from "@/shared/theme/spacing";

import { ProfileCommunities } from "../components/profile-communities";
import { ProfileActionsBar, ProfileHeader } from "../components/profile-header";
import { ListingRow, ReplyRow } from "../components/profile-rows";
import { ProfileTabs } from "../components/profile-tabs";
import { useMyPosts } from "../hooks/use-my-posts";
import { useProfileCollection } from "../hooks/use-profile-collection";
import { useCountryName, useMemberCounts } from "../hooks/use-profile-facts";
import { createSocialApi } from "../services/social-api";
import {
  PROFILE_TABS,
  type ProfileListing,
  type ProfileRow,
  type ProfileTabDef,
  type ProfileTabKey,
} from "../types/profile-content";
import { appAlert } from "@/shared/components/alert-host";
import { inviteShareUrl } from "@/core/linking/share-links";

const PAGE_SIZE = 20;

/** Puts `item` back at `index` unless it is already present. */
function restoreAt(items: FeedItem[], item: FeedItem, index: number) {
  if (items.some((i) => i.sourceId === item.sourceId)) return items;
  const next = items.slice();
  next.splice(Math.min(index, next.length), 0, item);
  return next;
}

export default function ProfileScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { session, apiClient } = useSession();
  const { openCommunity } = useNavigationDrawers();
  const profile = session?.profile;

  const [activeTab, setActiveTab] = useState<ProfileTabKey>("posts");

  const feedApi = useMemo(() => createFeedApi(apiClient), [apiClient]);
  const shopApi = useMemo(() => createShopApi(apiClient), [apiClient]);
  const socialApi = useMemo(() => createSocialApi(apiClient), [apiClient]);

  // ---- header facts ----------------------------------------------------
  const subscription = useSubscriptionSummary();
  const originCountry = useCountryName(profile?.originCountryId);
  const currentCountry = useCountryName(profile?.currentCountryId);
  const communities = session?.access?.communities ?? [];
  const activeCommunity = communities.find((c) => c.communityId === session?.activeCommunityId);
  const memberCounts = useMemberCounts(communities.map((c) => c.communityId));

  const [social, setSocial] = useState<{ followers: number | null; following: number | null }>(
    { followers: null, following: null },
  );
  const loadCounts = useCallback(() => {
    void socialApi.followers(0, 1)
      .then((r) => setSocial((s) => ({ ...s, followers: r.total })))
      .catch(() => {});
    void socialApi.following(0, 1)
      .then((r) => setSocial((s) => ({ ...s, following: r.total })))
      .catch(() => {});
  }, [socialApi]);
  // Re-read on every focus: follows made elsewhere would otherwise leave the counts stale.
  useFocusEffect(loadCounts);

  // ---- own content (each tab loads when first opened) -------------------
  const posts = useMyPosts({}, activeTab === "posts");

  const fetchReplies = useCallback(
    (cursor: string | null) =>
      feedApi.myReplies(cursor ?? undefined, PAGE_SIZE).then((r) => ({ items: r.items, nextToken: r.nextCursor })),
    [feedApi],
  );
  const replyKey = useCallback((r: FeedReply) => r.id, []);
  const replies = useProfileCollection(fetchReplies, replyKey, activeTab === "replies");

  const fetchListings = useCallback(async () => {
    const shops = await shopApi.sellerShops();
    const pages = await Promise.all(
      shops.map(async (shop) => {
        const page = await shopApi.sellerProducts(shop.id);
        return page.items.map((product) => ({ shopId: shop.id, shopName: shop.name, product }));
      }),
    );
    return { items: pages.flat(), nextToken: null };
  }, [shopApi]);
  const listingKey = useCallback((l: ProfileListing) => l.product.id, []);
  const listings = useProfileCollection(fetchListings, listingKey, activeTab === "listings");

  // ---- poll management (same wiring as the home feed) -------------------
  const { updatePost } = posts;
  const updatePoll = useCallback(
    (item: FeedItem, poll: Poll) => updatePost(item.sourceId, { payload: { ...item.payload, poll } }),
    [updatePost],
  );
  const closePoll = useCallback(
    async (item: FeedItem) => {
      try {
        updatePoll(item, await feedApi.closePoll(item.sourceId));
      } catch (cause) {
        appAlert("Couldn't close poll", ApiError.isApiError(cause) ? cause.userMessage : "Please try again.");
      }
    },
    [feedApi, updatePoll],
  );

  // ---- delete: optimistic, with rollback --------------------------------
  const deletePost = useCallback(
    async (item: FeedItem) => {
      const index = posts.items.findIndex((i) => i.sourceId === item.sourceId);
      posts.setItems((items) => items.filter((i) => i.sourceId !== item.sourceId));
      try {
        await feedApi.deletePost(item.sourceId);
      } catch {
        posts.setItems((items) => restoreAt(items, item, Math.max(0, index)));
        appAlert("Couldn't delete post", "It has been restored. Please try again.");
      }
    },
    [posts, feedApi],
  );

  // ---- rows -------------------------------------------------------------
  const tabDef: ProfileTabDef = PROFILE_TABS.find((t) => t.key === activeTab) ?? PROFILE_TABS[0];
  const active = activeTab === "posts" ? posts : activeTab === "replies" ? replies : listings;

  const rows: ProfileRow[] = useMemo(() => {
    switch (activeTab) {
      case "posts":
        return posts.items.map((post) => ({ key: post.itemId, kind: "post" as const, post }));
      case "replies":
        return replies.items.map((reply) => ({ key: reply.id, kind: "reply" as const, reply }));
      case "listings":
        return listings.items.map((listing) => ({ key: listing.product.id, kind: "listing" as const, listing }));
    }
  }, [activeTab, posts.items, replies.items, listings.items]);

  const renderRow = useCallback(
    ({ item }: { item: ProfileRow }) => {
      switch (item.kind) {
        case "post": {
          const post = item.post;
          return (
            <PostItem
              item={post}
              isOwner
              canManage
              onPress={() => openPostDetail(router, post)}
              onComment={() => openPostDetail(router, post)}
              onReact={(r) => void posts.react(post.sourceId, r)}
              onSave={() => void posts.toggleSave(post.sourceId)}
              onEdit={() => router.push(`/(app)/posts/edit/${post.sourceId}` as never)}
              onDelete={() => void deletePost(post)}
              onPollVote={post.contentType === "POLL" ? feedApi.vote : undefined}
              onPollChange={(poll) => updatePoll(post, poll)}
              onClosePoll={() => void closePoll(post)}
            />
          );
        }
        case "reply": {
          const reply = item.reply;
          return (
            <ReplyRow
              reply={reply}
              onPress={reply.post ? () => router.push(`/(app)/posts/${reply.postId}` as never) : undefined}
            />
          );
        }
        case "listing": {
          const { shopId, product } = item.listing;
          return (
            <ListingRow
              listing={item.listing}
              onPress={() =>
                router.push(`/(app)/shop/seller/product-editor?shopId=${shopId}&productId=${product.id}` as never)}
            />
          );
        }
      }
    },
    [router, posts, feedApi.vote, updatePoll, closePoll, deletePost],
  );

  const keyExtractor = useCallback((r: ProfileRow) => r.key, []);

  const onRefresh = useCallback(() => {
    loadCounts();
    active.refresh();
  }, [loadCounts, active]);

  // A failed next page retries that page; anything else reloads the tab.
  const retry = active.items.length > 0 && active.hasMore && active.token != null ? active.loadMore : active.refresh;

  // ---- header -----------------------------------------------------------
  const openPeople = () => router.push("/(app)/people" as never);

  const invite = () => {
    void Share.share({
      message: activeCommunity
        ? `Join me in ${activeCommunity.communityName} on Diasporum.\n${inviteShareUrl(activeCommunity.communityId)}`
        : `Join me on Diasporum.\n${inviteShareUrl()}`,
    }).catch(() => {});
  };

  const shareProfile = () => {
    if (!session?.me) return;
    const who = profile?.username ? `@${profile.username}` : (profile?.displayName ?? "me");
    void Share.share({
      message: `Find ${who} on Diasporum.\ndiasporummobile://people/${session.me.id}`,
    }).catch(() => {});
  };

  const header = (
    <View>
      <ProfileActionsBar
        onSwitchCommunity={openCommunity}
        onInvite={invite}
        onSettings={() => router.push("/(app)/settings" as never)}
      />
      <ProfileHeader
        userId={session?.me?.id ?? null}
        displayName={profile?.displayName ?? null}
        username={profile?.username ?? null}
        bio={profile?.bio ?? null}
        city={profile?.city ?? null}
        originCountry={originCountry}
        currentCountry={currentCountry}
        communityName={activeCommunity?.communityName ?? null}
        avatarMediaId={profile?.avatarMediaId ?? null}
        planName={subscription?.active ? subscription.planName : null}
        posts={posts.total}
        followers={social.followers}
        following={social.following}
        onAvatarPress={() => router.push("/(app)/profile/edit")}
        onPeople={openPeople}
        onEdit={() => router.push("/(app)/profile/edit")}
        onShare={shareProfile}
      />
      <SubscriptionEntryCard summary={subscription} onPress={() => router.push("/(app)/billing" as never)} />
      <ProfileCommunities
        communities={communities}
        memberCounts={memberCounts}
        onOpen={(id) => router.push(`/(app)/community/${id}` as never)}
        onDiscover={() => router.push("/(app)/(tabs)/discover" as never)}
      />
      <ProfileTabs active={activeTab} onSelect={setActiveTab} />
    </View>
  );

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <FlatList
          data={rows}
          renderItem={renderRow}
          keyExtractor={keyExtractor}
          ListHeaderComponent={header}
          onEndReached={active.loadMore}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl
              refreshing={active.refreshing}
              onRefresh={onRefresh}
              tintColor={theme.brand}
              colors={[theme.brand]}
            />
          }
          ListEmptyComponent={
            // Error first: a failed first load never sets `loaded`, so the
            // skeleton would otherwise spin forever instead of offering a retry.
            active.error && !active.loading ? (
              <StateView
                icon="cloud-offline-outline"
                tone="error"
                title={`Couldn't load your ${tabDef.label.toLowerCase()}`}
                body={active.error}
                actionLabel="Try again"
                actionIcon="refresh"
                onAction={active.refresh}
                style={styles.state}
              />
            ) : !active.loaded || active.loading ? (
              <RowSkeleton rows={3} avatarSize={40} label="Loading content" />
            ) : (
              <StateView
                icon={tabDef.icon}
                tone="primary"
                title={tabDef.emptyTitle}
                body={tabDef.emptyMessage}
                actionLabel={tabDef.createLabel}
                actionIcon={tabDef.createLabel ? "add" : undefined}
                onAction={tabDef.createRoute ? () => router.push(tabDef.createRoute as never) : undefined}
                style={styles.state}
              />
            )
          }
          ListFooterComponent={
            active.loadingMore ? (
              <ActivityIndicator style={styles.footer} color={theme.brand} />
            ) : active.error && rows.length > 0 ? (
              <StateView
                icon="cloud-offline-outline"
                tone="error"
                title="Couldn't load more"
                body={active.error}
                actionLabel="Try again"
                actionIcon="refresh"
                onAction={retry}
                style={styles.footerState}
              />
            ) : (
              <View style={styles.footer} />
            )
          }
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingBottom: Spacing.six },
  state: { paddingTop: Spacing.five, paddingBottom: Spacing.four },
  footerState: { paddingTop: Spacing.three, paddingBottom: Spacing.four },
  footer: { paddingVertical: Spacing.four },
});
