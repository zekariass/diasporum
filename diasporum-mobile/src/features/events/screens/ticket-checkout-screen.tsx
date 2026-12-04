/**
 * TicketCheckoutScreen — reservation → order → payment.
 * Route: /(app)/events/checkout/[reservationId]?eventId&expiresAt&ticketTypeId&quantity&promo&orderId
 *
 * `orderId` is set when the event page found an order already in flight for
 * this hold (the buyer left checkout and came back): the screen then skips
 * review and reopens that order via POST /ticket-orders/{id}/resume, which
 * returns a fresh clientSecret.
 *
 * 1. Review: ticket type × quantity, promo code, hold countdown (reservation
 *    expiresAt). "Continue" → POST /ticket-orders with a client-generated
 *    idempotencyKey (stable per attempt, regenerated when the promo changes).
 * 2. Order summary: subtotal / discount / platform fee / total exactly as
 *    returned by the server — nothing is computed here. Countdown switches to
 *    the order's expiresAt.
 * 3. Free order (server returns PAID): tickets shown immediately, no payment.
 *    Paid order (PAYMENT_PENDING + clientSecret): Stripe PaymentSheet; after a
 *    "succeeded" result the order is re-fetched until the SERVER reports PAID.
 *    Paid order with a paymentUrl (ArifPay, routed by the event's country): the
 *    provider's page opens in the hosted payment screen, which confirms with the server.
 *    A paid order is never displayed as paid on the client's word alone.
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Crypto from "expo-crypto";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useSession } from "@/core/session/session-provider";
import { safeBack } from "@/core/navigation/safe-back";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { createEventApi } from "../services/event-api";
import { useTicketApi } from "../hooks/use-ticket-api";
import { useCountdown } from "../hooks/use-countdown";
import { EventsHeader } from "../components/events-header";
import { CountdownPill, SummaryRow, TicketCard } from "../components/ticket-ui";
import type { TicketOrder, TicketType } from "../types/ticket-types";
import { formatEventDate } from "../utils/event-time";
import { friendlyTicketMessage, ticketErrorCode } from "../utils/ticket-errors";
import { feeNote, formatPrice } from "../utils/ticket-order-state";
import { payWithPaymentSheet, stripeAvailability } from "../utils/stripe-payment";
import { formatAmount } from "@/features/billing/utils/billing-format";
import { safePaymentUrl } from "@/shared/payments/hosted-payment";

const POLL_INTERVAL_MS = 2000;
const POLL_ATTEMPTS = 15;
const PROMO_ERRORS = new Set([
  "PROMO_CODE_INVALID",
  "PROMO_CODE_NOT_APPLICABLE",
  "PROMO_CODE_EXHAUSTED",
  "PROMO_USER_LIMIT_REACHED",
]);

type Phase = "review" | "order" | "confirming" | "paid" | "expired" | "closed";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function TicketCheckoutScreen() {
  const params = useLocalSearchParams<{
    reservationId: string;
    eventId: string;
    expiresAt: string;
    ticketTypeId: string;
    quantity: string;
    promo?: string;
    orderId?: string;
  }>();
  const reservationId = params.reservationId;
  const eventId = params.eventId;
  const theme = useTheme();
  const router = useRouter();
  const { apiClient } = useSession();
  const eventApi = React.useMemo(() => createEventApi(apiClient), [apiClient]);
  const ticketApi = useTicketApi();

  const [eventTitle, setEventTitle] = useState<string | null>(null);
  const [eventWhen, setEventWhen] = useState<string | null>(null);
  const [ticketType, setTicketType] = useState<TicketType | null>(null);
  const [promo, setPromo] = useState(params.promo ?? "");
  const [order, setOrder] = useState<TicketOrder | null>(null);
  const [phase, setPhase] = useState<Phase>("review");
  const [resuming, setResuming] = useState(Boolean(params.orderId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Stable per attempt (retries reuse it); a new promo code = a new attempt.
  const idempotencyKey = useRef<string>(Crypto.randomUUID());
  const orderRef = useRef<TicketOrder | null>(null);
  const releasedRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyOrder = useCallback((o: TicketOrder) => {
    orderRef.current = o;
    setOrder(o);
    if (o.status === "PAID") setPhase("paid");
    else if (o.status === "PAYMENT_PENDING" || o.status === "RESERVED") setPhase("order");
    else setPhase("closed");
  }, []);

  useEffect(() => {
    Promise.all([
      eventApi.eventDetail(eventId).catch(() => null),
      ticketApi.ticketTypes(eventId).catch(() => null),
    ]).then(([detail, types]) => {
      if (detail) {
        setEventTitle(detail.event.title);
        setEventWhen(formatEventDate(detail.event.startsAt, detail.event.timezone));
      }
      const wanted = params.ticketTypeId ?? orderRef.current?.ticketTypeId;
      setTicketType(types?.items.find((t) => t.id === wanted) ?? null);
    });
  }, [eventApi, ticketApi, eventId, params.ticketTypeId]);

  // Reopened checkout: the hold already has an order — skip review and load
  // it (the resume call also returns a fresh clientSecret for paying).
  useEffect(() => {
    const orderId = params.orderId;
    if (!orderId) return;
    let cancelled = false;
    ticketApi
      .resumeOrder(orderId)
      .then((o) => {
        if (!cancelled) applyOrder(o);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(friendlyTicketMessage(e, "Couldn't reopen your order. Please try again."));
        }
      })
      .finally(() => {
        if (!cancelled) setResuming(false);
      });
    return () => {
      cancelled = true;
    };
  }, [params.orderId, ticketApi, applyOrder]);

  // The header back / Cancel buttons release the hold (or cancel the order).
  // A system back gesture just leaves: the server expires the hold on its
  // own (reservation TTL), so inventory is never stranded.

  const expiresAt = order?.expiresAt ?? params.expiresAt;
  const secondsLeft = useCountdown(phase === "review" || phase === "order" ? expiresAt : null);
  const holdExpired =
    (phase === "review" || phase === "order") && expiresAt != null && secondsLeft <= 0;

  const continueToOrder = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setPromoError(null);
    try {
      const code = promo.trim().toUpperCase();
      const created = await ticketApi.createOrder({
        reservationId,
        promoCode: code.length ? code : undefined,
        idempotencyKey: idempotencyKey.current,
      });
      applyOrder(created);
    } catch (e) {
      const code = ticketErrorCode(e);
      if (code === "RESERVATION_EXPIRED") {
        setPhase("expired");
      } else if (code === "RESERVATION_IN_CHECKOUT") {
        // This hold already became an order elsewhere — reopen it.
        try {
          const r = await ticketApi.resumeCheckout(eventId);
          if (r.orderId) applyOrder(await ticketApi.resumeOrder(r.orderId));
          else setError(friendlyTicketMessage(e, "Couldn't create your order. Please try again."));
        } catch {
          setError(friendlyTicketMessage(e, "Couldn't create your order. Please try again."));
        }
      } else if (code && PROMO_ERRORS.has(code)) {
        setPromoError(friendlyTicketMessage(e));
      } else {
        setError(friendlyTicketMessage(e, "Couldn't create your order. Please try again."));
      }
    } finally {
      setBusy(false);
    }
  };

  /** Re-fetch until the server reports PAID (webhook-settled). */
  const confirmPaid = async (orderId: string) => {
    setPhase("confirming");
    for (let i = 0; i < POLL_ATTEMPTS && mountedRef.current; i++) {
      try {
        const fresh = await ticketApi.order(orderId);
        if (fresh.status === "PAID") {
          if (mountedRef.current) applyOrder(fresh);
          return;
        }
        if (fresh.status !== "PAYMENT_PENDING") {
          if (mountedRef.current) applyOrder(fresh);
          return;
        }
      } catch {
        // transient — keep polling
      }
      await sleep(POLL_INTERVAL_MS);
    }
    if (mountedRef.current) {
      setNotice(
        "Payment received by the card provider — we're still confirming your order. " +
          "It will appear in My orders and your tickets in the wallet once confirmed.",
      );
    }
  };

  const pay = async () => {
    if (!order?.clientSecret || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const outcome = await payWithPaymentSheet(order.clientSecret);
      if (outcome.kind === "succeeded") {
        await confirmPaid(order.id);
      } else if (outcome.kind === "canceled") {
        setNotice("Payment not completed. Your tickets are still held until the timer runs out.");
      } else {
        setError(outcome.message);
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const payOnHostedPage = () => {
    const url = safePaymentUrl(order?.paymentUrl);
    if (!order || !url) return;
    const query = new URLSearchParams({ url, eventId });
    if (order.paymentReturnUrlPrefix) query.set("returnUrlPrefix", order.paymentReturnUrlPrefix);
    router.push(`/(app)/events/pay/${order.id}?${query.toString()}` as never);
  };

  const cancelCheckout = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (orderRef.current) {
        await ticketApi.cancelOrder(orderRef.current.id);
      } else if (!releasedRef.current) {
        releasedRef.current = true;
        await ticketApi.releaseReservation(reservationId);
      }
      safeBack();
    } catch (e) {
      if (ticketErrorCode(e) === "ORDER_ALREADY_PAID" && orderRef.current) {
        await confirmPaid(orderRef.current.id);
      } else {
        setError(friendlyTicketMessage(e, "Couldn't cancel. Please try again."));
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const backToEvent = () => router.replace(`/(app)/events/${eventId}` as never);

  const quantity = Number(params.quantity) || order?.quantity || 1;
  const stripe = stripeAvailability();
  const hostedUrl = safePaymentUrl(order?.paymentUrl);
  const needsPayment =
    phase === "order" && order != null && order.status === "PAYMENT_PENDING" && order.totalAmount > 0;

  // ---------------- terminal states ----------------
  if (resuming) {
    return (
      <Frame title="Checkout" subtitle={eventTitle ?? undefined} onBack={backToEvent}>
        <View style={s.centerBlock}>
          <ActivityIndicator color={theme.primary} />
        </View>
      </Frame>
    );
  }

  if (phase === "expired" || holdExpired) {
    return (
      <Frame title="Hold expired" onBack={backToEvent}>
        <View style={s.centerBlock}>
          <ThemedText style={s.bigText}>Your ticket hold expired</ThemedText>
          <ThemedText style={s.bodyText} themeColor="textSecondary">
            The tickets were released so others can buy them. You can pick them again from the event page.
          </ThemedText>
          <PrimaryButton label="Back to event" onPress={backToEvent} />
        </View>
      </Frame>
    );
  }

  if (phase === "paid" && order) {
    return (
      <Frame title="You're going!" subtitle={eventTitle ?? undefined} onBack={backToEvent}>
        <ThemedText style={[s.bodyText, s.padH]} themeColor="textSecondary">
          Order {order.orderNumber} is confirmed
          {order.totalAmount > 0 ? ` — ${formatAmount(order.totalAmount, order.currencyCode)} paid.` : "."}
        </ThemedText>
        <View style={s.gapTop}>
          {(order.tickets ?? []).map((t) => (
            <TicketCard key={t.id} ticket={t} />
          ))}
        </View>
        <View style={[s.padH, s.actions]}>
          <PrimaryButton
            label="Open ticket wallet"
            onPress={() => router.replace("/(app)/events/tickets" as never)}
          />
          <PrimaryButton label="Back to event" variant="ghost" onPress={backToEvent} />
        </View>
      </Frame>
    );
  }

  if (phase === "closed" && order) {
    return (
      <Frame title="Order closed" onBack={backToEvent}>
        <View style={s.centerBlock}>
          <ThemedText style={s.bodyText} themeColor="textSecondary">
            Order {order.orderNumber} is no longer open ({order.status.toLowerCase().replace(/_/g, " ")}).
          </ThemedText>
          <PrimaryButton label="Back to event" onPress={backToEvent} />
        </View>
      </Frame>
    );
  }

  // ---------------- review / order / confirming ----------------
  return (
    <Frame
      title={phase === "review" ? "Checkout" : "Order summary"}
      subtitle={eventTitle ?? undefined}
      onBack={() => void cancelCheckout()}
    >
      <View style={s.padH}>
        {phase !== "confirming" && expiresAt ? (
          <CountdownPill
            seconds={secondsLeft}
            prefix={phase === "review" ? "Tickets held for" : "Complete payment within"}
          />
        ) : null}

        <View style={[s.card, { backgroundColor: theme.background, borderColor: theme.border }]}>
          <ThemedText style={s.cardTitle}>
            {quantity} × {ticketType?.name ?? "Ticket"}
          </ThemedText>
          {eventWhen ? (
            <ThemedText style={s.bodyText} themeColor="textSecondary">
              {eventWhen}
            </ThemedText>
          ) : null}
          {phase === "review" && ticketType ? (
            <ThemedText style={s.bodyText} themeColor="textSecondary">
              {formatPrice(ticketType.priceAmount, ticketType.currencyCode)} each · final price
              shown on the next step
            </ThemedText>
          ) : null}
        </View>

        {phase === "review" && (
          <View style={s.promoBlock}>
            <ThemedText style={s.label}>Promo code (optional)</ThemedText>
            <TextInput
              value={promo}
              onChangeText={(v) => {
                setPromo(v);
                setPromoError(null);
                // Different input = different attempt.
                idempotencyKey.current = Crypto.randomUUID();
              }}
              placeholder="e.g. EARLYBIRD"
              placeholderTextColor={theme.textMuted}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={50}
              accessibilityLabel="Promo code"
              style={[
                s.input,
                {
                  color: theme.text,
                  borderColor: promoError ? theme.error : theme.border,
                  backgroundColor: theme.background,
                },
              ]}
            />
            {promoError ? (
              <ThemedText accessibilityRole="alert" style={[s.inlineError, { color: theme.error }]}>
                {promoError}
              </ThemedText>
            ) : null}
          </View>
        )}

        {order && (
          <View style={[s.card, { backgroundColor: theme.background, borderColor: theme.border }]}>
            <ThemedText style={s.cardLabel} themeColor="textSecondary">
              Order {order.orderNumber}
            </ThemedText>
            <SummaryRow label="Subtotal" value={formatAmount(order.subtotalAmount, order.currencyCode)} />
            {order.discountAmount > 0 && (
              <SummaryRow
                label="Discount"
                value={`− ${formatAmount(order.discountAmount, order.currencyCode)}`}
              />
            )}
            {order.platformFeeAmount > 0 && (
              <SummaryRow
                label="Service fee"
                value={formatAmount(order.platformFeeAmount, order.currencyCode)}
                note={feeNote(order.feePaidBy)}
              />
            )}
            <View style={[s.divider, { backgroundColor: theme.border }]} />
            <SummaryRow
              label="Total"
              value={
                order.totalAmount === 0
                  ? "Free"
                  : formatAmount(order.totalAmount, order.currencyCode)
              }
              emphasis
            />
          </View>
        )}

        {phase === "confirming" && !notice && (
          <View style={s.confirming}>
            <ActivityIndicator color={theme.primary} />
            <ThemedText style={s.bodyText} themeColor="textSecondary">
              Confirming your payment…
            </ThemedText>
          </View>
        )}

        {notice ? (
          <ThemedText style={[s.notice, { backgroundColor: theme.infoSurface, color: theme.info }]}>
            {notice}
          </ThemedText>
        ) : null}
        {error ? (
          <ThemedText accessibilityRole="alert" style={[s.inlineError, { color: theme.error }]}>
            {error}
          </ThemedText>
        ) : null}

        <View style={s.actions}>
          {phase === "review" && (
            <PrimaryButton label="Continue" onPress={() => void continueToOrder()} loading={busy} />
          )}
          {needsPayment && hostedUrl && (
            <PrimaryButton
              label={`Pay ${formatAmount(order.totalAmount, order.currencyCode)}`}
              onPress={payOnHostedPage}
              disabled={busy}
            />
          )}
          {needsPayment && !hostedUrl && (
            <>
              <PrimaryButton
                label={`Pay ${formatAmount(order.totalAmount, order.currencyCode)}`}
                onPress={() => void pay()}
                loading={busy}
                disabled={stripe !== "ready" || !order.clientSecret}
              />
              {stripe !== "ready" && (
                <ThemedText style={s.hint} themeColor="textSecondary">
                  {stripe === "no-key"
                    ? "Card payments aren't configured in this build yet."
                    : "Card payments need the latest app build (development build with Stripe)."}
                </ThemedText>
              )}
              {!order.clientSecret && (
                <ThemedText style={s.hint} themeColor="textSecondary">
                  This order can&apos;t be paid from here. Cancel it and pick your tickets again.
                </ThemedText>
              )}
            </>
          )}
          {phase === "confirming" && notice && order && (
            <PrimaryButton
              label="Go to My orders"
              onPress={() => router.replace(`/(app)/events/orders/${order.id}` as never)}
            />
          )}
          {(phase === "review" || phase === "order") && (
            <PrimaryButton
              label={order ? "Cancel order" : "Cancel"}
              variant="ghost"
              onPress={() => void cancelCheckout()}
              disabled={busy}
            />
          )}
        </View>
      </View>
    </Frame>
  );
}

function Frame({
  title,
  subtitle,
  onBack,
  children,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <ThemedView style={[s.root, { backgroundColor: theme.backgroundElement }]}>
      <StatusBar style="auto" />
      <SafeAreaView style={s.root} edges={["top", "left", "right", "bottom"]}>
        <EventsHeader title={title} subtitle={subtitle} onBack={onBack} />
        <ScrollView
          contentContainerStyle={s.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingBottom: Spacing.five, gap: Spacing.three },
  padH: { paddingHorizontal: Spacing.three, gap: Spacing.three },
  gapTop: { marginTop: Spacing.two },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: 4,
  },
  cardTitle: { fontSize: 18, fontWeight: "800", lineHeight: 23 },
  cardLabel: { fontSize: 13, fontWeight: "700", marginBottom: 4 },
  label: { fontSize: 15, fontWeight: "700" },
  promoBlock: { gap: 6 },
  input: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    fontSize: 16,
    letterSpacing: 1,
  },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 6 },
  actions: { gap: Spacing.two, marginTop: Spacing.two },
  bigText: { fontSize: 22, fontWeight: "800", lineHeight: 28, textAlign: "center" },
  bodyText: { fontSize: 15, lineHeight: 21 },
  hint: { fontSize: 13, lineHeight: 18, textAlign: "center" },
  inlineError: { fontSize: 14, lineHeight: 19 },
  notice: {
    fontSize: 14,
    lineHeight: 20,
    padding: Spacing.three,
    borderRadius: BorderRadius.md,
    overflow: "hidden",
  },
  confirming: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  centerBlock: { paddingHorizontal: Spacing.four, paddingTop: Spacing.five, gap: Spacing.three },
});
