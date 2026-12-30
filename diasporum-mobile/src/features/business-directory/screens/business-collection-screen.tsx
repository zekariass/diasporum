import React, { useCallback, useMemo, useRef, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { BusinessCard } from "../components/business-card";
import {
  DIRECTORY_GUTTER,
  DirectoryButton,
  DirectoryHeader,
  EmptyState,
  ErrorView,
  IconButton,
  ListFooterLoader,
  Notice,
  SkeletonCards,
} from "../components/directory-ui";
import { createDirectoryApi } from "../services/directory-api";
import type { Business } from "../types/directory-types";
import { directoryErrorMessage } from "../utils/directory-errors";

const PAGE_SIZE = 20;

export default function BusinessCollectionScreen({ mode }: { mode: "saved" | "managed" }) {
  const router = useRouter();
  const theme = useTheme();
  const { accountId } = useLocalSearchParams<{ accountId?: string }>();
  const { apiClient } = useSession();
  const api = useMemo(() => createDirectoryApi(apiClient), [apiClient]);
  const [items, setItems] = useState<Business[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const sequenceRef = useRef(0);
  const pagingRef = useRef(false);
  const cursorRef = useRef<string | null>(null);
  const saved = mode === "saved";

  const fetchPage = useCallback(
    (nextCursor?: string) =>
      saved ? api.saved(nextCursor, PAGE_SIZE) : api.managed(accountId || undefined, nextCursor, PAGE_SIZE),
    [accountId, api, saved],
  );

  /** First page; a newer request (focus, pull to refresh) always wins. */
  const load = useCallback(
    async (refresh = false) => {
      const sequence = ++sequenceRef.current;
      pagingRef.current = false;
      setLoadingMore(false);
      setPageError(null);
      if (refresh) setRefreshing(true);
      try {
        const page = await fetchPage();
        if (sequence !== sequenceRef.current) return;
        setItems(page.items);
        cursorRef.current = page.nextCursor;
        setCursor(page.nextCursor);
        setError(null);
      } catch (cause) {
        if (sequence !== sequenceRef.current) return;
        setError(
          directoryErrorMessage(
            cause,
            saved ? "Your saved businesses didn't load." : "Your business profiles didn't load.",
          ),
        );
      } finally {
        if (sequence === sequenceRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [fetchPage, saved],
  );

  const loadMore = useCallback(async () => {
    const next = cursorRef.current;
    if (!next || pagingRef.current) return;
    pagingRef.current = true;
    const sequence = sequenceRef.current;
    setLoadingMore(true);
    setPageError(null);
    try {
      const page = await fetchPage(next);
      if (sequence !== sequenceRef.current) return;
      setItems((previous) => {
        const seen = new Set(previous.map((item) => item.id));
        return [...previous, ...page.items.filter((item) => !seen.has(item.id))];
      });
      cursorRef.current = page.nextCursor;
      setCursor(page.nextCursor);
    } catch (cause) {
      if (sequence !== sequenceRef.current) return;
      setPageError(directoryErrorMessage(cause, "More businesses didn't load."));
    } finally {
      if (sequence === sequenceRef.current) {
        pagingRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [fetchPage]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  /** Bookmark tap on the saved list: flips optimistically, restores on failure. */
  const toggleSave = useCallback(
    (business: Business) => {
      const next = !business.saved;
      const flip = (value: boolean) =>
        setItems((previous) =>
          previous.map((item) => (item.id === business.id ? { ...item, saved: value } : item)),
        );
      flip(next);
      (next ? api.save(business.id) : api.unsave(business.id)).catch(() => flip(!next));
    },
    [api],
  );

  const createRoute = `/(app)/businesses/create${accountId ? `?accountId=${accountId}` : ""}`;
  const openCreate = () => router.push(createRoute as never);

  const empty = loading ? (
    <SkeletonCards count={3} label={saved ? "Loading saved businesses" : "Loading business profiles"} />
  ) : error ? (
    <ErrorView message={error} onRetry={() => void load()} />
  ) : saved ? (
    <EmptyState
      icon="bookmark-outline"
      title="No saved businesses"
      hint="Tap the bookmark on a business profile to keep it here for later."
      actionLabel="Browse businesses"
      actionIcon="search-outline"
      onAction={() => router.push("/(app)/businesses" as never)}
    />
  ) : (
    <EmptyState
      icon="briefcase-outline"
      title="No business profiles yet"
      hint="Create a profile, add a location and photos, then publish it so people can find you."
      actionLabel="Create business profile"
      actionIcon="add"
      onAction={openCreate}
    />
  );

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top"]}>
        <DirectoryHeader
          title={saved ? "Saved businesses" : "My business profiles"}
          subtitle={
            saved
              ? "Businesses you bookmarked"
              : accountId
                ? "Profiles managed by this Business Account"
                : "Profiles you own or help manage"
          }
          action={
            saved ? undefined : (
              <IconButton icon="add" label="Create business profile" onPress={openCreate} />
            )
          }
        />
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <BusinessCard
              business={item}
              showStatus={!saved}
              onToggleSave={saved ? () => toggleSave(item) : undefined}
              onPress={() =>
                router.push(
                  (saved ? `/(app)/businesses/${item.id}` : `/(app)/businesses/${item.id}/manage`) as never,
                )
              }
            />
          )}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void load(true)}
              tintColor={theme.brand}
              colors={[theme.brand]}
            />
          }
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.4}
          ListHeaderComponent={
            error && items.length > 0 ? (
              <Notice tone="error" body={error} actionLabel="Try again" onAction={() => void load(true)} />
            ) : undefined
          }
          ListEmptyComponent={empty}
          ListFooterComponent={
            pageError ? (
              <View style={styles.pageError}>
                <ThemedText type="small" themeColor="textSecondary">
                  {pageError}
                </ThemedText>
                <DirectoryButton label="Load more" variant="ghost" size="sm" onPress={() => void loadMore()} />
              </View>
            ) : (
              <ListFooterLoader visible={loadingMore && cursor !== null} />
            )
          }
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  list: {
    paddingHorizontal: DIRECTORY_GUTTER,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
    flexGrow: 1,
  },
  pageError: { alignItems: "center", gap: Spacing.one, paddingVertical: Spacing.three },
});
