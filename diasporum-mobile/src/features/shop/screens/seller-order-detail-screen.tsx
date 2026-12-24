import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as Linking from "expo-linking";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { createShopApi } from "../services/shop-api";
import { formatMoney, SellerShipBy, ShipmentStatusPill, StatusPill } from "../components/shop-ui";
import { SellerReturnCard } from "../components/seller-return-card";
import { manualShipmentInput } from "../utils/manual-shipment";
import { shopActionErrorMessage } from "../utils/payment-labels";
import { PLATFORM_TAX_LABEL, platformTaxMoney } from "../utils/payout-history";
import {
  awaitsBuyerConfirmation,
  canCancelShipment,
  hasUndispatchedItems,
  isFailedShipment,
  isUndeliverableShipment,
  refundBadge,
  remainingShipmentLines,
  SELLER_WAITING_DETAIL,
  SELLER_WAITING_NOTE,
  sellerShipmentProblem,
} from "../utils/fulfilment";
import type { RateView, SellerOrderDetail } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

/** Seller order detail — actions gated on the backend's allowedActions. */
export default function SellerOrderDetailScreen() {
  const { shopId, orderId } =
    useLocalSearchParams<{ shopId: string; orderId: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const [order, setOrder] = useState<SellerOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tracking, setTracking] = useState("");
  const [carrier, setCarrier] = useState("");
  const [busy, setBusy] = useState(false);
  const [weight, setWeight] = useState("500");
  const [length, setLength] = useState("200");
  const [width, setWidth] = useState("200");
  const [height, setHeight] = useState("100");
  const [rates, setRates] = useState<{ shipmentId: string; rates: RateView[] } | null>(null);
  const [trackingFor, setTrackingFor] = useState<string | null>(null);
  const [trackCode, setTrackCode] = useState("IN_TRANSIT");
  const [trackDesc, setTrackDesc] = useState("");

  const load = useCallback(async () => {
    if (!shopId || !orderId) {
      setLoading(false);
      setError("Missing order.");
      return;
    }
    try {
      setOrder(await api.sellerOrder(shopId, orderId));
      setError(null);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load the order.");
    } finally {
      setLoading(false);
    }
  }, [api, shopId, orderId]);

  useEffect(() => { queueMicrotask(() => { setLoading(true); void load(); }); }, [load]);

  const act = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (cause) {
      appAlert("Action failed", shopActionErrorMessage(cause, "Try again."));
    } finally {
      setBusy(false);
    }
  }, [load]);

  // Cancels a shipment that has no label; the backend answers with the refreshed order, so no reload.
  const cancelShipment = useCallback((shipmentId: string) => {
    if (!shopId || !orderId) return;
    appAlert("Cancel shipment", "This shipment hasn't been handed to a carrier. Cancelling it makes its items available to ship again.", [
      { text: "Keep shipment", style: "cancel" },
      { text: "Cancel shipment", style: "destructive", onPress: async () => {
        setBusy(true);
        try {
          setOrder(await api.cancelShipment(shopId, orderId, shipmentId));
          setRates((current) => (current?.shipmentId === shipmentId ? null : current));
        } catch (cause) {
          appAlert("Could not cancel the shipment", shopActionErrorMessage(cause, "Try again."));
          void load();
        } finally {
          setBusy(false);
        }
      } },
    ]);
  }, [api, load, shopId, orderId]);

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

  const allowed = new Set(order.allowedActions);
  const remaining = remainingShipmentLines(order);
  const canShip = allowed.has("CREATE_SHIPMENT") && remaining.length > 0;
  const reshipping = canShip && order.shipments.some((s) => isFailedShipment(s.status));
  const waitingForBuyer = awaitsBuyerConfirmation(order.status, order.shipments);
  // Tax Diasporum collected and pays as the liable party: it is not part of the seller's net.
  const platformTax = platformTaxMoney(order.platformTaxMinor, order.tax);
  const inputStyle = {
    borderWidth: 1, borderColor: theme.border, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10, color: theme.text,
  } as const;

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700", flex: 1 }}>
            {order.sellerOrderNumber}
          </ThemedText>
          <Pressable accessibilityLabel="Message buyer"
            onPress={() => router.push(`/(app)/shop/message?sellerOrderId=${order.id}` as never)}
            style={{ padding: 6 }}>
            <Ionicons name="chatbubble-ellipses-outline" size={22} color={theme.brand} />
          </Pressable>
          {refundBadge(order.refundStatus) ? <StatusPill status={refundBadge(order.refundStatus)!} /> : null}
          <StatusPill status={order.status} />
        </View>
        <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
          <View style={{ backgroundColor: theme.backgroundElement, borderRadius: 14, padding: 14, gap: 8 }}>
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              {order.customerDisplayName}{order.shippingMethodName ? ` · ${order.shippingMethodName}` : ""}
            </ThemedText>
            <SellerShipBy shipBy={order.shipBy} status={order.status} refundStatus={order.refundStatus}
              unshipped={hasUndispatchedItems(order.items)} />
            {order.items.map((item) => (
              <View key={item.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={{ color: theme.text }}>
                    {item.quantity} × {item.productName}
                  </ThemedText>
                  {item.shippedQuantity > 0 ? (
                    <ThemedText type="small" style={{ color: theme.textSecondary }}>
                      {item.shippedQuantity} shipped
                    </ThemedText>
                  ) : null}
                  {item.cancelledQuantity > 0 ? (
                    <ThemedText type="small" style={{ color: theme.error }}>
                      {item.cancelledQuantity} cancelled (not shipped in time)
                    </ThemedText>
                  ) : null}
                </View>
                <ThemedText style={{ color: theme.text }}>{formatMoney(item.lineTotal)}</ThemedText>
              </View>
            ))}
            <View style={{ borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 8, gap: 4 }}>
              {([["Subtotal", order.subtotal], ["Discount", order.discount],
                 ["Shipping", order.shipping], ["Tax", order.tax]] as const)
                .filter(([label, money]) => label === "Subtotal" || money.amountMinor !== 0)
                .map(([label, money]) => (
                  <View key={label} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <ThemedText type="small" style={{ color: theme.textSecondary }}>{label}</ThemedText>
                    <ThemedText type="small" style={{ color: theme.text }}>
                      {label === "Discount" ? `−${formatMoney(money)}` : formatMoney(money)}
                    </ThemedText>
                  </View>
                ))}
              {order.financeVisible && order.commission ? (
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>Commission</ThemedText>
                  <ThemedText type="small" style={{ color: theme.text }}>−{formatMoney(order.commission)}</ThemedText>
                </View>
              ) : null}
              {order.financeVisible && platformTax ? (
                <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                  <ThemedText type="small" style={{ color: theme.textSecondary, flex: 1 }}>
                    {PLATFORM_TAX_LABEL}
                  </ThemedText>
                  <ThemedText type="small" style={{ color: theme.text }}>−{formatMoney(platformTax)}</ThemedText>
                </View>
              ) : null}
              {order.financeVisible && order.sellerNet ? (
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <ThemedText type="smallBold" style={{ color: theme.text }}>Your net</ThemedText>
                  <ThemedText type="smallBold" style={{ color: theme.text }}>
                    {formatMoney(order.sellerNet)}
                  </ThemedText>
                </View>
              ) : null}
            </View>
          </View>

          {order.shippingAddress ? (
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              Ship to: {[order.shippingAddress.recipientName, order.shippingAddress.line1,
                order.shippingAddress.line2, order.shippingAddress.city, order.shippingAddress.postalCode,
                order.shippingAddress.countryCode].filter(Boolean).join(", ")}
              {order.shippingAddress.phone ? `\nPhone: ${order.shippingAddress.phone}` : ""}
            </ThemedText>
          ) : null}

          {waitingForBuyer ? (
            <View style={{ backgroundColor: theme.warningSurface, borderRadius: 12, padding: 12, gap: 4 }}
              accessibilityRole="alert">
              <ThemedText type="smallBold" style={{ color: theme.warning }}>{SELLER_WAITING_NOTE}</ThemedText>
              <ThemedText type="small" style={{ color: theme.text }}>{SELLER_WAITING_DETAIL}</ThemedText>
            </View>
          ) : null}

          {allowed.has("ACCEPT") || allowed.has("CANCEL") ? (
            <View style={{ flexDirection: "row", gap: 10 }}>
              {allowed.has("ACCEPT") ? (
                <View style={{ flex: 1 }}>
                  <PrimaryButton label="Accept" loading={busy}
                    onPress={() => void act(() => api.acceptOrder(shopId!, orderId!))} />
                </View>
              ) : null}
              {allowed.has("CANCEL") ? (
                <View style={{ flex: 1 }}>
                  <PrimaryButton label="Decline" variant="secondary" loading={busy}
                    onPress={() => appAlert("Decline order", "The buyer will be refunded.", [
                      { text: "Keep", style: "cancel" },
                      { text: "Decline", style: "destructive",
                        onPress: () => void act(() => api.cancelSellerOrder(shopId!, orderId!, "Declined by seller")) },
                    ])} />
                </View>
              ) : null}
            </View>
          ) : null}

          {order.status === "ACCEPTED" ? (
            <PrimaryButton label="Start processing" variant="secondary" loading={busy}
              onPress={() => void act(() => api.markProcessing(shopId!, orderId!))} />
          ) : null}

          {canShip ? (
            <View style={{ gap: 8 }}>
              <ThemedText type="subtitle" style={{ color: theme.text }}>
                {reshipping ? "Ship the remaining items again" : "Ship this order"}
              </ThemedText>
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                Ships the remaining {remaining.reduce((n, l) => n + l.quantity, 0)} item(s).
              </ThemedText>
              <TextInput value={carrier} onChangeText={setCarrier} placeholder="Carrier or courier (required)"
                accessibilityLabel="Carrier"
                placeholderTextColor={theme.textMuted} style={inputStyle} />
              <TextInput value={tracking} onChangeText={setTracking} placeholder="Tracking number (optional)"
                accessibilityLabel="Tracking number"
                placeholderTextColor={theme.textMuted} style={inputStyle} autoCapitalize="characters" />
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                Add a tracking number if you have one so the buyer can follow the parcel.
              </ThemedText>
              <PrimaryButton label="Mark shipped (manual)" variant="secondary" loading={busy}
                disabled={!carrier.trim()}
                onPress={() => void act(async () => {
                  const built = manualShipmentInput(carrier, tracking, remaining);
                  if ("error" in built) throw new Error(built.error);
                  const shipment = await api.createShipment(shopId!, orderId!, built.input);
                  await api.dispatch(shopId!, orderId!, shipment.id);
                  setTracking("");
                  setCarrier("");
                })} />

              <ThemedText type="subtitle" style={{ color: theme.text, marginTop: 8 }}>
                Buy a shipping label
              </ThemedText>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {([
                  ["Weight g", weight, setWeight],
                  ["L mm", length, setLength],
                  ["W mm", width, setWidth],
                  ["H mm", height, setHeight],
                ] as const).map(([ph, value, setter]) => (
                  <TextInput key={ph} value={value} onChangeText={setter} placeholder={ph}
                    keyboardType="number-pad" placeholderTextColor={theme.textMuted}
                    style={[inputStyle, { flex: 1 }]} />
                ))}
              </View>
              <PrimaryButton label="Get label rates" variant="secondary" loading={busy}
                onPress={() => void act(async () => {
                  const shipment = await api.createShipment(shopId!, orderId!, {
                    mode: "SHIPPO",
                    items: remaining,
                    packages: [{
                      weightGrams: parseInt(weight, 10) || 500,
                      lengthMm: parseInt(length, 10) || 200,
                      widthMm: parseInt(width, 10) || 200,
                      heightMm: parseInt(height, 10) || 100,
                    }],
                  });
                  setRates({ shipmentId: shipment.id, rates: await api.labelRates(shopId!, orderId!, shipment.id) });
                })} />
            </View>
          ) : null}

          {rates ? (
            <View style={{ backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 12, gap: 8 }}>
              <ThemedText type="smallBold" style={{ color: theme.text }}>Choose a rate</ThemedText>
              {rates.rates.length === 0 ? (
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  No provider rates for this parcel.
                </ThemedText>
              ) : rates.rates.map((r) => (
                <View key={r.rateId} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={{ color: theme.text }}>
                      {r.carrierName} · {r.serviceName}
                    </ThemedText>
                    <ThemedText type="small" style={{ color: theme.textSecondary }}>
                      {r.estimatedDays != null ? `~${r.estimatedDays} days` : r.providerKey}
                    </ThemedText>
                  </View>
                  <PrimaryButton label={`Buy ${formatMoney(r.amount)}`} loading={busy}
                    onPress={() => void act(async () => {
                      await api.buyLabel(shopId!, orderId!, rates.shipmentId, r.rateId);
                      setRates(null);
                    })} />
                </View>
              ))}
            </View>
          ) : null}

          {order.shipments.map((s) => (
            <View key={s.id} style={{ backgroundColor: theme.backgroundElement, borderRadius: 12,
              padding: 12, gap: 8 }}>
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <Ionicons name="cube" size={16} color={theme.brand} />
                <ThemedText style={{ color: theme.text, flex: 1 }}>
                  {[s.carrierName, s.serviceName, s.trackingNumber].filter(Boolean).join(" · ") || "Shipment"}
                </ThemedText>
                <ShipmentStatusPill status={s.status} />
              </View>
              {sellerShipmentProblem(s.status) ? (
                <ThemedText type="small" style={{ color: theme.error }}>
                  {sellerShipmentProblem(s.status)}
                </ThemedText>
              ) : null}
              {s.items.length > 0 ? (
                <ThemedText type="small" style={{ color: theme.textSecondary }}>
                  {s.items.map((i) => `${i.quantity} × ${i.productName}`).join(", ")}
                </ThemedText>
              ) : null}
              {s.status === "LABEL_CREATED" ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <PrimaryButton label="Dispatch" loading={busy}
                      onPress={() => void act(() => api.dispatch(shopId!, orderId!, s.id))} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <PrimaryButton label="Print label" variant="secondary"
                      onPress={() => void act(async () => {
                        const { url } = await api.labelUrl(shopId!, orderId!, s.id);
                        if (url) await Linking.openURL(url);
                      })} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <PrimaryButton label="Void" variant="secondary" loading={busy}
                      onPress={() => appAlert("Void label", "Refund and void this label?", [
                        { text: "Cancel", style: "cancel" },
                        { text: "Void", style: "destructive",
                          onPress: () => void act(() => api.voidLabel(shopId!, orderId!, s.id)) },
                      ])} />
                  </View>
                </View>
              ) : null}
              {s.status === "LABEL_PENDING" ? (
                <PrimaryButton label="Get label rates" variant="secondary" loading={busy}
                  onPress={() => void act(async () => {
                    setRates({ shipmentId: s.id, rates: await api.labelRates(shopId!, orderId!, s.id) });
                  })} />
              ) : null}
              {canCancelShipment(s) ? (
                <PrimaryButton label="Cancel shipment" variant="secondary" loading={busy}
                  onPress={() => cancelShipment(s.id)} />
              ) : null}
              {s.trackingUrl ? (
                <Pressable onPress={() => void Linking.openURL(s.trackingUrl!)}>
                  <ThemedText type="link" style={{ color: theme.brand }}>Track shipment</ThemedText>
                </Pressable>
              ) : null}
              {(s.events ?? []).slice(0, 4).map((e) => (
                <ThemedText key={`${e.eventCode}-${e.occurredAt}`} type="small"
                  style={{ color: theme.textSecondary }}>
                  {e.occurredAt.slice(0, 10)} · {e.description}
                </ThemedText>
              ))}
              {s.providerKey !== "SHIPPO"
                  && s.status !== "DELIVERED" && !isUndeliverableShipment(s.status) ? (
                trackingFor === s.id ? (
                  <View style={{ borderTopWidth: 1, borderTopColor: theme.border,
                    paddingTop: 8, gap: 8 }}>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                      {(["IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED", "RETURNED", "LOST", "UPDATE"] as const)
                        .map((c) => (
                          <Pressable key={c} onPress={() => setTrackCode(c)}
                            style={{ borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5,
                              backgroundColor: trackCode === c ? theme.text : theme.background }}>
                            <ThemedText type="small"
                              style={{ color: trackCode === c ? theme.background : theme.text }}>
                              {c.replaceAll("_", " ").toLowerCase()}
                            </ThemedText>
                          </Pressable>
                        ))}
                    </View>
                    <TextInput value={trackDesc} onChangeText={setTrackDesc}
                      placeholder="Update note (optional)" placeholderTextColor={theme.textMuted}
                      style={inputStyle} />
                    <PrimaryButton label="Post update" loading={busy}
                      onPress={() => void act(async () => {
                        await api.addTrackingEvent(shopId!, orderId!, s.id, trackCode,
                          trackDesc.trim() || undefined);
                        setTrackingFor(null);
                        setTrackDesc("");
                      })} />
                  </View>
                ) : (
                  <Pressable onPress={() => { setTrackingFor(s.id); setTrackCode("IN_TRANSIT"); }}
                    style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <Ionicons name="add-circle-outline" size={15} color={theme.brand} />
                    <ThemedText type="small" style={{ color: theme.brand }}>
                      Add tracking update
                    </ThemedText>
                  </Pressable>
                )
              ) : null}
            </View>
          ))}

          {order.returns.map((ret) => (
            <SellerReturnCard key={ret.id} ret={ret} busy={busy}
              canHandle={allowed.has("HANDLE_RETURNS")}
              currencyCode={order.subtotal.currencyCode} exponent={order.subtotal.exponent}
              onDecide={(approve, reason) => void act(() => api.decideReturn(shopId!, ret.id, approve, reason))}
              onReceive={(amount) => void act(() => api.receiveReturn(shopId!, ret.id, amount))} />
          ))}
        </KeyboardAwareScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}
