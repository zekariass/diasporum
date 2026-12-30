/**
 * PeopleScreen (concept "People") — connect with people in the active
 * community. Filter chips: Members (with "Suggested for you" from the follow
 * graph on top) / Following / Followers; each section is a rounded card. Relationship flags load in ONE batched request per
 * page (no per-row calls); rows open the person's profile and offer
 * Follow / Follow back and Message. Search covers every member on the server,
 * and the loaded people under Following / Followers. Infinite scroll,
 * pull-to-refresh and skeletons. People the viewer blocked are never
 * actionable; members blocked in either direction are hidden by the backend.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppStatusBar } from '@/shared/components/app-status-bar';
import { router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { safeBackOrHome } from '@/core/navigation/safe-back';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { membersLabel } from '@/features/communities/utils/community-format';
import { createExploreApi } from '@/features/feed/services/explore-api';
import type { ProfileSummary } from '@/features/feed/types/feed-types';
import { useCountriesById } from '@/features/onboarding/hooks/use-countries-by-id';
import { useMemberSearch } from '@/features/search/hooks/use-member-search';
import { useSearchText } from '@/features/search/hooks/use-search-text';
import { useTheme } from '@/hooks/use-theme';
import {
  FilterChipRow,
  RoundIconButton,
  SearchPill,
  SectionHeading,
} from '@/shared/components/concept-kit';
import { RowSkeleton, StateView } from '@/shared/components/screen-states';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { TextStyles } from '@/shared/theme/text-styles';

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

/** Rows of one section share a card: `first` / `last` round its corners. */
type Row =
  | { kind: 'header'; key: string; title: string }
  | {
      kind: 'person';
      key: string;
      person: ProfileSummary;
      subtitle?: string | null;
      first: boolean;
      last: boolean;
    };

function personRows(
  people: { person: ProfileSummary; subtitle?: string | null; key: string }[],
): Row[] {
  return people.map((p, i) => ({
    kind: 'person' as const,
    ...p,
    first: i === 0,
    last: i === people.length - 1,
  }));
}

function mutualLabel(s: PersonSuggestion): string | null {
  if (s.followsYou) return null;
  return s.mutualCount === 1 ? '1 mutual connection' : `${s.mutualCount} mutual connections`;
}

export default function PeopleScreen() {
  
  const theme = useTheme();
  const { apiClient, session } = useSession();
  const countries = useCountriesById(apiClient);
  const api = useMemo(() => createPeopleApi(apiClient), [apiClient]);
  const exploreApi = useMemo(() => createExploreApi(apiClient), [apiClient]);
  const relations = useRelationships();
  const { rels, busy, messaging, load: loadRels, toggleFollow, message } = relations;

  const myId = session?.me.id ?? '';
  const communityId = session?.activeCommunityId ?? '';

  const [tab, setTab] = useState<Tab>('members');
  const [search, setSearch] = useState('');
  const [communityName, setCommunityName] = useState('');
  // Server member total, viewer included (the Members chip leaves them out).
  const [memberCount, setMemberCount] = useState<number | null>(null);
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
      if (which === 'members') setMemberCount(res.total);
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

  const text = useSearchText(search);
  const found = useMemberSearch(communityId, tab === 'members' ? text.query : '');
  const searchingMembers = tab === 'members' && (text.query !== '' || text.typing);
  const foundPeople = found.items;
  useEffect(() => {
    void loadRels(foundPeople.map(p => p.id));
  }, [foundPeople, loadRels]);

  // One letter is too short for the server, so it only narrows the loaded people.
  const query = search.trim().toLowerCase();
  const matches = useCallback((p: ProfileSummary) =>
    !query
    || p.displayName?.toLowerCase().includes(query)
    || p.username.toLowerCase().includes(query)
    || p.bio?.toLowerCase().includes(query), [query]);

  const active = tabs[tab];
  const rows = useMemo<Row[]>(() => {
    const people = searchingMembers ? foundPeople : active.items.filter(matches);
    if (query) {
      return personRows(people.map(p => ({ key: p.id, person: p })));
    }
    const out: Row[] = [];
    // Suggestions only on Members, and never someone already followed.
    const suggested = tab === 'members'
      ? suggestions.filter(s => !rels.get(s.profile.id)?.following)
      : [];
    if (suggested.length) {
      out.push({ kind: 'header', key: 'h-suggested', title: 'Suggested for you' });
      out.push(...personRows(suggested.map(s => ({
        key: `s-${s.profile.id}`, person: s.profile, subtitle: mutualLabel(s),
      }))));
    }
    const title = tab === 'members'
      ? (communityName ? `Members of ${communityName}` : 'Community members')
      : tab === 'following' ? 'People you follow' : 'Your followers';
    if (people.length || suggested.length) {
      out.push({ kind: 'header', key: 'h-list', title });
    }
    out.push(...personRows(people.map(p => ({ key: p.id, person: p }))));
    return out;
  }, [active.items, communityName, foundPeople, matches, query, rels, searchingMembers, suggestions, tab]);

  const renderRow = useCallback(({ item }: { item: Row }) => {
    if (item.kind === 'header') {
      return <SectionHeading title={item.title} />;
    }
    const originId = item.person.originCountryId;
    return (
      <View
        style={[
          st.cardSlice,
          { backgroundColor: theme.surfaceRaised, borderColor: theme.borderSubtle },
          item.first && st.cardTop,
          item.last && st.cardBottom,
        ]}
      >
        <PersonRow
          variant="card"
          divider={!item.first}
          person={item.person}
          origin={originId ? countries.get(originId)?.name : null}
          rel={rels.get(item.person.id)}
          busy={busy.has(item.person.id)}
          messaging={messaging === item.person.id}
          subtitle={item.subtitle}
          onOpen={openProfile}
          onToggleFollow={onToggleFollow}
          onMessage={onMessage}
        />
      </View>
    );
  }, [busy, countries, messaging, onMessage, onToggleFollow, openProfile, rels, theme]);

  const emptyConfig: Record<Tab, { icon: 'people-outline' | 'person-add-outline' | 'heart-outline'; title: string; body: string }> = {
    members: { icon: 'people-outline', title: 'No members yet', body: 'Community members will appear here.' },
    following: { icon: 'person-add-outline', title: 'Not following anyone', body: 'Find people in your community and tap Follow.' },
    followers: { icon: 'heart-outline', title: 'No followers yet', body: 'People who follow you will show up here.' },
  };
  const empty = emptyConfig[tab];

  return (
    <ThemedView style={st.root}>
      <AppStatusBar />
      <SafeAreaView style={st.root} edges={['top']}>
        <View style={st.header}>
          <RoundIconButton icon="chevron-back" label="Go back" onPress={safeBackOrHome} />
          <View style={st.headerText}>
            <ThemedText style={TextStyles.title} accessibilityRole="header" numberOfLines={1}>
              People
            </ThemedText>
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={1}>
              {communityName
                ? [communityName, memberCount != null ? membersLabel(memberCount) : null].filter(Boolean).join(' · ')
                : 'Discover, connect and grow together'}
            </ThemedText>
          </View>
        </View>

        <SearchPill
          placeholder="Search by name, username or bio"
          accessibilityLabel="Search people"
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
          style={st.search}
        />

        <View style={st.chips}>
          <FilterChipRow
            options={TABS.map(t => ({
              value: t.key,
              label: t.label,
              count: tabs[t.key].loaded ? tabs[t.key].total : undefined,
            }))}
            value={tab}
            onChange={setTab}
          />
        </View>

        {searchingMembers && found.error ? (
          <StateView
            icon="cloud-offline-outline"
            tone="error"
            title="Couldn't search people"
            body={found.error}
            actionLabel="Try again"
            actionIcon="refresh"
            onAction={found.retry}
          />
        ) : searchingMembers && (text.query === '' || found.pending) ? (
          <RowSkeleton rows={6} trailing label="Searching people" />
        ) : error && !active.loaded ? (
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
            onEndReached={searchingMembers ? found.loadMore : loadMore}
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
            ListHeaderComponent={query && rows.length ? <SectionHeading title="Search results" /> : undefined}
            ListFooterComponent={
              loadingMore || (searchingMembers && found.hasMore) ? <ActivityIndicator style={st.footer} color={theme.brand} />
                : error ? (
                  <ThemedText style={[TextStyles.caption, st.footerText]} themeColor="textSecondary">
                    {error} Pull to retry.
                  </ThemedText>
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
  search: { marginHorizontal: Spacing.three, marginBottom: Spacing.two },
  chips: { paddingBottom: Spacing.one },
  listContent: { paddingBottom: Spacing.five },
  grow: { flexGrow: 1 },
  cardSlice: {
    marginHorizontal: Spacing.three,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  cardTop: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopLeftRadius: BorderRadius.lg,
    borderTopRightRadius: BorderRadius.lg,
  },
  cardBottom: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomLeftRadius: BorderRadius.lg,
    borderBottomRightRadius: BorderRadius.lg,
  },
  footer: { padding: Spacing.four },
  footerText: { textAlign: 'center', padding: Spacing.three },
});
