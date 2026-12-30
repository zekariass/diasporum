/**
 * SponsoredPostActions — like / comment / share / save row for any post-backed
 * ad: a boosted feed post or a dedicated creative's hidden backing post.
 *
 * Engagement runs against the real feed post via the feed API, so counts stay
 * in sync with the feed and the post detail screen (the feed-api methods also
 * publish feed-updates for any mounted copy of the same post). Polls keep the
 * share/save-only treatment they get in the feed.
 */

import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, Share, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { postShareUrl } from "@/core/linking/share-links";
import { useSession } from "@/core/session/session-provider";
import {
  TranslateGlyph,
  translateButtonProps,
} from "@/features/feed/components/translation-status";
import type { PostTranslation } from "@/features/feed/hooks/use-post-translation";
import { createFeedApi } from "@/features/feed/services/feed-api";
import { openPostDetail } from "@/features/feed/utils/post-detail-seed";
import type {
  FeedItem,
  MediaAttachment,
  PostRow,
  ReactionKey,
} from "@/features/feed/types/feed-types";
import { useTheme } from "@/hooks/use-theme";

import { BorderRadius, Spacing } from "@/shared/theme/spacing";


function compact(n: number): string {
  if (n <= 0) return "";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

export function SponsoredPostActions({
  postId,
  variant = "card",
  translate,
}: {
  postId: string;
  /** "post" matches PostItem's action row (inside the content column, no divider). */
  variant?: "card" | "post";
  /**
   * Translate button for the backing post body, in PostItem's position
   * (between share and save) — omitted when the slot can't translate.
   */
  translate?: PostTranslation;
}) {
  const theme = useTheme();
  const { apiClient } = useSession();
  const feedApi = useMemo(() => createFeedApi(apiClient), [apiClient]);
  const [post, setPost] = useState<PostRow | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [media, setMedia] = useState<MediaAttachment[]>([]);
  const [reaction, setReaction] = useState<ReactionKey | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    feedApi
      .getPost(postId)
      .then((d) => {
        if (cancelled) return;
        setPost(d.post);
        setTags(d.tags);
        setMedia(d.media);
        setReaction(d.viewerReaction);
        setSaved(d.saved);
      })
      .catch(() => {}); // the card still opens the destination; hide the row
    return () => {
      cancelled = true;
    };
  }, [feedApi, postId]);

  // A row loaded for a previous postId is never shown for the new one.
  if (!post || post.id !== postId) return null;
  const isPoll = post.postType === "POLL";
  const asPost = variant === "post";

  const like = () => {
    const was = reaction;
    const wasCount = post.reactionCount;
    setReaction(was ? null : "LIKE");
    setPost({ ...post, reactionCount: Math.max(0, wasCount + (was ? -1 : 1)) });
    void (was ? feedApi.unreact(postId) : feedApi.react(postId, "LIKE")).catch(() => {
      setReaction(was);
      setPost((p) => (p ? { ...p, reactionCount: wasCount } : p));
    });
  };

  const openPost = () => {
    const item: FeedItem = {
      itemId: `FEED_POST:${post.id}`,
      contentType: post.postType,
      sourceModule: "feed",
      sourceId: post.id,
      author: null,
      communityId: post.communityId,
      publishedAt: post.publishedAt,
      title: post.title,
      body: post.body,
      mediaIds: media.map((m) => m.id),
      media,
      tags,
      commentCount: post.commentCount,
      reactionCount: post.reactionCount,
      shareCount: post.shareCount,
      viewerReaction: reaction,
      viewed: true,
      saved,
      payload: {},
      targetMode: post.targetMode,
      targetCommunityIds: [],
      ctaLabel: post.ctaLabel,
      ctaUrl: post.ctaUrl,
    };
    openPostDetail(router, item);
  };

  const share = () => {
    void feedApi
      .sharePost(postId, "SYSTEM_SHARE")
      .then((res) => setPost((p) => (p ? { ...p, shareCount: res.shareCount } : p)))
      .catch(() => {});
    const link = postShareUrl(postId);
    void Share.share({
      message: post.body
        ? `${post.body.slice(0, 140)}\n${link}`
        : `Check this out on Diasporum\n${link}`,
    });
  };

  const toggleSave = () => {
    const was = saved;
    setSaved(!was);
    void (was ? feedApi.unsave(postId) : feedApi.save(postId)).catch(() => setSaved(was));
  };

  return (
    <View
      style={[
        styles.actions,
        asPost ? styles.postActions : { borderTopColor: theme.border },
      ]}
    >
      {!isPoll ? (
        <>
          <Pressable
            onPress={like}
            style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={reaction ? "Unlike" : "Like"}
          >
            <Ionicons
              name={reaction ? "heart" : "heart-outline"}
              size={asPost ? 20 : 21}
              color={reaction ? theme.like : theme.textSecondary}
            />
            <ThemedText
              style={[styles.count, { color: reaction ? theme.like : theme.textSecondary }]}
            >
              {compact(post.reactionCount)}
            </ThemedText>
          </Pressable>

          <Pressable
            onPress={openPost}
            style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`${post.commentCount} replies`}
          >
            <Ionicons
              name="chatbubble-outline"
              size={20}
              color={theme.textSecondary}
            />
            <ThemedText style={[styles.count, { color: theme.textSecondary }]}>
              {compact(post.commentCount)}
            </ThemedText>
          </Pressable>
        </>
      ) : null}

      <Pressable
        onPress={share}
        style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Share post"
      >
        <Ionicons name="paper-plane-outline" size={20} color={theme.textSecondary} />
        <ThemedText style={[styles.count, { color: theme.textSecondary }]}>
          {isPoll ? "Share" : compact(post.shareCount)}
        </ThemedText>
      </Pressable>

      {translate && post.body && !isPoll && asPost ? (
        // Ghost icon, as in PostItem's action row.
        <Pressable
          {...translateButtonProps(translate)}
          style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
          hitSlop={8}
        >
          <TranslateGlyph tx={translate} />
        </Pressable>
      ) : translate && post.body && !isPoll ? (
        // Branded pill on marketplace cards: primarySurface at rest, solid
        // primary while a translation is shown.
        <Pressable
          {...translateButtonProps(translate)}
          style={({ pressed }) => [
            styles.action,
            styles.translateAction,
            {
              backgroundColor:
                translate.phase === "translated" ? theme.brand : theme.brandSubtle,
            },
            pressed && styles.actionPressed,
          ]}
          hitSlop={8}
        >
          {translate.busy ? (
            <ActivityIndicator size="small" color={theme.brand} />
          ) : (
            <Ionicons
              name="language"
              size={18}
              color={translate.phase === "translated" ? theme.textOnBrand : theme.brand}
            />
          )}
          <ThemedText
            style={[
              styles.count,
              { color: translate.phase === "translated" ? theme.textOnBrand : theme.brand },
            ]}
          >
            Translate
          </ThemedText>
        </Pressable>
      ) : null}

      <Pressable
        onPress={toggleSave}
        style={({ pressed }) => [
          styles.action,
          styles.saveAction,
          pressed && styles.actionPressed,
        ]}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={saved ? "Unsave post" : "Save post"}
      >
        <Ionicons
          name={saved ? "bookmark" : "bookmark-outline"}
          size={20}
          color={saved ? theme.brand : theme.textSecondary}
        />
        {isPoll ? (
          <ThemedText
            style={[styles.count, { color: saved ? theme.brand : theme.textSecondary }]}
          >
            {saved ? "Saved" : "Save"}
          </ThemedText>
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 20,
    marginTop: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one + 2,
    paddingBottom: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 4,
    borderRadius: BorderRadius.full,
  },
  // Mirrors PostItem's `translateAction` — the pill reads as a button, not a
  // ghost icon like the other actions.
  translateAction: { gap: 5, paddingHorizontal: 10 },
  // Mirrors PostItem's `actions` row inside the content column.
  postActions: {
    gap: 16,
    marginTop: 0,
    paddingHorizontal: 0,
    paddingTop: 0,
    paddingBottom: 0,
    borderTopWidth: 0,
  },
  saveAction: { marginLeft: "auto" },
  actionPressed: { opacity: 0.55 },
  count: { fontSize: 13, fontWeight: "600", lineHeight: 18 },
});
