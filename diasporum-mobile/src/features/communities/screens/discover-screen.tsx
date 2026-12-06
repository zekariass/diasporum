/**
 * DiscoverScreen — Figma "Community Discovery": search, a quick filter, the
 * viewer's communities as pills and suggested communities as cards. Below them,
 * "Explore" links to the rest of the app; cards for modules that are off in the
 * active community render disabled with a friendly note.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { useNavigationDrawers } from "@/core/navigation/drawer-context";
import { ApiError } from "@/core/api/api-error";
import { isCommunityModuleEnabled } from "@/core/session/community-capabilities";
import { FEATURE_FLAGS } from "@/core/config/feature-flags";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import { JoinedSheet } from "../components/joined-sheet";
import { createCommunityApi } from "../services/community-api";
import { sharesCountry } from "../utils/shared-country";
import { useCommunityOverviews } from "../hooks/use-community-overviews";
import type { CommunityView } from "../types/community-types";
import { summaryLine } from "../utils/community-format";
import { EXPLORE_ENTRIES } from "../utils/explore-entries";
import { CommunityAvatar } from "@/features/communities/components/community-avatar";

const SUGGESTION_PREVIEW = 4;

type Filter = "ALL" | "NEAR" | "ORIGIN";
const FILTERS: { key: Filter; label: string; icon: "location-outline" | "globe-outline" | null }[] = [
  { key: "ALL", label: "For you", icon: null },
  { key: "NEAR", label: "Near you", icon: "location-outline" },
  { key: "ORIGIN", label: "By origin", icon: "globe-outline" },
];

export default function DiscoverScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { apiClient, session, joinCommunity, setActiveCommunity } = useSession();
  const { openCommunity } = useNavigationDrawers();
  const [available, setAvailable] = useState<CommunityView[]>([]);
  const [details, setDetails] = useState<Map<string, CommunityView>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [showAll, setShowAll] = useState(false);
  const [welcome, setWelcome] = useState<{ id: string; name: string } | null>(null);
  const searchRef = useRef<React.ComponentRef<typeof TextInput>>(null);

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
  const activeId = session?.activeCommunityId;
  const joinedIds = useMemo(() => new Set(memberships.map((m) => m.communityId)), [memberships]);
  const origin = session?.profile?.originCountryId;
  const current = session?.profile?.currentCountryId;
  const q = query.trim().toLowerCase();
  const matches = (c: { name: string }) => q === "" || c.name.toLowerCase().includes(q);

  const joined = memberships
    .map((m) => ({ id: m.communityId, name: details.get(m.communityId)?.name ?? m.communityId }))
    .filter(matches);
  const suggested = available.filter((c) => {
    if (joinedIds.has(c.id) || !matches(c)) return false;
    const detail = details.get(c.id) ?? c;
    if (filter === "NEAR") return detail.destinationCountryId === current;
    if (filter === "ORIGIN") return detail.originCountryId === origin;
    // Communities sharing neither country are not suggested, only searchable.
    return q !== "" || sharesCountry(detail, session?.profile);
  });
  const shown = showAll || q !== "" ? suggested : suggested.slice(0, SUGGESTION_PREVIEW);
  const { byId } = useCommunityOverviews(shown.slice(0, 50).map((c) => c.id), !loading);

  const open = (id: string) => router.push(`/(app)/community/${id}` as never);

  async function view(id: string) {
    setWelcome(null);
    setActionError(null);
    try {
      await setActiveCommunity(id);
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

  const section = (title: string, action?: { label: string; onPress: () => void }) => (
    <View style={styles.sectionHead}>
      <ThemedText style={TextStyles.headline}>{title}</ThemedText>
      {action ? (
        <Pressable onPress={action.onPress} hitSlop={10} accessibilityRole="button">
          <ThemedText style={[TextStyles.labelSmall, { color: theme.brand }]}>{action.label}</ThemedText>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <View style={styles.header}>
          <ThemedText style={TextStyles.largeTitle}>Communities</ThemedText>
          <Pressable
            onPress={() => searchRef.current?.focus()}
            style={styles.headerAction}
            accessibilityRole="button"
            accessibilityLabel="Search"
          >
            <Ionicons name="search-outline" size={22} color={theme.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={[styles.search, { backgroundColor: theme.surface }]}>
            <Ionicons name="search-outline" size={18} color={theme.textMuted} />
            <TextInput
              ref={searchRef}
              value={query}
              onChangeText={setQuery}
              placeholder="Search communities"
              placeholderTextColor={theme.textMuted}
              accessibilityLabel="Search communities"
              style={[styles.searchInput, { color: theme.text }]}
              returnKeyType="search"
            />
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {FILTERS.map((f) => {
              const active = filter === f.key;
              const color = active ? theme.inverseText : theme.text;
              return (
                <Pressable
                  key={f.key}
                  onPress={() => setFilter(f.key)}
                  accessibilityRole="button"
                  accessibilityLabel={f.label}
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.chip,
                    active
                      ? { backgroundColor: theme.inverseBackground, borderColor: theme.inverseBackground }
                      : { borderColor: theme.border },
                  ]}
                >
                  {f.icon ? <Ionicons name={f.icon} size={16} color={color} /> : null}
                  <ThemedText style={[TextStyles.labelSmall, { color }]}>{f.label}</ThemedText>
                </Pressable>
              );
            })}
          </ScrollView>

          {joined.length > 0 ? (
            <View>
              {section("Your communities", { label: "Manage", onPress: openCommunity })}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
                {joined.map((c) => {
                  const isActive = c.id === activeId;
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => open(c.id)}
                      accessibilityRole="button"
                      accessibilityLabel={isActive ? `${c.name}, viewing` : c.name}
                      style={[styles.pill, { borderColor: isActive ? theme.brand : theme.border }]}
                    >
                      <CommunityAvatar communityId={c.id} name={c.name} size={32} />
                      <ThemedText style={[TextStyles.labelSmall, styles.pillName]} numberOfLines={1}>
                        {c.name}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          {shown.length > 0 ? (
            <View>
              {section(
                "Suggested for you",
                suggested.length > SUGGESTION_PREVIEW && q === ""
                  ? { label: showAll ? "Show less" : "See all", onPress: () => setShowAll((v) => !v) }
                  : undefined,
              )}
              <View style={styles.cards}>
                {shown.map((c) => {
                  const overview = byId.get(c.id);
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => open(c.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${c.name}`}
                      style={({ pressed }) => [styles.card, { borderColor: theme.border }, pressed && styles.pressed]}
                    >
                      <View style={styles.cardTop}>
                        <CommunityAvatar communityId={c.id} name={c.name} size={48} shape="rounded" />
                        <View style={styles.cardText}>
                          <ThemedText style={TextStyles.name} numberOfLines={2}>
                            {c.name}
                          </ThemedText>
                          {overview ? (
                            <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
                              {summaryLine(overview)}
                            </ThemedText>
                          ) : null}
                        </View>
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
                      </View>
                      {c.description ? (
                        <ThemedText style={TextStyles.secondary} themeColor="textSecondary" numberOfLines={2}>
                          {c.description}
                        </ThemedText>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {suggested.length === 0 && (joined.length === 0 || (filter === "ALL" && q === "")) ? (
            <ThemedText style={styles.empty} themeColor="textSecondary">
              {q || filter !== "ALL"
                ? "No communities match your search."
                : "No other communities share your countries. Search to find the rest."}
            </ThemedText>
          ) : null}

          {actionError ? (
            <ThemedText style={[styles.empty, { color: theme.danger }]} accessibilityRole="alert">
              {actionError}
            </ThemedText>
          ) : null}

          <View>
            {section("Explore")}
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
                    style={[styles.exploreCard, { borderColor: theme.border }, !enabled && styles.disabled]}
                  >
                    <Ionicons name={entry.icon} size={24} color={enabled ? theme.brand : theme.textSecondary} />
                    <ThemedText style={TextStyles.name}>{entry.label}</ThemedText>
                    <ThemedText style={TextStyles.caption} themeColor="textSecondary" numberOfLines={2}>
                      {enabled ? entry.blurb : "Not available in this community"}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </ScrollView>
        <JoinedSheet community={welcome} onClose={() => setWelcome(null)} onView={(id) => void view(id)} />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: Space.lg,
    paddingRight: Space.sm,
    paddingVertical: Space.sm,
  },
  headerAction: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  scroll: { paddingBottom: Space.xxxl, gap: Space.lg },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    height: 40,
    marginHorizontal: Space.lg,
    paddingHorizontal: Space.md,
    borderRadius: BorderRadius.full,
  },
  searchInput: { flex: 1, ...TextStyles.body, paddingVertical: 0 },
  chips: { gap: Space.sm, paddingHorizontal: Space.lg },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.xs,
    height: 32,
    paddingHorizontal: Space.md,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Space.lg,
    paddingBottom: Space.sm,
  },
  pills: { gap: Space.sm, paddingHorizontal: Space.lg },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    padding: 4,
    paddingRight: Space.md,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  pillName: { maxWidth: 180 },
  cards: { gap: Space.md, paddingHorizontal: Space.lg },
  card: { gap: Space.md, padding: Space.lg, borderWidth: 1, borderRadius: BorderRadius.lg },
  cardTop: { flexDirection: "row", alignItems: "center", gap: Space.md },
  cardText: { flex: 1, minWidth: 0, gap: 2 },
  join: {
    minWidth: 64,
    height: 34,
    paddingHorizontal: Space.md,
    borderRadius: BorderRadius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  empty: { textAlign: "center", paddingHorizontal: Space.lg, ...TextStyles.secondary },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm, paddingHorizontal: Space.lg },
  exploreCard: {
    flexGrow: 1,
    flexBasis: "47%",
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    padding: Space.lg,
    gap: Space.xs,
    minHeight: 96,
  },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
});
