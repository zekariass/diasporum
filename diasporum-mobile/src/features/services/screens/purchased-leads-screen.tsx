/**
 * Purchased leads — the provider's history of unlocked jobs across every
 * provider profile they manage, newest first, with cursor pagination.
 */
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ApiError } from "@/core/api/api-error";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { StateView } from "@/shared/components/screen-states";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { LeadStatusPill } from "../components/lead-purchase-card";
import { ScreenHeader, serviceStyles } from "../components/service-ui";
import { createServiceMarketplaceApi } from "../services/service-marketplace-api";
import type { PurchasedLead } from "../types/service-marketplace-types";
import { formatLeadPrice } from "../utils/lead-purchase";

export default function PurchasedLeadsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { apiClient } = useSession();
  const api = useMemo(() => createServiceMarketplaceApi(apiClient), [apiClient]);
  const [items, setItems] = useState<PurchasedLead[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingMoreRef = useRef(false);

  const loadFirst = useCallback(async () => {
    setError(null);
    try {
      const page = await api.purchasedLeads(undefined, undefined, 20);
      setItems(page.items);
      setCursor(page.nextCursor);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load your leads.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api]);

  useFocusEffect(
    useCallback(() => {
      void loadFirst();
    }, [loadFirst]),
  );

  async function loadMore() {
    if (!cursor || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await api.purchasedLeads(undefined, cursor, 20);
      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setCursor(page.nextCursor);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load more leads.");
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }

  return (
    <ThemedView style={serviceStyles.root}>
      <SafeAreaView style={serviceStyles.root} edges={["top", "left", "right"]}>
        <ScreenHeader back menu title="Purchased leads" />
        {loading ? (
          <ActivityIndicator style={styles.loading} color={theme.primary} accessibilityLabel="Loading leads" />
        ) : error && !items.length ? (
          <StateView
            icon="cloud-offline-outline"
            tone="error"
            title="Couldn't load your leads"
            body={error}
            actionLabel="Try again"
            onAction={() => {
              setLoading(true);
              void loadFirst();
            }}
          />
        ) : (
          <FlatList
            data={items}
            keyExtractor={(item) => item.id}
            contentContainerStyle={items.length ? styles.list : styles.emptyList}
            ItemSeparatorComponent={() => <View style={{ height: Spacing.two + 4 }} />}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                tintColor={theme.primary}
                onRefresh={() => {
                  setRefreshing(true);
                  void loadFirst();
                }}
              />
            }
            onEndReachedThreshold={0.4}
            onEndReached={() => void loadMore()}
            ListHeaderComponent={
              items.length ? (
                <ThemedText type="small" themeColor="textSecondary" style={styles.intro}>
                  Jobs you’ve unlocked. Tap one to see the customer’s contact details or message them.
                </ThemedText>
              ) : undefined
            }
            ListEmptyComponent={
              <StateView
                icon="key-outline"
                tone="primary"
                title="No purchased leads yet"
                body="When you unlock a job, it appears here with the customer's contact details."
                actionLabel="Browse available jobs"
                onAction={() => router.push("/(app)/services/requests/discover" as never)}
              />
            }
            ListFooterComponent={
              loadingMore ? <ActivityIndicator style={styles.more} color={theme.primary} /> : undefined
            }
            renderItem={({ item }) => (
              <LeadRow
                lead={item}
                onPress={() =>
                  router.push(
                    `/(app)/services/requests/${item.serviceRequestId}?providerId=${item.serviceProviderId}` as never,
                  )
                }
              />
            )}
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

function LeadRow({ lead, onPress }: { lead: PurchasedLead; onPress: () => void }) {
  const theme = useTheme();
  const active = lead.status === "ACTIVE";
  const jobOpen = ["OPEN", "PAUSED"].includes(lead.requestStatus);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open lead ${lead.requestTitle}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement,
          borderColor: theme.border,
        },
      ]}
    >
      <View style={styles.rowBetween}>
        <ThemedText type="small" style={{ color: theme.primary, fontWeight: "700", flex: 1 }} numberOfLines={1}>
          {lead.categoryDisplayName}
        </ThemedText>
        <LeadStatusPill
          label={!active ? "Revoked" : jobOpen ? "Unlocked" : "Job closed"}
          tone={!active ? "error" : jobOpen ? "success" : "neutral"}
        />
      </View>
      <ThemedText type="subtitle" numberOfLines={2}>
        {lead.requestTitle}
      </ThemedText>
      <View style={styles.meta}>
        <Meta icon="person-outline" text={lead.customerDisplayName} />
        {lead.chatEnabled ? <Meta icon="chatbubble-ellipses-outline" text="Chat" /> : null}
        {lead.contactDetailsUnlocked ? <Meta icon="location-outline" text="Address" /> : null}
      </View>
      <View style={[styles.footer, { borderTopColor: theme.border }]}>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={{ flex: 1 }}>
          {new Date(lead.accessedAt).toLocaleDateString()} · {lead.providerDisplayName}
        </ThemedText>
        <ThemedText type="smallBold">
          {lead.leadPrice > 0 ? formatLeadPrice(lead.leadPrice, lead.leadCurrency) : "Free"}
        </ThemedText>
      </View>
    </Pressable>
  );
}

function Meta({ icon, text }: { icon: React.ComponentProps<typeof Ionicons>["name"]; text: string }) {
  const theme = useTheme();
  return (
    <View style={styles.metaItem}>
      <Ionicons name={icon} size={14} color={theme.textSecondary} />
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
        {text}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: Spacing.six },
  list: { padding: Spacing.three, paddingBottom: Spacing.six },
  emptyList: { flexGrow: 1, justifyContent: "center", padding: Spacing.three },
  intro: { marginBottom: Spacing.three },
  more: { margin: Spacing.three },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  rowBetween: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  meta: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.three },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "60%" },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
  },
});
