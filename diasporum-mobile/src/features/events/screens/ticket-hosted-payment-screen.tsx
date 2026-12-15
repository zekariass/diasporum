/**
 * TicketHostedPaymentScreen — pays a ticket order on the provider's hosted page (ArifPay).
 * Route: /(app)/events/pay/[orderId]?url&returnUrlPrefix&eventId
 *
 * When the provider sends the buyer back to our return page the WebView closes and the order is
 * re-opened through POST /ticket-orders/{id}/resume, which asks the provider and confirms the
 * order server-side. Tickets are shown only once the SERVER reports the order PAID.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Linking, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewNavigation } from "react-native-webview";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import {
  isPaymentReturnUrl,
  opensOutsidePaymentWebView,
  paymentReturnHint,
  safePaymentUrl,
} from "@/shared/payments/hosted-payment";
import { Spacing } from "@/shared/theme/spacing";
import { useTicketApi } from "../hooks/use-ticket-api";
import type { TicketOrder } from "../types/ticket-types";
import { friendlyTicketMessage } from "../utils/ticket-errors";
import { closedOrderMessage } from "../utils/ticket-order-state";

const ATTEMPTS = 5;
const DELAY_MS = 2000;

type Phase =
  | { kind: "paying" }
  | { kind: "confirming" }
  | { kind: "done"; order: TicketOrder; hint: "success" | "cancelled" | "error" }
  | { kind: "error"; message: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function TicketHostedPaymentScreen() {
  const params = useLocalSearchParams<{
    orderId: string;
    url: string;
    returnUrlPrefix?: string;
    eventId?: string;
  }>();
  const ticketApi = useTicketApi();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>({ kind: "paying" });
  const finishing = useRef(false);
  const url = safePaymentUrl(params.url);

  const finish = useCallback(
    async (hint: "success" | "cancelled" | "error") => {
      if (finishing.current) return;
      finishing.current = true;
      setPhase({ kind: "confirming" });
      try {
        let order = await ticketApi.resumeOrder(params.orderId);
        // The provider can take a few seconds to mark the session paid after redirecting.
        for (let i = 1; i < (hint === "success" ? ATTEMPTS : 1) && order.status === "PAYMENT_PENDING"; i++) {
          await sleep(DELAY_MS);
          order = await ticketApi.resumeOrder(params.orderId);
        }
        setPhase({ kind: "done", order, hint });
      } catch (e) {
        setPhase({ kind: "error", message: friendlyTicketMessage(e, "We couldn't check your payment yet.") });
      }
    },
    [ticketApi, params.orderId],
  );

  const onNavigate = useCallback(
    (request: WebViewNavigation) => {
      if (isPaymentReturnUrl(request.url, params.returnUrlPrefix)) {
        void finish(paymentReturnHint(request.url));
        return false;
      }
      if (opensOutsidePaymentWebView(request.url)) {
        Linking.openURL(request.url).catch(() => undefined);
        return false;
      }
      return true;
    },
    [finish, params.returnUrlPrefix],
  );

  const toOrder = () => router.replace(`/(app)/events/orders/${params.orderId}` as never);
  const toEvent = () =>
    router.replace((params.eventId ? `/(app)/events/${params.eventId}` : "/(app)/events") as never);

  const close = () => {
    // The buyer may have paid before closing: always ask before leaving.
    if (phase.kind === "paying" && url) void finish("cancelled");
    else toOrder();
  };

  // Android back asks the server about the payment too, never just drops it.
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      closeRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  return (
    <View style={[styles.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close checkout" style={styles.closeBtn}>
          <Ionicons name="close" size={24} color={theme.text} />
        </Pressable>
        <View style={styles.headerTitle}>
          <Ionicons name="lock-closed" size={14} color={theme.textSecondary} />
          <ThemedText type="small" themeColor="textSecondary">
            Secure checkout
          </ThemedText>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      {phase.kind === "paying" && url ? (
        <WebView
          source={{ uri: url }}
          onShouldStartLoadWithRequest={onNavigate}
          originWhitelist={["https://*", "http://*"]}
          startInLoadingState
          renderLoading={() => (
            <View style={styles.center}>
              <ActivityIndicator color={theme.primary} />
            </View>
          )}
          onError={() => setPhase({ kind: "error", message: "The checkout page couldn't be loaded." })}
          javaScriptEnabled
          domStorageEnabled
          setSupportMultipleWindows={false}
          style={styles.web}
        />
      ) : null}

      {phase.kind === "paying" && !url ? (
        <Outcome
          title="Checkout unavailable"
          body="This payment link is not valid. Open the order again to pay."
          action="View order"
          onPress={toOrder}
        />
      ) : null}

      {phase.kind === "confirming" ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.primary} />
          <ThemedText style={styles.centerText}>Checking your payment…</ThemedText>
        </View>
      ) : null}

      {phase.kind === "done" && phase.order.status === "PAID" ? (
        <Outcome title="You're going!" body="Your tickets are in your wallet." action="View tickets" onPress={toOrder} />
      ) : null}

      {phase.kind === "done" && phase.order.status === "PAYMENT_PENDING" ? (
        phase.hint === "success" ? (
          <Outcome
            title="Payment processing"
            body="ArifPay hasn't confirmed your payment yet. You don't need to pay again. Your tickets will appear once it does."
            action="View order"
            onPress={toOrder}
          />
        ) : (
          <Outcome
            title="Payment not completed"
            body="Your tickets are still held until the timer runs out. You can pay from the order."
            action="View order"
            onPress={toOrder}
          />
        )
      ) : null}

      {phase.kind === "done" && !["PAID", "PAYMENT_PENDING"].includes(phase.order.status) ? (
        <Outcome
          title="Order closed"
          body={closedOrderMessage(phase.order.status)}
          action="Back to event"
          onPress={toEvent}
        />
      ) : null}

      {phase.kind === "error" ? (
        <Outcome
          title="We couldn't confirm yet"
          body={`${phase.message} If you paid, your tickets will appear automatically.`}
          action="View order"
          onPress={toOrder}
        />
      ) : null}
    </View>
  );
}

function Outcome(props: { title: string; body: string; action: string; onPress: () => void }) {
  return (
    <View style={styles.center}>
      <ThemedText type="subtitle" style={styles.centerText}>
        {props.title}
      </ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.centerText}>
        {props.body}
      </ThemedText>
      <PrimaryButton label={props.action} onPress={props.onPress} style={styles.action} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { flex: 1, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6 },
  closeBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerSpacer: { width: 44 },
  web: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: Spacing.four, gap: Spacing.three },
  centerText: { textAlign: "center" },
  action: { alignSelf: "stretch" },
});
