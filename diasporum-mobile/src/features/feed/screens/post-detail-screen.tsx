/**
 * PostDetailScreen — original post + comments + reply composer.
 * Route: /(app)/posts/[id]
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Linking,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  Share,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { safeBack } from "@/core/navigation/safe-back";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { RowSkeleton, StateView } from "@/shared/components/screen-states";
import { useSession } from "@/core/session/session-provider";
import { createFeedApi } from "../services/feed-api";
import type {
  CommentRow,
  MediaAttachment,
  Poll,
  PostRow,
  ProfileSummary,
  ReactionKey,
} from "../types/feed-types";
import { timeAgo } from "../utils/time-ago";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import type { ThemeTokens } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { PollCard } from "../components/poll-card";
import { PostMedia } from "../components/post-item";
import { HashtagText } from "../components/hashtag-text";
import { Avatar } from "../components/avatar";
import { LanguagePickerSheet } from "../components/language-picker-sheet";
import { AppAlert } from "@/shared/components/app-alert";
import { usePostTranslation } from "../hooks/use-post-translation";
import { consumePostDetailSeed } from "../utils/post-detail-seed";
import { publishFeedUpdate } from "../utils/feed-updates";


export default function PostDetailScreen({
  postId,
  commentsOnly = false,
  onClose,
  onCommentCountChange,
}: {
  postId?: string;
  commentsOnly?: boolean;
  onClose?: () => void;
  onCommentCountChange?: (id: string, count: number) => void;
} = {}) {
  const styles = useThemedStyles(createStyles);
  const params = useLocalSearchParams<{ id: string }>();
  const id = postId ?? params.id;
  const theme = useTheme();

  const { apiClient, session } = useSession();
  const feedApi = React.useMemo(() => createFeedApi(apiClient), [apiClient]);

  // Seed — instant paint from the feed snapshot; consumed once, then the
  // detail fetch refreshes every field in place (no loading-screen swap).
  const [seed] = useState(() => consumePostDetailSeed(id));
  const [post, setPost] = useState<PostRow | null>(seed?.post ?? null);
  const [tags, setTags] = useState<string[]>(seed?.tags ?? []);
  const [media, setMedia] = useState<MediaAttachment[]>(seed?.media ?? []);
  const [poll, setPoll] = useState<Poll | null>(seed?.poll ?? null);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const commentCursor = useRef<string | undefined>(undefined);
  const [hasMore, setHasMore] = useState(false);
  // Full-screen loader only when nothing was seeded (deep link / direct nav);
  // comments get their own localized spinner so the post paints instantly.
  const [loading, setLoading] = useState(seed == null);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<CommentRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const loadingMore = useRef(false);
  const submittingRef = useRef(false);
  const deleting = useRef(new Set<string>());
  const [pageError, setPageError] = useState<string | null>(null);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const listRef = useRef<FlatList<CommentRow>>(null);

  // Engagement state — seeded from the feed item, then corrected by the fetch
  const [viewerReaction, setViewerReaction] = useState<ReactionKey | null>(
    seed?.viewerReaction ?? null,
  );
  const [reactionCount, setReactionCount] = useState(
    seed?.post.reactionCount ?? 0,
  );
  const [saved, setSaved] = useState(seed?.saved ?? false);
  const [shareCount, setShareCount] = useState(seed?.post.shareCount ?? 0);

  // Translation — same per-post state as the feed card so the language
  // pill, caption and picker behave identically here.
  const tx = usePostTranslation(id ?? "", post?.body ?? null);

  // Post options (···) dropdown — anchored to the nav button like the card's.
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const moreRef = useRef<React.ComponentRef<typeof Pressable>>(null);
  const { width: winW, height: winH } = useWindowDimensions();

  const [authorMap, setAuthorMap] = useState<Map<string, ProfileSummary>>(
    () => new Map(seed?.author ? [[seed.author.id, seed.author]] : []),
  );
  const authorOf = useCallback(
    (userId: string | null | undefined): ProfileSummary | null =>
      (userId ? authorMap.get(userId) : null) ?? null,
    [authorMap],
  );
  const nameOf = useCallback(
    (userId: string) =>
      authorOf(userId)?.displayName ?? authorOf(userId)?.username ?? "Member",
    [authorOf],
  );

  const load = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([
        feedApi.getPost(id),
        feedApi.comments(id),
      ]);
      const loadedPoll =
        p.post.postType === "POLL" ? await feedApi.getPoll(id) : null;
      setPost(p.post);
      setTags(p.tags);
      setMedia(p.media);
      setPoll(loadedPoll);
      setComments(c.items);
      commentCursor.current = c.nextCursor ?? undefined;
      setHasMore(c.nextCursor != null);
      setViewerReaction(p.viewerReaction);
      setReactionCount(p.post.reactionCount);
      setSaved(p.saved);
      setShareCount(p.post.shareCount);
      setError(null);
      setUnavailable(false);
      // Batch-resolve authors in the background — post author may already be
      // seeded; merge rather than replace so seeded data never pops out.
      const allIds = [
        ...new Set([p.post.authorId, ...c.items.map((i) => i.authorId)]),
      ];
      if (allIds.length > 0) {
        feedApi
          .authorSummaries(allIds)
          .then((summaries) =>
            setAuthorMap((prev) => {
              const merged = new Map(prev);
              for (const a of summaries) merged.set(a.id, a);
              return merged;
            }),
          )
          .catch(() => {});
      }
    } catch (err) {
      // 403/404 (deleted/hidden/inaccessible) always surface; transient
      // failures keep seeded content on screen — pull-to-refresh retries.
      const blocking =
        commentsOnly ||
        !seed ||
        !ApiError.isApiError(err) ||
        err.httpStatus === 403 ||
        err.httpStatus === 404;
      if (blocking) {
        setUnavailable(
          ApiError.isApiError(err) &&
            (err.httpStatus === 403 || err.httpStatus === 404),
        );
        setError(
          ApiError.isApiError(err) ? err.userMessage : "Failed to load post.",
        );
      }
    } finally {
      setLoading(false);
      setCommentsLoading(false);
      setRefreshing(false);
    }
  }, [feedApi, id, seed, commentsOnly]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const loadMoreComments = useCallback(async () => {
    if (!hasMore || loadingMore.current) return;
    loadingMore.current = true;
    setPageError(null);
    try {
      const c = await feedApi.comments(id, commentCursor.current);
      setComments((prev) => [
        ...prev,
        ...c.items.filter((i) => !prev.some((e) => e.id === i.id)),
      ]);
      commentCursor.current = c.nextCursor ?? undefined;
      setHasMore(c.nextCursor != null);
      const summaries = await feedApi.authorSummaries([
        ...new Set(c.items.map((i) => i.authorId)),
      ]);
      setAuthorMap(
        (prev) =>
          new Map([...prev, ...summaries.map((a) => [a.id, a] as const)]),
      );
    } catch {
      setPageError("Could not load more comments. Tap to retry.");
    } finally {
      loadingMore.current = false;
    }
  }, [hasMore, feedApi, id]);

  useEffect(() => {
    if (post) {
      onCommentCountChange?.(id, post.commentCount);
      publishFeedUpdate(apiClient, id, (item) => ({
        ...item,
        commentCount: post.commentCount,
      }));
    }
  }, [apiClient, id, post, onCommentCountChange]);

  const bumpCommentCount = useCallback((delta: number) => {
    setPost((p) =>
      p ? { ...p, commentCount: Math.max(0, p.commentCount + delta) } : p,
    );
  }, []);

  async function handleSubmit() {
    const text = body.trim();
    if (!text || submittingRef.current || !post?.commentsEnabled) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await feedApi.comment(id, text, replyTo?.id);
      setComments((prev) => [...prev, created]);
      bumpCommentCount(1);
      setBody("");
      setReplyTo(null);
    } catch (err) {
      setSubmitError(
        ApiError.isApiError(err) ? err.userMessage : "Failed to post comment.",
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const toggleReact = async () => {
    if (!post) return;
    const next = viewerReaction === "LIKE" ? null : ("LIKE" as const);
    const prevReaction = viewerReaction;
    const prevCount = reactionCount;
    setViewerReaction(next);
    setReactionCount(Math.max(0, prevCount + (next ? 1 : -1)));
    try {
      if (next) await feedApi.react(post.id, next);
      else await feedApi.unreact(post.id);
    } catch {
      setViewerReaction(prevReaction);
      setReactionCount(prevCount);
    }
  };

  const toggleSave = async () => {
    if (!post) return;
    const next = !saved;
    setSaved(next);
    try {
      if (next) await feedApi.save(post.id);
      else await feedApi.unsave(post.id);
    } catch {
      setSaved(!next);
    }
  };

  const share = async () => {
    if (!post) return;
    try {
      const res = await feedApi.sharePost(post.id, "SYSTEM_SHARE");
      setShareCount(res.shareCount);
    } catch {
      /* tracking is best-effort — still open the sheet */
    }
    void Share.share({
      message: post.body
        ? post.body.slice(0, 140)
        : "Check this out on Diasporum",
    });
  };

  const closeMenu = () => setMenuOpen(false);
  const openMenu = () => {
    // Same anchoring recipe as the feed card's ⋯ dropdown.
    setMenuPos({ top: Math.max(8, winH * 0.3), left: Math.max(8, winW - 208) });
    setMenuOpen(true);
    moreRef.current?.measureInWindow?.(
      (x: number, y: number, w: number, h: number) => {
        const MENU_W = 200;
        const MENU_H = 80;
        const left = Math.min(Math.max(8, x + w - MENU_W), winW - MENU_W - 8);
        const below = y + h + 4;
        const top = below + MENU_H > winH ? Math.max(8, y - MENU_H - 4) : below;
        setMenuPos({ top, left });
      },
    );
  };

  const openProfile = (userId: string) => {
    if (userId === session?.me.id) return;
    onClose?.();
    router.push(`/(app)/people/${userId}` as never);
  };

  const confirmDeleteComment = (c: CommentRow) =>
    Alert.alert("Delete comment?", "This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => void deleteComment(c),
      },
    ]);

  const deleteComment = async (c: CommentRow) => {
    if (deleting.current.has(c.id)) return;
    deleting.current.add(c.id);
    setSubmitError(null);
    try {
      await feedApi.deleteComment(c.id);
      setComments((prev) => prev.filter((x) => x.id !== c.id));
      bumpCommentCount(-1);
    } catch {
      setSubmitError("Could not delete comment. Please try again.");
    } finally {
      deleting.current.delete(c.id);
    }
  };

  const navBar = (
    <View style={[styles.navBar, { borderBottomColor: theme.border }]}>
      <Pressable
        onPress={() => (onClose ? onClose() : safeBack())}
        hitSlop={8}
        accessibilityLabel={commentsOnly ? "Close comments" : "Back"}
        accessibilityRole="button"
        style={[styles.backCircle, { backgroundColor: theme.backgroundElement }]}
      >
        <Ionicons
          name={commentsOnly ? "close" : "chevron-back"}
          size={20}
          color={theme.text}
        />
      </Pressable>
      <ThemedText style={styles.navTitle}>
        {commentsOnly ? "Comments" : "Post"}
      </ThemedText>
      {commentsOnly || !post ? (
        <View style={styles.navSpacer} />
      ) : (
        <Pressable
          ref={moreRef}
          onPress={() => (menuOpen ? closeMenu() : openMenu())}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Post options"
          style={styles.moreBtn}
        >
          <Ionicons
            name="ellipsis-horizontal"
            size={20}
            color={theme.text}
          />
        </Pressable>
      )}
    </View>
  );

  if (loading || error || !post) {
    return (
      <ThemedView style={styles.root}>
        {!commentsOnly && <StatusBar style="auto" />}
        <SafeAreaView
          style={styles.safeArea}
          edges={commentsOnly ? ["bottom"] : ["top", "bottom"]}
        >
          {navBar}
          {loading ? (
            <RowSkeleton rows={4} avatarSize={commentsOnly ? 34 : 42} label="Loading post" />
          ) : unavailable ? (
            <StateView
              icon="eye-off-outline"
              title="This post isn't available"
              body="It may have been deleted, or you no longer have access to it."
              secondaryLabel={commentsOnly ? undefined : "Go back"}
              onSecondary={commentsOnly ? undefined : () => safeBack()}
            />
          ) : (
            <StateView
              icon="cloud-offline-outline"
              tone="error"
              title="Couldn't load this post"
              body={error ?? "Please try again."}
              actionLabel="Try again"
              actionIcon="refresh"
              onAction={() => {
                setLoading(true);
                void load();
              }}
            />
          )}
        </SafeAreaView>
      </ThemedView>
    );
  }

  const author = authorOf(post.authorId);
  const authorName =
    post.authorId === session?.me.id
      ? (session.profile?.displayName ?? "You")
      : (author?.displayName ?? author?.username ?? "Member");

  const replies = comments.filter(
    (c) =>
      !c.parentCommentId || !comments.some((p) => p.id === c.parentCommentId),
  );
  const childMap = comments.reduce<Record<string, CommentRow[]>>((m, c) => {
    if (c.parentCommentId) (m[c.parentCommentId] ??= []).push(c);
    return m;
  }, {});

  const flatComments = replies.flatMap((r) => [r, ...(childMap[r.id] ?? [])]);

  return (
    <ThemedView style={styles.root}>
      {!commentsOnly && <StatusBar style="auto" />}
      <SafeAreaView
        style={styles.safeArea}
        edges={commentsOnly ? ["bottom"] : ["top", "bottom"]}
      >
        {navBar}

        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          enabled={!commentsOnly}
        >
          <FlatList
            ref={listRef}
            data={flatComments}
            keyExtractor={(c) => c.id}
            onEndReached={() => {
              if (!pageError) void loadMoreComments();
            }}
            keyboardShouldPersistTaps="handled"
            ListFooterComponent={
              pageError ? (
                <Pressable
                  onPress={loadMoreComments}
                  style={styles.noCommentsWrap}
                  accessibilityRole="button"
                  accessibilityLabel="Retry comments"
                >
                  <ThemedText>{pageError}</ThemedText>
                </Pressable>
              ) : undefined
            }
            onEndReachedThreshold={0.3}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void load();
                }}
                tintColor={theme.brand}
              />
            }
            ListHeaderComponent={
              commentsOnly ? undefined : (
                <View
                  style={[
                    styles.postBlock,
                    { borderBottomColor: theme.border },
                  ]}
                >
                  <Pressable
                    style={styles.postHeader}
                    onPress={() => openProfile(post.authorId)}
                    disabled={post.authorId === session?.me.id}
                    accessibilityRole="link"
                    accessibilityLabel={`View ${authorName}'s profile`}
                  >
                    <Avatar
                      name={authorName}
                      mediaId={author?.avatarMediaId}
                      userId={post.authorId}
                      size={52}
                    />
                    <View style={styles.authorCopy}>
                      <ThemedText style={styles.postAuthor} numberOfLines={1}>
                        {authorName}
                      </ThemedText>
                      <ThemedText
                        style={styles.postMeta}
                        themeColor="textSecondary"
                      >
                        {author?.username ? `@${author.username} · ` : ""}
                        {timeAgo(post.publishedAt)}
                      </ThemedText>
                      {post.sponsored ? (
                        <ThemedText
                          style={styles.sponsoredMeta}
                          themeColor="textSecondary"
                        >
                          Sponsored
                        </ThemedText>
                      ) : null}
                    </View>
                  </Pressable>
                  {post.title ? (
                    <ThemedText style={styles.postTitle}>
                      {post.title}
                    </ThemedText>
                  ) : null}
                  {tx.shownBody && !poll ? (
                    <HashtagText body={tx.shownBody} style={styles.postBody} />
                  ) : null}
                  {tx.translation ? (
                    <Pressable
                      onPress={tx.toggleOriginal}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={
                        tx.showOriginal
                          ? `Show ${tx.languageName} translation`
                          : "Show original post"
                      }
                      style={styles.txCaption}
                    >
                      <Ionicons
                        name="language"
                        size={13}
                        color={theme.textSecondary}
                      />
                      <ThemedText
                        style={[
                          styles.txCaptionText,
                          { color: theme.textSecondary },
                        ]}
                      >
                        {tx.showOriginal
                          ? `Show ${tx.languageName} translation`
                          : `Translated to ${tx.languageName} · Show original`}
                      </ThemedText>
                    </Pressable>
                  ) : null}
                  {poll ? (
                    <PollCard
                      poll={poll}
                      onVote={feedApi.vote}
                      onChange={setPoll}
                    />
                  ) : null}
                  {media.length > 0 && <PostMedia media={media} />}
                  {tags.length > 0 && (
                    <View style={styles.tagRow}>
                      {tags.map((t) => (
                        <Pressable
                          key={t}
                          onPress={() =>
                            router.push({
                              pathname: "/(app)/posts/tag/[tag]",
                              params: { tag: t.toLowerCase() },
                            })
                          }
                          accessibilityRole="link"
                          accessibilityLabel={`Hashtag ${t}`}
                        >
                          <ThemedText style={styles.tag}>#{t}</ThemedText>
                        </Pressable>
                      ))}
                    </View>
                  )}

                  {post.ctaUrl && post.ctaLabel ? (
                    <Pressable
                      onPress={() =>
                        Linking.openURL(post.ctaUrl!).catch(() => {})
                      }
                      accessibilityRole="button"
                      accessibilityLabel={post.ctaLabel}
                      style={[styles.ctaButton, { borderColor: theme.primary }]}
                    >
                      <ThemedText
                        style={[styles.ctaButtonText, { color: theme.primary }]}
                      >
                        {post.ctaLabel}
                      </ThemedText>
                      <Ionicons
                        name="open-outline"
                        size={14}
                        color={theme.primary}
                      />
                    </Pressable>
                  ) : null}

                  {/* Action row — like · reply · share · save */}
                  <View
                    style={[styles.actions, { borderTopColor: theme.border }]}
                  >
                    <Pressable
                      onPress={() => void toggleReact()}
                      style={styles.action}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={viewerReaction ? "Unlike" : "Like"}
                    >
                      <Ionicons
                        name={viewerReaction ? "heart" : "heart-outline"}
                        size={23}
                        color={
                          viewerReaction ? theme.like : theme.textSecondary
                        }
                      />
                      {reactionCount > 0 ? (
                        <ThemedText
                          style={[
                            styles.count,
                            viewerReaction && { color: theme.like },
                          ]}
                        >
                          {reactionCount}
                        </ThemedText>
                      ) : null}
                    </Pressable>
                    <View style={styles.actionSpacer} />
                    <Pressable
                      onPress={() => inputRef.current?.focus()}
                      style={styles.action}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Comments"
                    >
                      <Ionicons
                        name="chatbubble-outline"
                        size={21}
                        color={theme.textSecondary}
                      />
                      {post.commentCount > 0 ? (
                        <ThemedText style={styles.count}>
                          {post.commentCount}
                        </ThemedText>
                      ) : null}
                    </Pressable>
                    <View style={styles.actionSpacer} />
                    <Pressable
                      onPress={() => void share()}
                      style={styles.action}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Share post"
                    >
                      <Ionicons
                        name="paper-plane-outline"
                        size={21}
                        color={theme.textSecondary}
                      />
                      {shareCount > 0 ? (
                        <ThemedText style={styles.count}>
                          {shareCount}
                        </ThemedText>
                      ) : null}
                    </Pressable>
                    <View style={styles.actionSpacer} />
                    <Pressable
                      onPress={() => void toggleSave()}
                      style={({ pressed }) => [
                        styles.action,
                        pressed && styles.actionPressed,
                      ]}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={saved ? "Unsave post" : "Save post"}
                    >
                      <Ionicons
                        name={saved ? "bookmark" : "bookmark-outline"}
                        size={21}
                        color={
                          saved ? theme.brand : theme.textSecondary
                        }
                      />
                    </Pressable>
                    {post.body ? (
                      // Ghost icon, same as the feed card.
                      <>
                        <View style={styles.actionSpacer} />
                        <Pressable
                          onPress={tx.openSheet}
                          disabled={tx.busy}
                          style={({ pressed }) => [
                            styles.action,
                            (pressed || tx.busy) && styles.actionPressed,
                          ]}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Translate post"
                        testID="translate-button"
                      >
                        <Ionicons
                          name="language"
                          size={21}
                          color={
                            tx.translation && !tx.showOriginal
                              ? theme.primary
                              : theme.textSecondary
                          }
                        />
                      </Pressable>
                      </>
                    ) : null}
                  </View>

                  {comments.length > 0 && (
                    <ThemedText
                      style={styles.commentsHeader}
                      themeColor="textSecondary"
                    >
                      Replies
                    </ThemedText>
                  )}
                </View>
              )
            }
            renderItem={({ item: c }) => (
              <CommentItem
                comment={c}
                isReply={!!c.parentCommentId}
                hasReplies={!c.parentCommentId && (childMap[c.id]?.length ?? 0) > 0}
                author={authorOf(c.authorId)}
                authorName={nameOf(c.authorId)}
                isOwn={c.authorId === session?.me.id}
                onReply={() => {
                  setReplyTo(c);
                  inputRef.current?.focus();
                }}
                onDelete={() => confirmDeleteComment(c)}
                onOpenAuthor={() => openProfile(c.authorId)}
                theme={theme}
              />
            )}
            ListEmptyComponent={
              commentsLoading ? (
                <RowSkeleton rows={3} avatarSize={34} label="Loading comments" />
              ) : (
                <View style={styles.noCommentsWrap}>
                  <Ionicons
                    name="chatbubble-ellipses-outline"
                    size={34}
                    color={theme.textSecondary}
                  />
                  <ThemedText
                    style={styles.noComments}
                    themeColor="textSecondary"
                  >
                    No replies yet. Be the first.
                  </ThemedText>
                </View>
              )
            }
            showsVerticalScrollIndicator={false}
          />

          <View
            style={[
              styles.composer,
              {
                borderTopColor: theme.border,
                backgroundColor: theme.background,
              },
            ]}
          >
            {replyTo && (
              <View
                style={[
                  styles.replyBar,
                  { backgroundColor: theme.backgroundElement },
                ]}
              >
                <ThemedText
                  style={styles.replyLabel}
                  themeColor="textSecondary"
                >
                  Replying to{" "}
                  <ThemedText style={styles.replyName}>
                    {nameOf(replyTo.authorId)}
                  </ThemedText>
                </ThemedText>
                <Pressable
                  onPress={() => setReplyTo(null)}
                  hitSlop={8}
                  accessibilityLabel="Cancel reply"
                >
                  <Ionicons
                    name="close"
                    size={17}
                    color={theme.textSecondary}
                  />
                </Pressable>
              </View>
            )}
            {submitError && (
              <ThemedText style={styles.submitError}>{submitError}</ThemedText>
            )}
            <View style={styles.composerRow}>
              <TextInput
                ref={inputRef}
                style={[
                  styles.input,
                  {
                    color: theme.text,
                    backgroundColor: theme.backgroundElement,
                  },
                ]}
                placeholder={
                  !post.commentsEnabled
                    ? "Comments are disabled"
                    : replyTo
                      ? "Write a reply…"
                      : "Add a comment…"
                }
                accessibilityLabel="Comment"
                editable={post.commentsEnabled && !submitting}
                placeholderTextColor={theme.textSecondary}
                value={body}
                onChangeText={setBody}
                multiline
                maxLength={2000}
              />
              <Pressable
                onPress={handleSubmit}
                disabled={!body.trim() || submitting || !post.commentsEnabled}
                style={[
                  styles.sendBtn,
                  {
                    backgroundColor:
                      body.trim() && !submitting
                        ? theme.brand
                        : theme.border,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Send comment"
              >
                {submitting ? (
                  <Ionicons
                    name="ellipsis-horizontal"
                    size={18}
                    color={theme.textOnBrand}
                  />
                ) : (
                  <Ionicons name="arrow-up" size={19} color={theme.textOnBrand} />
                )}
              </Pressable>
            </View>
          </View>

          {/* Post options (···) — anchored dropdown like the feed card's.
              Save lives here only, not in the action row. */}
          <Modal
            visible={menuOpen}
            transparent
            animationType="fade"
            statusBarTranslucent
            onRequestClose={closeMenu}
          >
            <Pressable
              style={styles.menuBackdrop}
              onPress={closeMenu}
              accessibilityLabel="Close menu"
            />
            <View
              style={[
                styles.menu,
                {
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.border,
                  top: menuPos.top,
                  left: menuPos.left,
                },
              ]}
            >
              <Pressable
                onPress={() => {
                  closeMenu();
                  void toggleSave();
                }}
                style={styles.menuItem}
                accessibilityLabel={saved ? "Unsave post" : "Save post"}
              >
                <Ionicons
                  name={saved ? "bookmark" : "bookmark-outline"}
                  size={18}
                  color={saved ? theme.brand : theme.text}
                />
                <ThemedText
                  style={[
                    styles.menuText,
                    saved ? { color: theme.brand } : undefined,
                  ]}
                >
                  {saved ? "Unsave" : "Save"}
                </ThemedText>
              </Pressable>
            </View>
          </Modal>

          <LanguagePickerSheet
            visible={tx.sheetOpen}
            languages={tx.languages ?? []}
            selectedCode={tx.selected}
            onSelect={tx.select}
            onClose={tx.closeSheet}
            loading={tx.listLoading}
            error={tx.listError}
            onRetry={tx.loadLanguages}
          />
          <AppAlert {...tx.alertProps} />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

function CommentItem({
  comment,
  isReply,
  hasReplies,
  author,
  authorName,
  isOwn,
  onReply,
  onDelete,
  onOpenAuthor,
  theme,
}: {
  comment: CommentRow;
  isReply: boolean;
  hasReplies: boolean;
  author: ProfileSummary | null;
  authorName: string;
  isOwn: boolean;
  onReply: () => void;
  onDelete: () => void;
  onOpenAuthor: () => void;
  theme: ReturnType<typeof useTheme>;
}) {
  const styles = useThemedStyles(createStyles);
  return (
    <View
      style={[
        styles.comment,
        isReply && styles.replyIndent,
        { borderBottomColor: theme.border },
      ]}
    >
      {/* Connector lines tie parents to their replies — the thread look. */}
      {isReply ? (
        <View
          style={[styles.replyLine, { backgroundColor: theme.border }]}
        />
      ) : null}
      <Pressable
        style={styles.commentAvatarCol}
        onPress={onOpenAuthor}
        disabled={isOwn}
        accessibilityRole="link"
        accessibilityLabel={`View ${authorName}'s profile`}
      >
        <Avatar
          name={authorName}
          mediaId={author?.avatarMediaId}
          userId={comment.authorId}
          size={40}
        />
        {!isReply && hasReplies ? (
          <View
            style={[styles.threadLine, { backgroundColor: theme.border }]}
          />
        ) : null}
      </Pressable>
      <View style={styles.commentBody}>
        <View style={styles.commentMetaRow}>
          <ThemedText style={styles.commentAuthor} numberOfLines={1}>
            {authorName}
          </ThemedText>
          <ThemedText style={styles.commentMeta} themeColor="textSecondary">
            {timeAgo(comment.createdAt)}
          </ThemedText>
        </View>
        <ThemedText style={styles.commentText}>{comment.body}</ThemedText>
        <View style={styles.commentActions}>
          {!isReply && (
            <Pressable
              onPress={onReply}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Reply to comment"
            >
              <ThemedText
                style={[styles.replyAction, { color: theme.brand }]}
              >
                Reply
              </ThemedText>
            </Pressable>
          )}
          {isOwn && (
            <Pressable
              onPress={onDelete}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Delete comment"
            >
              <ThemedText
                style={[styles.replyAction, { color: theme.textSecondary }]}
              >
                Delete
              </ThemedText>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  navBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  navTitle: { fontSize: 17, fontWeight: "700" },
  navSpacer: { flex: 1 },
  postBlock: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  postHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 2,
    marginBottom: Spacing.two,
  },
  authorCopy: { flex: 1, minWidth: 0, gap: 1 },
  postAuthor: { fontSize: 15, fontWeight: "700" },
  postMeta: { fontSize: 13 },
  sponsoredMeta: { fontSize: 12, fontWeight: "600", marginTop: 1 },
  ctaButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 10,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderRadius: BorderRadius.full,
  },
  ctaButtonText: { fontSize: 13, fontWeight: "600" },
  postTitle: { fontSize: 16, fontWeight: "700", marginBottom: 4, marginTop: 4 },
  postBody: { fontSize: 15, lineHeight: 22 },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  tag: { fontSize: 14, fontWeight: "600", color: theme.brand },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: Spacing.three,
    paddingTop: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  // Same adaptive-gap pattern as the feed card: spacers shrink before the
  // actions do as counts widen.
  actionSpacer: { width: 16, flexShrink: 1 },
  action: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28, flexShrink: 0 },
  actionPressed: { opacity: 0.55 },
  txCaption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    marginTop: Spacing.two,
  },
  txCaptionText: { fontSize: 12, lineHeight: 17, fontWeight: "600" },
  moreBtn: { padding: 4 },
  menuBackdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  menu: {
    position: "absolute",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.md,
    paddingVertical: 4,
    minWidth: 190,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  menuText: { fontSize: 15, fontWeight: "500" },
  count: { fontSize: 14, fontWeight: "500" },
  commentsHeader: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginTop: Spacing.three,
  },
  comment: {
    flexDirection: "row",
    gap: Spacing.two + 2,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two + 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  replyIndent: { paddingLeft: Spacing.four + 50 },
  commentAvatarCol: { width: 40, alignItems: "center", alignSelf: "stretch" },
  threadLine: { width: 2, flexGrow: 1, marginTop: 4, borderRadius: 1 },
  replyLine: {
    position: "absolute",
    left: Spacing.four + 19,
    top: 0,
    bottom: 0,
    width: 2,
    borderRadius: 1,
  },
  commentBody: { flex: 1, gap: 3 },
  commentMetaRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: Spacing.two,
  },
  commentAuthor: { fontSize: 14, fontWeight: "700", flexShrink: 1 },
  commentMeta: { fontSize: 12 },
  commentText: { fontSize: 14, lineHeight: 20 },
  commentActions: { flexDirection: "row", gap: Spacing.four, marginTop: 2 },
  replyAction: { fontSize: 12, fontWeight: "600", paddingVertical: 12 },
  noCommentsWrap: {
    alignItems: "center",
    paddingVertical: Spacing.five,
    gap: Spacing.two,
  },
  noComments: { fontSize: 14 },
  composer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: Spacing.two,
  },
  replyBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  replyLabel: { fontSize: 12, fontWeight: "500" },
  replyName: { fontWeight: "700" },
  submitError: {
    fontSize: 12,
    color: theme.danger,
    paddingHorizontal: Spacing.four,
    paddingTop: 4,
  },
  composerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
  },
  input: {
    flex: 1,
    borderRadius: BorderRadius.xl,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 14,
    maxHeight: 100,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
});
