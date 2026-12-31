/**
 * ShopHostedPaymentScreen — pays a shop order on the provider's hosted page (ArifPay) inside
 * the app. Route: /(app)/shop/pay/[orderId]
 *
 * The route carries only the order id: the page comes from the server (handed off by the screen
 * that just received it, else GET /me/orders/{id}), never from a link. Inside it, only https pages
 * load (any host: providers and banks' 3-D Secure pages redirect across hosts).
 *
 * When ArifPay sends the buyer back to our return page the WebView closes and the order is
 * fetched again; the backend asks ArifPay before it answers, so the order shows as paid only
 * once ArifPay has confirmed it. The redirect alone never marks anything paid.
 */
import React, { useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewNavigation } from "react-native-webview";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { allowPaymentNavigation, paymentOriginWhitelist } from "@/shared/payments/hosted-payment";
import { usePaymentPage } from "@/shared/payments/payment-page-handoff";
import { Spacing } from "@/shared/theme/spacing";
import { createShopApi } from "../services/shop-api";
import type { OrderDetail } from "../types/shop-types";
import { shopPaymentOutcome } from "../utils/hosted-checkout";

const ATTEMPTS = 5;
const DELAY_MS = 2000;

type Hint = "success" | "cancelled" | "error";
type Phase =
  | { kind: "paying" }
  | { kind: "confirming" }
  | { kind: "done"; order: OrderDetail; hint: Hint }
  | { kind: "error" };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function ShopHostedPaymentScreen() {
  const params = useLocalSearchParams<{ orderId: string }>();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>({ kind: "paying" });
  const finishing = useRef(false);
  const page = usePaymentPage("shop", params.orderId, api.order);
  const returnUrlPrefix = page.kind === "ready" ? page.returnUrlPrefix : null;

  const finish = useCallback(
    async (hint: Hint) => {
      if (finishing.current) return;
      finishing.current = true;
      setPhase({ kind: "confirming" });
      try {
        let order = await api.order(params.orderId);
        // ArifPay can take a few seconds to mark the page paid after sending the buyer back.
        for (let i = 1; i < (hint === "success" ? ATTEMPTS : 1) && order.status === "PAYMENT_PENDING"; i++) {
          await sleep(DELAY_MS);
          order = await api.order(params.orderId);
        }
        setPhase({ kind: "done", order, hint });
      } catch {
        setPhase({ kind: "error" });
      }
    },
    [api, params.orderId],
  );

  // telebirr, CBE Birr and other wallet apps open outside the page; plain http never loads.
  const onNavigate = useCallback(
    (request: WebViewNavigation) =>
      allowPaymentNavigation(request.url, returnUrlPrefix, (hint) => void finish(hint)),
    [finish, returnUrlPrefix],
  );

  const toOrder = () => router.replace(`/(app)/shop/orders/${encodeURIComponent(params.orderId ?? "")}` as never);
  const toShop = () => router.replace("/(app)/shop" as never);

  const close = () => {
    // The buyer may have paid before closing: always check before leaving.
    if (phase.kind === "paying" && page.kind === "ready") void finish("cancelled");
    else toOrder();
  };

  const outcome = phase.kind === "done" ? shopPaymentOutcome(phase.order, phase.hint) : null;

  return (
    <View style={[styles.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Close checkout" hitSlop={12}>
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

      {phase.kind === "paying" && page.kind === "loading" ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.brand} accessibilityLabel={t("paymentPage.opening")} />
        </View>
      ) : null}

      {phase.kind === "paying" && page.kind === "ready" ? (
        <WebView
          source={{ uri: page.url }}
          onShouldStartLoadWithRequest={onNavigate}
          originWhitelist={paymentOriginWhitelist(returnUrlPrefix)}
          startInLoadingState
          renderLoading={() => (
            <View style={styles.center}>
              <ActivityIndicator color={theme.brand} />
            </View>
          )}
          onError={(): void => {
            // The page failed to load: check the order rather than guess.
            void finish("error");
          }}
          javaScriptEnabled
          domStorageEnabled
          setSupportMultipleWindows={false}
          style={styles.web}
        />
      ) : null}

      {phase.kind === "paying" && page.kind === "unavailable" ? (
        <Outcome
          title="Checkout unavailable"
          body={t(page.reason === "failed" ? "paymentPage.loadFailed" : "paymentPage.nothingToPay")}
          action="View order"
          onPress={toOrder}
        />
      ) : null}

      {phase.kind === "confirming" ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.brand} />
          <ThemedText style={styles.centerText}>Checking your payment…</ThemedText>
        </View>
      ) : null}

      {outcome === "paid" ? (
        <Outcome
          title="Order confirmed"
          body="Thanks! Your payment went through and the seller has your order."
          action="View order"
          onPress={toOrder}
        />
      ) : null}

      {outcome === "processing" ? (
        <Outcome
          title="Payment processing"
          body="ArifPay hasn't confirmed your payment yet. Your order updates on its own once it does — there's no need to pay again."
          action="View order"
          onPress={toOrder}
        />
      ) : null}

      {outcome === "notCompleted" ? (
        <Outcome
          title={phase.kind === "done" && phase.hint === "error" ? "Payment didn't go through" : "Payment not completed"}
          body="Your items are held for a little while. You can try again from your order."
          action="View order"
          onPress={toOrder}
        />
      ) : null}

      {outcome === "closed" ? (
        <Outcome
          title="Order closed"
          body="This order is no longer waiting for payment. You can add the items to your cart again."
          action="Back to shop"
          onPress={toShop}
        />
      ) : null}

      {phase.kind === "error" ? (
        <Outcome
          title="We couldn't check your payment yet"
          body="If you paid, your order will update on its own in a few minutes."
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
  headerSpacer: { width: 24 },
  web: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: Spacing.four, gap: Spacing.three },
  centerText: { textAlign: "center" },
  action: { alignSelf: "stretch" },
});
