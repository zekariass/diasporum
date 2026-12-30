/**
 * TicketOrdersScreen — "My orders".
 * Route: /(app)/events/orders
 * GET /me/ticket-orders (cursor paging). Each row: order number, status chip,
 * total (server amount), date, and a live expiry countdown while the order is
 * still awaiting checkout/payment. Tap → order detail (cancel / refund).
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { safeBack } from "@/core/navigation/safe-back";
import { useTheme } from "@/hooks/use-theme";

import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { formatAmount } from "@/features/billing/utils/billing-format";
import { useTicketApi } from "../hooks/use-ticket-api";
import { useCountdown } from "../hooks/use-countdown";
import { EventsHeader } from "../components/events-header";
import { EventsEmpty } from "../components/event-states";
import { StatusChip, TicketSkeleton } from "../components/ticket-ui";
import type { TicketOrder } from "../types/ticket-types";
import { friendlyTicketMessage } from "../utils/ticket-errors";
import {
  formatCountdown,
  isAwaitingPayment,
  orderStatusLabel,
  orderStatusTone,
} from "../utils/ticket-order-state";

function OrderRow({ order, onPress }: { order: TicketOrder; onPress: () => void }) {
  const theme = useTheme();
  const awaiting = isAwaitingPayment(order.status);
  const seconds = useCountdown(awaiting ? order.expiresAt : null);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Order ${order.orderNumber}, ${orderStatusLabel(order.status)}`}
      style={({ pressed }) => [
        s.row,
        { backgroundColor: theme.background, borderColor: theme.border, opacity: pressed ? 0.93 : 1 },
      ]}
    >
      <View style={s.rowBody}>
        <View style={s.rowHead}>
          <ThemedText style={s.orderNo}>{order.orderNumber}</ThemedText>
          <StatusChip label={orderStatusLabel(order.status)} tone={orderStatusTone(order.status)} />
        </View>
        <ThemedText style={s.rowMeta} themeColor="textSecondary">
          {new Date(order.createdAt).toLocaleDateString()} ·{" "}
          {order.quantity ?? 1} ticket{(order.quantity ?? 1) === 1 ? "" : "s"} ·{" "}
          {order.totalAmount === 0 ? "Free" : formatAmount(order.totalAmount, order.currencyCode)}
        </ThemedText>
        {awaiting && order.expiresAt && (
          <ThemedText style={[s.countdown, { color: seconds > 0 ? theme.warning : theme.textSecondary }]}>
            {seconds > 0 ? `Finish payment within ${formatCountdown(seconds)}` : "The hold has ended"}
          </ThemedText>
        )}
      </View>
      <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
    </Pressable>
  );
}

export default function TicketOrdersScreen() {
  
  const theme = useTheme();
  const router = useRouter();
  const ticketApi = useTicketApi();

  const [orders, setOrders] = useState<TicketOrder[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);

  const load = useCallback(
    (next?: string) => {
      if (loadingRef.current) return Promise.resolve();
      loadingRef.current = true;
      return ticketApi
        .myOrders(next)
        .then((page) => {
          setOrders((prev) => (next ? [...prev, ...page.items] : page.items));
          setCursor(page.nextCursor);
          setError(null);
        })
        .catch((e: unknown) => setError(friendlyTicketMessage(e, "Couldn't load your orders.")))
        .finally(() => {
          loadingRef.current = false;
          setLoading(false);
          setRefreshing(false);
        });
    },
    [ticketApi],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ThemedView style={[s.root, { backgroundColor: theme.backgroundElement }]}>
      <AppStatusBar />
      <SafeAreaView style={s.root} edges={["top", "left", "right", "bottom"]}>
        <EventsHeader title="My orders" subtitle="Ticket purchases and refunds" onBack={safeBack} />
        <FlatList
          data={orders}
          keyExtractor={(o) => o.id}
          renderItem={({ item }) => (
            <OrderRow
              order={item}
              onPress={() => router.push(`/(app)/events/orders/${item.id}` as never)}
            />
          )}
          onEndReached={() => {
            if (cursor) void load(cursor);
          }}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
              tintColor={theme.brand}
            />
          }
          ListHeaderComponent={
            loading && !refreshing ? (
              <TicketSkeleton count={3} label="Loading your orders" />
            ) : error ? (
              <View style={s.errorRow}>
                <ThemedText style={s.errorText} themeColor="textSecondary" accessibilityRole="alert">
                  {error}
                </ThemedText>
                <Pressable onPress={() => void load()} accessibilityRole="button" accessibilityLabel="Try again" style={s.retryBtn}>
                  <ThemedText style={[s.retry, { color: theme.brand }]}>Try again</ThemedText>
                </Pressable>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            !loading && !error ? (
              <EventsEmpty
                title="No orders yet"
                message="Ticket orders you place appear here."
                actionLabel="Browse events"
                onAction={() => router.replace("/(app)/events" as never)}
              />
            ) : undefined
          }
          contentContainerStyle={orders.length === 0 ? s.grow : s.listPad}
          showsVerticalScrollIndicator={false}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  grow: { flexGrow: 1 },
  listPad: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.three, gap: Spacing.two },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    minHeight: 72,
  },
  rowBody: { flex: 1, gap: 4 },
  rowHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: Spacing.two },
  orderNo: { fontSize: 16, fontWeight: "800", flexShrink: 1 },
  rowMeta: { fontSize: 14, lineHeight: 19 },
  countdown: { fontSize: 13, fontWeight: "800", fontVariant: ["tabular-nums"] },
  errorRow: { alignItems: "center", gap: Spacing.two, paddingTop: Spacing.five, paddingHorizontal: Spacing.four },
  errorText: { fontSize: 14, textAlign: "center" },
  retry: { fontWeight: "700", fontSize: 14 },
  retryBtn: { minHeight: 44, justifyContent: "center", paddingHorizontal: Spacing.three },
});
