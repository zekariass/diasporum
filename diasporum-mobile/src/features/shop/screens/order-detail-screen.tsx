import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { t } from "@/core/i18n";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { createShopApi } from "../services/shop-api";
import { openOrderPayment } from "../services/payment-session";
import { opensInAppPaymentPage, shopPaymentRoute } from "../utils/hosted-checkout";
import { handOffPaymentPage } from "@/shared/payments/payment-page-handoff";
import { formatMoney, SectionTitle, StatusPill } from "../components/shop-ui";
import { OrderSellerCard } from "../components/order-seller-card";
import { BUYER_CANCEL_TITLE, buyerCancelMessage } from "../utils/fulfilment";
import { shopActionErrorMessage } from "../utils/payment-labels";
import type { OrderDetail } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

/** Payment rows that still accept a hosted payment (mirrors OrderService.paymentUrl). */
const OPEN_PAYMENT_STATUSES = new Set(["CREATED", "REQUIRES_ACTION", "PROCESSING"]);
/** Webhook/reconcile confirms payment asynchronously — re-check a couple of times. */
const CONFIRM_RETRY_DELAYS_MS = [2500, 6000];

export default function OrderDetailScreen() {
  const { id, payment } = useLocalSearchParams<{ id: string; payment?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [paymentResult, setPaymentResult] = useState<string | null>(payment ?? null);
  const orderRef = useRef<OrderDetail | null>(null);

  useEffect(() => { queueMicrotask(() => setPaymentResult(payment ?? null)); }, [payment]);

  const load = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    try {
      const next = await api.order(id);
      orderRef.current = next;
      setOrder(next);
      setError(null);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load the order.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [api, id]);

  // Refetch whenever the screen regains focus (back from payment, review, return or case screens).
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  // After a successful payment redirect the order may still be PAYMENT_PENDING briefly.
  useEffect(() => {
    if (paymentResult !== "success") return;
    const timers = CONFIRM_RETRY_DELAYS_MS.map((delay) => setTimeout(() => {
      if (orderRef.current?.status === "PAYMENT_PENDING") void load();
    }, delay));
    return () => timers.forEach(clearTimeout);
  }, [paymentResult, load]);

  const completePayment = useCallback(async () => {
    const current = orderRef.current;
    if (!current?.paymentUrl) return;
    if (opensInAppPaymentPage(current.paymentProvider)) {
      // ArifPay: its page opens inside the app; the order is checked again when it closes.
      handOffPaymentPage("shop", current.id, current);
      router.push(shopPaymentRoute(current.id) as never);
      return;
    }
    setActing(true);
    try {
      const outcome = await openOrderPayment(current.paymentUrl, current.id);
      setPaymentResult(outcome);
    } catch {
      appAlert("Payment", "Could not open the payment page. Try again.");
    } finally {
      setActing(false);
      void load();
    }
  }, [load, router]);

  const cancel = useCallback(() => {
    if (!id) return;
    appAlert("Cancel order", "Are you sure?", [
      { text: "Keep order", style: "cancel" },
      { text: "Cancel order", style: "destructive", onPress: async () => {
        setActing(true);
        try {
          await api.cancelOrder(id);
          await load();
        } catch (cause) {
          appAlert("Could not cancel", ApiError.isApiError(cause) ? cause.userMessage : "Try again.");
        } finally {
          setActing(false);
        }
      } },
    ]);
  }, [api, id, load]);

  const confirmDelivery = useCallback((sellerOrderId: string) => {
    appAlert("Confirm received", "Confirm you received every item from this seller?", [
      { text: "Not yet", style: "cancel" },
      { text: "Confirm", onPress: async () => {
        setActing(true);
        try {
          const next = await api.confirmDelivery(sellerOrderId);
          orderRef.current = next;
          setOrder(next);
        } catch (cause) {
          appAlert("Could not confirm",
            ApiError.isApiError(cause) ? cause.userMessage : "Try again.");
          void load();
        } finally {
          setActing(false);
        }
      } },
    ]);
  }, [api, load]);

  // Past the ship-by date the buyer cancels what the seller never dispatched and is refunded for it;
  // the backend answers with the refreshed order.
  const cancelUnshipped = useCallback((sellerOrderId: string, shopName: string) => {
    appAlert(BUYER_CANCEL_TITLE, buyerCancelMessage(shopName), [
      { text: "Keep waiting", style: "cancel" },
      { text: "Cancel and refund", style: "destructive", onPress: async () => {
        setActing(true);
        try {
          const next = await api.cancelUnshipped(sellerOrderId);
          orderRef.current = next;
          setOrder(next);
        } catch (cause) {
          appAlert("Could not cancel", shopActionErrorMessage(cause, "Try again."));
          void load();
        } finally {
          setActing(false);
        }
      } },
    ]);
  }, [api, load]);

  if (loading) return <LoadingScreen />;
  if (error || !order) {
    return (
      <ThemedView style={{ flex: 1 }}>
        <SafeAreaView style={{ flex: 1 }}>
          <ErrorState message={error ?? "Order not found"}
            onRetry={() => { setLoading(true); void load(); }} />
        </SafeAreaView>
      </ThemedView>
    );
  }

  const cancellable = order.status === "PAYMENT_PENDING";
  const paymentOpen = !!order.paymentUrl
    && (order.paymentStatus == null || OPEN_PAYMENT_STATUSES.has(order.paymentStatus));
  const confirming = paymentResult === "success" && order.status === "PAYMENT_PENDING";
  const address = order.shippingAddress;

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>{order.orderNumber}</ThemedText>
          </View>
          <StatusPill status={order.status} />
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); void load(); }} tintColor={theme.brand} />}>
          {/* `payment=success` is only the redirect's word (any link can carry it): the order
              stays unpaid until the server says otherwise, so this never claims a payment. */}
          {confirming ? (
            <Banner tone="warning" icon="time-outline"
              title={t("paymentPage.checkingPayment")}
              message="This usually takes a few seconds. Pull to refresh if it doesn't update." />
          ) : null}
          {paymentResult === "cancelled" && paymentOpen ? (
            <Banner tone="warning" icon="close-circle-outline" title="Payment was cancelled"
              message="Your order is reserved until the payment window expires." />
          ) : null}
          {paymentOpen && !confirming ? (
            <View style={{ backgroundColor: theme.warningSurface, borderRadius: 14, padding: 14, gap: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Ionicons name="card-outline" size={18} color={theme.warning} />
                <ThemedText type="smallBold" style={{ color: theme.warning, flex: 1 }}>
                  Payment pending — complete payment
                </ThemedText>
              </View>
              <PrimaryButton label="Complete payment" loading={acting}
                onPress={() => void completePayment()} />
            </View>
          ) : null}
          {order.paymentFailure ? (
            <Banner tone="error" icon="alert-circle-outline" title="Payment failed"
              message={order.paymentFailure} />
          ) : null}

          {order.sellerOrders.map((so) => (
            <OrderSellerCard key={so.id} sellerOrder={so} acting={acting}
              onReviewItem={(orderItemId, productName) => router.push(
                `/(app)/shop/review?orderItemId=${orderItemId}&productName=${encodeURIComponent(productName)}` as never)}
              onReviewShop={() => router.push(
                `/(app)/shop/review?sellerOrderId=${so.id}&shopName=${encodeURIComponent(so.shopName)}` as never)}
              onMessage={() => router.push(`/(app)/shop/message?sellerOrderId=${so.id}` as never)}
              onRequestReturn={() => router.push(
                `/(app)/shop/return?orderId=${order.id}&sellerOrderId=${so.id}` as never)}
              onConfirmDelivery={() => confirmDelivery(so.id)}
              onCancelUnshipped={() => cancelUnshipped(so.id, so.shopName)}
              onOpenCase={() => router.push(
                `/(app)/shop/open-case?sellerOrderId=${so.id}&orderNumber=${encodeURIComponent(so.sellerOrderNumber)}&shopName=${encodeURIComponent(so.shopName)}` as never)}
              onViewCase={(caseId) => router.push(`/(app)/shop/cases/${caseId}` as never)} />
          ))}

          {address ? (
            <View style={{ gap: 6 }}>
              <SectionTitle title="Delivery address" />
              <ThemedText style={{ color: theme.textSecondary }}>
                {[
                  address.recipientName, address.line1, address.line2,
                  `${address.city}${address.region ? `, ${address.region}` : ""}${address.postalCode ? ` ${address.postalCode}` : ""}`,
                  address.countryCode,
                ].filter(Boolean).join("\n")}
              </ThemedText>
            </View>
          ) : null}

          <View style={{ gap: 6 }}>
            <SectionTitle title="Payment" />
            {([["Subtotal", order.totals.subtotal], ["Discount", order.totals.discount],
               ["Shipping", order.totals.shipping], ["Tax", order.totals.tax],
               ["Total", order.totals.total]] as const).map(([label, money]) => (
              <View key={label} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <ThemedText style={{ color: label === "Total" ? theme.text : theme.textSecondary }}
                  type={label === "Total" ? "smallBold" : "default"}>{label}</ThemedText>
                <ThemedText style={{ color: theme.text }}
                  type={label === "Total" ? "smallBold" : "default"}>
                  {formatMoney(money)}
                </ThemedText>
              </View>
            ))}
          </View>

          {cancellable ? (
            <PrimaryButton label="Cancel order" variant="secondary"
              onPress={cancel} loading={acting} />
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function Banner({ tone, icon, title, message }: {
  tone: "success" | "warning" | "error";
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message?: string;
}) {
  const theme = useTheme();
  const colors = tone === "success" ? { bg: theme.successSurface, fg: theme.success }
    : tone === "warning" ? { bg: theme.warningSurface, fg: theme.warning }
    : { bg: theme.errorSurface, fg: theme.error };
  return (
    <View style={{ backgroundColor: colors.bg, borderRadius: 14, padding: 14, gap: 6 }}
      accessibilityRole="alert">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Ionicons name={icon} size={18} color={colors.fg} />
        <ThemedText type="smallBold" style={{ color: colors.fg, flex: 1 }}>{title}</ThemedText>
      </View>
      {message ? (
        <ThemedText type="small" style={{ color: theme.text }}>{message}</ThemedText>
      ) : null}
    </View>
  );
}
