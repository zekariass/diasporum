import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Location from "expo-location";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/shared/theme/spacing";
import { createServiceMarketplaceApi } from "../services/service-marketplace-api";
import type { ServiceCategory, ServiceProvider } from "../types/service-marketplace-types";
import {
  Chip,
  ChipRow,
  CollectionState,
  IconButton,
  InlineAlert,
  ListFooterLoader,
  ProviderCard,
  ScreenHeader,
  SearchBar,
  serviceStyles,
} from "../components/service-ui";
import { SponsoredCard } from "@/features/ads/components/sponsored-card";
import { sponsoredRowKey, useSponsoredList } from "@/features/ads/hooks/use-sponsored-list";

const providerKey = (item: ServiceProvider) => item.id;
const SEARCH_DEBOUNCE_MS = 350;

type Mode = "mine" | "discover" | "matching";

const TITLES: Record<Mode, { title: string; subtitle: string }> = {
  mine: { title: "My provider profiles", subtitle: "Manage how you offer services" },
  discover: { title: "Browse providers", subtitle: "Approved pros in your community" },
  matching: { title: "Matching providers", subtitle: "Pros who cover this request" },
};

export default function ProviderCollectionScreen({ mode }: { mode: Mode }) {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createServiceMarketplaceApi(apiClient), [apiClient]);
  const [items, setItems] = useState<ServiceProvider[]>([]);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [categoryId, setCategoryId] = useState<string>();
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [coordinates, setCoordinates] = useState<{ latitude: number; longitude: number }>();
  const [sort, setSort] = useState<"NEWEST" | "DISTANCE">(mode === "matching" ? "DISTANCE" : "NEWEST");
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Latest-wins: a filter change while a page is loading must not be dropped,
  // and a stale response must not overwrite newer results.
  const requestSeq = useRef(0);
  const pagingRef = useRef(false);
  const sponsored = useSponsoredList("SERVICE_NATIVE", items, providerKey, {
    enabled: mode === "discover",
  });

  useEffect(() => {
    if (mode !== "discover") return;
    api
      .categories()
      .then((all) =>
        setCategories(
          all.filter((category) => category.parentId == null).sort((a, b) => a.sortOrder - b.sortOrder),
        ),
      )
      .catch(() => setCategories([]));
  }, [api, mode]);

  useEffect(() => {
    const task = setTimeout(() => setDebouncedQ(q.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(task);
  }, [q]);

  const fetchPage = useCallback(
    (nextCursor?: string) =>
      mode === "mine"
        ? api.myProviders(undefined, nextCursor)
        : mode === "matching" && id
          ? api.matchingProviders(id, 100, sort, nextCursor)
          : api.discoverProviders(
              {
                categoryId,
                q: debouncedQ || undefined,
                sort,
                ...(coordinates
                  ? {
                      originLatitude: coordinates.latitude,
                      originLongitude: coordinates.longitude,
                      radiusKm: 100,
                    }
                  : {}),
              },
              nextCursor,
            ),
    [api, categoryId, coordinates, debouncedQ, id, mode, sort],
  );

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    try {
      const page = await fetchPage();
      if (seq !== requestSeq.current) return;
      setItems(page.items);
      setCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      if (seq !== requestSeq.current) return;
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load providers.");
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [fetchPage]);

  const loadMore = useCallback(async () => {
    if (!cursor || pagingRef.current || loading) return;
    pagingRef.current = true;
    setLoadingMore(true);
    const seq = requestSeq.current;
    try {
      const page = await fetchPage(cursor);
      if (seq !== requestSeq.current) return;
      setItems((current) => mergeProviders(current, page.items));
      setCursor(page.nextCursor);
    } catch (cause) {
      if (seq === requestSeq.current)
        setNotice(ApiError.isApiError(cause) ? cause.userMessage : "Could not load more providers.");
    } finally {
      pagingRef.current = false;
      setLoadingMore(false);
    }
  }, [cursor, fetchPage, loading]);

  useEffect(() => {
    const task = setTimeout(() => {
      setLoading(true);
      void load();
    }, 0);
    return () => clearTimeout(task);
  }, [load]);

  async function nearMe() {
    setLocating(true);
    setNotice(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setNotice("Location permission is needed to show nearby providers.");
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoordinates({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      setSort("DISTANCE");
    } catch {
      setNotice("Your location is unavailable. Try again or browse without distance.");
    } finally {
      setLocating(false);
    }
  }

  const filtered = Boolean(categoryId || debouncedQ || coordinates);
  const header = TITLES[mode];

  const empty =
    mode === "mine"
      ? {
          text: "You don't offer services yet",
          hint: "Create a free provider profile. Once approved, matching jobs from your community appear in Find work.",
          icon: "storefront-outline" as const,
          actionLabel: "Become a provider",
          onAction: () => router.push("/(app)/services/providers/create" as never),
        }
      : mode === "matching"
        ? {
            text: "No matching providers yet",
            hint: "Providers who cover this service and area will appear here. Approved pros can also find your request themselves.",
            icon: "people-outline" as const,
          }
        : filtered
          ? {
              text: "No providers match",
              hint: "Try another category, a different search, or remove the location filter.",
              icon: "search-outline" as const,
              actionLabel: "Clear filters",
              onAction: () => {
                setCategoryId(undefined);
                setQ("");
                setCoordinates(undefined);
                setSort("NEWEST");
              },
            }
          : {
              text: "No providers yet",
              hint: "Post a request and approved pros nearby will respond to you.",
              icon: "people-outline" as const,
              actionLabel: "Post a request",
              onAction: () => router.push("/(app)/services/requests/create" as never),
            };

  return (
    <ThemedView style={serviceStyles.root}>
      <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
        <ScreenHeader
          back
          menu
          title={header.title}
          subtitle={header.subtitle}
          right={
            mode === "mine" ? (
              <IconButton
                icon="add"
                label="Create provider profile"
                color={theme.primary}
                background={theme.primarySurface}
                onPress={() => router.push("/(app)/services/providers/create" as never)}
              />
            ) : undefined
          }
        />
        <FlatList
          data={sponsored.rows}
          keyExtractor={sponsoredRowKey}
          renderItem={({ item: row }) => row.kind === "ad"
            ? <SponsoredCard slot={row.slot} onPress={sponsored.open} style={styles.sponsored} />
            : <ProviderCard provider={row.item} />}
          onViewableItemsChanged={sponsored.onViewableItemsChanged}
          viewabilityConfig={sponsored.viewabilityConfig}
          contentContainerStyle={serviceStyles.content}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            mode === "mine" ? (
              notice ? <InlineAlert message={notice} tone="warning" /> : undefined
            ) : (
              <View style={styles.filters}>
                {mode === "discover" ? (
                  <SearchBar
                    value={q}
                    onChange={setQ}
                    placeholder="Search by name or service"
                    accessibilityLabel="Search providers"
                  />
                ) : null}
                <View style={serviceStyles.bleed}>
                  <ChipRow>
                    {mode === "discover" ? (
                      <Chip
                        label={locating ? "Locating…" : "Near me"}
                        icon={coordinates ? "navigate" : "navigate-outline"}
                        selected={Boolean(coordinates)}
                        disabled={locating}
                        accessibilityLabel={coordinates ? "Stop showing nearby providers" : "Find providers near me"}
                        onPress={() => {
                          if (coordinates) {
                            setCoordinates(undefined);
                            setSort("NEWEST");
                          } else void nearMe();
                        }}
                      />
                    ) : (
                      <>
                        <Chip
                          label="Nearest"
                          icon="navigate-outline"
                          selected={sort === "DISTANCE"}
                          onPress={() => setSort("DISTANCE")}
                        />
                        <Chip label="Newest" icon="time-outline" selected={sort === "NEWEST"} onPress={() => setSort("NEWEST")} />
                      </>
                    )}
                    {mode === "discover" && coordinates ? (
                      <Chip
                        label="Newest first"
                        icon="time-outline"
                        selected={sort === "NEWEST"}
                        onPress={() => setSort((current) => (current === "NEWEST" ? "DISTANCE" : "NEWEST"))}
                      />
                    ) : null}
                  </ChipRow>
                </View>
                {mode === "discover" && categories.length ? (
                  <View style={serviceStyles.bleed}>
                    <ChipRow>
                      <Chip label="All services" selected={!categoryId} onPress={() => setCategoryId(undefined)} />
                      {categories.map((category) => (
                        <Chip
                          key={category.id}
                          label={category.displayName}
                          selected={categoryId === category.id}
                          onPress={() =>
                            setCategoryId((current) => (current === category.id ? undefined : category.id))
                          }
                        />
                      ))}
                    </ChipRow>
                  </View>
                ) : null}
                <InlineAlert message={notice} tone="warning" />
              </View>
            )
          }
          ListEmptyComponent={
            <CollectionState
              loading={loading}
              error={error}
              empty={!loading && !error}
              emptyText={empty.text}
              emptyHint={empty.hint}
              emptyIcon={empty.icon}
              actionLabel={empty.actionLabel}
              onAction={empty.onAction}
              onRetry={() => {
                setLoading(true);
                void load();
              }}
            />
          }
          ListFooterComponent={<ListFooterLoader visible={loadingMore} />}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              tintColor={theme.primary}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
            />
          }
          onEndReachedThreshold={0.4}
          onEndReached={() => void loadMore()}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

export function mergeProviders(current: ServiceProvider[], incoming: ServiceProvider[]) {
  const ids = new Set(current.map((item) => item.id));
  return [...current, ...incoming.filter((item) => !ids.has(item.id))];
}

const styles = StyleSheet.create({
  filters: { gap: Spacing.three },
  sponsored: { marginHorizontal: 0, marginVertical: 0 },
});
