/**
 * Hosted checkout (ArifPay) for an ad deposit. The provider's page runs in a WebView; when it
 * sends the advertiser back to our return page the app asks the backend to confirm the payment
 * with the provider. Only that confirmation adds the deposit to the campaign ledger.
 *
 * Route: /(app)/ads/funds/checkout?paymentId — the payment id only. The page is the one "Add
 * funds" just received from the server and handed off in memory, never one from a link; no
 * endpoint returns it again, so without it checkout is unavailable. Only https loads in it.
 */

import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewNavigation } from "react-native-webview";

import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { useTheme } from "@/hooks/use-theme";
import { PrimaryButton } from "@/shared/components/primary-button";
import { allowPaymentNavigation, paymentOriginWhitelist } from "@/shared/payments/hosted-payment";
import { usePaymentPage } from "@/shared/payments/payment-page-handoff";
import { Spacing } from "@/shared/theme/spacing";
import { useAdvertiserApi } from "../hooks/use-advertiser-api";
import type { DepositPaymentState } from "../types/advertiser-types";
import { pollDepositPayment } from "../utils/ad-funding";

type Hint = "success" | "cancelled" | "error";
type Phase =
  | { kind: "paying" }
  | { kind: "confirming" }
  | { kind: "done"; state: DepositPaymentState; hint: Hint }
  | { kind: "error" };

const BILLING = "/(app)/ads/billing";

export default function DepositCheckoutScreen() {
  const params = useLocalSearchParams<{ paymentId: string }>();
  const api = useAdvertiserApi();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>({ kind: "paying" });
  const finishing = useRef(false);
  const page = usePaymentPage("adDeposit", params.paymentId);
  const returnUrlPrefix = page.kind === "ready" ? page.returnUrlPrefix : null;

  const finish = useCallback(
    async (hint: Hint) => {
      if (finishing.current) return;
      finishing.current = true;
      setPhase({ kind: "confirming" });
      try {
        const state = await pollDepositPayment(() => api.confirmDepositPayment(params.paymentId), {
          attempts: hint === "success" ? 5 : 1,
        });
        setPhase({ kind: "done", state, hint });
      } catch {
        setPhase({ kind: "error" });
      }
    },
    [api, params.paymentId],
  );

  // Wallet and banking apps open outside; the advertiser comes back here. Plain http never loads.
  const onNavigate = useCallback(
    (request: WebViewNavigation) =>
      allowPaymentNavigation(request.url, returnUrlPrefix, (hint) => void finish(hint)),
    [finish, returnUrlPrefix],
  );

  const toBilling = () => router.replace(BILLING as never);
  // The advertiser may have paid before closing: always ask before leaving.
  const close = () => (phase.kind === "paying" && page.kind === "ready" ? void finish("cancelled") : toBilling());

  return (
    <View style={[styles.root, { backgroundColor: theme.background, paddingTop: insets.top }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={t("adFunds.checkoutClose")} hitSlop={12}>
          <Ionicons name="close" size={24} color={theme.text} />
        </Pressable>
        <View style={styles.headerTitle}>
          <Ionicons name="lock-closed" size={14} color={theme.textSecondary} />
          <ThemedText type="small" themeColor="textSecondary">{t("adFunds.checkoutTitle")}</ThemedText>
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
          onError={() => setPhase({ kind: "error" })}
          javaScriptEnabled
          domStorageEnabled
          setSupportMultipleWindows={false}
          style={styles.web}
        />
      ) : null}

      {phase.kind === "paying" && page.kind !== "ready" ? (
        <Outcome title={t("adFunds.checkoutInvalidTitle")} body={t("adFunds.checkoutInvalidBody")} onPress={toBilling} />
      ) : null}

      {phase.kind === "confirming" ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.brand} />
          <ThemedText style={styles.centerText}>{t("adFunds.checking")}</ThemedText>
        </View>
      ) : null}

      {phase.kind === "done" ? <DoneOutcome phase={phase} onPress={toBilling} /> : null}

      {phase.kind === "error" ? (
        <Outcome title={t("adFunds.confirmFailedTitle")} body={t("adFunds.confirmFailedBody")} onPress={toBilling} />
      ) : null}
    </View>
  );
}

function DoneOutcome({ phase, onPress }: { phase: Extract<Phase, { kind: "done" }>; onPress: () => void }) {
  if (phase.state.status === "SUCCEEDED") {
    return <Outcome title={t("adFunds.paidTitle")} body={t("adFunds.paidBody")} action={t("adFunds.done")} onPress={onPress} />;
  }
  if (phase.state.status === "PENDING") {
    return phase.hint === "success" ? (
      <Outcome title={t("adFunds.processingTitle")} body={t("adFunds.processingBody")} onPress={onPress} />
    ) : (
      <Outcome title={t("adFunds.notCompletedTitle")} body={t("adFunds.notCompletedBody")} onPress={onPress} />
    );
  }
  return <Outcome title={t("adFunds.failedTitle")} body={t("adFunds.failedBody")} onPress={onPress} />;
}

function Outcome(props: { title: string; body: string; action?: string; onPress: () => void }) {
  return (
    <View style={styles.center}>
      <ThemedText type="subtitle" style={styles.centerText}>{props.title}</ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.centerText}>{props.body}</ThemedText>
      <PrimaryButton label={props.action ?? t("adFunds.backToBilling")} onPress={props.onPress} style={styles.action} />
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
