/**
 * TicketOrderDetailScreen — one order: server totals, tickets (QR), and the
 * buyer actions the backend allows: cancel (RESERVED / PAYMENT_PENDING) and
 * refund request (PAID / PARTIALLY_REFUNDED with a VALID ticket). Refund
 * policy (NO_REFUNDS / windows) is enforced server-side and surfaced as
 * friendly inline messages.
 * Route: /(app)/events/orders/[id]
 */

import React, { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { safeBack } from "@/core/navigation/safe-back";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";
import { BrandColors } from "@/shared/theme/colors";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { formatAmount } from "@/features/billing/utils/billing-format";
import { useTicketApi } from "../hooks/use-ticket-api";
import { useCountdown } from "../hooks/use-countdown";
import { EventsHeader } from "../components/events-header";
import { CountdownPill, StatusChip, SummaryRow, TicketCard } from "../components/ticket-ui";
import type { TicketOrder } from "../types/ticket-types";
import { friendlyTicketMessage, ticketErrorCode } from "../utils/ticket-errors";
import {
  canCancelOrder,
  canRequestRefund,
  feeNote,
  isAwaitingPayment,
  orderStatusLabel,
  orderStatusTone,
} from "../utils/ticket-order-state";

const MAX_REASON = 2000;

export default function TicketOrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const router = useRouter();
  const ticketApi = useTicketApi();

  const [order, setOrder] = useState<TicketOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refundOpen, setRefundOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [refundError, setRefundError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      ticketApi
        .order(id)
        .then((o) => {
          setOrder(o);
          setLoadError(null);
        })
        .catch((e: unknown) => setLoadError(friendlyTicketMessage(e, "Couldn't load this order.")))
        .finally(() => {
          setLoading(false);
          setRefreshing(false);
        }),
    [ticketApi, id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const awaiting = order ? isAwaitingPayment(order.status) : false;
  const seconds = useCountdown(awaiting ? order?.expiresAt : null);

  const cancel = async () => {
    if (!order || busy) return;
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      setOrder(await ticketApi.cancelOrder(order.id));
      setNotice("Order cancelled. The tickets were released.");
    } catch (e) {
      setActionError(friendlyTicketMessage(e, "Couldn't cancel this order."));
      if (ticketErrorCode(e) === "ORDER_ALREADY_PAID") void load();
    } finally {
      setBusy(false);
    }
  };

  const submitRefund = async () => {
    if (!order || busy) return;
    const why = reason.trim();
    if (!why) {
      setRefundError("Please tell the organiser why you're requesting a refund.");
      return;
    }
    setBusy(true);
    setRefundError(null);
    try {
      const res = await ticketApi.requestRefund(order.id, { reason: why });
      setRefundOpen(false);
      setReason("");
      setNotice(
        res.items.length === 0
          ? "Your free tickets were cancelled."
          : `Refund requested for ${res.items.length} ticket${res.items.length === 1 ? "" : "s"}. ` +
              "The organiser will review it.",
      );
      void load();
    } catch (e) {
      setRefundError(friendlyTicketMessage(e, "Couldn't request a refund."));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingScreen />;
  if (loadError || !order) {
    return <ErrorState message={loadError ?? "Order not found."} onRetry={load} />;
  }

  const money = (n: number) => formatAmount(n, order.currencyCode);

  return (
    <ThemedView style={[s.root, { backgroundColor: theme.backgroundElement }]}>
      <StatusBar style="auto" />
      <SafeAreaView style={s.root} edges={["top", "left", "right", "bottom"]}>
        <EventsHeader title={`Order ${order.orderNumber}`} onBack={safeBack} />
        <ScrollView
          contentContainerStyle={s.scroll}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
              tintColor={BrandColors.primary}
            />
          }
          showsVerticalScrollIndicator={false}
        >
          <View style={s.padH}>
            <View style={s.statusRow}>
              <StatusChip label={orderStatusLabel(order.status)} tone={orderStatusTone(order.status)} />
              <Pressable
                onPress={() => router.push(`/(app)/events/${order.eventId}` as never)}
                accessibilityRole="link"
              >
                <ThemedText style={[s.link, { color: theme.primary }]}>View event</ThemedText>
              </Pressable>
            </View>
            {awaiting && order.expiresAt ? (
              <CountdownPill seconds={seconds} prefix="Expires in" />
            ) : null}

            <View style={[s.card, { backgroundColor: theme.background, borderColor: theme.border }]}>
              <SummaryRow label="Subtotal" value={money(order.subtotalAmount)} />
              {order.discountAmount > 0 && (
                <SummaryRow label="Discount" value={`− ${money(order.discountAmount)}`} />
              )}
              {order.platformFeeAmount > 0 && (
                <SummaryRow
                  label="Service fee"
                  value={money(order.platformFeeAmount)}
                  note={feeNote(order.feePaidBy)}
                />
              )}
              <View style={[s.divider, { backgroundColor: theme.border }]} />
              <SummaryRow
                label="Total"
                value={order.totalAmount === 0 ? "Free" : money(order.totalAmount)}
                emphasis
              />
              <ThemedText style={s.meta} themeColor="textSecondary">
                Placed {new Date(order.createdAt).toLocaleString()}
                {order.paidAt ? ` · paid ${new Date(order.paidAt).toLocaleString()}` : ""}
              </ThemedText>
            </View>

            {notice ? (
              <ThemedText style={[s.notice, { backgroundColor: theme.infoSurface, color: theme.info }]}>
                {notice}
              </ThemedText>
            ) : null}
            {actionError ? (
              <ThemedText accessibilityRole="alert" style={[s.error, { color: theme.error }]}>
                {actionError}
              </ThemedText>
            ) : null}

            {order.status === "PAYMENT_PENDING" && (
              <ThemedText style={s.meta} themeColor="textSecondary">
                Payment for this order wasn&apos;t completed. If you already paid, it will update
                here shortly; otherwise cancel it and pick your tickets again.
              </ThemedText>
            )}
            {canCancelOrder(order.status) && (
              <PrimaryButton label="Cancel order" variant="danger" onPress={() => void cancel()} loading={busy} />
            )}
            {canRequestRefund(order) && (
              <PrimaryButton
                label="Request a refund"
                variant="secondary"
                onPress={() => {
                  setRefundError(null);
                  setRefundOpen(true);
                }}
              />
            )}
          </View>

          {(order.tickets ?? []).length > 0 && (
            <View style={s.gapTop}>
              <ThemedText style={[s.sectionTitle, s.padH]}>Tickets</ThemedText>
              {(order.tickets ?? []).map((t) => (
                <TicketCard key={t.id} ticket={t} />
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>

      <Sheet
        visible={refundOpen}
        title="Request a refund"
        onClose={() => setRefundOpen(false)}
        footer={
          <View style={s.sheetFooter}>
            {refundError ? (
              <ThemedText accessibilityRole="alert" style={[s.error, { color: theme.error }]}>
                {refundError}
              </ThemedText>
            ) : null}
            <PrimaryButton label="Send request" onPress={() => void submitRefund()} loading={busy} />
          </View>
        }
      >
        <ThemedText style={s.meta} themeColor="textSecondary">
          The request covers every valid ticket on this order. Refunds follow the event&apos;s
          refund policy; the booking fee may not be refundable.
        </ThemedText>
        <TextInput
          value={reason}
          onChangeText={(v) => {
            setReason(v);
            setRefundError(null);
          }}
          placeholder="Why are you requesting a refund?"
          placeholderTextColor={theme.textMuted}
          multiline
          maxLength={MAX_REASON}
          accessibilityLabel="Refund reason"
          style={[
            s.reason,
            { color: theme.text, borderColor: theme.border, backgroundColor: theme.backgroundElement },
          ]}
        />
        <ThemedText style={s.counter} themeColor="textMuted">
          {reason.length}/{MAX_REASON}
        </ThemedText>
      </Sheet>
    </ThemedView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingBottom: Spacing.five },
  padH: { paddingHorizontal: Spacing.three, gap: Spacing.three },
  gapTop: { marginTop: Spacing.four, gap: Spacing.two },
  statusRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  link: { fontSize: 14, fontWeight: "700" },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: BorderRadius.lg, padding: Spacing.three, gap: 2 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 6 },
  meta: { fontSize: 13, lineHeight: 18 },
  sectionTitle: { fontSize: 20, fontWeight: "800" },
  notice: { fontSize: 14, lineHeight: 20, padding: Spacing.three, borderRadius: BorderRadius.md, overflow: "hidden" },
  error: { fontSize: 14, lineHeight: 19 },
  sheetFooter: { gap: Spacing.two },
  reason: {
    marginTop: Spacing.three,
    minHeight: 120,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.three,
    fontSize: 15,
    textAlignVertical: "top",
  },
  counter: { fontSize: 12, textAlign: "right", marginTop: 4 },
});
