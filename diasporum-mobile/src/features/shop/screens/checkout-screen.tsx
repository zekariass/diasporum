import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { ThemedView } from "@/components/themed-view";
import { ThemedText } from "@/components/themed-text";
import { LoadingScreen } from "@/shared/components/loading-screen";
import { KeyboardAvoiding } from "@/shared/components/keyboard-aware-scroll-view";
import {
  needsOptionSheet,
  OptionSheetField,
} from "@/shared/components/option-sheet";
import { ErrorState } from "@/shared/components/error-state";
import { PrimaryButton } from "@/shared/components/primary-button";
import { useSession } from "@/core/session/session-provider";
import { CountrySelectField } from "@/features/onboarding/components/country-select-field";
import { createTaxonomyApi } from "@/features/onboarding/services/taxonomy-api";
import type { CountryView } from "@/features/communities/types/community-types";
import { useTheme } from "@/hooks/use-theme";
import { ApiError } from "@/core/api/api-error";
import { createShopApi } from "../services/shop-api";
import { openOrderPayment } from "../services/payment-session";
import { opensInAppPaymentPage, shopPaymentRoute } from "../utils/hosted-checkout";
import { formatMoney, ShopEmpty } from "../components/shop-ui";
import type { AddressView, CheckoutQuote } from "../types/shop-types";
import { checkoutErrorMessage, checkoutIssueMessage, paymentMethodLabel } from "../utils/payment-labels";
import { useResolvedMarketId } from "../services/use-market";
import { parsePhone } from "../utils/phone";
import { appAlert } from "@/shared/components/alert-host";

export default function CheckoutScreen() {
  const { market: marketParam, code: cartCode } = useLocalSearchParams<{ market?: string; code?: string }>();
  // A missing ?market= falls back to the buyer's own market.
  const { marketId: market } = useResolvedMarketId(marketParam);
  const router = useRouter();
  const theme = useTheme();
  const { apiClient, session } = useSession();
  const api = useMemo(() => createShopApi(apiClient), [apiClient]);

  const [addresses, setAddresses] = useState<AddressView[]>([]);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [addingAddress, setAddingAddress] = useState(false);
  const [form, setForm] = useState({ line1: "", line2: "", city: "", region: "", postalCode: "" });
  // The backend needs a recipient on every quote, saved address or not.
  const [recipient, setRecipient] = useState(session?.profile?.displayName ?? "");
  // Optional, but couriers may call it. Sent as E.164 with the quote.
  const [phone, setPhone] = useState("");
  const parsedPhone = parsePhone(phone);
  const phoneError = "error" in parsedPhone ? parsedPhone.error : null;
  const phoneValue = "phone" in parsedPhone ? parsedPhone.phone : null;
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [discountCode, setDiscountCode] = useState("");
  // A code typed in the cart is applied with the first quote.
  const [appliedCodes, setAppliedCodes] = useState<string[]>(cartCode ? [cartCode] : []);
  const [loading, setLoading] = useState(true);
  const [quoting, setQuoting] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paymentOptionKey, setPaymentOptionKey] = useState<string | null>(null);
  // "Paying from": the country the card is from, which decides the payment methods. Null = let the
  // backend default it (profile country, then the delivery country); the quote says what it used.
  const [payerCountry, setPayerCountry] = useState<string | null>(null);
  const [countries, setCountries] = useState<CountryView[]>([]);
  const [countriesLoading, setCountriesLoading] = useState(true);
  const [countriesError, setCountriesError] = useState<string | null>(null);
  const taxonomy = useMemo(() => createTaxonomyApi(apiClient), [apiClient]);
  const payerIso2 = payerCountry ?? quote?.payerCountry ?? null;
  const payerCountryId = payerIso2
    ? countries.find((c) => c.iso2.toUpperCase() === payerIso2.toUpperCase())?.id ?? null : null;
  // Only methods the backend returned for this quote can be selected; a stale choice falls back to the first.
  const selectedPayment = quote?.paymentMethods.find((m) => m.optionKey === paymentOptionKey)
    ?? quote?.paymentMethods[0] ?? null;

  const load = useCallback(async () => {
    try {
      const list = await api.addresses();
      setAddresses(list);
      setAddressId((current) => current ?? list[0]?.id ?? null);
      setError(null);
    } catch (cause) {
      setError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load checkout.");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  const loadCountries = useCallback(async () => {
    setCountriesLoading(true);
    setCountriesError(null);
    try {
      setCountries((await taxonomy.countries({ active: true })).items);
    } catch (cause) {
      setCountriesError(ApiError.isApiError(cause) ? cause.userMessage : "Could not load countries.");
    } finally {
      setCountriesLoading(false);
    }
  }, [taxonomy]);

  useEffect(() => { queueMicrotask(() => void loadCountries()); }, [loadCountries]);

  const requote = useCallback(async (
    nextAddressId: string | null,
    nextSelections?: Record<string, string>,
    codes?: string[],
    nextPayerCountry?: string | null,
  ) => {
    if (!market || !nextAddressId) return;
    if (!recipient.trim() || phoneError) {
      setQuote(null);
      setError(null);
      return;
    }
    setQuoting(true);
    const used = codes ?? appliedCodes;
    const payer = nextPayerCountry === undefined ? payerCountry : nextPayerCountry;
    const price = (discountCodes: string[]) => api.quote({
      marketCountryId: market, shippingAddressId: nextAddressId,
      recipientName: recipient.trim(),
      ...(phoneValue ? { phone: phoneValue } : {}),
      shippingSelections: nextSelections ?? selections,
      discountCodes,
      ...(payer ? { payerCountry: payer } : {}),
    });
    try {
      try {
        setQuote(await price(used));
      } catch (cause) {
        const rejected = ApiError.isApiError(cause)
          && /DISCOUNT/.test(cause.backendCode ?? "") && used.length > 0;
        if (!rejected) throw cause;
        // Drop the code just added rather than leaving the order unpriced.
        const kept = used.slice(0, -1);
        setAppliedCodes(kept);
        appAlert("Discount code not applied", `“${used[used.length - 1]}” isn't valid for these items.`);
        setQuote(await price(kept));
      }
      setError(null);
    } catch (cause) {
      setQuote(null);
      const fallback = ApiError.isApiError(cause) ? cause.userMessage : "Could not price your order.";
      setError(checkoutErrorMessage(ApiError.isApiError(cause) ? cause.backendCode : null, fallback));
    } finally {
      setQuoting(false);
    }
  }, [api, market, recipient, phoneValue, phoneError, selections, appliedCodes, payerCountry]);

  useEffect(() => { queueMicrotask(() => { if (addressId) void requote(addressId); }); }, [addressId]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveAddress = useCallback(async () => {
    // Street and city are required; many countries have no postcode, so it is optional.
    if (!market || !form.line1.trim() || !form.city.trim()) {
      appAlert("Address", "Add the street and city. Add a postcode if your area uses one.");
      return;
    }
    try {
      const created = await api.createAddress({
        countryId: market, line1: form.line1.trim(), line2: form.line2.trim() || null,
        city: form.city.trim(), region: form.region.trim() || null,
        postalCode: form.postalCode.trim() || null,
      });
      setAddresses((list) => [...list, created]);
      setAddressId(created.id);
      setAddingAddress(false);
    } catch (cause) {
      appAlert("Address error", ApiError.isApiError(cause) ? cause.userMessage : "Try again.");
    }
  }, [api, market, form]);

  const applyDiscount = useCallback(() => {
    const code = discountCode.trim();
    if (!code || appliedCodes.includes(code)) return;
    const next = [...appliedCodes, code];
    setAppliedCodes(next);
    setDiscountCode("");
    void requote(addressId, selections, next);
  }, [discountCode, appliedCodes, addressId, selections, requote]);

  const choosePayerCountry = useCallback((countryId: string) => {
    const iso2 = countries.find((c) => c.id === countryId)?.iso2.toUpperCase();
    if (!iso2 || iso2 === payerIso2?.toUpperCase()) return;
    setPayerCountry(iso2);
    // The payment methods depend on this country, so price the order again with it.
    setPaymentOptionKey(null);
    void requote(addressId, undefined, undefined, iso2);
  }, [countries, payerIso2, addressId, requote]);

  const placeOrder = useCallback(async () => {
    if (!market || !addressId || !quote || !selectedPayment) return;
    setPlacing(true);
    try {
      // Pay from the same country the quote used; a different one is refused (CHECKOUT_PAYER_COUNTRY_CHANGED).
      const placed = await api.place(quote.checkoutSessionId, selectedPayment.optionKey,
        quote.payerCountry ?? undefined);
      if (placed.paymentUrl && opensInAppPaymentPage(placed.paymentProvider)) {
        // ArifPay: its page opens inside the app and closes on our return page.
        router.replace(shopPaymentRoute(placed.orderId, placed.paymentUrl, placed.paymentReturnUrlPrefix) as never);
        return;
      }
      let outcome: "success" | "cancelled" | null = null;
      if (placed.paymentUrl) {
        try {
          // Auth session closes itself when the backend redirects to the app's order deep link.
          outcome = await openOrderPayment(placed.paymentUrl, placed.orderId);
        } catch {
          outcome = null;
        }
      }
      // Whatever the browser result, land on the order — it refetches and shows payment state.
      router.replace(`/(app)/shop/orders/${placed.orderId}${outcome ? `?payment=${outcome}` : ""}` as never);
    } catch (cause) {
      const code = ApiError.isApiError(cause) ? cause.backendCode : null;
      appAlert("Order failed", checkoutErrorMessage(
        code,
        ApiError.isApiError(cause) ? cause.userMessage : "Try again.",
        quote.groups.map((g) => g.shopName),
      ));
      // The quote no longer matches the payer country: price it again so the options are current.
      if (code === "CHECKOUT_PAYER_COUNTRY_CHANGED") void requote(addressId);
    } finally {
      setPlacing(false);
    }
  }, [api, market, addressId, quote, selectedPayment, router, requote]);

  if (loading) return <LoadingScreen />;

  const inputStyle = {
    borderWidth: 1, borderColor: theme.border, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10, color: theme.text, fontSize: 15,
  } as const;

  return (
    <ThemedView style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={["top", "left", "right"]}>
        <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText style={{ color: theme.text, fontSize: 20, fontWeight: "700" }}>Checkout</ThemedText>
        </View>
        <KeyboardAvoiding>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
          <View style={{ gap: 8 }}>
            <ThemedText type="subtitle" style={{ color: theme.text }}>Delivery address</ThemedText>
            {needsOptionSheet(addresses.length) ? (
              <OptionSheetField
                title="Delivery address"
                options={addresses.map((address) => ({
                  id: address.id,
                  label: address.formatted,
                }))}
                value={addressId}
                onChange={setAddressId}
                clearable={false}
              />
            ) : (
              addresses.map((address) => (
                <Pressable key={address.id} onPress={() => setAddressId(address.id)}
                  style={{ flexDirection: "row", gap: 10, alignItems: "center",
                    borderWidth: 1.5, borderRadius: 12, padding: 12,
                    borderColor: addressId === address.id ? theme.brand : theme.border }}>
                  <Ionicons name={addressId === address.id ? "radio-button-on" : "radio-button-off"}
                    size={18} color={addressId === address.id ? theme.brand : theme.textMuted} />
                  <ThemedText style={{ color: theme.text, flex: 1 }}>{address.formatted}</ThemedText>
                </Pressable>
              ))
            )}
            {addingAddress ? (
              <View style={{ gap: 8 }}>
                {(["line1", "line2", "city", "region", "postalCode"] as const).map((key) => (
                  <TextInput key={key} value={form[key]}
                    onChangeText={(v) => setForm((f) => ({ ...f, [key]: v }))}
                    placeholder={key === "line2" ? "Address line 2 (optional)"
                      : { line1: "Address line 1", city: "City", region: "Region/state", postalCode: "Postcode (if any)" }[key]}
                    placeholderTextColor={theme.textMuted} style={inputStyle} />
                ))}
                <PrimaryButton label="Save address" onPress={() => void saveAddress()} />
              </View>
            ) : (
              <Pressable onPress={() => setAddingAddress(true)} style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                <Ionicons name="add" size={16} color={theme.brand} />
                <ThemedText style={{ color: theme.brand }}>Add a new address</ThemedText>
              </Pressable>
            )}
          </View>

          <View style={{ gap: 8 }}>
            <ThemedText type="smallBold" style={{ color: theme.text }}>Recipient name</ThemedText>
            <TextInput value={recipient} onChangeText={setRecipient}
              onEndEditing={() => { if (addressId) void requote(addressId); }}
              placeholder="Who is receiving it?" placeholderTextColor={theme.textMuted}
              maxLength={180} accessibilityLabel="Recipient name" style={inputStyle} />
            {!recipient.trim() ? (
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                Add the recipient’s name to price your order.
              </ThemedText>
            ) : null}
          </View>

          <View style={{ gap: 8 }}>
            <ThemedText type="smallBold" style={{ color: theme.text }}>Phone number (optional)</ThemedText>
            <TextInput value={phone} onChangeText={setPhone}
              onEndEditing={() => { if (addressId) void requote(addressId); }}
              placeholder="+44 7700 900123" placeholderTextColor={theme.textMuted}
              keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel"
              maxLength={24} accessibilityLabel="Phone number" style={inputStyle} />
            <ThemedText type="small" style={{ color: phoneError ? theme.error : theme.textSecondary }}>
              {phoneError ?? "Couriers may call this number if there is a problem delivering."}
            </ThemedText>
          </View>

          <View style={{ gap: 6 }}>
            <CountrySelectField
              caption="Paying from"
              placeholder="Choose the country your card is from"
              sheetSubtitle="Decides which payment methods you can use"
              icon="card-outline"
              countries={countries}
              value={payerCountryId}
              onChange={choosePayerCountry}
              loading={countriesLoading}
              loadError={countriesError}
              onRetry={() => void loadCountries()}
            />
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              Paying from another country? Choose where your card is from.
            </ThemedText>
          </View>

          {error ? <ErrorState message={error} onRetry={() => addressId && void requote(addressId)} /> : null}
          {quoting ? <LoadingScreen /> : quote ? (
            <>
              {quote.groups.map((group) => (
                <View key={group.shopId} style={{ gap: 8 }}>
                  <ThemedText type="subtitle" style={{ color: theme.text }}>{group.shopName}</ThemedText>
                  {group.items.map((line) => (
                    <View key={`${line.variantId}-${line.productName}`}
                      style={{ flexDirection: "row", justifyContent: "space-between" }}>
                      <ThemedText style={{ color: theme.textSecondary, flex: 1 }} numberOfLines={1}>
                        {line.quantity} × {line.productName}
                      </ThemedText>
                      <ThemedText style={{ color: theme.text }}>{formatMoney(line.lineTotal)}</ThemedText>
                    </View>
                  ))}
                  <ThemedText type="small" style={{ color: theme.textSecondary, marginTop: 4 }}>
                    Shipping
                  </ThemedText>
                  {needsOptionSheet(group.shippingOptions.length) ? (
                    <OptionSheetField
                      title={`${group.shopName} shipping`}
                      options={group.shippingOptions.map((option) => ({
                        id: option.optionKey,
                        label: option.name,
                        sublabel: [
                          option.estimatedMinDays != null
                            ? `${option.estimatedMinDays}–${option.estimatedMaxDays ?? option.estimatedMinDays} days`
                            : null,
                          formatMoney(option.amount),
                        ]
                          .filter(Boolean)
                          .join(" · "),
                      }))}
                      value={
                        selections[group.shopId] ?? group.selectedOptionKey
                      }
                      onChange={(optionKey) => {
                        if (optionKey == null) return;
                        const next = { ...selections, [group.shopId]: optionKey };
                        setSelections(next);
                        void requote(addressId, next);
                      }}
                      clearable={false}
                    />
                  ) : (
                    group.shippingOptions.map((option) => (
                      <Pressable key={option.optionKey}
                        onPress={() => {
                          const next = { ...selections, [group.shopId]: option.optionKey };
                          setSelections(next);
                          void requote(addressId, next);
                        }}
                        style={{ flexDirection: "row", gap: 10, alignItems: "center",
                          borderWidth: 1.5, borderRadius: 12, padding: 12,
                          borderColor: selections[group.shopId] === option.optionKey
                            || (!selections[group.shopId] && group.selectedOptionKey === option.optionKey)
                            ? theme.brand : theme.border }}>
                        <ThemedText style={{ color: theme.text, flex: 1 }}>
                          {option.name}
                          {option.estimatedMinDays != null
                            ? ` · ${option.estimatedMinDays}–${option.estimatedMaxDays ?? option.estimatedMinDays} days` : ""}
                        </ThemedText>
                        <ThemedText type="smallBold" style={{ color: theme.text }}>
                          {formatMoney(option.amount)}
                        </ThemedText>
                      </Pressable>
                    ))
                  )}
                </View>
              ))}

              <View style={{ flexDirection: "row", gap: 8 }}>
                <TextInput value={discountCode} onChangeText={setDiscountCode}
                  placeholder="Discount code" placeholderTextColor={theme.textMuted}
                  autoCapitalize="characters" style={[inputStyle, { flex: 1 }]} />
                <Pressable onPress={() => void applyDiscount()}
                  style={{ backgroundColor: theme.backgroundElement, borderRadius: 10,
                    paddingHorizontal: 16, justifyContent: "center" }}>
                  <ThemedText style={{ color: theme.text }}>Apply</ThemedText>
                </Pressable>
              </View>
              {appliedCodes.length > 0 && (
                <ThemedText type="small" style={{ color: theme.success }}>
                  Codes applied: {appliedCodes.join(", ")}
                </ThemedText>
              )}

              <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 12 }}>
                {([["Subtotal", quote.totals.subtotal], ["Discount", quote.totals.discount],
                   ["Shipping", quote.totals.shipping], ["Tax", quote.totals.tax]] as const)
                  .map(([label, money]) => money.amountMinor !== 0 || label === "Subtotal" ? (
                    <View key={label} style={{ flexDirection: "row", justifyContent: "space-between" }}>
                      <ThemedText style={{ color: theme.textSecondary }}>{label}</ThemedText>
                      <ThemedText style={{ color: theme.text }}>
                        {label === "Discount" ? `−${formatMoney(money)}` : formatMoney(money)}
                      </ThemedText>
                    </View>
                  ) : null)}
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
                  <ThemedText type="subtitle" style={{ color: theme.text }}>Total</ThemedText>
                  <ThemedText type="subtitle" style={{ color: theme.text }}>
                    {formatMoney(quote.totals.total)}
                  </ThemedText>
                </View>
              </View>
              {quote.paymentMethods.length > 0 ? (
                <View style={{ gap: 8 }} accessibilityRole="radiogroup">
                  <ThemedText type="subtitle" style={{ color: theme.text }}>Payment method</ThemedText>
                  {needsOptionSheet(quote.paymentMethods.length) ? (
                    <OptionSheetField
                      title="Payment method"
                      options={quote.paymentMethods.map((method) => ({
                        id: method.optionKey,
                        label: paymentMethodLabel(method.paymentMethod),
                      }))}
                      value={selectedPayment?.optionKey ?? null}
                      onChange={(optionKey) => {
                        if (optionKey != null) setPaymentOptionKey(optionKey);
                      }}
                      clearable={false}
                    />
                  ) : (
                    quote.paymentMethods.map((method) => {
                      const selected = selectedPayment?.optionKey === method.optionKey;
                      return (
                        <Pressable key={method.optionKey} onPress={() => setPaymentOptionKey(method.optionKey)}
                          accessibilityRole="radio" accessibilityState={{ selected }}
                          style={{ flexDirection: "row", gap: 10, alignItems: "center",
                            borderWidth: 1.5, borderRadius: 12, padding: 12,
                            borderColor: selected ? theme.brand : theme.border }}>
                          <Ionicons name={selected ? "radio-button-on" : "radio-button-off"}
                            size={18} color={selected ? theme.brand : theme.textMuted} />
                          <ThemedText style={{ color: theme.text, flex: 1 }}>
                            {paymentMethodLabel(method.paymentMethod)}
                          </ThemedText>
                        </Pressable>
                      );
                    })
                  )}
                </View>
              ) : null}
              {Array.from(new Set(quote.blockingIssues.map((issue) => checkoutIssueMessage(issue, quote.groups.map((g) => g.shopName))))).map((issue) => (
                <ThemedText key={issue} type="small" style={{ color: theme.error }}>• {issue}</ThemedText>
              ))}
            </>
          ) : !error && addressId == null && !addingAddress ? (
            <ShopEmpty icon="location-outline" title="Add a delivery address"
              message="You need a shipping address to check out." />
          ) : null}
        </ScrollView>
        {quote?.canPlaceOrder && selectedPayment ? (
          <View style={{ padding: 16, paddingTop: 12, paddingBottom: 28,
            backgroundColor: theme.background,
            borderTopWidth: 1, borderTopColor: theme.border }}>
            <PrimaryButton label={`Pay ${formatMoney(quote.totals.total)}`}
              onPress={() => void placeOrder()} loading={placing} />
          </View>
        ) : null}
        </KeyboardAvoiding>
      </SafeAreaView>
    </ThemedView>
  );
}
