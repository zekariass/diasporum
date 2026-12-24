import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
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
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import type { CountryView } from "@/features/communities/types/community-types";
import { createShopApi } from "../services/shop-api";
import { formatMinorIn, SegmentedTabs } from "../components/shop-ui";
import { SellerDiscountsPanel } from "../components/seller-discounts-panel";
import { SellerInventoryPanel } from "../components/seller-inventory-panel";
import type {
  DiscountCode,
  Earnings,
  InventoryLocation,
  InventoryRow,
  Market,
  PaymentAccount,
  PayoutMethod,
  PayoutSettings,
  ShippingConfig,
} from "../types/shop-types";
import { canManagePricing } from "../utils/seller-permissions";
import { shopActionErrorMessage } from "../utils/payment-labels";
import { SellerPayoutPanel } from "../components/seller-payout-panel";
import { appAlert } from "@/shared/components/alert-host";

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
  /** The shop's market: its currency is the default for new discount codes. */
  const [shopMarket, setShopMarket] = useState<Market | null>(null);
  /** The acting member's capabilities; null when unknown (controls stay available, the backend still decides). */
  const [capabilities, setCapabilities] = useState<string[] | null>(null);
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
        const [earn, account, settings, detail, markets] = await Promise.all([
          api.earnings(shopId),
          // No payment account yet is a normal state, not an error.
          api.paymentAccount(shopId).catch(() => null),
          api.payoutSettings(shopId),
          // The shop's market currency is the default for a bank / mobile money payout; optional.
          api.shopDetail(shopId).catch(() => null),
          api.markets().catch(() => [] as Market[]),
        ]);
        setEarnings(earn);
        setPaymentAccount(account);
        setPayoutSettings(settings);
        setShopMarket(markets.find((m) => m.countryId === detail?.shop.primaryMarketCountryId) ?? null);
      }
      if (active === "discounts") {
        const [list, detail, markets] = await Promise.all([
          api.discounts(shopId),
          api.shopDetail(shopId).catch(() => null),
          api.markets().catch(() => [] as Market[]),
        ]);
        setShopMarket(markets.find((m) => m.countryId === detail?.shop.primaryMarketCountryId) ?? null);
        setCapabilities(detail?.capabilities ?? null);
        setDiscounts(list);
      }
    } catch (cause) {
      setTabError(shopActionErrorMessage(cause, "Could not load this section."));
    }
  }, [api, taxonomy, shopId, active, countries.length, lowOnly]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  /** Runs a payout change and re-syncs; resolves false (after telling the seller why) when it failed. */
  const runPayoutAction = async (action: () => Promise<unknown>): Promise<boolean> => {
    setPayoutBusy(true);
    try {
      await action();
      // Re-sync earnings/payout state; a failure surfaces as the tab's ErrorState.
      await load();
      return true;
    } catch (cause) {
      appAlert("Payouts", shopActionErrorMessage(cause, "Try again."));
      return false;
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
                          ? formatMinorIn(m.rules.baseRateMinor, m.currencyCode)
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
              busy={payoutBusy} shopCurrency={shopMarket?.defaultCurrency}
              onAddMethod={(method) => void addPayoutMethod(method)}
              onAddManual={(input) => runPayoutAction(() => api.registerPayoutAccount(shopId!, input))}
              onSetDefault={(id) => void runPayoutAction(() => api.setDefaultPayoutAccount(shopId!, id))}
              onRemove={(id) => void runPayoutAction(() => api.removePayoutAccount(shopId!, id))} />
          ))}
          {!tabError && active === "discounts" && (discounts === null ? <LoadingScreen /> : (
            <SellerDiscountsPanel api={api} shopId={shopId!} discounts={discounts}
              currency={shopMarket?.defaultCurrency ?? ""}
              supportedCurrencies={shopMarket?.supportedCurrencies ?? []}
              onChange={setDiscounts} canManage={canManagePricing(capabilities)} />
          ))}
        </KeyboardAwareScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}
