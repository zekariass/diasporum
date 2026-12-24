/**
 * DiscoverScreen — Figma "12 · Discover": a search field, "Explore" shortcuts to
 * the rest of the app (modules that are off in the active community render
 * disabled), the member's own communities and a few suggested communities from
 * their own origin.
 * Every other community is found by searching; typing replaces the page with
 * the matching communities.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ErrorState } from "@/shared/components/error-state";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Space } from "@/shared/theme/spacing";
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
import { CommunityAvatar } from "@/features/communities/components/community-avatar";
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

  const heading = (title: string, sub?: string) => (
    <View style={styles.sectionHead}>
      <ThemedText style={TextStyles.headline}>{title}</ThemedText>
      {sub ? (
        <ThemedText style={TextStyles.caption} themeColor="textSecondary">
          {sub}
        </ThemedText>
      ) : null}
    </View>
  );

  const communityRow = (c: CommunityView) => {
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
                <ThemedText style={[TextStyles.labelSmall, { color: theme.textOnBrand }]}>Home</ThemedText>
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
          <ThemedText style={TextStyles.labelSmall} themeColor="textSecondary">
            Joined
          </ThemedText>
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
              <ThemedText style={[TextStyles.labelSmall, { color: theme.textOnBrand }]}>Join</ThemedText>
            )}
          </Pressable>
        )}
      </Pressable>
    );
  };

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <View style={styles.header}>
          <ThemedText style={TextStyles.largeTitle}>Discover</ThemedText>
        </View>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={[styles.search, { backgroundColor: theme.surface }]}>
            <Ionicons name="search-outline" size={18} color={theme.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search communities"
              placeholderTextColor={theme.textMuted}
              accessibilityLabel="Search communities"
              style={[styles.searchInput, { color: theme.text }]}
              returnKeyType="search"
              autoCorrect={false}
            />
            {query !== "" ? (
              <Pressable onPress={() => setQuery("")} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={theme.textMuted} />
              </Pressable>
            ) : null}
          </View>

          {searching ? (
            <View>
              {results.length > 0 ? (
                <>
                  {heading("Communities", `${results.length} ${results.length === 1 ? "result" : "results"}`)}
                  {results.map(communityRow)}
                </>
              ) : (
                <View style={styles.emptyWrap}>
                  <Ionicons name="search-outline" size={32} color={theme.textMuted} />
                  <ThemedText style={TextStyles.name}>No communities found</ThemedText>
                  <ThemedText style={styles.empty} themeColor="textSecondary">
                    Check the spelling or try a country name.
                  </ThemedText>
                </View>
              )}
            </View>
          ) : (
            <>
              <View>
                {heading("Explore")}
                <View style={styles.grid}>
                  {EXPLORE_ENTRIES.filter((e) => e.module !== "REELS" || FEATURE_FLAGS.clips).map((entry) => {
                    const enabled = isCommunityModuleEnabled(session?.access, entry.module);
                    return (
                      <Pressable
                        key={entry.key}
                        onPress={() => router.push(entry.route as never)}
                        disabled={!enabled}
                        accessibilityRole="button"
                        accessibilityLabel={entry.label}
                        accessibilityHint={enabled ? undefined : "Not available in the community you\u2019re viewing"}
                        accessibilityState={{ disabled: !enabled }}
                        style={[styles.tile, { backgroundColor: theme.surface, borderColor: theme.border }, !enabled && styles.disabled]}
                      >
                        <View style={[styles.tileIcon, { backgroundColor: theme.brandSubtle }]}>
                          <Ionicons name={entry.icon} size={22} color={theme.brand} />
                        </View>
                        <ThemedText style={TextStyles.labelSmall} numberOfLines={1}>
                          {entry.label}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {yours.length > 0 ? (
                <View>
                  {heading("Your communities")}
                  {yours.map(communityRow)}
                </View>
              ) : null}

              {suggested.length > 0 ? (
                <View>
                  {heading("Suggested for you", "From your origin. Search to find others.")}
                  {suggested.map(communityRow)}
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
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingHorizontal: Space.lg, paddingTop: Space.sm, paddingBottom: Space.md },
  scroll: { paddingBottom: Space.xxxl, gap: Space.lg },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    minHeight: 44,
    marginHorizontal: Space.lg,
    paddingHorizontal: Space.md,
    borderRadius: BorderRadius.full,
  },
  searchInput: { flex: 1, ...TextStyles.body, paddingVertical: 0 },
  sectionHead: { paddingHorizontal: Space.lg, paddingBottom: Space.sm, gap: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm, paddingHorizontal: Space.lg },
  tile: {
    flexBasis: "31%",
    flexGrow: 1,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.sm,
  },
  tileIcon: { width: 40, height: 40, borderRadius: BorderRadius.md, alignItems: "center", justifyContent: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm,
  },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  nameLine: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  nameText: { flexShrink: 1 },
  homeChip: { paddingHorizontal: Space.sm, paddingVertical: 2, borderRadius: BorderRadius.full },
  join: {
    minWidth: 64,
    minHeight: 34,
    paddingHorizontal: Space.md,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyWrap: { alignItems: "center", gap: Space.sm, paddingTop: Space.xxxl, paddingHorizontal: Space.lg },
  empty: { textAlign: "center", paddingHorizontal: Space.lg, ...TextStyles.secondary },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
});
