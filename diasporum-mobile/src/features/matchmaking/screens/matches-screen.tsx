import React, { useCallback, useRef } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { MatchmakingHeader } from "../components/matchmaking-header";
import { MatchGrid } from "../components/match-grid";
import {
  DatingSectionTabs,
  EmptyState,
} from "../components/matchmaking-ui";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { usePagedMatchmaking } from "../hooks/use-paged-matchmaking";
import type { MatchView } from "../types/matchmaking-types";
import { AppTabBar } from "@/core/navigation/app-tab-bar";

const matchId = (match: MatchView) => match.id;

/**
 * Matches — a two-column grid of genuine mutual matches only. Chats with
 * matches live on the separate Messages destination; this screen never shows
 * conversation previews.
 */
export default function MatchesScreen() {
  const theme = useTheme();
  const api = useMatchmakingApi();
  const fetcher = useCallback((cursor?: string) => api.matches(cursor), [api]);
  const page = usePagedMatchmaking(
    fetcher,
    matchId,
    "Your matches could not be loaded.",
  );
  const hasFocused = useRef(false);
  const { refresh } = page;
  useFocusEffect(
    useCallback(() => {
      if (hasFocused.current) refresh();
      hasFocused.current = true;
    }, [refresh]),
  );

  // Only show a count once the whole list has loaded — with no next cursor,
  // items.length is the reliable total the backend exposes.
  const matchCount =
    page.nextCursor === null && !page.loading ? page.items.length : null;

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top"]}>
        <MatchmakingHeader showFilter={false} />
        <DatingSectionTabs active="matches" />
        <View style={styles.heading}>
          <ThemedText style={styles.title} accessibilityRole="header">
            Matches{matchCount !== null ? ` (${matchCount})` : ""}
          </ThemedText>
        </View>
        {page.loading ? (
          <ActivityIndicator style={styles.loader} color={theme.brand} />
        ) : page.error && page.items.length === 0 ? (
          <ErrorState message={page.error} onRetry={page.refresh} />
        ) : (
          <MatchGrid
            items={page.items}
            refreshing={page.refreshing}
            loadingMore={page.loadingMore}
            onRefresh={page.refresh}
            onLoadMore={page.loadMore}
            empty={
              <EmptyState
                title="Your matches will appear here"
                body="When you and another person Like each other, you'll find your match here."
                action={
                  <PrimaryButton
                    label="Discover people"
                    onPress={() => router.replace("/(app)/matchmaking" as never)}
                  />
                }
              />
            }
          />
        )}
        {page.error && page.items.length > 0 ? (
          <View style={styles.inlineError}>
            <ThemedText themeColor="error" style={styles.inlineErrorText}>
              {page.error}
            </ThemedText>
            <PrimaryButton
              label="Retry loading matches"
              variant="secondary"
              onPress={page.retry}
            />
          </View>
        ) : null}
      </SafeAreaView>
      <AppTabBar active="discover" />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  heading: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
  },
  title: { fontSize: 26, lineHeight: 32, fontWeight: "800" },
  loader: { marginTop: Spacing.six },
  inlineError: {
    alignItems: "center",
    gap: Spacing.two,
    padding: Spacing.three,
  },
  inlineErrorText: { textAlign: "center" },
});
