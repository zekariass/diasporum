/**
 * DiscoverScreen — concept "03 · Discover": a large title naming the active
 * community, a search field, a bento grid of shortcuts to the rest of the app
 * (modules that are off in the active community render disabled), then the
 * member's own communities and a few suggested communities from their origin.
 * Every other community is found by searching; typing replaces the page with
 * the matching communities.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ErrorState } from "@/shared/components/error-state";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { Card, LargeTitleHeader, SearchPill, SectionHeading } from "@/shared/components/concept-kit";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { isCommunityModuleEnabled } from "@/core/session/community-capabilities";
import { FEATURE_FLAGS } from "@/core/config/feature-flags";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import { JoinedSheet } from "../components/joined-sheet";
import { createCommunityApi } from "../services/community-api";
import { useCommunityOverviews } from "../hooks/use-community-overviews";
import type { CommunityView } from "../types/community-types";
import { summaryLine } from "../utils/community-format";
import { EXPLORE_ENTRIES } from "../utils/explore-entries";
import { CommunityAvatar } from "../components/community-avatar";
import { DiscoverTiles } from "../components/discover-tiles";
import { haptic } from "@/shared/utils/haptics";

/** Suggestions are deliberately few: the rest of the catalogue is searchable. */
export const SUGGESTION_LIMIT = 3;

export default function DiscoverScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { apiClient, session, joinCommunity, setActiveCommunity } = useSession();
  const [available, setAvailable] = useState<CommunityView[]>([]);
  const [details, setDetails] = useState<Map<string, CommunityView>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [welcome, setWelcome] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [availRes, allRes] = await Promise.all([
        createCommunityApi(apiClient).availableCommunities(),
        createTaxonomyApi(apiClient).communities({ active: true }),
      ]);
      setAvailable(availRes.items);
      setDetails(new Map(allRes.items.map((c) => [c.id, c])));
    } catch (err) {
      setError(ApiError.isApiError(err) ? err.userMessage : "Failed to load communities.");
    } finally {
      setLoading(false);
    }
  }, [apiClient]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const memberships = useMemo(() => session?.memberships ?? [], [session?.memberships]);
  const joinedIds = useMemo(() => new Set(memberships.map((m) => m.communityId)), [memberships]);
  const origin = session?.profile?.originCountryId;
  const q = query.trim().toLowerCase();
  const searching = q !== "";

  // Everything the member can find: communities they can join plus the ones they are in.
  const everything = useMemo(() => {
    const byId = new Map<string, CommunityView>(details);
    for (const c of available) if (!byId.has(c.id)) byId.set(c.id, c);
    return [...byId.values()];
  }, [available, details]);

  // Same origin only; communities of other origins are reachable through search.
  const suggested = useMemo(
    () =>
      origin
        ? available
            .filter((c) => !joinedIds.has(c.id) && (details.get(c.id) ?? c).originCountryId === origin)
            .slice(0, SUGGESTION_LIMIT)
        : [],
    [available, details, joinedIds, origin],
  );
  const results = useMemo(
    () => (searching ? everything.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 50) : []),
    [everything, q, searching],
  );
  // The communities the member is in, in the order their session lists them.
  const homeId = session?.access?.defaultCommunityId;
  const yours = useMemo(() => {
    const list = memberships
      .map((m) => everything.find((c) => c.id === m.communityId))
      .filter((c): c is CommunityView => !!c);
    // The home community leads the list.
    return [...list.filter((c) => c.id === homeId), ...list.filter((c) => c.id !== homeId)];
  }, [everything, memberships, homeId]);
  const shown = searching ? results : [...yours, ...suggested];
  const { byId } = useCommunityOverviews(shown.map((c) => c.id), !loading);
  const activeName = everything.find((c) => c.id === session?.activeCommunityId)?.name;
  const entries = useMemo(() => EXPLORE_ENTRIES.filter((e) => e.module !== "REELS" || FEATURE_FLAGS.clips), []);

  const open = (id: string) => router.push(`/(app)/community/${id}` as never);

  async function view(id: string) {
    setWelcome(null);
    setActionError(null);
    try {
      await setActiveCommunity(id);
      haptic.selection();
      router.navigate("/(app)/(tabs)" as never);
    } catch (err) {
      setActionError(ApiError.isApiError(err) ? err.userMessage : "Couldn't switch community.");
    }
  }

  async function join(id: string, name: string) {
    if (busyId) return;
    setBusyId(id);
    setActionError(null);
    try {
      await joinCommunity(id);
      haptic.success();
      setWelcome({ id, name });
    } catch (err) {
      setActionError(ApiError.isApiError(err) ? err.userMessage : "Couldn't join the community.");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <LoadingScreen />;
  if (error) {
    return (
      <ErrorState
        message={error}
        onRetry={() => {
          setLoading(true);
          setError(null);
          void load();
        }}
      />
    );
  }

  const communityRow = (c: CommunityView, index: number) => {
    const overview = byId.get(c.id);
    const isMember = joinedIds.has(c.id);
    const isHome = c.id === homeId;
    return (
      <Pressable
        key={c.id}
        onPress={() => open(c.id)}
        accessibilityRole="button"
        accessibilityLabel={`Open ${c.name}`}
        style={({ pressed }) => [
          styles.row,
          index > 0 && { borderTopColor: theme.borderSubtle, borderTopWidth: StyleSheet.hairlineWidth },
          isHome && { backgroundColor: theme.brandSubtle },
          pressed && styles.pressed,
        ]}
      >
        <CommunityAvatar communityId={c.id} name={c.name} size={44} shape="rounded" />
        <View style={styles.rowText}>
          <View style={styles.nameLine}>
            <ThemedText style={[TextStyles.name, styles.nameText]} numberOfLines={1}>
              {c.name}
            </ThemedText>
            {isHome ? (
              <View style={[styles.homeChip, { backgroundColor: theme.brand }]}>
                <ThemedText style={[TextStyles.badge, { color: theme.textOnBrand }]}>Home</ThemedText>
              </View>
            ) : null}
          </View>
          {overview ? (
            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
              {summaryLine(overview)}
            </ThemedText>
          ) : null}
        </View>
        {isMember ? (
          <View style={styles.joined}>
            <Ionicons name="checkmark-circle" size={16} color={theme.textSecondary} />
            <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">
              Joined
            </ThemedText>
          </View>
        ) : (
          <Pressable
            onPress={() => void join(c.id, c.name)}
            disabled={busyId !== null}
            accessibilityRole="button"
            accessibilityLabel="Join"
            style={[styles.join, { backgroundColor: theme.brand }, busyId !== null && styles.disabled]}
          >
            {busyId === c.id ? (
              <ActivityIndicator size="small" color={theme.textOnBrand} />
            ) : (
              <ThemedText style={[TextStyles.buttonSmall, { color: theme.textOnBrand }]}>Join</ThemedText>
            )}
          </Pressable>
        )}
      </Pressable>
    );
  };

  const communityCard = (list: CommunityView[]) => <Card style={styles.card}>{list.map(communityRow)}</Card>;

  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <LargeTitleHeader
            title="Discover"
            subtitle={activeName ? `Everything happening in ${activeName}` : undefined}
          />
          <SearchPill
            placeholder="Search communities"
            value={query}
            onChangeText={setQuery}
            style={styles.search}
          />

          {searching ? (
            <View>
              {results.length > 0 ? (
                <>
                  <SectionHeading title={`${results.length} ${results.length === 1 ? "community" : "communities"}`} />
                  {communityCard(results)}
                </>
              ) : (
                <View style={styles.emptyWrap}>
                  <View style={[styles.emptyIcon, { backgroundColor: theme.surfaceRaised }]}>
                    <Ionicons name="search-outline" size={28} color={theme.textMuted} />
                  </View>
                  <ThemedText style={TextStyles.headline}>No communities found</ThemedText>
                  <ThemedText style={styles.empty} themeColor="textSecondary">
                    Check the spelling or try a country name.
                  </ThemedText>
                </View>
              )}
            </View>
          ) : (
            <>
              <DiscoverTiles
                entries={entries}
                isEnabled={(entry) => isCommunityModuleEnabled(session?.access, entry.module)}
                onOpen={(entry) => router.push(entry.route as never)}
              />

              {yours.length > 0 ? (
                <View>
                  <SectionHeading title="Your communities" />
                  {communityCard(yours)}
                </View>
              ) : null}

              {suggested.length > 0 ? (
                <View>
                  <SectionHeading title="Suggested for you" />
                  <ThemedText style={[TextStyles.caption, styles.sectionSub]} themeColor="textSecondary">
                    From your origin. Search to find others.
                  </ThemedText>
                  {communityCard(suggested)}
                </View>
              ) : null}
            </>
          )}

          {actionError ? (
            <ThemedText style={[styles.empty, { color: theme.danger }]} accessibilityRole="alert">
              {actionError}
            </ThemedText>
          ) : null}
        </ScrollView>
        <JoinedSheet community={welcome} onClose={() => setWelcome(null)} onView={(id) => void view(id)} />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingBottom: Spacing.five, gap: Spacing.three },
  search: { marginHorizontal: Spacing.three },
  sectionSub: { paddingHorizontal: Spacing.three, marginTop: -Spacing.one, paddingBottom: Spacing.two },
  card: { marginHorizontal: Spacing.three },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
  },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  nameLine: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  nameText: { flexShrink: 1 },
  homeChip: { paddingHorizontal: Spacing.two, paddingVertical: 2, borderRadius: BorderRadius.full },
  joined: { flexDirection: "row", alignItems: "center", gap: 4 },
  join: {
    minWidth: 64,
    minHeight: 34,
    paddingHorizontal: Spacing.three,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyWrap: { alignItems: "center", gap: Spacing.two, paddingTop: Spacing.five, paddingHorizontal: Spacing.three },
  emptyIcon: { width: 64, height: 64, borderRadius: BorderRadius.full, alignItems: "center", justifyContent: "center" },
  empty: { textAlign: "center", paddingHorizontal: Spacing.three, ...TextStyles.secondary },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
});
