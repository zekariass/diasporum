import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { AppTabBar } from "@/core/navigation/app-tab-bar";
import { useActivity } from "@/features/notifications/hooks/use-activity";
import { useTheme } from "@/hooks/use-theme";
import { RoundIconButton } from "@/shared/components/concept-kit";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Spacing } from "@/shared/theme/spacing";
import { DatingHeader } from "../components/dating-header";
import { LikesStrip, MatchList } from "../components/match-list";
import { DatingSectionTabs, EmptyState } from "../components/matchmaking-ui";
import { useMatchmakingApi } from "../hooks/use-matchmaking-api";
import { usePagedMatchmaking } from "../hooks/use-paged-matchmaking";
import type { MatchView, PublicMatchmakingProfile } from "../types/matchmaking-types";

const matchId = (match: MatchView) => match.id;

/**
 * Matches — the people who like the viewer as a row of circles, then the
 * genuine mutual matches as rows with a chat button. Full chats live on the
 * separate Messages destination; this screen shows no message previews.
 */
export default function MatchesScreen() {
  const theme = useTheme();
  const api = useMatchmakingApi();
  const { notificationsUnread } = useActivity();
  const fetcher = useCallback((cursor?: string) => api.matches(cursor), [api]);
  const page = usePagedMatchmaking(fetcher, matchId, "Your matches could not be loaded.");
  const [likes, setLikes] = useState<PublicMatchmakingProfile[]>([]);
  const [moreLikes, setMoreLikes] = useState(false);

  // The strip is a glance only; the Likes list owns paging and errors.
  const loadLikes = useCallback(() => {
    api
      .receivedLikes()
      .then((result) => {
        setLikes(result.items);
        setMoreLikes(result.nextCursor != null);
      })
      .catch(() => {
        setLikes([]);
        setMoreLikes(false);
      });
  }, [api]);
  useEffect(() => {
    loadLikes();
  }, [loadLikes]);

  const hasFocused = useRef(false);
  const { refresh } = page;
  const refreshAll = useCallback(() => {
    refresh();
    loadLikes();
  }, [loadLikes, refresh]);
  useFocusEffect(
    useCallback(() => {
      if (hasFocused.current) refreshAll();
      hasFocused.current = true;
    }, [refreshAll]),
  );

  // Only show a count once the whole list has loaded — with no next cursor,
  // items.length is the reliable total the backend exposes.
  const matchCount = page.nextCursor === null && !page.loading ? page.items.length : null;

  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]}>
      <SafeAreaView style={styles.root} edges={["top"]}>
        <DatingHeader
          navMenu
          title="Dating"
          actions={
            <>
              <RoundIconButton
                variant="raised"
                icon="notifications-outline"
                label="Notifications"
                badge={notificationsUnread > 0}
                onPress={() => router.push("/(app)/notifications" as never)}
              />
              <RoundIconButton
                variant="raised"
                icon="shield-checkmark-outline"
                label="Safety and settings"
                onPress={() => router.push("/(app)/matchmaking/settings" as never)}
              />
            </>
          }
        />
        <DatingSectionTabs active="matches" />
        {page.loading ? (
          <ActivityIndicator style={styles.loader} color={theme.brand} />
        ) : page.error && page.items.length === 0 ? (
          <ErrorState message={page.error} onRetry={refreshAll} />
        ) : (
          <MatchList
            items={page.items}
            matchCount={matchCount}
            header={<LikesStrip likes={likes} more={moreLikes} />}
            refreshing={page.refreshing}
            loadingMore={page.loadingMore}
            onRefresh={refreshAll}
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
            <ThemedText themeColor="danger" style={styles.inlineErrorText}>
              {page.error}
            </ThemedText>
            <PrimaryButton label="Retry loading matches" variant="secondary" onPress={page.retry} />
          </View>
        ) : null}
      </SafeAreaView>
      <AppTabBar active="discover" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loader: { marginTop: Spacing.six },
  inlineError: { alignItems: "center", gap: Spacing.two, padding: Spacing.three },
  inlineErrorText: { textAlign: "center" },
});
