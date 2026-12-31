/**
 * TicketCheckoutScreen — reservation → order → payment.
 * Route: /(app)/events/checkout/[reservationId]?eventId&promo&orderId
 *
 * The hold itself (ticket type, quantity, expiry) never comes from the route: any route can be
 * opened by a link. It is the one the event page handed over in memory, or the buyer's open hold
 * as the server reports it (see use-ticket-hold); without one the hold is shown as expired.
 *
 * `orderId` is set when the event page found an order already in flight for
 * this hold (the buyer left checkout and came back): the screen then skips
 * review and reopens that order via POST /ticket-orders/{id}/resume, which
 * returns a fresh clientSecret.
 *
 * 1. Review: ticket type × quantity, the server's price quote, promo code, hold
 *    countdown (reservation expiresAt). "Continue" → POST /ticket-orders with a
 *    client-generated idempotencyKey (stable per attempt, regenerated when the
 *    promo changes).
 * 2. Order summary: subtotal / discount / platform fee / total exactly as
 *    returned by the server — nothing is computed here. Countdown switches to
 *    the order's expiresAt.
 * 3. Free order (server returns PAID): tickets shown immediately, no payment.
 *    Paid order (PAYMENT_PENDING + clientSecret): Stripe PaymentSheet; after a
 *    "succeeded" result the order is re-fetched until the SERVER reports PAID.
 *    Paid order with a paymentUrl (ArifPay, routed by the event's country): the
 *    provider's page opens in the hosted payment screen, which confirms with the server.
 *    A paid order is never displayed as paid on the client's word alone.
 *
 * The action buttons live in a footer that stays on screen at any text size.
 * Every action is guarded by a ref lock as well as the busy state, so a quick
 * double tap can never start two payments or two orders.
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
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Crypto from "expo-crypto";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { t } from "@/core/i18n";
import { useSession } from "@/core/session/session-provider";
import { safeBack } from "@/core/navigation/safe-back";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { createEventApi } from "../services/event-api";
import { useTicketApi } from "../hooks/use-ticket-api";
import { useTicketQuote } from "../hooks/use-ticket-quote";
import { useTicketHold } from "../hooks/use-ticket-hold";
import { useCountdown } from "../hooks/use-countdown";
import { EventsHeader } from "../components/events-header";
import { CountdownPill, NoticeBanner, SummaryRow, TicketCard } from "../components/ticket-ui";
import type { TicketOrder, TicketType } from "../types/ticket-types";
import { formatEventDate } from "../utils/event-time";
import { friendlyTicketMessage, ticketErrorCode } from "../utils/ticket-errors";
import { closedOrderMessage, feeNote, formatPrice } from "../utils/ticket-order-state";
import { payWithPaymentSheet, stripeAvailability } from "../utils/stripe-payment";
import { formatAmount } from "@/features/billing/utils/billing-format";
import { safePaymentUrl } from "@/shared/payments/hosted-payment";
import { handOffPaymentPage } from "@/shared/payments/payment-page-handoff";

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
  const [ticketTypes, setTicketTypes] = useState<TicketType[] | null>(null);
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
  // One action at a time, even for two taps in the same frame (state updates lag).
  const lockRef = useRef(false);
  const expiryChecked = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** Runs `work` unless another action is in flight; keeps `busy` in step. */
  const exclusive = async (work: () => Promise<void>) => {
    if (lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      lockRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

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
      setTicketTypes(types?.items ?? null);
    });
  }, [eventApi, ticketApi, eventId]);

  // What is held: the server's order once there is one, else the server's hold.
  const holdState = useTicketHold(ticketApi, reservationId, eventId);
  const hold = holdState.kind === "ready" ? holdState.hold : null;
  const ticketTypeId = order?.ticketTypeId ?? hold?.ticketTypeId ?? null;
  const ticketType = ticketTypes?.find((type) => type.id === ticketTypeId) ?? null;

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

  // The header Cancel button releases the hold (or cancels the order). The back
  // arrow on an open order only leaves: the buyer can resume from the event
  // page, and the server expires the hold on its own (reservation TTL).

  const expiresAt = order?.expiresAt ?? hold?.expiresAt;
  const secondsLeft = useCountdown(phase === "review" || phase === "order" ? expiresAt : null);
  const holdExpired =
    (phase === "review" || phase === "order") && expiresAt != null && secondsLeft <= 0;

  // The phone's clock says the order ran out: ask the server before saying so,
  // because the buyer may have paid on another screen (or the clock is off).
  useEffect(() => {
    if (!(phase === "order" && holdExpired) || expiryChecked.current || !orderRef.current) return;
    expiryChecked.current = true;
    let live = true;
    ticketApi
      .order(orderRef.current.id)
      .then((fresh) => {
        if (live && fresh.status !== "PAYMENT_PENDING" && fresh.status !== "RESERVED") applyOrder(fresh);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [phase, holdExpired, ticketApi, applyOrder]);

  const quantity = order?.quantity ?? hold?.quantity ?? 1;
  const quoted = useTicketQuote(
    ticketApi,
    eventId,
    phase === "review" ? (ticketType?.id ?? null) : null,
    quantity,
    promo,
  );
  const quote = typeof quoted.quote?.totalAmount === "number" ? quoted.quote : null;
  // A code the server refuses is shown at the field as soon as the price is checked.
  const quoteCode = ticketErrorCode(quoted.error);
  const quotePromoError = quoteCode && PROMO_ERRORS.has(quoteCode) ? friendlyTicketMessage(quoted.error) : null;
  const shownPromoError = promoError ?? quotePromoError;

  const continueToOrder = () =>
    exclusive(async () => {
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
      }
    });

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
        "Your payment went through, and we're still confirming your order with the card provider. " +
          "You don't need to pay again. Your tickets will appear in your wallet as soon as it's confirmed.",
      );
    }
  };

  const pay = () =>
    exclusive(async () => {
      if (!order?.clientSecret) return;
      setError(null);
      setNotice(null);
      const outcome = await payWithPaymentSheet(order.clientSecret);
      if (outcome.kind === "succeeded") {
        await confirmPaid(order.id);
      } else if (outcome.kind === "canceled") {
        setNotice("Payment not completed. Your tickets are still held until the timer runs out.");
      } else {
        setError(outcome.message);
      }
    });

  const payOnHostedPage = () => {
    const url = safePaymentUrl(order?.paymentUrl);
    if (!order || !url || lockRef.current) return;
    // Only the order id goes in the route; the payment screen takes the page from here or the server.
    handOffPaymentPage("ticket", order.id, order);
    router.push(`/(app)/events/pay/${encodeURIComponent(order.id)}` as never);
  };

  const cancelCheckout = () =>
    exclusive(async () => {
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
      }
    });

  const backToEvent = () => router.replace(`/(app)/events/${eventId}` as never);

  const stripe = stripeAvailability();
  const hostedUrl = safePaymentUrl(order?.paymentUrl);
  const needsPayment =
    phase === "order" && order != null && order.status === "PAYMENT_PENDING" && order.totalAmount > 0;
  const promoCode = promo.trim().toUpperCase();

  // ---------------- terminal states ----------------
  if (resuming) {
    return (
      <Frame title="Checkout" subtitle={eventTitle ?? undefined} onBack={backToEvent}>
        <View style={s.centerBlock}>
          <ActivityIndicator color={theme.brand} />
          <ThemedText style={s.bodyText} themeColor="textSecondary">
            Reopening your order…
          </ThemedText>
        </View>
      </Frame>
    );
  }

  // Before an order exists, review needs the server's hold.
  const awaitingHold = phase === "review" && !order;
  if (awaitingHold && holdState.kind === "loading") {
    return (
      <Frame title="Checkout" subtitle={eventTitle ?? undefined} onBack={backToEvent}>
        <View style={s.centerBlock}>
          <ActivityIndicator color={theme.brand} />
          <ThemedText style={s.bodyText} themeColor="textSecondary">
            {t("paymentPage.loadingHold")}
          </ThemedText>
        </View>
      </Frame>
    );
  }

  if (awaitingHold && holdState.kind === "missing" && holdState.reason === "failed") {
    return (
      <Frame
        title="Checkout"
        onBack={backToEvent}
        footer={<PrimaryButton label="Back to event" onPress={backToEvent} />}
      >
        <View style={s.centerBlock}>
          <ThemedText style={[s.bodyText, s.centerText]} themeColor="textSecondary">
            {t("paymentPage.holdLoadFailed")}
          </ThemedText>
        </View>
      </Frame>
    );
  }

  const holdGone = awaitingHold && holdState.kind === "missing";
  if (phase === "expired" || holdExpired || holdGone) {
    return (
      <Frame
        title="Hold expired"
        onBack={backToEvent}
        footer={<PrimaryButton label="Back to event" onPress={backToEvent} />}
      >
        <View style={s.centerBlock}>
          <ThemedText style={s.bigText}>Your ticket hold expired</ThemedText>
          <ThemedText style={[s.bodyText, s.centerText]} themeColor="textSecondary">
            The tickets were released so others can buy them. You can pick them again from the event page.
            {order ? " If you already paid, your tickets will appear in your wallet shortly." : ""}
          </ThemedText>
        </View>
      </Frame>
    );
  }

  if (phase === "paid" && order) {
    return (
      <Frame
        title="You're going!"
        subtitle={eventTitle ?? undefined}
        onBack={backToEvent}
        footer={
          <>
            <PrimaryButton
              label="Open ticket wallet"
              onPress={() => router.replace("/(app)/events/tickets" as never)}
            />
            <PrimaryButton label="Back to event" variant="ghost" onPress={backToEvent} />
          </>
        }
      >
        <ThemedText style={[s.bodyText, s.padH]} themeColor="textSecondary">
          Order {order.orderNumber} is confirmed
          {order.totalAmount > 0 ? ` — ${formatAmount(order.totalAmount, order.currencyCode)} paid.` : "."}
        </ThemedText>
        <View style={s.gapTop}>
          {(order.tickets ?? []).map((ticket) => (
            <TicketCard key={ticket.id} ticket={ticket} />
          ))}
        </View>
      </Frame>
    );
  }

  if (phase === "closed" && order) {
    return (
      <Frame
        title="Order closed"
        onBack={backToEvent}
        footer={<PrimaryButton label="Back to event" onPress={backToEvent} />}
      >
        <View style={s.centerBlock}>
          <ThemedText style={s.bigText}>Order {order.orderNumber}</ThemedText>
          <ThemedText style={[s.bodyText, s.centerText]} themeColor="textSecondary">
            {closedOrderMessage(order.status)}
          </ThemedText>
        </View>
      </Frame>
    );
  }

  const reviewFee = quote && quote.platformFeeAmount > 0;

  // ---------------- review / order / confirming ----------------
  const footer = (
    <>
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
                ? "Card payments aren't switched on in this version of the app yet."
                : "Card payments need the latest app build. Please update the app to pay by card."}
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
    </>
  );

  return (
    <Frame
      title={phase === "review" ? "Checkout" : "Order summary"}
      subtitle={eventTitle ?? undefined}
      onBack={() => (order && phase !== "confirming" ? backToEvent() : void cancelCheckout())}
      footer={footer}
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
              {formatPrice(ticketType.priceAmount, ticketType.currencyCode)} each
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
                  borderColor: shownPromoError ? theme.error : theme.border,
                  backgroundColor: theme.background,
                },
              ]}
            />
            {shownPromoError ? (
              <ThemedText accessibilityRole="alert" style={[s.inlineError, { color: theme.error }]}>
                {shownPromoError}
              </ThemedText>
            ) : null}
          </View>
        )}

        {phase === "review" && quote ? (
          <View style={[s.card, { backgroundColor: theme.background, borderColor: theme.border }]}>
            <ThemedText style={s.cardLabel} themeColor="textSecondary">
              Price
            </ThemedText>
            <SummaryRow label="Tickets" value={formatPrice(quote.subtotalAmount, quote.currencyCode)} />
            {quote.discountAmount ? (
              <SummaryRow
                label="Discount"
                value={`− ${formatAmount(quote.discountAmount, quote.currencyCode)}`}
                note={quote.promoCode ? `Promo code ${quote.promoCode}` : null}
              />
            ) : null}
            {reviewFee ? (
              <SummaryRow
                label="Service fee"
                value={formatAmount(quote.platformFeeAmount, quote.currencyCode)}
                note={feeNote(quote.feePaidBy)}
              />
            ) : null}
            <View style={[s.divider, { backgroundColor: theme.border }]} />
            <SummaryRow label="Total" value={formatPrice(quote.totalAmount, quote.currencyCode)} emphasis />
            <ThemedText style={s.cardNote} themeColor="textMuted">
              {quote.promoCode || quote.discountAmount
                ? "Your promo code is only used up when you pay."
                : promoCode
                  ? "Your promo code is applied when you continue."
                  : "Promo codes are applied when you continue."}
            </ThemedText>
          </View>
        ) : null}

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
                note={promoCode ? `Promo code ${promoCode}` : null}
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
            <ActivityIndicator color={theme.brand} />
            <ThemedText style={[s.bodyText, s.flexOne]} themeColor="textSecondary">
              Confirming your payment…
            </ThemedText>
          </View>
        )}

        {notice ? (
          <ThemedText style={[s.notice, { backgroundColor: theme.infoSurface, color: theme.info }]}>
            {notice}
          </ThemedText>
        ) : null}
        {error ? <NoticeBanner tone="error" message={error} /> : null}
      </View>
    </Frame>
  );
}

function Frame({
  title,
  subtitle,
  onBack,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  /** Buttons pinned under the scrolling content. */
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <ThemedView style={[s.root, { backgroundColor: theme.backgroundElement }]}>
      <AppStatusBar />
      <SafeAreaView style={s.root} edges={["top", "left", "right", "bottom"]}>
        <EventsHeader title={title} subtitle={subtitle} onBack={onBack} />
        <ScrollView
          style={s.flexOne}
          contentContainerStyle={s.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
        {footer ? (
          <View style={[s.footer, { backgroundColor: theme.background, borderTopColor: theme.borderSubtle }]}>
            {footer}
          </View>
        ) : null}
      </SafeAreaView>
    </ThemedView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  flexOne: { flex: 1 },
  scroll: { paddingBottom: Spacing.four, gap: Spacing.three },
  padH: { paddingHorizontal: Spacing.three, gap: Spacing.three },
  gapTop: { marginTop: Spacing.two },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
    gap: Spacing.two,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: BorderRadius.lg,
    padding: Spacing.three,
    gap: 4,
  },
  cardTitle: { ...TextStyles.title, fontSize: 18, lineHeight: 24 },
  cardLabel: { ...TextStyles.labelSmall, marginBottom: 4 },
  cardNote: { ...TextStyles.caption, marginTop: 4 },
  label: { ...TextStyles.name },
  promoBlock: { gap: 6 },
  input: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    minHeight: 48,
    fontSize: 16,
    letterSpacing: 1,
  },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 6 },
  bigText: { fontSize: 22, fontWeight: "800", lineHeight: 28, textAlign: "center" },
  bodyText: { fontSize: 15, lineHeight: 21 },
  centerText: { textAlign: "center" },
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
  centerBlock: { paddingHorizontal: Spacing.four, paddingTop: Spacing.five, gap: Spacing.three, alignItems: "stretch" },
});
