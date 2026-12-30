/**
 * PersonProfileScreen — another member's profile: identity, follower /
 * following counts, relationship badge (Follows you; mutual follows read "Friends"), Follow /
 * Follow back / Following, Message, Block / Unblock, and their posts.
 * A person who blocked the viewer (or a missing account) shows as
 * unavailable; a person the viewer blocked shows only an Unblock action.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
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
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ApiError } from "@/core/api/api-error";
import { safeBack } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import { Avatar } from "@/features/feed/components/avatar";
import { PostItem } from "@/features/feed/components/post-item";
import type { FeedItem } from "@/features/feed/types/feed-types";
import { openPostDetail } from "@/features/feed/utils/post-detail-seed";
import { useTheme } from "@/hooks/use-theme";
import { PremiumBadge } from "@/shared/components/social/premium-badge";
import { RowSkeleton, StateView } from "@/shared/components/screen-states";

import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { displayNameOf, FollowButton } from "../components/person-row";
import { useAuthorPosts } from "../hooks/use-author-posts";
import { useRelationships } from "../hooks/use-relationships";
import { createPeopleApi, type PersonProfile } from "../services/people-api";
import { appAlert } from "@/shared/components/alert-host";

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.stat} accessibilityLabel={`${value} ${label}`}>
      <ThemedText style={styles.statValue}>{value}</ThemedText>
      <ThemedText style={styles.statLabel} themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

export default function PersonProfileScreen() {
  
  const theme = useTheme();
  const params = useLocalSearchParams<{ userId: string }>();
  const userId = String(params.userId ?? "");
  const { apiClient, session } = useSession();
  const api = useMemo(() => createPeopleApi(apiClient), [apiClient]);
  const relations = useRelationships();
  const { rels, busy, messaging, set: setRel, toggleFollow, message } = relations;
  const isMe = userId === session?.me.id;

  const [profile, setProfile] = useState<PersonProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<{ missing: boolean; message: string } | null>(null);
  const [blockBusy, setBlockBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const p = await api.profile(userId);
      setProfile(p);
      setRel(userId, p.relationship);
      setError(null);
    } catch (err) {
      const missing = ApiError.isApiError(err) && err.isNotFound;
      setError({
        missing,
        message: ApiError.isApiError(err) ? err.userMessage : "Couldn't load this profile.",
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, setRel, userId]);

  useEffect(() => {
    if (isMe) {
      router.replace("/(app)/(tabs)/profile" as never);
      return;
    }
    void Promise.resolve().then(load);
  }, [isMe, load]);

  const rel = rels.get(userId) ?? profile?.relationship;
  const blocked = rel?.blockedByMe ?? false;
  const posts = useAuthorPosts(userId, !!profile && !blocked);
  const name = profile ? displayNameOf(profile.profile) : "";

  // Follower count follows the optimistic follow state.
  const followerCount = profile
    ? profile.followerCount
      + (rel?.following && !profile.relationship.following ? 1 : 0)
      - (!rel?.following && profile.relationship.following ? 1 : 0)
    : 0;

  const refresh = useCallback(() => {
    setRefreshing(true);
    void load();
    void posts.reload();
  }, [load, posts]);

  const toggleBlock = useCallback(() => {
    if (!profile) return;
    const run = async () => {
      setBlockBusy(true);
      try {
        if (blocked) {
          await api.unblock(userId);
          setRel(userId, { blockedByMe: false });
        } else {
          await api.block(userId);
          // Blocking severs follow edges in both directions.
          setRel(userId, { blockedByMe: true, following: false, followedBy: false });
        }
        void load();
      } catch (err) {
        appAlert("Something went wrong", ApiError.isApiError(err) ? err.userMessage : "Please try again.");
      } finally {
        setBlockBusy(false);
      }
    };
    if (blocked) {
      void run();
      return;
    }
    appAlert(
      `Block ${name}?`,
      "They won't be able to follow or message you, and you won't see each other's posts.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Block", style: "destructive", onPress: () => void run() },
      ],
    );
  }, [api, blocked, load, name, profile, setRel, userId]);

  const renderPost = useCallback(
    ({ item }: { item: FeedItem }) => (
      <PostItem
        item={item}
        onPress={() => openPostDetail(router, item)}
        onComment={() => openPostDetail(router, item)}
        onReact={(r) => void posts.react(item.sourceId, r)}
        onSave={() => void posts.toggleSave(item.sourceId)}
      />
    ),
    [posts],
  );

  const header = profile ? (
    <View style={[styles.card, { borderBottomColor: theme.border }]}>
      <View style={styles.identity}>
        <Avatar
          name={name}
          mediaId={blocked ? null : profile.profile.avatarMediaId}
          userId={userId}
          size={84}
        />
        <View style={styles.stats}>
          <Stat value={followerCount} label={followerCount === 1 ? "Follower" : "Followers"} />
          <Stat value={profile.followingCount} label="Following" />
        </View>
      </View>
      <View style={styles.nameRow}>
        <ThemedText style={styles.name} numberOfLines={2}>
          {name}
        </ThemedText>
        {profile.premiumBadge ? <PremiumBadge size={16} /> : null}
        {rel?.followedBy && !rel.following ? (
          <View style={[styles.chip, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText style={[styles.chipText, { color: theme.textSecondary }]}>Follows you</ThemedText>
          </View>
        ) : null}
      </View>
      <ThemedText style={styles.handle} themeColor="textSecondary">
        @{profile.profile.username}
      </ThemedText>
      {profile.profile.bio && !blocked ? (
        <ThemedText style={styles.bio}>{profile.profile.bio}</ThemedText>
      ) : null}

      {blocked ? (
        <View style={[styles.blockedNote, { backgroundColor: theme.errorSurface }]}>
          <Ionicons name="ban-outline" size={18} color={theme.error} />
          <ThemedText style={[styles.blockedText, { color: theme.error }]}>
            You blocked {name}. Unblock to follow, message or see their posts.
          </ThemedText>
        </View>
      ) : (
        <View style={styles.actions}>
          <View style={styles.flex}>
            <FollowButton
              rel={rel}
              busy={busy.has(userId)}
              name={name}
              onPress={() => void toggleFollow(userId, name)}
            />
          </View>
          <Pressable
            onPress={() => void message(userId)}
            disabled={messaging === userId}
            style={({ pressed }) => [
              styles.messageBtn,
              { borderColor: theme.border, backgroundColor: theme.backgroundElement },
              (pressed || messaging === userId) && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Message ${name}`}
          >
            {messaging === userId ? (
              <ActivityIndicator size="small" color={theme.text} />
            ) : (
              <>
                <Ionicons name="chatbubble-ellipses-outline" size={17} color={theme.text} />
                <ThemedText style={styles.messageText}>Message</ThemedText>
              </>
            )}
          </Pressable>
        </View>
      )}
      {!blocked ? (
        <ThemedText style={styles.sectionTitle}>Posts</ThemedText>
      ) : null}
    </View>
  ) : null;

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <View style={styles.topBar}>
          <Pressable
            onPress={safeBack}
            hitSlop={8}
            style={[styles.circle, { backgroundColor: theme.backgroundElement }]}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={styles.topTitle} numberOfLines={1} accessibilityRole="header">
            {profile ? `@${profile.profile.username}` : "Profile"}
          </ThemedText>
          {profile ? (
            <Pressable
              onPress={toggleBlock}
              disabled={blockBusy}
              hitSlop={8}
              style={({ pressed }) => [
                styles.circle,
                { backgroundColor: theme.backgroundElement },
                (pressed || blockBusy) && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={blocked ? `Unblock ${name}` : `Block ${name}`}
            >
              <Ionicons name={blocked ? "lock-open-outline" : "ban-outline"} size={20} color={theme.text} />
            </Pressable>
          ) : (
            <View style={styles.circle} />
          )}
        </View>

        {loading ? (
          <RowSkeleton rows={4} avatarSize={64} label="Loading profile" />
        ) : error ? (
          <StateView
            icon={error.missing ? "person-remove-outline" : "cloud-offline-outline"}
            tone={error.missing ? "neutral" : "error"}
            title={error.missing ? "This account isn't available" : "Couldn't load this profile"}
            body={error.missing ? "It may have been removed or isn't visible to you." : error.message}
            actionLabel={error.missing ? undefined : "Try again"}
            actionIcon="refresh"
            onAction={error.missing ? undefined : () => { setLoading(true); void load(); }}
          />
        ) : (
          <FlatList
            data={blocked ? [] : posts.items}
            keyExtractor={(i) => i.itemId}
            renderItem={renderPost}
            ListHeaderComponent={header ?? undefined}
            onEndReached={posts.loadMore}
            onEndReachedThreshold={0.4}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refresh}
                tintColor={theme.brand}
                colors={[theme.brand]}
              />
            }
            ListEmptyComponent={
              blocked ? undefined : posts.loading ? (
                <ActivityIndicator style={styles.footer} color={theme.brand} />
              ) : posts.error ? (
                <StateView
                  icon="cloud-offline-outline"
                  tone="error"
                  title="Couldn't load posts"
                  body={posts.error}
                  actionLabel="Try again"
                  onAction={() => void posts.reload()}
                />
              ) : (
                <StateView
                  icon="document-text-outline"
                  title="No posts yet"
                  body={`When ${name} posts in a community you can see, it shows up here.`}
                />
              )
            }
            ListFooterComponent={
              posts.loading && posts.items.length > 0 ? (
                <ActivityIndicator style={styles.footer} color={theme.brand} />
              ) : <View style={styles.footer} />
            }
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  circle: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: { flex: 1, fontSize: 17, fontWeight: "700", textAlign: "center" },
  card: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.one,
  },
  identity: { flexDirection: "row", alignItems: "center", gap: Spacing.four },
  stats: { flex: 1, flexDirection: "row", justifyContent: "space-around" },
  stat: { alignItems: "center" },
  statValue: { fontSize: 18, lineHeight: 24, fontWeight: "800" },
  statLabel: { fontSize: 12, lineHeight: 16 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two, marginTop: Spacing.three },
  name: { fontSize: 20, lineHeight: 26, fontWeight: "800", flexShrink: 1 },
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  chipText: { fontSize: 11, lineHeight: 14, fontWeight: "700" },
  handle: { fontSize: 14, lineHeight: 19 },
  bio: { fontSize: 15, lineHeight: 22, marginTop: Spacing.two },
  actions: { flexDirection: "row", gap: Spacing.two, marginTop: Spacing.three },
  messageBtn: {
    flex: 1,
    height: 38,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  messageText: { fontSize: 13, fontWeight: "700" },
  blockedNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.three,
    marginBottom: Spacing.three,
  },
  blockedText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  sectionTitle: { fontSize: 15, fontWeight: "700", marginTop: Spacing.four, marginBottom: Spacing.two },
  pressed: { opacity: 0.6 },
  footer: { padding: Spacing.four },
});
