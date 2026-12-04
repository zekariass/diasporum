/**
 * DiscoverScreen — the Discover tab: community search, joined communities,
 * communities to join (Join / Joined / Default states) and an Explore section
 * linking to Events, Shop, Dating and the Business Directory. Explore cards
 * for modules that are off in the active community render disabled with a
 * friendly note instead of leading to a dead end.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { TextStyles } from "@/shared/theme/text-styles";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { PrimaryButton } from "@/shared/components/primary-button";
import { ErrorState } from "@/shared/components/error-state";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { useThemedStyles } from "@/hooks/use-themed-styles";
import { useTheme } from "@/hooks/use-theme";
import type { ThemeTokens } from "@/constants/theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { isCommunityModuleEnabled } from "@/core/session/community-capabilities";
import { createCommunityApi } from "../services/community-api";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import type { CommunityView } from "../types/community-types";
import { EXPLORE_ENTRIES } from "../utils/explore-entries";
import { FEATURE_FLAGS } from "@/core/config/feature-flags";

export default function DiscoverScreen() {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const router = useRouter();
  const { apiClient, session, setActiveCommunity, joinCommunity } = useSession();
  const [available, setAvailable] = useState<CommunityView[]>([]);
  const [details, setDetails] = useState<Map<string, CommunityView>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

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
  const defaultId = session?.access?.defaultCommunityId ?? null;
  const joinedIds = useMemo(() => new Set(memberships.map((m) => m.communityId)), [memberships]);
  const q = query.trim().toLowerCase();
  const matches = (name: string) => q === "" || name.toLowerCase().includes(q);

  const joined = memberships
    .map((m) => ({ id: m.communityId, name: details.get(m.communityId)?.name ?? m.communityId }))
    .filter((c) => matches(c.name));
  const toJoin = available.filter((c) => !joinedIds.has(c.id) && matches(c.name));

  async function act(communityId: string) {
    if (busyId) return;
    setBusyId(communityId);
    setActionError(null);
    try {
      if (!joinedIds.has(communityId)) await joinCommunity(communityId);
      await setActiveCommunity(communityId);
    } catch (err) {
      setActionError(ApiError.isApiError(err) ? err.userMessage : "Failed to update community.");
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

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        <View style={styles.header}>
          <ThemedText style={TextStyles.largeTitle}>Discover</ThemedText>
        </View>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={[styles.search, { backgroundColor: theme.backgroundElement }]}>
            <Ionicons name="search-outline" size={18} color={theme.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search communities"
              placeholderTextColor={theme.textSecondary}
              accessibilityLabel="Search communities"
              style={[styles.searchInput, { color: theme.text }]}
              returnKeyType="search"
            />
          </View>

          {joined.length > 0 ? (
            <View style={styles.section}>
              <ThemedText style={styles.sectionTitle}>Your communities</ThemedText>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
                {joined.map((c) => {
                  const isActive = c.id === activeId;
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => void act(c.id)}
                      disabled={isActive || busyId !== null}
                      accessibilityRole="button"
                      accessibilityLabel={isActive ? `${c.name}, active` : `Switch to ${c.name}`}
                      style={[
                        styles.pill,
                        {
                          backgroundColor: isActive ? theme.brandSubtle : theme.canvas,
                          borderColor: isActive ? theme.brand : theme.borderDefault,
                        },
                      ]}
                    >
                      <View style={styles.pillAvatar}>
                        <ThemedText style={styles.pillAvatarText}>{c.name[0]?.toUpperCase()}</ThemedText>
                      </View>
                      <ThemedText style={styles.pillName} numberOfLines={1}>
                        {c.name}
                      </ThemedText>
                      {c.id === defaultId ? (
                        <ThemedText style={styles.tag} themeColor="textSecondary">
                          Default
                        </ThemedText>
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          {toJoin.length > 0 ? (
            <View style={styles.section}>
              <ThemedText style={styles.sectionTitle}>Communities to join</ThemedText>
              {toJoin.map((c) => (
                <View key={c.id} style={[styles.card, { backgroundColor: theme.canvas, borderColor: theme.borderDefault }]}>
                  <View style={styles.cardAvatar}>
                    <ThemedText style={styles.cardAvatarText}>{c.name[0]?.toUpperCase()}</ThemedText>
                  </View>
                  <View style={styles.cardText}>
                    <ThemedText style={styles.cardName}>{c.name}</ThemedText>
                    {c.description ? (
                      <ThemedText style={styles.cardDesc} numberOfLines={2} themeColor="textSecondary">
                        {c.description}
                      </ThemedText>
                    ) : null}
                  </View>
                  <PrimaryButton
                    label={busyId === c.id ? "Joining…" : "Join"}
                    onPress={() => void act(c.id)}
                    disabled={busyId !== null}
                    variant="primary"
                    style={styles.joinBtn}
                  />
                </View>
              ))}
            </View>
          ) : null}

          {joined.length === 0 && toJoin.length === 0 ? (
            <ThemedText style={styles.empty} themeColor="textSecondary">
              {q ? "No communities match your search." : "No communities found for your origin country yet."}
            </ThemedText>
          ) : null}

          {actionError ? (
            <ThemedText style={styles.error} accessibilityRole="alert">
              {actionError}
            </ThemedText>
          ) : null}

          <View style={styles.section}>
            <ThemedText style={styles.sectionTitle}>Explore</ThemedText>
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
                    accessibilityHint={enabled ? undefined : "Not available in your active community"}
                    accessibilityState={{ disabled: !enabled }}
                    style={[
                      styles.exploreCard,
                      { backgroundColor: theme.canvas, borderColor: theme.borderDefault },
                      !enabled && styles.disabled,
                    ]}
                  >
                    <Ionicons name={entry.icon} size={24} color={enabled ? theme.brand : theme.textSecondary} />
                    <ThemedText style={styles.exploreLabel}>{entry.label}</ThemedText>
                    <ThemedText style={styles.exploreBlurb} themeColor="textSecondary" numberOfLines={2}>
                      {enabled ? entry.blurb : "Not available in this community"}
                    </ThemedText>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const createStyles = (theme: ThemeTokens) =>
  StyleSheet.create({
    root: { flex: 1 },
    safeArea: { flex: 1 },
    header: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three, paddingBottom: Spacing.two },
    scroll: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.five, gap: Spacing.four },
    search: {
      flexDirection: "row",
      alignItems: "center",
      gap: Spacing.two,
      height: 44,
      paddingHorizontal: Spacing.three,
      borderRadius: BorderRadius.full,
    },
    searchInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
    section: { gap: Spacing.two },
    sectionTitle: { ...TextStyles.headline },
    pills: { gap: Spacing.two },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: Spacing.two,
      padding: 5,
      paddingRight: Spacing.three,
      borderRadius: 999,
      borderWidth: 1,
    },
    pillAvatar: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: theme.brandSubtle,
      alignItems: "center",
      justifyContent: "center",
    },
    pillAvatarText: { fontSize: 14, fontWeight: "700", color: theme.brand },
    pillName: { ...TextStyles.labelSmall, maxWidth: 140 },
    tag: { fontSize: 11 },
    card: {
      flexDirection: "row",
      alignItems: "center",
      borderRadius: BorderRadius.lg,
      borderWidth: 1,
      padding: Spacing.three,
      gap: Spacing.two,
      minHeight: 64,
    },
    cardAvatar: {
      width: 48,
      height: 48,
      borderRadius: BorderRadius.md,
      backgroundColor: theme.brandSubtle,
      alignItems: "center",
      justifyContent: "center",
    },
    cardAvatarText: { fontSize: 20, fontWeight: "700", color: theme.brand },
    cardText: { flex: 1, gap: 2 },
    cardName: { ...TextStyles.headline },
    cardDesc: { ...TextStyles.secondary },
    joinBtn: { minWidth: 72, minHeight: 36, paddingVertical: 6 },
    empty: { textAlign: "center", fontSize: 14 },
    error: { fontSize: 13, color: theme.danger, textAlign: "center" },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
    exploreCard: {
      flexGrow: 1,
      flexBasis: "47%",
      borderRadius: BorderRadius.lg,
      borderWidth: 1,
      padding: Spacing.three,
      gap: 4,
      minHeight: 96,
    },
    disabled: { opacity: 0.5 },
    exploreLabel: { ...TextStyles.headline, marginTop: 4 },
    exploreBlurb: { ...TextStyles.caption },
  });
