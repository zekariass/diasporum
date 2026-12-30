/**
 * PostDetailScreen — the post in the same thread layout as the Home feed, the
 * replies as thread rows under an "N replies" divider, and the reply composer
 * pinned at the bottom.
 * Also rendered as the comments sheet (`commentsOnly`) on Reels.
 * Route: /(app)/posts/[id]
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Linking,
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
import { AppStatusBar } from "@/shared/components/app-status-bar";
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
import { BorderRadius, Elevation, Spacing } from "@/shared/theme/spacing";
import { SocialLayout, TextStyles } from "@/shared/theme/text-styles";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { PollCard } from "../components/poll-card";
import { PostMedia } from "../components/post-item";
import { HashtagText } from "../components/hashtag-text";
import { Avatar } from "../components/avatar";
import { CommentItem } from "../components/post-detail/comment-item";
import { DetailActionBar } from "../components/post-detail/detail-action-bar";
import { ReplyComposer } from "../components/post-detail/reply-composer";
import { TranslationSheet, TranslationStatus } from "../components/translation-status";
import { usePostTranslation } from "../hooks/use-post-translation";
import { consumePostDetailSeed } from "../utils/post-detail-seed";
import { publishFeedUpdate } from "../utils/feed-updates";
import { appAlert } from "@/shared/components/alert-host";
import { PremiumBadge } from "@/shared/components/social/premium-badge";
import { PostStatsBanner } from "@/features/ads/components/post-stats-banner";
import { useNow } from "@/hooks/use-now";
import { CategoryBadge, showsCategoryBadge } from "@/shared/components/social/category-badge";
import { postShareUrl } from "@/core/linking/share-links";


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
  const now = useNow();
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
  const [categoryName, setCategoryName] = useState<string | null>(seed?.categoryName ?? null);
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
  const tx = usePostTranslation(id ?? "", post?.body ?? null, post?.title ?? null);

  // Post options (···) dropdown — anchored to the nav button like the card's.
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const moreRef = useRef<React.ComponentRef<typeof View>>(null);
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
      setCategoryName(p.categoryName ?? null);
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
    const link = postShareUrl(post.id);
    void Share.share({
      message: post.body
        ? `${post.body.slice(0, 140)}\n${link}`
        : `Check this out on Diasporum\n${link}`,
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
    appAlert("Delete comment?", "This can't be undone.", [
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
    <View style={styles.navBar}>
      <RoundIconButton
        icon={commentsOnly ? "close" : "chevron-back"}
        label={commentsOnly ? "Close comments" : "Back"}
        variant={commentsOnly ? undefined : "raised"}
        onPress={() => (onClose ? onClose() : safeBack())}
      />
      <ThemedText style={[TextStyles.title, styles.navTitle]} accessibilityRole="header" numberOfLines={1}>
        {commentsOnly ? "Comments" : "Post"}
      </ThemedText>
      {commentsOnly || !post ? null : (
        // Wrapped so the dropdown can anchor to the button's window position.
        <View ref={moreRef} collapsable={false}>
          <RoundIconButton
            icon="ellipsis-horizontal"
            label="Post options"
            onPress={() => (menuOpen ? closeMenu() : openMenu())}
            variant="raised"
          />
        </View>
      )}
    </View>
  );

  if (loading || error || !post) {
    return (
      <ThemedView style={styles.root}>
        {!commentsOnly && <AppStatusBar />}
        <SafeAreaView
          style={styles.root}
          edges={commentsOnly ? ["bottom"] : ["top", "bottom"]}
        >
          {navBar}
          {loading ? (
            <RowSkeleton rows={4} avatarSize={commentsOnly ? 34 : 42} label="Loading post" />
          ) : unavailable ? (
            <StateView
              icon="eye-off-outline"
              title="This post isn't available"
              body="It may have been deleted, or it was shared in a community you're not part of."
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
  const replyCount = Math.max(post.commentCount, comments.length);

  const postCard = (
    <View>
      {/* Same thread structure as the Home feed: avatar column on the left,
          name · time · category on one line, then the post and its actions. */}
      <View style={styles.postRow}>
        <View style={styles.avatarCol}>
          <Pressable
            onPress={() => openProfile(post.authorId)}
            disabled={post.authorId === session?.me.id}
            accessibilityRole="link"
            accessibilityLabel={`View ${authorName}'s profile`}
          >
            <Avatar
              name={authorName}
              mediaId={author?.avatarMediaId}
              userId={post.authorId}
              size={SocialLayout.avatarFeed}
            />
          </Pressable>
        </View>
        <View style={styles.postBody}>
          <View style={styles.postHeader}>
            <ThemedText style={styles.identity} numberOfLines={1}>
              <ThemedText style={TextStyles.name}>{authorName}</ThemedText>
              {author?.premiumBadge ? <> <PremiumBadge /></> : null}
              <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                {`  ${timeAgo(post.publishedAt, now)}${post.sponsored ? " · Sponsored" : ""}`}
              </ThemedText>
            </ThemedText>
            {showsCategoryBadge(categoryName) ? (
              <View style={styles.pill}>
                <CategoryBadge name={categoryName} />
              </View>
            ) : null}
          </View>
          {tx.shownTitle ? (
            <ThemedText style={[TextStyles.headline, styles.postTitle]}>{tx.shownTitle}</ThemedText>
          ) : null}
          {tx.shownBody && !poll ? <HashtagText body={tx.shownBody} style={TextStyles.postBody} /> : null}
          {!poll ? <TranslationStatus tx={tx} /> : null}
          {poll ? <PollCard poll={poll} onVote={feedApi.vote} onChange={setPoll} /> : null}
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
                  <ThemedText style={TextStyles.labelSmall} themeColor="textBrand">
                    #{t}
                  </ThemedText>
                </Pressable>
              ))}
            </View>
          )}

          {post.ctaUrl && post.ctaLabel ? (
            <Pressable
              onPress={() => Linking.openURL(post.ctaUrl!).catch(() => {})}
              accessibilityRole="button"
              accessibilityLabel={post.ctaLabel}
              style={[styles.ctaButton, { borderColor: theme.brand }]}
            >
              <ThemedText style={TextStyles.buttonSmall} themeColor="textBrand">
                {post.ctaLabel}
              </ThemedText>
              <Ionicons name="open-outline" size={14} color={theme.textBrand} />
            </Pressable>
          ) : null}

          <DetailActionBar
            liked={!!viewerReaction}
            reactionCount={reactionCount}
            commentCount={post.commentCount}
            shareCount={shareCount}
            saved={saved}
            tx={post.body && !poll ? tx : null}
            onLike={() => void toggleReact()}
            onComments={() => inputRef.current?.focus()}
            onShare={() => void share()}
            onSave={() => void toggleSave()}
          />

          {post.authorId === session?.me.id ? (
            <PostStatsBanner
              postId={post.id}
              postTitle={post.title ?? undefined}
              reactionCount={reactionCount}
              commentCount={post.commentCount}
              shareCount={shareCount}
              canBoost={!poll && post.status === "PUBLISHED"}
            />
          ) : null}
        </View>
      </View>

      {comments.length > 0 ? (
        <ThemedText
          style={[TextStyles.labelSmall, styles.repliesHeading, { borderColor: theme.borderSubtle }]}
          themeColor="textSecondary"
          accessibilityRole="header"
        >
          {replyCount === 1 ? "1 reply" : `${replyCount} replies`}
        </ThemedText>
      ) : null}
    </View>
  );

  return (
    <ThemedView style={[styles.root, !commentsOnly && { backgroundColor: theme.surface }]}>
      {!commentsOnly && <AppStatusBar />}
      <SafeAreaView
        style={styles.root}
        edges={commentsOnly ? ["bottom"] : ["top", "bottom"]}
      >
        {navBar}

        <KeyboardAvoidingView
          style={styles.root}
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
            contentContainerStyle={styles.listContent}
            ListFooterComponent={
              pageError ? (
                <Pressable
                  onPress={loadMoreComments}
                  style={styles.noCommentsWrap}
                  accessibilityRole="button"
                  accessibilityLabel="Retry comments"
                >
                  <ThemedText style={TextStyles.secondary}>{pageError}</ThemedText>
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
            ListHeaderComponent={commentsOnly ? undefined : postCard}
            renderItem={({ item: c, index }) => (
              <CommentItem
                comment={c}
                divider={index > 0 && !c.parentCommentId}
                isReply={!!c.parentCommentId}
                author={authorOf(c.authorId)}
                authorName={nameOf(c.authorId)}
                isOwn={c.authorId === session?.me.id}
                onReply={() => {
                  setReplyTo(c);
                  inputRef.current?.focus();
                }}
                onDelete={() => confirmDeleteComment(c)}
                onOpenAuthor={() => openProfile(c.authorId)}
              />
            )}
            ListEmptyComponent={
              commentsLoading ? (
                <RowSkeleton rows={3} avatarSize={SocialLayout.avatarReply} label="Loading comments" />
              ) : (
                <View style={styles.noCommentsWrap}>
                  <Ionicons name="chatbubble-ellipses-outline" size={34} color={theme.textSecondary} />
                  <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                    No replies yet. Be the first.
                  </ThemedText>
                </View>
              )
            }
            showsVerticalScrollIndicator={false}
          />

          <ReplyComposer
            inputRef={inputRef}
            me={{
              id: session?.me.id ?? null,
              name: session?.profile?.displayName ?? null,
              avatarMediaId: session?.profile?.avatarMediaId ?? null,
            }}
            value={body}
            onChangeText={setBody}
            onSubmit={() => void handleSubmit()}
            enabled={post.commentsEnabled}
            submitting={submitting}
            replyingTo={replyTo ? nameOf(replyTo.authorId) : null}
            onCancelReply={() => setReplyTo(null)}
            error={submitError}
          />

          {/* Post options (···) — anchored dropdown like the feed card's. */}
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
                Elevation[2],
                {
                  backgroundColor: theme.surfaceRaised,
                  borderColor: theme.borderSubtle,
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
                accessibilityRole="button"
                accessibilityLabel={saved ? "Unsave post" : "Save post"}
              >
                <Ionicons
                  name={saved ? "bookmark" : "bookmark-outline"}
                  size={18}
                  color={saved ? theme.brand : theme.textPrimary}
                />
                <ThemedText style={TextStyles.body} themeColor={saved ? "textBrand" : "textPrimary"}>
                  {saved ? "Unsave" : "Save"}
                </ThemedText>
              </Pressable>
            </View>
          </Modal>

          <TranslationSheet tx={tx} />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  navBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two + 4,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  navTitle: { flex: 1 },
  listContent: { paddingBottom: Spacing.four },
  // Mirrors post-item's thread style so the post reads the same as on Home.
  postRow: {
    flexDirection: "row",
    gap: SocialLayout.avatarGap,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: SocialLayout.gutter,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
  },
  avatarCol: { width: SocialLayout.avatarFeed, flexShrink: 0, paddingTop: 1, alignItems: "center" },
  postBody: { flex: 1, minWidth: 0, gap: 8 },
  postHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.two, minHeight: 24 },
  identity: { flex: 1, minWidth: 0 },
  pill: { flexShrink: 1, maxWidth: "40%" },
  postTitle: { marginTop: 2 },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  ctaButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderRadius: BorderRadius.full,
  },
  repliesHeading: {
    paddingHorizontal: SocialLayout.gutter,
    paddingVertical: Spacing.two + 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  noCommentsWrap: {
    alignItems: "center",
    paddingVertical: Spacing.five,
    gap: Spacing.two,
  },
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
});
