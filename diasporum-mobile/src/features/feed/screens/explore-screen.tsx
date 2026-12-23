/**
 * ExploreScreen — discovery hub: People / Communities / Posts / Reels for the
 * active community, with a client-side search over what is loaded.
 *
 * People reuse the People screen's row (profile on tap, Follow / Follow back,
 * Message) with relationship flags from ONE batched request. Posts keep
 * like/save optimistic with rollback and stay in sync with the post detail
 * screen through feed-updates. Joining a community refreshes the session's
 * memberships and then offers to switch to it.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { NavLeading } from '@/core/navigation/nav-drawer-button';
import { ThemedView } from '@/components/themed-view';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { useTheme } from '@/hooks/use-theme';
import { RowSkeleton, StateView } from '@/shared/components/screen-states';

import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { displayNameOf, PersonRow } from '@/features/people/components/person-row';
import { useRelationships } from '@/features/people/hooks/use-relationships';
import { JoinedSheet } from '@/features/communities/components/joined-sheet';
import { sharesCountry } from '@/features/communities/utils/shared-country';
import { FEATURE_FLAGS } from '@/core/config/feature-flags';
import { createExploreApi } from '../services/explore-api';
import { createFeedApi } from '../services/feed-api';
import type { CommunitySummary, FeedItem, ProfileSummary, ReactionKey } from '../types/feed-types';
import { PostItem } from '../components/post-item';
import { openPostDetail } from '../utils/post-detail-seed';
import { subscribeFeedUpdates } from '../utils/feed-updates';
import { MediaImage } from '../components/media-image';
import { timeAgo } from '../utils/time-ago';
import { blackAlpha } from '@/constants/theme';
import { appAlert } from "@/shared/components/alert-host";

type Cat = 'people' | 'communities' | 'posts' | 'reels';
type IconName = React.ComponentProps<typeof Ionicons>['name'];

const CATS: { key: Cat; label: string; icon: IconName; empty: string; emptyBody: string }[] = [
  { key: 'people', label: 'People', icon: 'people-outline', empty: 'No members yet', emptyBody: 'Members of this community will show up here.' },
  { key: 'communities', label: 'Communities', icon: 'earth-outline', empty: 'No communities to join', emptyBody: "You're already in every community available to you." },
  { key: 'posts', label: 'Posts', icon: 'newspaper-outline', empty: 'No posts yet', emptyBody: 'Posts shared in this community will show up here.' },
  { key: 'reels', label: 'Reels', icon: 'videocam-outline', empty: 'No reels yet', emptyBody: 'Short videos from this community will show up here.' },
];
const VISIBLE_CATS = CATS.filter((c) => c.key !== 'reels' || FEATURE_FLAGS.clips);

export default function ExploreScreen() {
  
  const theme = useTheme();
  const router = useRouter();
  const { apiClient, session, joinCommunity, setActiveCommunity } = useSession();
  const exploreApi = useMemo(() => createExploreApi(apiClient), [apiClient]);
  const feedApi = useMemo(() => createFeedApi(apiClient), [apiClient]);
  const { rels, busy, messaging, load: loadRels, toggleFollow, message } = useRelationships();

  const myId = session?.me.id ?? '';
  const communityId = session?.activeCommunityId ?? '';
  const membersClosed =
    session?.access?.communities?.find((c) => c.communityId === communityId)?.sharesCountry === false;

  const [cat, setCat] = useState<Cat>('people');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [communityName, setCommunityName] = useState('');

  const [people, setPeople] = useState<ProfileSummary[]>([]);
  const [communities, setCommunities] = useState<CommunitySummary[]>([]);
  const [posts, setPosts] = useState<FeedItem[]>([]);
  const [reels, setReels] = useState<FeedItem[]>([]);
  const [joining, setJoining] = useState<string | null>(null);
  const [joined, setJoined] = useState<Set<string>>(new Set());
  const [welcome, setWelcome] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(async () => {
    // Each section degrades independently; the screen only errors when
    // nothing at all could be loaded (offline, session expired, …).
    const failed: { count: number; error: unknown } = { count: 0, error: null };
    const soft = <T,>(p: Promise<T>, fallback: T) =>
      p.catch((e: unknown) => {
        failed.count += 1;
        failed.error = e;
        return fallback;
      });
    const emptyReelPage = { items: [] as FeedItem[], nextCursor: null };
    const [community, members, available, postPage, reelPage] = await Promise.all([
      exploreApi.getCommunity(communityId).catch(() => null),
      membersClosed
        ? Promise.resolve({ items: [] as ProfileSummary[] })
        : soft(exploreApi.communityMembers(communityId), { items: [] as ProfileSummary[] }),
      soft(exploreApi.availableCommunities(), { items: [] as CommunitySummary[] }),
      soft(exploreApi.communityPosts(communityId), { items: [] as FeedItem[], nextCursor: null }),
      FEATURE_FLAGS.clips
        ? soft(exploreApi.communityReels(communityId), emptyReelPage)
        : Promise.resolve(emptyReelPage),
    ]);
    if (failed.count === (FEATURE_FLAGS.clips ? 4 : 3)) {
      setError(ApiError.isApiError(failed.error) ? failed.error.userMessage : 'Check your connection and try again.');
    } else {
      setError(null);
      if (community?.name) setCommunityName(community.name);
      const seen = new Set<string>();
      const dedup = members.items.filter((m) => {
        if (seen.has(m.id) || m.id === myId) return false;
        seen.add(m.id);
        return true;
      });
      setPeople(dedup);
      setCommunities(available.items);
      setPosts(postPage.items);
      setReels(reelPage.items);
      void loadRels(dedup.map((p) => p.id), true);
    }
    setLoading(false);
    setRefreshing(false);
  }, [exploreApi, communityId, membersClosed, myId, loadRels]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  // Comment/like counts changed on the post detail screen flow back here.
  useEffect(
    () =>
      subscribeFeedUpdates(apiClient, (id, update) =>
        setPosts((prev) => prev.map((p) => (p.sourceId === id ? update(p) : p))),
      ),
    [apiClient],
  );

  const refresh = useCallback(() => {
    setRefreshing(true);
    void load();
  }, [load]);

  const patchPost = useCallback((id: string, patch: Partial<FeedItem>) => {
    setPosts((prev) => prev.map((p) => (p.sourceId === id ? { ...p, ...patch } : p)));
  }, []);

  const reactTo = useCallback(
    async (cur: FeedItem, reaction: ReactionKey) => {
      const off = cur.viewerReaction === reaction;
      patchPost(cur.sourceId, {
        viewerReaction: off ? null : reaction,
        reactionCount: Math.max(0, cur.reactionCount + (off ? -1 : cur.viewerReaction ? 0 : 1)),
      });
      try {
        await (off ? feedApi.unreact(cur.sourceId) : feedApi.react(cur.sourceId, reaction));
      } catch {
        patchPost(cur.sourceId, { viewerReaction: cur.viewerReaction, reactionCount: cur.reactionCount });
      }
    },
    [feedApi, patchPost],
  );

  const toggleSave = useCallback(
    async (cur: FeedItem) => {
      patchPost(cur.sourceId, { saved: !cur.saved });
      try {
        await (cur.saved ? feedApi.unsave(cur.sourceId) : feedApi.save(cur.sourceId));
      } catch {
        patchPost(cur.sourceId, { saved: cur.saved });
      }
    },
    [feedApi, patchPost],
  );

  const join = useCallback(
    async (c: CommunitySummary) => {
      if (joining) return;
      setJoining(c.id);
      try {
        if (joined.has(c.id)) {
          await setActiveCommunity(c.id);
          return;
        }
        await joinCommunity(c.id);
        setJoined((prev) => new Set(prev).add(c.id));
        setWelcome({ id: c.id, name: c.name });
      } catch (e) {
        appAlert(
          joined.has(c.id) ? "Couldn't switch community" : "Couldn't join",
          ApiError.isApiError(e) ? e.userMessage : 'Please try again.',
        );
      } finally {
        setJoining(null);
      }
    },
    [joining, joined, joinCommunity, setActiveCommunity],
  );

  const memberships = session?.memberships;
  const filtered = useMemo(() => {
    // Communities already joined are not suggested; one joined just now stays
    // listed so it can offer to switch.
    const mine = new Set((memberships ?? []).map((m) => m.communityId));
    const suggested = communities.filter((c) => !mine.has(c.id) || joined.has(c.id));
    const q = search.trim().toLowerCase();
    // Communities sharing neither country are not suggested, only searchable.
    if (!q)
      return {
        people,
        communities: suggested.filter((c) => joined.has(c.id) || sharesCountry(c, session?.profile)),
        posts,
        reels,
      };
    const has = (s?: string | null) => !!s && s.toLowerCase().includes(q);
    return {
      people: people.filter((p) => has(p.displayName) || has(p.username)),
      communities: suggested.filter((c) => has(c.name) || has(c.description)),
      posts: posts.filter((p) => has(p.title) || has(p.body)),
      reels: reels.filter((r) => has(r.title) || has(r.body)),
    };
  }, [search, people, communities, posts, reels, memberships, joined, session?.profile]);

  const renderPerson = useCallback(
    (item: ProfileSummary) => (
      <PersonRow
        person={item}
        rel={rels.get(item.id)}
        busy={busy.has(item.id)}
        messaging={messaging === item.id}
        onOpen={(p) => router.push(`/(app)/people/${p.id}` as never)}
        onToggleFollow={(p) => void toggleFollow(p.id, displayNameOf(p))}
        onMessage={(p) => void message(p.id)}
      />
    ),
    [rels, busy, messaging, router, toggleFollow, message],
  );

  const renderCommunity = useCallback(
    (item: CommunitySummary) => {
      const isJoined = joined.has(item.id);
      const isBusy = joining === item.id;
      return (
        <View style={[s.row, { borderBottomColor: theme.border }]}>
          <View style={[s.communityMark, { backgroundColor: theme.brandSubtle }]}>
            <ThemedText style={[s.communityLetter, { color: theme.brand }]}>
              {item.name.charAt(0).toUpperCase()}
            </ThemedText>
          </View>
          <View style={s.info}>
            <ThemedText style={s.title} numberOfLines={1}>{item.name}</ThemedText>
            {item.description ? (
              <ThemedText style={s.meta} themeColor="textSecondary" numberOfLines={2}>
                {item.description}
              </ThemedText>
            ) : null}
          </View>
          <Pressable
            onPress={() => void join(item)}
            disabled={isBusy}
            style={({ pressed }) => [
              s.pill,
              isJoined
                ? { borderColor: theme.border }
                : { backgroundColor: theme.brand, borderColor: theme.brand },
              (pressed || isBusy) && s.dim,
            ]}
            accessibilityRole="button"
            accessibilityState={{ busy: isBusy }}
            accessibilityLabel={isJoined ? `Switch to ${item.name}` : `Join ${item.name}`}
          >
            <ThemedText style={[s.pillText, { color: isJoined ? theme.text : theme.textOnBrand }]}>
              {isBusy ? '…' : isJoined ? 'Switch' : 'Join'}
            </ThemedText>
          </Pressable>
        </View>
      );
    },
    [joined, joining, theme, join],
  );

  const renderReel = useCallback(
    (item: FeedItem) => {
      const author = item.author?.displayName ?? 'Diasporum member';
      return (
        <Pressable
          onPress={() => openPostDetail(router, item)}
          style={({ pressed }) => [
            s.row,
            { borderBottomColor: theme.border },
            pressed && { backgroundColor: theme.backgroundElement },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Reel by ${author}`}
        >
          <View style={[s.reelThumb, { backgroundColor: theme.backgroundElement }]}>
            {item.mediaIds[0] ? <MediaImage mediaId={item.mediaIds[0]} style={s.fill} /> : null}
            <View style={s.playBadge}>
              <Ionicons name="play" size={14} color={theme.textOnBrand} />
            </View>
          </View>
          <View style={s.info}>
            <ThemedText style={s.title} numberOfLines={2}>{item.title || item.body || 'Reel'}</ThemedText>
            <ThemedText style={s.meta} themeColor="textSecondary" numberOfLines={1}>
              {author} · {timeAgo(item.publishedAt)}
            </ThemedText>
          </View>
        </Pressable>
      );
    },
    [router, theme],
  );

  const renderItem = useCallback(
    ({ item }: { item: unknown }) => {
      if (cat === 'people') return renderPerson(item as ProfileSummary);
      if (cat === 'communities') return renderCommunity(item as CommunitySummary);
      if (cat === 'reels') return renderReel(item as FeedItem);
      const post = item as FeedItem;
      return (
        <PostItem
          item={post}
          onPress={() => openPostDetail(router, post)}
          onComment={() => openPostDetail(router, post)}
          onReact={(r) => void reactTo(post, r)}
          onSave={() => void toggleSave(post)}
        />
      );
    },
    [cat, renderPerson, renderCommunity, renderReel, router, reactTo, toggleSave],
  );

  const keyExtractor = useCallback(
    (i: unknown) =>
      cat === 'people' || cat === 'communities'
        ? (i as { id: string }).id
        : (i as FeedItem).itemId,
    [cat],
  );

  const data = filtered[cat];
  const found = VISIBLE_CATS.find((c) => c.key === cat)!;
  const meta =
    cat === 'people' && membersClosed
      ? { ...found, empty: 'Member list closed here', emptyBody: 'It opens only in communities that share your origin or residence country.' }
      : cat === 'communities'
        ? { ...found, emptyBody: 'No others share your countries. Search to find the rest.' }
        : found;
  const searching = search.trim().length > 0;

  let body: React.ReactElement;
  if (loading && !refreshing) {
    body = <RowSkeleton rows={7} trailing={cat !== 'posts'} label="Loading explore" />;
  } else if (error) {
    body = (
      <StateView
        icon="cloud-offline-outline"
        tone="error"
        title="Couldn't load Explore"
        body={error}
        actionLabel="Try again"
        actionIcon="refresh"
        onAction={() => {
          setLoading(true);
          void load();
        }}
      />
    );
  } else {
    body = (
      <FlatList
        data={data as unknown[]}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.brand} />
        }
        ListEmptyComponent={
          searching ? (
            <StateView
              icon="search-outline"
              title={`No ${meta.label.toLowerCase()} match "${search.trim()}"`}
              body="Try a different name or keyword."
              secondaryLabel="Clear search"
              onSecondary={() => setSearch('')}
            />
          ) : (
            <StateView
              icon={meta.icon}
              tone="primary"
              title={meta.empty}
              body={meta.emptyBody}
              {...(cat === 'reels'
                ? { actionLabel: 'Create a reel', actionIcon: 'add' as IconName, onAction: () => router.push('/(app)/reels/create' as never) }
                : cat === 'posts'
                  ? { actionLabel: 'Create a post', actionIcon: 'add' as IconName, onAction: () => router.push('/(app)/posts/create' as never) }
                  : {})}
            />
          )
        }
        contentContainerStyle={data.length === 0 ? s.emptyContent : undefined}
        showsVerticalScrollIndicator={false}
      />
    );
  }

  return (
    <ThemedView style={s.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={s.root} edges={['top']}>
        <View style={[s.header, { borderBottomColor: theme.border }]}>
          <NavLeading>
            <View>
              <ThemedText type="title">Explore</ThemedText>
              {communityName ? (
                <ThemedText style={s.communityLabel} themeColor="textSecondary" numberOfLines={1}>
                  {communityName}
                </ThemedText>
              ) : null}
            </View>
          </NavLeading>
          <View style={s.headerActions}>
            <Pressable
              onPress={() => router.push('/(app)/matchmaking' as never)}
              style={[s.iconBtn, { backgroundColor: theme.backgroundElement }]}
              accessibilityRole="button"
              accessibilityLabel="Open Matchmaking"
            >
              <Ionicons name="heart-outline" size={20} color={theme.brand} />
            </Pressable>
            <Pressable
              onPress={() => router.push('/(app)/businesses' as never)}
              style={[s.iconBtn, { backgroundColor: theme.backgroundElement }]}
              accessibilityRole="button"
              accessibilityLabel="Explore businesses"
            >
              <Ionicons name="storefront-outline" size={20} color={theme.brand} />
            </Pressable>
          </View>
        </View>

        <View style={[s.searchBar, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
          <Ionicons name="search" size={18} color={theme.textSecondary} />
          <TextInput
            style={[s.searchInput, { color: theme.text }]}
            placeholder="Search people, communities, posts…"
            placeholderTextColor={theme.textSecondary}
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search Explore"
          />
          {search.length > 0 ? (
            <Pressable onPress={() => setSearch('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={theme.textSecondary} />
            </Pressable>
          ) : null}
        </View>

        <View style={[s.catBar, { borderBottomColor: theme.border }]} accessibilityRole="tablist">
          {VISIBLE_CATS.map((c) => {
            const active = cat === c.key;
            return (
              <Pressable
                key={c.key}
                onPress={() => setCat(c.key)}
                style={s.catBtn}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <ThemedText
                  style={[s.catLabel, active && { color: theme.brand, fontWeight: '700' }]}
                  themeColor={active ? undefined : 'textSecondary'}
                >
                  {c.label}
                </ThemedText>
                <View style={[s.catLine, active && { backgroundColor: theme.brand }]} />
              </Pressable>
            );
          })}
        </View>

        {body}
        <JoinedSheet
          community={welcome}
          onClose={() => setWelcome(null)}
          onView={(id) => {
            setWelcome(null);
            void setActiveCommunity(id)
              .then(() => router.navigate("/(app)/(tabs)" as never))
              .catch(() => appAlert("Couldn't switch community", "Please try again."));
          }}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  communityLabel: { fontSize: 12, marginTop: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginHorizontal: Spacing.four,
    marginVertical: Spacing.three,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    height: 44,
  },
  searchInput: { flex: 1, fontSize: 15, height: '100%' },
  catBar: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  catBtn: { flex: 1, alignItems: 'center', paddingTop: Spacing.two, minHeight: 44, justifyContent: 'flex-end' },
  catLabel: { fontSize: 14, fontWeight: '500', paddingBottom: Spacing.two },
  catLine: { height: 2, width: 32, borderRadius: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  info: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 15, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 18 },
  communityMark: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  communityLetter: { fontSize: 18, fontWeight: '800' },
  pill: {
    minHeight: 36,
    minWidth: 72,
    paddingHorizontal: Spacing.three,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: { fontSize: 13, fontWeight: '700' },
  dim: { opacity: 0.6 },
  reelThumb: { width: 72, height: 96, borderRadius: 10, overflow: 'hidden' },
  fill: { width: '100%', height: '100%' },
  playBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: blackAlpha(0.55),
  },
  emptyContent: { flexGrow: 1 },
});
