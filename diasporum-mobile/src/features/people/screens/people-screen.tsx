/**
 * PeopleScreen — connect with people in the active community.
 * Tabs: Members (with "Suggested for you" from the follow graph on top) /
 * Following / Followers. Relationship flags load in ONE batched request per
 * page (no per-row calls); rows open the person's profile and offer
 * Follow / Follow back and Message. Client-side search, infinite scroll,
 * pull-to-refresh and skeletons. People the viewer blocked are never
 * actionable; members blocked in either direction are hidden by the backend.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { NavBackCluster } from '@/core/navigation/nav-drawer-button';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { createExploreApi } from '@/features/feed/services/explore-api';
import type { ProfileSummary } from '@/features/feed/types/feed-types';
import { useTheme } from '@/hooks/use-theme';
import { RowSkeleton, StateView } from '@/shared/components/screen-states';

import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { displayNameOf, PersonRow } from '../components/person-row';
import { useRelationships } from '../hooks/use-relationships';
import { createPeopleApi, type PersonSuggestion } from '../services/people-api';
import { AppTabBar } from '@/core/navigation/app-tab-bar';

type Tab = 'members' | 'following' | 'followers';
const TABS: { key: Tab; label: string }[] = [
  { key: 'members', label: 'Members' },
  { key: 'following', label: 'Following' },
  { key: 'followers', label: 'Followers' },
];

interface TabState {
  items: ProfileSummary[];
  total: number;
  nextPage: number;
  hasMore: boolean;
  loaded: boolean;
}

const EMPTY_TAB: TabState = { items: [], total: 0, nextPage: 0, hasMore: true, loaded: false };
const PAGE_SIZE = 30;
const SUGGESTIONS = 5;

type Row =
  | { kind: 'header'; key: string; title: string; meta?: string }
  | { kind: 'person'; key: string; person: ProfileSummary; subtitle?: string | null };

function mutualLabel(s: PersonSuggestion): string | null {
  if (s.followsYou) return null;
  return s.mutualCount === 1 ? '1 mutual connection' : `${s.mutualCount} mutual connections`;
}

export default function PeopleScreen() {
  
  const theme = useTheme();
  const { apiClient, session } = useSession();
  const api = useMemo(() => createPeopleApi(apiClient), [apiClient]);
  const exploreApi = useMemo(() => createExploreApi(apiClient), [apiClient]);
  const relations = useRelationships();
  const { rels, busy, messaging, load: loadRels, toggleFollow, message } = relations;

  const myId = session?.me.id ?? '';
  const communityId = session?.activeCommunityId ?? '';

  const [tab, setTab] = useState<Tab>('members');
  const [search, setSearch] = useState('');
  const [communityName, setCommunityName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [suggestions, setSuggestions] = useState<PersonSuggestion[]>([]);
  const [tabs, setTabs] = useState<Record<Tab, TabState>>({
    members: EMPTY_TAB,
    following: EMPTY_TAB,
    followers: EMPTY_TAB,
  });

  const fetchPage = useCallback(async (which: Tab, page: number) => {
    if (which === 'members') return api.members(communityId, page, PAGE_SIZE);
    if (which === 'following') return api.following(page, PAGE_SIZE);
    return api.followers(page, PAGE_SIZE);
  }, [api, communityId]);

  const loadTab = useCallback(async (which: Tab, page: number, replace: boolean) => {
    try {
      const res = await fetchPage(which, page);
      const fresh = res.items.filter(p => p.id !== myId);
      // You are a member of your own community but never listed, so leave
      // yourself out of the count too ("Members 1" over "No members yet").
      const total = which === 'members' ? Math.max(0, res.total - 1) : res.total;
      setTabs(prev => {
        const cur = prev[which];
        const seen = new Set(replace ? [] : cur.items.map(i => i.id));
        const merged = replace ? fresh : [...cur.items, ...fresh.filter(p => !seen.has(p.id))];
        return {
          ...prev,
          [which]: {
            items: merged,
            total,
            nextPage: page + 1,
            hasMore: merged.length < total && fresh.length > 0,
            loaded: true,
          },
        };
      });
      // One batched request for the whole page; a refresh re-reads flags.
      void loadRels(fresh.map(p => p.id), replace);
      setError(null);
    } catch (e) {
      setError(ApiError.isApiError(e) ? e.userMessage : 'Failed to load people.');
    } finally {
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, [fetchPage, loadRels, myId]);

  const loadSuggestions = useCallback(async () => {
    try {
      const res = await api.suggestions(SUGGESTIONS);
      const items = res.items.filter(s => s.profile.id !== myId);
      setSuggestions(items);
      void loadRels(items.map(s => s.profile.id), true);
    } catch {
      setSuggestions([]); // discovery is best-effort
    }
  }, [api, loadRels, myId]);

  useEffect(() => {
    if (!communityId) return;
    let cancelled = false;
    exploreApi.getCommunity(communityId)
      .then(c => { if (!cancelled && c?.name) setCommunityName(c.name); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [exploreApi, communityId]);

  useEffect(() => {
    void Promise.resolve().then(loadSuggestions);
  }, [loadSuggestions]);

  // First load per tab
  useEffect(() => {
    if (tabs[tab].loaded) return;
    void Promise.resolve().then(() => loadTab(tab, 0, true));
  }, [tab, tabs, loadTab]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void loadTab(tab, 0, true);
    if (tab === 'members') void loadSuggestions();
  }, [loadTab, loadSuggestions, tab]);

  const loadMore = useCallback(() => {
    const cur = tabs[tab];
    if (loadingMore || !cur.hasMore || search.trim()) return;
    setLoadingMore(true);
    void loadTab(tab, cur.nextPage, false);
  }, [tabs, tab, loadingMore, loadTab, search]);

  const openProfile = useCallback((p: ProfileSummary) => {
    router.push(`/(app)/people/${p.id}` as never);
  }, []);

  const onToggleFollow = useCallback((p: ProfileSummary) => {
    void toggleFollow(p.id, displayNameOf(p));
  }, [toggleFollow]);

  const onMessage = useCallback((p: ProfileSummary) => {
    void message(p.id);
  }, [message]);

  const query = search.trim().toLowerCase();
  const matches = useCallback((p: ProfileSummary) =>
    !query
    || p.displayName?.toLowerCase().includes(query)
    || p.username.toLowerCase().includes(query)
    || p.bio?.toLowerCase().includes(query), [query]);

  const active = tabs[tab];
  const rows = useMemo<Row[]>(() => {
    const people = active.items.filter(matches);
    if (query) {
      return people.map(p => ({ kind: 'person' as const, key: p.id, person: p }));
    }
    const out: Row[] = [];
    // Suggestions only on Members, and never someone already followed.
    const suggested = tab === 'members'
      ? suggestions.filter(s => !rels.get(s.profile.id)?.following)
      : [];
    if (suggested.length) {
      out.push({ kind: 'header', key: 'h-suggested', title: 'Suggested for you' });
      suggested.forEach(s => out.push({
        kind: 'person', key: `s-${s.profile.id}`, person: s.profile, subtitle: mutualLabel(s),
      }));
    }
    const title = tab === 'members'
      ? (communityName ? `Members of ${communityName}` : 'Community members')
      : tab === 'following' ? 'People you follow' : 'Your followers';
    if (people.length || suggested.length) {
      out.push({
        kind: 'header', key: 'h-list', title,
        meta: `${active.total} ${active.total === 1 ? 'person' : 'people'}`,
      });
    }
    people.forEach(p => out.push({ kind: 'person', key: p.id, person: p }));
    return out;
  }, [active.items, active.total, communityName, matches, query, rels, suggestions, tab]);

  const renderRow = useCallback(({ item }: { item: Row }) => {
    if (item.kind === 'header') {
      return (
        <View style={st.sectionHeader}>
          <ThemedText style={st.sectionTitle}>{item.title}</ThemedText>
          {item.meta ? (
            <ThemedText style={st.sectionMeta} themeColor="textSecondary">{item.meta}</ThemedText>
          ) : null}
        </View>
      );
    }
    return (
      <PersonRow
        person={item.person}
        rel={rels.get(item.person.id)}
        busy={busy.has(item.person.id)}
        messaging={messaging === item.person.id}
        subtitle={item.subtitle}
        onOpen={openProfile}
        onToggleFollow={onToggleFollow}
        onMessage={onMessage}
      />
    );
  }, [busy, messaging, onMessage, onToggleFollow, openProfile, rels]);

  const emptyConfig: Record<Tab, { icon: 'people-outline' | 'person-add-outline' | 'heart-outline'; title: string; body: string }> = {
    members: { icon: 'people-outline', title: 'No members yet', body: 'Community members will appear here.' },
    following: { icon: 'person-add-outline', title: 'Not following anyone', body: 'Find people in your community and tap Follow.' },
    followers: { icon: 'heart-outline', title: 'No followers yet', body: 'People who follow you will show up here.' },
  };
  const empty = emptyConfig[tab];

  return (
    <ThemedView style={st.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={st.root} edges={['top']}>
        <View style={st.header}>
          <NavBackCluster />
          <View style={st.headerText}>
            <ThemedText style={st.title} accessibilityRole="header">People</ThemedText>
            <ThemedText style={st.subtitle} themeColor="textSecondary" numberOfLines={2}>
              {communityName ? `Connect with people in ${communityName}` : 'Discover, connect and grow together'}
            </ThemedText>
          </View>
        </View>

        <View style={[st.searchBar, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
          <Ionicons name="search-outline" size={20} color={theme.textSecondary} />
          <TextInput
            style={[st.searchInput, { color: theme.text }]}
            placeholder="Search by name, username or bio"
            placeholderTextColor={theme.textSecondary}
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search people"
          />
          {search.length > 0 && (
            <Pressable onPress={() => setSearch('')} hitSlop={8}
              accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={19} color={theme.textSecondary} />
            </Pressable>
          )}
        </View>

        <View style={[st.segment, { backgroundColor: theme.backgroundElement }]} accessibilityRole="tablist">
          {TABS.map(t => {
            const isActive = t.key === tab;
            const count = tabs[t.key].loaded ? tabs[t.key].total : null;
            return (
              <Pressable
                key={t.key}
                onPress={() => setTab(t.key)}
                style={({ pressed }) => [
                  st.segBtn,
                  isActive && { backgroundColor: theme.background, borderColor: theme.border },
                  pressed && st.pressed,
                ]}
                accessibilityRole="tab"
                accessibilityLabel={`${t.label}${count != null ? `, ${count}` : ''}`}
                accessibilityState={{ selected: isActive }}
              >
                <ThemedText style={[st.segLabel, { color: isActive ? theme.brand : theme.textSecondary }]} numberOfLines={1}>
                  {t.label}
                </ThemedText>
                {count != null && (
                  <View style={[st.segCount, { backgroundColor: isActive ? theme.brandSubtle : theme.backgroundSelected }]}>
                    <ThemedText style={[st.segCountText, { color: isActive ? theme.brand : theme.textSecondary }]}>
                      {count}
                    </ThemedText>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>

        {error && !active.loaded ? (
          <StateView
            icon="cloud-offline-outline"
            tone="error"
            title="Couldn't load people"
            body={error}
            actionLabel="Try again"
            actionIcon="refresh"
            onAction={refresh}
          />
        ) : !active.loaded ? (
          <RowSkeleton rows={6} trailing label="Loading people" />
        ) : (
          <FlatList
            data={rows}
            renderItem={renderRow}
            keyExtractor={r => r.key}
            onEndReached={loadMore}
            onEndReachedThreshold={0.4}
            contentContainerStyle={[st.listContent, rows.length === 0 && st.grow]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={refresh}
                tintColor={theme.brand}
                colors={[theme.brand]}
                progressBackgroundColor={theme.background}
              />
            }
            ListHeaderComponent={query ? (
              <View style={st.sectionHeader}>
                <ThemedText style={st.sectionTitle}>Search results</ThemedText>
                <ThemedText style={st.sectionMeta} themeColor="textSecondary">
                  {rows.length} {rows.length === 1 ? 'person' : 'people'}
                </ThemedText>
              </View>
            ) : undefined}
            ListFooterComponent={
              loadingMore ? <ActivityIndicator style={st.footer} color={theme.brand} />
                : error ? (
                  <ThemedText style={st.footerText} themeColor="textSecondary">{error} Pull to retry.</ThemedText>
                ) : undefined
            }
            ListEmptyComponent={
              <StateView
                icon={query ? 'search-outline' : empty.icon}
                tone="primary"
                title={query ? `No matches for "${search.trim()}"` : empty.title}
                body={query ? 'Try a different spelling or search by username.' : empty.body}
                secondaryLabel={query ? 'Clear search' : undefined}
                onSecondary={query ? () => setSearch('') : undefined}
              />
            }
            showsVerticalScrollIndicator={false}
          />
        )}
      </SafeAreaView>
      {/* Reached from Discover, like Events and Shop, so it keeps the app tab bar. */}
      <AppTabBar active="discover" />
    </ThemedView>
  );
}

const st = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
    gap: 12,
  },
  headerText: { flex: 1, minWidth: 0 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.5 },
  subtitle: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.three,
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.three,
    height: 48,
    gap: 10,
  },
  searchInput: { flex: 1, fontSize: 15, height: '100%', paddingVertical: 0 },
  segment: {
    flexDirection: 'row',
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.one,
    borderRadius: BorderRadius.lg,
    padding: 4,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    minWidth: 0,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 4,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segLabel: { fontSize: 12, fontWeight: '700' },
  segCount: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segCountText: { fontSize: 10, lineHeight: 13, fontWeight: '800' },
  listContent: { paddingTop: 4, paddingBottom: Spacing.five },
  grow: { flexGrow: 1 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.one,
  },
  sectionTitle: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  sectionMeta: { fontSize: 12, lineHeight: 16 },
  pressed: { opacity: 0.65 },
  footer: { padding: Spacing.four },
  footerText: { textAlign: 'center', padding: Spacing.three, fontSize: 13 },
});
