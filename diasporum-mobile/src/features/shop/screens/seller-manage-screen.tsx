import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { openBrowserAsync, WebBrowserPresentationStyle } from "expo-web-browser";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { ErrorState } from "@/shared/components/error-state";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import type { CountryView } from "@/features/communities/types/community-types";
import { createShopApi } from "../services/shop-api";
import { Chip, SegmentedTabs, StatusPill } from "../components/shop-ui";
import { SellerInventoryPanel } from "../components/seller-inventory-panel";
import type {
  DiscountCode,
  Earnings,
  InventoryLocation,
  InventoryRow,
  PaymentAccount,
  PayoutMethod,
  PayoutSettings,
  ShippingConfig,
} from "../types/shop-types";
import { SellerPayoutPanel } from "../components/seller-payout-panel";

const TABS = ["inventory", "shipping", "earnings", "discounts"] as const;

export default function SellerManageScreen() {
  const { shopId, tab } = useLocalSearchParams<{ shopId: string; tab?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { apiClient } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);
  const taxonomy = useMemo(() => createTaxonomyApi(apiClient), [apiClient]);
  const [active, setActive] = useState<(typeof TABS)[number]>(
    (tab as (typeof TABS)[number]) ?? "inventory");
  const [inventory, setInventory] = useState<InventoryRow[] | null>(null);
  const [locations, setLocations] = useState<InventoryLocation[] | null>(null);
  const [countries, setCountries] = useState<CountryView[]>([]);
  const [shipping, setShipping] = useState<ShippingConfig | null>(null);
  const [earnings, setEarnings] = useState<Earnings | null>(null);
  const [paymentAccount, setPaymentAccount] = useState<PaymentAccount | null>(null);
  const [payoutSettings, setPayoutSettings] = useState<PayoutSettings | null>(null);
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [discounts, setDiscounts] = useState<DiscountCode[] | null>(null);
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState("PERCENTAGE");
  const [value, setValue] = useState("");
  const [minOrder, setMinOrder] = useState("");
  const [usageLimit, setUsageLimit] = useState("");
  const [saving, setSaving] = useState(false);
  const [lowOnly, setLowOnly] = useState(false);
  /** Error for the active tab's load; rendered as ErrorState with retry instead of a false empty state. */
  const [tabError, setTabError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!shopId) return;
    setTabError(null);
    try {
      if (active === "inventory") {
        const [rows, locs] = await Promise.all([api.inventory(shopId, lowOnly), api.locations(shopId)]);
        setInventory(rows);
        setLocations(locs);
        if (!countries.length) {
          void taxonomy.activeCountries()
            .then((page) => setCountries(page.items ?? []))
            .catch(() => {});
        }
      }
      if (active === "shipping") setShipping(await api.shippingConfig(shopId));
      if (active === "earnings") {
        const [earn, account, settings] = await Promise.all([
          api.earnings(shopId),
          // No payment account yet is a normal state, not an error.
          api.paymentAccount(shopId).catch(() => null),
          api.payoutSettings(shopId),
        ]);
        setEarnings(earn);
        setPaymentAccount(account);
        setPayoutSettings(settings);
      }
      if (active === "discounts") setDiscounts(await api.discounts(shopId));
    } catch (cause) {
      setTabError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load this section.");
    }
  }, [api, taxonomy, shopId, active, countries.length, lowOnly]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  const runPayoutAction = async (action: () => Promise<unknown>) => {
    setPayoutBusy(true);
    try {
      await action();
      // Re-sync earnings/payout state; a failure surfaces as the tab's ErrorState.
      await load();
    } catch (cause) {
      Alert.alert("Payouts", ApiError.isApiError(cause) ? cause.userMessage : "Try again.");
    } finally {
      setPayoutBusy(false);
    }
  };

  /** Adds one of the server-offered methods: connected accounts use the provider's hosted onboarding. */
  const addPayoutMethod = (method: PayoutMethod) => runPayoutAction(async () => {
    if (!shopId) return;
    if (method.destinationType === "CONNECTED_ACCOUNT") {
      const link = await api.paymentOnboardingLink(shopId);
      if (link.url) {
        // Hosted provider onboarding in an in-app browser; status is re-synced on return.
        await openBrowserAsync(link.url, { presentationStyle: WebBrowserPresentationStyle.AUTOMATIC });
      }
      return;
    }
    await api.registerPayoutAccount(shopId, {
      destinationType: method.destinationType, providerKey: method.providerKey, currencyCode: method.currencyCode,
    });
  });

  const card = { backgroundColor: theme.backgroundElement, borderRadius: 12, padding: 12, gap: 6 };

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()}><Ionicons name="arrow-back" size={22} color={theme.text} /></Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>Manage</ThemedText>
        </View>
        <View style={{ paddingBottom: 8 }}>
          <SegmentedTabs
            tabs={TABS.map((t) => ({ key: t, label: t[0].toUpperCase() + t.slice(1) }))}
            active={active}
            onChange={setActive}
          />
        </View>
        <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: insets.bottom + 24 }}>
          {tabError ? (
            <ErrorState message={tabError} onRetry={() => void load()} />
          ) : null}
          {!tabError && active === "inventory" && (inventory === null || locations === null ? <LoadingScreen /> : (
            <SellerInventoryPanel api={api} shopId={shopId!} rows={inventory} locations={locations}
              countries={countries} lowOnly={lowOnly}
              onLowOnlyChange={(value) => { setInventory(null); setLowOnly(value); }}
              onChanged={load} />
          ))}
          {!tabError && active === "shipping" && (shipping === null ? <LoadingScreen /> : (
            <View style={{ gap: 10 }}>
              {shipping.profile ? (
                <View style={card}>
                  <ThemedText type="smallBold" style={{ color: theme.text }}>Dispatch from</ThemedText>
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>
                    {shipping.profile.origin.formatted}
                  </ThemedText>
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>
                    Ships in {shipping.profile.handlingMinDays}–{shipping.profile.handlingMaxDays} days
                  </ThemedText>
                </View>
              ) : (
                <View style={card}>
                  <ThemedText type="small" style={{ color: theme.warning }}>
                    No dispatch address or handling time set — required before publishing.
                  </ThemedText>
                </View>
              )}
              <ThemedText type="smallBold" style={{ color: theme.text }}>Shipping zones</ThemedText>
              {shipping.zones.length === 0 ? (
                <ThemedText style={{ color: theme.textSecondary }}>
                  No zones configured yet.
                </ThemedText>
              ) : shipping.zones.map((zone) => (
                <View key={zone.id} style={card}>
                  <ThemedText type="smallBold" style={{ color: theme.text }}>{zone.name}</ThemedText>
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>
                    {zone.countries.map((c) => c.name).join(" · ")}
                  </ThemedText>
                  {zone.methods.map((m) => (
                    <View key={m.id} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                      <ThemedText type="small" style={{ color: theme.textSecondary }}>{m.name}</ThemedText>
                      <ThemedText type="small" style={{ color: theme.text }}>
                        {m.rules.baseRateMinor != null
                          ? `${(m.rules.baseRateMinor / 100).toFixed(2)} ${m.currencyCode ?? ""}`
                          : m.methodType.replaceAll("_", " ")}
                      </ThemedText>
                    </View>
                  ))}
                </View>
              ))}
              <PrimaryButton label="Edit shipping & returns"
                onPress={() => router.push(`/(app)/shop/seller/shipping?shopId=${shopId}` as never)} />
            </View>
          ))}
          {!tabError && active === "earnings" && (earnings === null || payoutSettings === null ? <LoadingScreen /> : (
            <SellerPayoutPanel earnings={earnings} settings={payoutSettings} paymentAccount={paymentAccount}
              busy={payoutBusy}
              onAddMethod={(method) => void addPayoutMethod(method)}
              onSetDefault={(id) => void runPayoutAction(() => api.setDefaultPayoutAccount(shopId!, id))}
              onRemove={(id) => void runPayoutAction(() => api.removePayoutAccount(shopId!, id))} />
          ))}
          {!tabError && active === "discounts" && (discounts === null ? <LoadingScreen /> : (
            <View style={{ gap: 10 }}>
              <View style={{ backgroundColor: theme.backgroundElement, borderRadius: 12,
                padding: 12, gap: 8 }}>
                <ThemedText type="smallBold" style={{ color: theme.text }}>New discount code</ThemedText>
                <TextInput value={code} onChangeText={setCode} placeholder="Code (e.g. SAVE10)"
                  autoCapitalize="characters" placeholderTextColor={theme.textMuted}
                  style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 10,
                    paddingHorizontal: 12, paddingVertical: 10, color: theme.text }} />
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {(["PERCENTAGE", "FIXED", "FREE_SHIPPING"] as const).map((t) => (
                    <Chip key={t} label={t.replaceAll("_", " ").toLowerCase()}
                      selected={discountType === t} onPress={() => setDiscountType(t)} />
                  ))}
                </View>
                {discountType !== "FREE_SHIPPING" ? (
                  <TextInput value={value} onChangeText={setValue}
                    placeholder={discountType === "PERCENTAGE" ? "Percent off (e.g. 10)" : "Amount off (e.g. 5.00)"}
                    keyboardType="decimal-pad" placeholderTextColor={theme.textMuted}
                    style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 10,
                      paddingHorizontal: 12, paddingVertical: 10, color: theme.text }} />
                ) : null}
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TextInput value={minOrder} onChangeText={setMinOrder} placeholder="Min order (optional)"
                    keyboardType="decimal-pad" placeholderTextColor={theme.textMuted}
                    style={{ flex: 1, borderWidth: 1, borderColor: theme.border, borderRadius: 10,
                      paddingHorizontal: 12, paddingVertical: 10, color: theme.text }} />
                  <TextInput value={usageLimit} onChangeText={setUsageLimit} placeholder="Usage limit"
                    keyboardType="number-pad" placeholderTextColor={theme.textMuted}
                    style={{ flex: 1, borderWidth: 1, borderColor: theme.border, borderRadius: 10,
                      paddingHorizontal: 12, paddingVertical: 10, color: theme.text }} />
                </View>
                <PrimaryButton label="Create code" loading={saving}
                  onPress={() => {
                    setSaving(true);
                    void (async () => {
                      try {
                        const minMinor = minOrder.trim()
                          ? Math.round(parseFloat(minOrder.replace(",", ".")) * 100) : null;
                        await api.createDiscount(shopId!, {
                          code: code.trim().toUpperCase(),
                          discountType,
                          discountValue: discountType === "FREE_SHIPPING" ? 0
                            : discountType === "PERCENTAGE" ? parseFloat(value) || 0
                            : Math.round((parseFloat(value.replace(",", ".")) || 0) * 100),
                          minimumOrderAmountMinor: Number.isFinite(minMinor) ? minMinor : null,
                          totalUsageLimit: usageLimit ? parseInt(usageLimit, 10) : null,
                        });
                        setCode(""); setValue(""); setMinOrder(""); setUsageLimit("");
                        setDiscounts(await api.discounts(shopId!));
                      } catch (cause) {
                        Alert.alert("Could not create code",
                          ApiError.isApiError(cause) ? cause.userMessage : "Try again.");
                      } finally {
                        setSaving(false);
                      }
                    })();
                  }} />
              </View>
              {discounts.map((d) => (
                <View key={d.id} style={{ backgroundColor: theme.backgroundElement,
                  borderRadius: 12, padding: 12, gap: 6 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <ThemedText type="smallBold" style={{ color: theme.text, flex: 1 }}>{d.code}</ThemedText>
                    <StatusPill status={d.status} />
                  </View>
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>
                    {d.discountType === "PERCENTAGE" ? `${d.discountValue}% off`
                      : d.discountType === "FREE_SHIPPING" ? "Free shipping"
                      : `${(d.discountValue / 100).toFixed(2)} ${d.currencyCode ?? ""} off`}
                    {d.minimumOrderAmountMinor ? ` · min ${(d.minimumOrderAmountMinor / 100).toFixed(2)}` : ""}
                    {d.endsAt ? ` · ends ${d.endsAt.slice(0, 10)}` : ""}
                  </ThemedText>
                  <ThemedText type="small" style={{ color: theme.textSecondary }}>
                    Used {d.redemptionCount} time{d.redemptionCount === 1 ? "" : "s"}
                    {d.totalUsageLimit != null ? ` of ${d.totalUsageLimit}` : ""}
                  </ThemedText>
                  {d.status === "ACTIVE" || d.status === "PAUSED" ? (
                    <PrimaryButton
                      label={d.status === "ACTIVE" ? "Pause" : "Activate"}
                      variant="secondary"
                      onPress={() => void api
                        .setDiscountStatus(shopId!, d.id, d.status === "ACTIVE" ? "PAUSED" : "ACTIVE")
                        .then(() => api.discounts(shopId!)).then(setDiscounts)
                        .catch((cause: unknown) => Alert.alert("Could not update",
                          ApiError.isApiError(cause) ? cause.userMessage : "Try again."))} />
                  ) : null}
                </View>
              ))}
              {discounts.length === 0 ? (
                <ThemedText style={{ color: theme.textSecondary }}>No discount codes yet.</ThemedText>
              ) : null}
            </View>
          ))}
        </KeyboardAwareScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}
