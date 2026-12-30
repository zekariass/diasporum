/**
 * TicketOrderDetailScreen — one order: server totals, tickets (QR), and the
 * buyer actions the backend allows: pay / continue (RESERVED / PAYMENT_PENDING),
 * cancel, and refund request (PAID / PARTIALLY_REFUNDED with a VALID ticket).
 * Refund policy (NO_REFUNDS / windows) is enforced server-side; the screen reads
 * the event's policy only to explain what to expect (and says so plainly when
 * the event was cancelled and refunds are automatic).
 * Route: /(app)/events/orders/[id]
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { safeBack } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { Sheet } from "@/shared/components/sheet";

import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { formatAmount } from "@/features/billing/utils/billing-format";
import { createEventApi } from "../services/event-api";
import { useTicketApi } from "../hooks/use-ticket-api";
import { useCountdown } from "../hooks/use-countdown";
import { EventsHeader } from "../components/events-header";
import {
  CountdownPill,
  NoticeBanner,
  StatusChip,
  SummaryRow,
  TicketCard,
  TicketSkeleton,
} from "../components/ticket-ui";
import type { EventDetail } from "../types/event-types";
import type { TicketOrder } from "../types/ticket-types";
import { formatEventDate } from "../utils/event-time";
import { friendlyTicketMessage, ticketErrorCode } from "../utils/ticket-errors";
import {
  canCancelOrder,
  canRequestRefund,
  feeNote,
  isAwaitingPayment,
  orderStatusLabel,
  orderStatusNote,
  orderStatusTone,
  refundOutlook,
} from "../utils/ticket-order-state";

const MAX_REASON = 2000;

function placed(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString();
}

export default function TicketOrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const router = useRouter();
  const { apiClient } = useSession();
  const eventApi = React.useMemo(() => createEventApi(apiClient), [apiClient]);
  const ticketApi = useTicketApi();

  const [order, setOrder] = useState<TicketOrder | null>(null);
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refundOpen, setRefundOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [refundError, setRefundError] = useState<string | null>(null);
  const lock = useRef(false);

  const load = useCallback(
    () =>
      ticketApi
        .order(id)
        .then((o) => {
          setOrder(o);
          setLoadError(null);
          // The event gives the order its title and the refund rules; the order stands without it.
          void eventApi
            .eventDetail(o.eventId)
            .then(setEvent)
            .catch(() => undefined);
        })
        .catch((e: unknown) => setLoadError(friendlyTicketMessage(e, "We couldn't load this order. Please try again.")))
        .finally(() => {
          setLoading(false);
          setRefreshing(false);
        }),
    [ticketApi, eventApi, id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const awaiting = order ? isAwaitingPayment(order.status) : false;
  const seconds = useCountdown(awaiting ? order?.expiresAt : null);
  const holdOver = awaiting && order?.expiresAt != null && seconds <= 0;

  /** One action at a time, even for two taps in the same frame. */
  const exclusive = async (work: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const cancel = () =>
    exclusive(async () => {
      if (!order) return;
      setActionError(null);
      setNotice(null);
      try {
        setOrder(await ticketApi.cancelOrder(order.id));
        setNotice("Order cancelled. The tickets were released.");
      } catch (e) {
        setActionError(friendlyTicketMessage(e, "Couldn't cancel this order. Please try again."));
        if (ticketErrorCode(e) === "ORDER_ALREADY_PAID") void load();
      }
    });

  // Re-enters checkout for this order: the hold carries the order id.
  const continuePayment = () =>
    exclusive(async () => {
      if (!order) return;
      setActionError(null);
      try {
        const open = await ticketApi.resumeCheckout(order.eventId);
        const held = open.reservation;
        if (!held || open.orderId !== order.id) {
          setActionError("This order can't be paid any more. Pull down to refresh, or pick your tickets again.");
          void load();
          return;
        }
        const params = new URLSearchParams({
          eventId: held.eventId,
          expiresAt: held.expiresAt,
          ticketTypeId: held.ticketTypeId,
          quantity: String(held.quantity),
          orderId: order.id,
        });
        router.push(`/(app)/events/checkout/${held.id}?${params.toString()}` as never);
      } catch (e) {
        setActionError(friendlyTicketMessage(e, "Couldn't reopen your order. Please try again."));
      }
    });

  const submitRefund = () =>
    exclusive(async () => {
      if (!order) return;
      const why = reason.trim();
      if (!why) {
        setRefundError("Please tell the organiser why you're requesting a refund.");
        return;
      }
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
        setRefundError(friendlyTicketMessage(e, "Couldn't request a refund. Please try again."));
      }
    });

  if (loading) {
    return (
      <ThemedView style={[s.root, { backgroundColor: theme.backgroundElement }]}>
        <SafeAreaView style={s.root} edges={["top", "left", "right", "bottom"]}>
          <EventsHeader title="Order" onBack={safeBack} />
          <TicketSkeleton count={2} label="Loading order" />
        </SafeAreaView>
      </ThemedView>
    );
  }
  if (loadError || !order) {
    return <ErrorState message={loadError ?? "We couldn't find this order."} onRetry={load} />;
  }

  const money = (n: number) => formatAmount(n, order.currencyCode);
  const eventCancelled = event?.event.cancelledAt != null;
  // A cancelled event only matters for money that was actually paid.
  const paidSide = ["PAID", "PARTIALLY_REFUNDED", "REFUND_REQUESTED"].includes(order.status);
  const outlook = refundOutlook(event?.tickets, event?.event.timezone ?? "UTC", eventCancelled);
  // Newer backends say outright whether a request would be accepted now.
  const refundable = canRequestRefund(order);
  const askAllowed = order.refundRequestable ?? (outlook === null || outlook.canAsk);
  const payable = order.nextAction ? order.nextAction === "PAY" : order.status === "PAYMENT_PENDING" || order.status === "RESERVED";
  const statusNote = orderStatusNote(order.status);

  return (
    <ThemedView style={[s.root, { backgroundColor: theme.backgroundElement }]}>
      <AppStatusBar />
      <SafeAreaView style={s.root} edges={["top", "left", "right", "bottom"]}>
        <EventsHeader
          title={`Order ${order.orderNumber}`}
          subtitle={event ? event.event.title : undefined}
          onBack={safeBack}
        />
        <ScrollView
          contentContainerStyle={s.scroll}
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
          showsVerticalScrollIndicator={false}
        >
          <View style={s.padH}>
            <View style={s.statusRow}>
              <StatusChip label={orderStatusLabel(order.status)} tone={orderStatusTone(order.status)} />
              <Pressable
                onPress={() => router.push(`/(app)/events/${order.eventId}` as never)}
                accessibilityRole="link"
                accessibilityLabel="View event"
                style={s.linkBtn}
              >
                <ThemedText style={[s.link, { color: theme.brand }]}>View event</ThemedText>
              </Pressable>
            </View>
            {event ? (
              <ThemedText style={TextStyles.secondary} themeColor="textSecondary">
                {formatEventDate(event.event.startsAt, event.event.timezone)}
                {event.event.locationName ? ` · ${event.event.locationName}` : ""}
              </ThemedText>
            ) : null}
            {awaiting && order.expiresAt && !holdOver ? (
              <CountdownPill seconds={seconds} prefix="Expires in" />
            ) : null}

            {eventCancelled && paidSide ? (
              <NoticeBanner tone="warning" title="This event was cancelled" message={outlook?.note ?? ""} />
            ) : statusNote && !(payable && holdOver) ? (
              <NoticeBanner tone={orderStatusTone(order.status)} message={statusNote} />
            ) : null}
            {payable && holdOver ? (
              <NoticeBanner
                tone="neutral"
                message="The hold on these tickets has run out. If you already paid, they'll appear here shortly; otherwise pick your tickets again from the event page."
              />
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
                Placed {placed(order.createdAt)}
                {order.paidAt ? ` · paid ${placed(order.paidAt)}` : ""}
              </ThemedText>
            </View>

            {notice ? <NoticeBanner tone="info" message={notice} /> : null}
            {actionError ? <NoticeBanner tone="error" message={actionError} /> : null}

            {payable && !holdOver && (
              <PrimaryButton
                label={order.totalAmount > 0 ? `Continue to payment` : "Continue"}
                onPress={() => void continuePayment()}
                loading={busy}
              />
            )}
            {canCancelOrder(order.status) && (
              <PrimaryButton label="Cancel order" variant="danger" onPress={() => void cancel()} disabled={busy} />
            )}
            {refundable && askAllowed && (
              <PrimaryButton
                label="Request a refund"
                variant="secondary"
                onPress={() => {
                  setRefundError(null);
                  setRefundOpen(true);
                }}
              />
            )}
            {refundable && outlook && !eventCancelled ? (
              <ThemedText style={s.meta} themeColor="textSecondary">
                {askAllowed ? outlook.note : outlook.canAsk ? "A refund can't be requested for this order right now." : outlook.note}
              </ThemedText>
            ) : null}
          </View>

          {(order.tickets ?? []).length > 0 && (
            <View style={s.gapTop}>
              <ThemedText style={[s.sectionTitle, s.padH]} accessibilityRole="header">
                Tickets
              </ThemedText>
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
          The request covers every valid ticket on this order.{" "}
          {outlook?.canAsk ? outlook.note : "Refunds follow the event's refund policy."} The service fee may not be
          refundable.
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
  statusRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: Spacing.two },
  linkBtn: { minHeight: 44, justifyContent: "center" },
  link: { fontSize: 14, fontWeight: "700" },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: BorderRadius.lg, padding: Spacing.three, gap: 2 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 6 },
  meta: { fontSize: 13, lineHeight: 18 },
  sectionTitle: { fontSize: 20, fontWeight: "800" },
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
