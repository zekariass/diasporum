import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { KeyboardAwareScrollView } from "@/shared/components/keyboard-aware-scroll-view";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { createShopApi } from "../services/shop-api";
import { defaultOnboardingMarket, MarketPicker, OnboardingSteps } from "../components/onboarding-steps";
import type { SellerOnboarding } from "../types/shop-types";
import { appAlert } from "@/shared/components/alert-host";

/** A business the user can open a shop for: an existing BUSINESS seller, or a Business Account to register. */
type BusinessChoice =
  | { key: string; kind: "seller"; sellerId: string; name: string; legalCountryId: string }
  | { key: string; kind: "business"; businessAccountId: string; name: string };

/**
 * Opens a new shop. Driven by GET /seller/onboarding. Two paths, chosen by `type`:
 *  - "individual" — reuses the user's INDIVIDUAL seller if one exists (even
 *    without a shop), otherwise registers one in the chosen legal country.
 *  - "business" (default) — reuses a BUSINESS seller the user can manage, or
 *    registers one of the backend-reported eligible Business Accounts.
 */
export default function SellerOnboardingScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { type } = useLocalSearchParams<{ type?: string }>();
  const isBusiness = type !== "individual";
  const { apiClient, session } = useSession();
  const shopApi = useMemo(() => createShopApi(apiClient), [apiClient]);

  const [data, setData] = useState<SellerOnboarding | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [marketId, setMarketId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const profileCountryId = session?.profile?.currentCountryId ?? session?.profile?.originCountryId ?? null;

  const choices = useMemo<BusinessChoice[]>(() => {
    if (!data) return [];
    const sellers: BusinessChoice[] = data.sellers
      .filter((s) => s.seller.sellerType === "BUSINESS")
      .map((s) => ({ key: `s:${s.seller.id}`, kind: "seller", sellerId: s.seller.id,
        name: s.seller.displayName, legalCountryId: s.seller.legalCountryId }));
    const businesses: BusinessChoice[] = data.eligibleBusinesses
      .map((b) => ({ key: `b:${b.id}`, kind: "business", businessAccountId: b.id, name: b.name }));
    return [...sellers, ...businesses];
  }, [data]);

  const individualSeller = data?.sellers.find((s) => s.seller.sellerType === "INDIVIDUAL")?.seller ?? null;

  const load = useCallback(async () => {
    try {
      const next = await shopApi.onboarding();
      setData(next);
      setMarketId((current) => current ?? defaultOnboardingMarket(next.onboardingMarkets, profileCountryId));
      setLoadError(null);
    } catch (cause) {
      setLoadError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load seller onboarding.");
    } finally {
      setLoading(false);
    }
  }, [shopApi, profileCountryId]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  useEffect(() => {
    queueMicrotask(() => setSelectedKey((current) => current ?? (choices.length === 1 ? choices[0].key : null)));
  }, [choices]);

  const selected = choices.find((c) => c.key === selectedKey) ?? null;

  const create = async () => {
    if (!name.trim() || !marketId) return;
    if (isBusiness && !selected) return;
    setBusy(true);
    try {
      let sellerId: string;
      if (isBusiness) {
        sellerId = selected!.kind === "seller" ? selected!.sellerId : (await shopApi.createSeller({
          sellerType: "BUSINESS", businessAccountId: selected!.businessAccountId, legalCountryId: marketId,
          legalName: selected!.name, displayName: selected!.name,
        })).id;
      } else if (individualSeller) {
        sellerId = individualSeller.id;
      } else {
        const displayName = session?.profile?.displayName?.trim() || name.trim();
        sellerId = (await shopApi.createSeller({
          sellerType: "INDIVIDUAL", legalCountryId: marketId, legalName: displayName, displayName,
        })).id;
      }
      const shop = await shopApi.createShop({ sellerId, name: name.trim(), marketCountryId: marketId });
      router.replace(`/(app)/shop/seller?shopId=${shop.shop.id}` as never);
    } catch (cause) {
      appAlert("Could not create shop", ApiError.isApiError(cause) ? cause.userMessage : "Try again.");
      void load();
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingScreen />;

  const markets = data?.onboardingMarkets ?? [];

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>
            {isBusiness ? "Sell as a business" : "Open a shop"}
          </ThemedText>
        </View>
        {loadError || !data ? (
          <ErrorState message={loadError ?? "Could not load seller onboarding."}
            onRetry={() => { setLoading(true); void load(); }} />
        ) : (
          <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 16 }}>
            {data.shops.length === 0 ? <OnboardingSteps steps={data.steps} /> : null}
            {markets.length === 0 ? (
              <ThemedText style={{ color: theme.warning }}>
                Selling isn&apos;t open in any country yet. Check back soon.
              </ThemedText>
            ) : isBusiness && choices.length === 0 ? (
              <View style={{ gap: 14 }}>
                <ThemedText style={{ color: theme.textSecondary, lineHeight: 21 }}>
                  A business shop is backed by a Business Account — it gets its own brand,
                  team members and billing. You need to own or administer a Business Account
                  before opening a business shop.
                </ThemedText>
                <PrimaryButton label="Create a Business Account"
                  onPress={() => router.push("/(app)/business/create" as never)} />
              </View>
            ) : (
              <>
                <ThemedText style={{ color: theme.textSecondary, lineHeight: 21 }}>
                  {isBusiness
                    ? "Choose the business this shop belongs to, then name your storefront. You can add a logo, policies and shipping afterwards."
                    : individualSeller
                      ? `You're registered as ${individualSeller.displayName}. Name your new shop — you can add a logo, policies and shipping afterwards.`
                      : "Name your shop — you can add a logo, policies and shipping afterwards."}
                </ThemedText>
                {isBusiness ? (
                  <View style={{ gap: 8 }}>
                    <ThemedText type="smallBold" style={{ color: theme.text }}>Business</ThemedText>
                    {needsOptionSheet(choices.length) ? (
                      <OptionSheetField
                        title="Business"
                        options={choices.map((c) => ({
                          id: c.key,
                          label: c.name,
                          sublabel:
                            c.kind === "seller"
                              ? "Registered seller"
                              : "Register this Business Account as a seller",
                        }))}
                        value={selectedKey}
                        onChange={(key) => {
                          const c = choices.find((x) => x.key === key);
                          if (!c) return;
                          setSelectedKey(c.key);
                          if (c.kind === "seller" && markets.some((m) => m.countryId === c.legalCountryId)) {
                            setMarketId(c.legalCountryId);
                          }
                        }}
                        clearable={false}
                        searchable
                      />
                    ) : (
                      choices.map((c) => (
                      <Pressable key={c.key}
                        onPress={() => {
                          setSelectedKey(c.key);
                          if (c.kind === "seller" && markets.some((m) => m.countryId === c.legalCountryId)) {
                            setMarketId(c.legalCountryId);
                          }
                        }}
                        accessibilityRole="radio" accessibilityState={{ selected: selectedKey === c.key }}
                        style={({ pressed }) => [{
                          flexDirection: "row", alignItems: "center", gap: 10,
                          borderWidth: 1, borderRadius: 10, padding: 12,
                          borderColor: selectedKey === c.key ? theme.brand : theme.border,
                        }, pressed && { opacity: 0.85 }]}>
                        <Ionicons name={selectedKey === c.key ? "radio-button-on" : "radio-button-off"}
                          size={20} color={selectedKey === c.key ? theme.brand : theme.textMuted} />
                        <View style={{ flex: 1 }}>
                          <ThemedText style={{ color: theme.text }}>{c.name}</ThemedText>
                          <ThemedText type="small" style={{ color: theme.textSecondary }}>
                            {c.kind === "seller" ? "Registered seller" : "Register this Business Account as a seller"}
                          </ThemedText>
                        </View>
                      </Pressable>
                    ))
                    )}
                    <Pressable onPress={() => router.push("/(app)/business/create" as never)}>
                      <ThemedText style={{ color: theme.brand, marginTop: 2 }}>
                        + Create another Business Account
                      </ThemedText>
                    </Pressable>
                  </View>
                ) : null}
                <MarketPicker markets={markets} selectedId={marketId} onSelect={setMarketId} />
                <TextInput value={name} onChangeText={setName} placeholder="Shop name" maxLength={160}
                  placeholderTextColor={theme.textMuted}
                  style={{ borderWidth: 1, borderColor: theme.border, borderRadius: 10,
                    paddingHorizontal: 12, paddingVertical: 10, color: theme.text }} />
                <PrimaryButton
                  label="Create shop"
                  onPress={() => void create()}
                  loading={busy}
                  disabled={(isBusiness && !selected) || !name.trim() || !marketId}
                />
              </>
            )}
          </KeyboardAwareScrollView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}
