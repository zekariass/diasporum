import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { useSession } from "@/core/session/session-provider";
import { ApiError } from "@/core/api/api-error";
import { useTheme } from "@/hooks/use-theme";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { createServiceMarketplaceApi } from "../services/service-marketplace-api";
import type {
  RequestStatus,
  ServiceProvider,
  ServiceRequest,
  ServiceSort,
} from "../types/service-marketplace-types";
import {
  Chip,
  ChipRow,
  CollectionState,
  EmptyState,
  IconButton,
  InlineAlert,
  ListFooterLoader,
  RequestCard,
  ScreenHeader,
  SearchBar,
  SkeletonCards,
  serviceStyles,
} from "../components/service-ui";

const FILTER_DEBOUNCE_MS = 400;

const STATUS_FILTERS: { value?: RequestStatus; label: string }[] = [
  { label: "All" },
  { value: "DRAFT", label: "Drafts" },
  { value: "OPEN", label: "Open" },
  { value: "PAUSED", label: "Paused" },
  { value: "CLOSED", label: "Closed" },
];

const SORTS: { value: ServiceSort; label: string; needsCurrency?: boolean }[] = [
  { value: "NEWEST", label: "Newest" },
  { value: "DISTANCE", label: "Nearest" },
  { value: "PRICE_ASC", label: "Budget: low to high", needsCurrency: true },
  { value: "PRICE_DESC", label: "Budget: high to low", needsCurrency: true },
];

/** A provider can look for work only once approved and active. */
export function canFindWork(provider: ServiceProvider): boolean {
  return provider.onboardingStatus === "APPROVED" && provider.status === "ACTIVE";
}

export default function RequestCollectionScreen({ mode }: { mode: "mine" | "discover" }) {
  const { providerId: providerParam } = useLocalSearchParams<{ providerId?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient, session } = useSession();
  const api = useMemo(() => createServiceMarketplaceApi(apiClient), [apiClient]);
  const [items, setItems] = useState<ServiceRequest[]>([]);
  const [city, setCity] = useState("");
  const [currencyCode, setCurrencyCode] = useState("");
  const [filters, setFilters] = useState({ city: "", currencyCode: "" });
  const [sort, setSort] = useState<ServiceSort>("NEWEST");
  const [status, setStatus] = useState<RequestStatus>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Provider context for "Find work": the backend needs a provider id.
  const [providers, setProviders] = useState<ServiceProvider[] | null>(null);
  const [selectedProviderId, setSelectedProviderId] = useState<string | undefined>(providerParam);
  const requestSeq = useRef(0);
  const pagingRef = useRef(false);
  const countryId = session?.profile?.currentCountryId ?? undefined;

  const eligible = useMemo(() => (providers ?? []).filter(canFindWork), [providers]);
  const providerId =
    mode === "discover" ? (selectedProviderId ?? providerParam ?? eligible[0]?.id) : undefined;
  const activeProvider = providers?.find((item) => item.id === providerId) ?? null;

  useEffect(() => {
    if (mode !== "discover") return;
    let active = true;
    api
      .myProviders(undefined, undefined, 50)
      .then((page) => {
        if (active) setProviders(page.items);
      })
      .catch(() => {
        if (active) setProviders([]);
      });
    return () => {
      active = false;
    };
  }, [api, mode]);

  useEffect(() => {
    const task = setTimeout(
      () => setFilters({ city: city.trim(), currencyCode: currencyCode.trim().toUpperCase() }),
      FILTER_DEBOUNCE_MS,
    );
    return () => clearTimeout(task);
  }, [city, currencyCode]);

  const currencyValid = /^[A-Z]{3}$/.test(filters.currencyCode);
  // Price sorting needs a currency (server rule) — fall back to newest.
  const effectiveSort: ServiceSort =
    sort.startsWith("PRICE_") && !currencyValid ? "NEWEST" : sort;
  const waitingForProviders = mode === "discover" && !providerParam && providers === null;
  const noProvider = mode === "discover" && !providerId && providers !== null;

  const fetchPage = useCallback(
    (nextCursor?: string) =>
      mode === "mine"
        ? api.myRequests(status, nextCursor)
        : api.discoverRequests(
            {
              serviceProviderId: providerId,
              countryId,
              city: filters.city || undefined,
              currencyCode: currencyValid ? filters.currencyCode : undefined,
              sort: effectiveSort,
              ...(effectiveSort === "DISTANCE" ? { maxDistanceKm: 100 } : {}),
            },
            nextCursor,
          ),
    [api, countryId, currencyValid, effectiveSort, filters, mode, providerId, status],
  );

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    if (mode === "discover" && !providerId) {
      setItems([]);
      setCursor(null);
      if (!waitingForProviders) {
        setLoading(false);
        setRefreshing(false);
      }
      return;
    }
    try {
      const page = await fetchPage();
      if (seq !== requestSeq.current) return;
      setItems(page.items);
      setCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      if (seq !== requestSeq.current) return;
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load service requests.");
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [fetchPage, mode, providerId, waitingForProviders]);

  const loadMore = useCallback(async () => {
    if (!cursor || pagingRef.current || loading) return;
    pagingRef.current = true;
    setLoadingMore(true);
    const seq = requestSeq.current;
    try {
      const page = await fetchPage(cursor);
      if (seq !== requestSeq.current) return;
      setItems((current) => mergeRequests(current, page.items));
      setCursor(page.nextCursor);
    } catch (cause) {
      if (seq === requestSeq.current)
        setNotice(ApiError.isApiError(cause) ? cause.userMessage : "Could not load more requests.");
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

  const statusLabel = STATUS_FILTERS.find((item) => item.value === status)?.label;

  function emptyState() {
    if (mode === "mine") {
      return status
        ? {
            text: `No ${statusLabel?.toLowerCase()} requests`,
            hint: "Requests with this status will show up here.",
            actionLabel: "Show all requests",
            onAction: () => setStatus(undefined),
          }
        : {
            text: "No requests yet",
            hint: "Tell local pros what you need — it's free to post and you'll get responses and quotes.",
            actionLabel: "Post your first request",
            onAction: () => router.push("/(app)/services/requests/create" as never),
          };
    }
    const filtered = Boolean(filters.city || filters.currencyCode || effectiveSort !== "NEWEST");
    return filtered
      ? {
          text: "No requests match these filters",
          hint: "Try another city or currency, or sort by newest.",
          actionLabel: "Clear filters",
          onAction: () => {
            setCity("");
            setCurrencyCode("");
            setSort("NEWEST");
          },
        }
      : {
          text: "No open requests right now",
          hint: "New jobs for the services you offer will appear here. Pull down to refresh, or add more services to your profile.",
          actionLabel: activeProvider ? "Edit my services" : undefined,
          onAction: activeProvider
            ? () => router.push(`/(app)/services/providers/edit/${activeProvider.id}` as never)
            : undefined,
        };
  }
  const empty = emptyState();

  function discoverHeader() {
    return (
      <View style={styles.filters}>
        {eligible.length > 1 ? (
          <View style={styles.group}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              Finding work as
            </ThemedText>
            <View style={serviceStyles.bleed}>
              <ChipRow>
                {eligible.map((provider) => (
                  <Chip
                    key={provider.id}
                    label={provider.displayName}
                    icon={provider.businessAccountId ? "briefcase-outline" : "person-outline"}
                    selected={provider.id === providerId}
                    onPress={() => setSelectedProviderId(provider.id)}
                  />
                ))}
              </ChipRow>
            </View>
          </View>
        ) : activeProvider ? (
          <View style={[styles.asProvider, { backgroundColor: theme.backgroundElement }]}>
            <Ionicons name="person-circle-outline" size={18} color={theme.primary} />
            <ThemedText type="small" numberOfLines={1} style={styles.flex}>
              Jobs matching <ThemedText type="smallBold">{activeProvider.displayName}</ThemedText>
            </ThemedText>
          </View>
        ) : null}
        <SearchBar
          value={city}
          onChange={setCity}
          placeholder="Filter by city"
          accessibilityLabel="Filter by city"
        />
        <View style={serviceStyles.bleed}>
          <ChipRow>
            {SORTS.map((option) => {
              const disabled = option.needsCurrency && !currencyValid;
              return (
                <Chip
                  key={option.value}
                  label={option.label}
                  selected={effectiveSort === option.value}
                  disabled={disabled}
                  accessibilityLabel={
                    disabled ? `${option.label} (enter a currency first)` : option.label
                  }
                  onPress={() => setSort(option.value)}
                />
              );
            })}
          </ChipRow>
        </View>
        <View style={styles.currencyRow}>
          <View
            style={[
              styles.currencyBox,
              { backgroundColor: theme.backgroundElement, borderColor: theme.border },
            ]}
          >
            <Ionicons name="cash-outline" size={16} color={theme.textSecondary} />
            <TextInput
              accessibilityLabel="Filter by currency"
              placeholder="USD"
              placeholderTextColor={theme.textMuted}
              maxLength={3}
              autoCapitalize="characters"
              autoCorrect={false}
              value={currencyCode}
              onChangeText={setCurrencyCode}
              style={[styles.currencyInput, { color: theme.text }]}
            />
          </View>
          <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
            Budget currency — needed to sort by budget.
          </ThemedText>
        </View>
        <InlineAlert message={notice} tone="warning" />
      </View>
    );
  }

  const title = mode === "mine" ? "My requests" : "Find work";
  const subtitle =
    mode === "mine" ? "Jobs you've posted" : "Open requests for your services";

  if (mode === "discover" && (waitingForProviders || noProvider)) {
    const pending = (providers ?? []).length > 0;
    return (
      <ThemedView style={serviceStyles.root}>
        <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
          <ScreenHeader back menu title={title} subtitle={subtitle} />
          <View style={serviceStyles.content}>
            {waitingForProviders ? (
              <SkeletonCards label="Loading your provider profiles" />
            ) : pending ? (
              <EmptyState
                icon="hourglass-outline"
                title="Your provider profile isn't approved yet"
                hint="Open requests appear here once a provider profile is approved and active. Check its status and next steps."
                actionLabel="View my provider profiles"
                onAction={() => router.push("/(app)/services/providers/mine" as never)}
              />
            ) : (
              <EmptyState
                icon="briefcase-outline"
                title="Become a provider to find work"
                hint="Create a free provider profile with the services you offer and your coverage area. Once approved, matching jobs show up here."
                actionLabel="Become a provider"
                actionIcon="person-add-outline"
                onAction={() => router.push("/(app)/services/providers/create" as never)}
              />
            )}
          </View>
        </SafeAreaView>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={serviceStyles.root}>
      <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
        <ScreenHeader
          back
          menu
          title={title}
          subtitle={subtitle}
          right={
            mode === "mine" ? (
              <IconButton
                icon="add"
                label="Post a request"
                color={theme.primary}
                background={theme.primarySurface}
                onPress={() => router.push("/(app)/services/requests/create" as never)}
              />
            ) : undefined
          }
        />
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <RequestCard request={item} providerId={mode === "discover" ? providerId : undefined} />
          )}
          contentContainerStyle={serviceStyles.content}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            mode === "mine" ? (
              <View style={styles.filters}>
                <View style={serviceStyles.bleed}>
                  <ChipRow>
                    {STATUS_FILTERS.map((option) => (
                      <Chip
                        key={option.value ?? "ALL"}
                        label={option.label}
                        selected={status === option.value}
                        onPress={() => setStatus(option.value)}
                      />
                    ))}
                  </ChipRow>
                </View>
                <InlineAlert message={notice} tone="warning" />
              </View>
            ) : (
              discoverHeader()
            )
          }
          ListEmptyComponent={
            <CollectionState
              loading={loading}
              error={error}
              empty={!loading && !error}
              emptyText={empty.text}
              emptyHint={empty.hint}
              emptyIcon={mode === "mine" ? "document-text-outline" : "megaphone-outline"}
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

export function mergeRequests(current: ServiceRequest[], incoming: ServiceRequest[]) {
  const ids = new Set(current.map((item) => item.id));
  return [...current, ...incoming.filter((item) => !ids.has(item.id))];
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  filters: { gap: Spacing.three },
  group: { gap: Spacing.two },
  asProvider: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: BorderRadius.full,
  },
  currencyRow: { flexDirection: "row", alignItems: "center", gap: Spacing.three },
  currencyBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one,
    borderWidth: 1,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.three,
    minHeight: 44,
    width: 104,
  },
  currencyInput: { flex: 1, fontSize: 15, fontWeight: "600", paddingVertical: Spacing.two },
});
