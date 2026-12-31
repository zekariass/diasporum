import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewNavigation } from "react-native-webview";

import { ThemedText } from "@/components/themed-text";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { allowPaymentNavigation, paymentOriginWhitelist } from "@/shared/payments/hosted-payment";
import { usePaymentPage } from "@/shared/payments/payment-page-handoff";
import { Spacing } from "@/shared/theme/spacing";
import { useBillingApi } from "../hooks/use-billing-api";
import type { PaymentState } from "../types/billing-types";
import { friendlyBillingMessage } from "../utils/billing-errors";
import { pollPaymentState } from "../utils/hosted-checkout";

type Phase =
  | { kind: "paying" }
  | { kind: "confirming" }
  | { kind: "done"; state: PaymentState; hint: "success" | "cancelled" | "error" }
  | { kind: "error"; message: string };

/**
 * Shows the provider's hosted checkout page (ArifPay) inside the app. When the provider sends
 * the customer back to our return page, the WebView closes and the backend is asked to confirm
 * the payment with the provider; the subscription changes only on that confirmation.
 *
 * Route: /(app)/billing/hosted/[paymentId] — the payment id only. The page is the one checkout
 * just received from the server and handed off in memory (handOffHostedCheckout), never one from a
 * link; no endpoint returns it again, so without it checkout is unavailable. Only https loads in it.
 */
export default function HostedCheckoutScreen() {
  const params = useLocalSearchParams<{ paymentId: string }>();
  const api = useBillingApi();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>({ kind: "paying" });
  const finishing = useRef(false);
  const page = usePaymentPage("billing", params.paymentId);
  const returnUrlPrefix = page.kind === "ready" ? page.returnUrlPrefix : null;

  const finish = useCallback(
    async (hint: "success" | "cancelled" | "error") => {
      if (finishing.current) return;
      finishing.current = true;
      setPhase({ kind: "confirming" });
      try {
        const state = await pollPaymentState(() => api.confirmPayment(params.paymentId), {
          attempts: hint === "success" ? 5 : 1,
        });
        setPhase({ kind: "done", state, hint });
      } catch (e) {
        setPhase({
          kind: "error",
          message: friendlyBillingMessage(e, "We couldn't check your payment yet."),
        });
      }
    },
    [api, params.paymentId],
  );

  // Wallet / bank apps (telebirr, CBE Birr…) open outside; the customer returns here. Plain
  // http never loads.
  const onNavigate = useCallback(
    (request: WebViewNavigation) =>
      allowPaymentNavigation(request.url, returnUrlPrefix, (hint) => void finish(hint)),
    [finish, returnUrlPrefix],
  );

  const close = () => {
    // The customer may have paid before closing: always ask before leaving.
    if (phase.kind === "paying" && page.kind === "ready") void finish("cancelled");
    else router.replace("/(app)/billing" as never);
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Pressable
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Close checkout"
          hitSlop={12}
        >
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
          onError={() =>
            setPhase({ kind: "error", message: "The checkout page couldn't be loaded." })
          }
          javaScriptEnabled
          domStorageEnabled
          setSupportMultipleWindows={false}
          style={styles.web}
        />
      ) : null}

      {phase.kind === "paying" && page.kind !== "ready" ? (
        <Outcome
          title="Checkout unavailable"
          body="This payment link is not valid. Please start the purchase again."
          action="Back to plans"
          onPress={() => router.replace("/(app)/billing/plans" as never)}
        />
      ) : null}

      {phase.kind === "confirming" ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.brand} />
          <ThemedText style={styles.centerText}>Checking your payment…</ThemedText>
        </View>
      ) : null}

      {phase.kind === "done" ? <DoneOutcome phase={phase} /> : null}

      {phase.kind === "error" ? (
        <Outcome
          title="We couldn't confirm yet"
          body={`${phase.message} If you paid, your subscription will update automatically.`}
          action="Back to billing"
          onPress={() => router.replace("/(app)/billing" as never)}
        />
      ) : null}
    </View>
  );
}

function DoneOutcome({ phase }: { phase: Extract<Phase, { kind: "done" }> }) {
  const router = useRouter();
  const toBilling = () => router.replace("/(app)/billing" as never);
  switch (phase.state.status) {
    case "SUCCEEDED":
      return (
        <Outcome
          title="Payment received"
          body="Your subscription is active."
          action="Done"
          onPress={toBilling}
        />
      );
    case "PENDING":
      return phase.hint === "success" ? (
        <Outcome
          title="Payment processing"
          body="ArifPay hasn't confirmed your payment yet. Your subscription will update automatically once it does."
          action="Back to billing"
          onPress={toBilling}
        />
      ) : (
        <Outcome
          title="Payment not completed"
          body="You left the checkout before paying. You can try again from your plans."
          action="Back to plans"
          onPress={() => router.replace("/(app)/billing/plans" as never)}
        />
      );
    default:
      return (
        <Outcome
          title="Payment didn't go through"
          body="No subscription was started. You can try again from your plans."
          action="Back to plans"
          onPress={() => router.replace("/(app)/billing/plans" as never)}
        />
      );
  }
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
