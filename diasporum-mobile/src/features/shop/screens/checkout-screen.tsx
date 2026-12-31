/**
 * CheckoutScreen — concept "Checkout" (Figma 29:1863), second step.
 * Route: /(app)/shop/checkout?market=&code=
 * Cards for the delivery address and recipient, the paying-from country, each
 * shop's items and shipping, a discount code, the totals and the payment
 * method, with "Pay" pinned at the bottom.
 *
 * "Pay" places only the quote built from what is on screen: it is held while the order is
 * priced again and while an edit hasn't been priced yet. Taps price at once; typing (recipient,
 * phone) after a short pause or when the field is left, so Pay never depends on the keyboard
 * closing. An answer to a quote request that a newer one replaced is dropped.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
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
import { Card, LargeTitleHeader } from "@/shared/components/concept-kit";
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { TextStyles } from "@/shared/theme/text-styles";
import { ApiError } from "@/core/api/api-error";
import { createShopApi } from "../services/shop-api";
import { openOrderPayment } from "../services/payment-session";
import { opensInAppPaymentPage, shopPaymentRoute } from "../utils/hosted-checkout";
import { handOffPaymentPage } from "@/shared/payments/payment-page-handoff";
import { formatMoney, ShopEmpty } from "../components/shop-ui";
import { ChoiceRow, LineThumb, SecureNote, SummaryRow } from "../components/checkout-parts";
import type { AddressView, CheckoutQuote } from "../types/shop-types";
import { checkoutErrorMessage, checkoutIssueMessage, paymentMethodLabel } from "../utils/payment-labels";
import { useResolvedMarketId } from "../services/use-market";
import { parsePhone } from "../utils/phone";
import { appAlert } from "@/shared/components/alert-host";

/** Pause in typing the recipient or phone after which the order is priced again. */
const REQUOTE_DELAY_MS = 600;

/**
 * Everything a quote is built from, as one comparable value. `phone` is the E.164 number sent,
 * "" for none, or "!" while what is typed isn't a valid number (nothing can be priced then).
 */
function quoteInputs(inputs: {
  market: string | null;
  addressId: string | null;
  recipient: string;
  phone: string;
  selections: Record<string, string>;
  codes: string[];
  payerCountry: string | null;
}): string {
  return JSON.stringify([
    inputs.market, inputs.addressId, inputs.recipient.trim(), inputs.phone,
    Object.entries(inputs.selections).sort(([a], [b]) => a.localeCompare(b)), inputs.codes, inputs.payerCountry,
  ]);
}

export default function CheckoutScreen() {
  const { market: marketParam, code: cartCode } = useLocalSearchParams<{ market?: string; code?: string }>();
  // A missing ?market= falls back to the buyer's own market.
  const { marketId: market } = useResolvedMarketId(marketParam);
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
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
  const phoneInput = phoneError ? "!" : phoneValue ?? "";
  // The quote on screen and the inputs it was built from.
  const [priced, setPriced] = useState<{ quote: CheckoutQuote; inputs: string } | null>(null);
  const quote = priced?.quote ?? null;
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

  const inputs = useMemo(() => quoteInputs({
    market, addressId, recipient, phone: phoneInput, selections, codes: appliedCodes, payerCountry,
  }), [market, addressId, recipient, phoneInput, selections, appliedCodes, payerCountry]);
  // Pay acts only on a quote built from exactly what is on screen now.
  const quoteCurrent = !quoting && priced != null && priced.inputs === inputs;
  // Id of the latest quote request (answers to older ones are dropped) and the inputs it priced.
  const quoteRequest = useRef(0);
  const requestedInputs = useRef<string | null>(null);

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
    const request = ++quoteRequest.current;
    const latest = () => request === quoteRequest.current;
    const used = codes ?? appliedCodes;
    const payer = nextPayerCountry === undefined ? payerCountry : nextPayerCountry;
    const shipping = nextSelections ?? selections;
    const inputsFor = (discountCodes: string[]) => quoteInputs({
      market, addressId: nextAddressId, recipient, phone: phoneInput, selections: shipping,
      codes: discountCodes, payerCountry: payer,
    });
    requestedInputs.current = inputsFor(used);
    if (!recipient.trim() || phoneError) {
      setPriced(null);
      setError(null);
      setQuoting(false);
      return;
    }
    setQuoting(true);
    const price = (discountCodes: string[]) => api.quote({
      marketCountryId: market, shippingAddressId: nextAddressId,
      recipientName: recipient.trim(),
      ...(phoneValue ? { phone: phoneValue } : {}),
      shippingSelections: shipping,
      discountCodes,
      ...(payer ? { payerCountry: payer } : {}),
    });
    try {
      let pricedWith = used;
      let next: CheckoutQuote;
      try {
        next = await price(used);
      } catch (cause) {
        if (!latest()) return;
        const rejected = ApiError.isApiError(cause)
          && /DISCOUNT/.test(cause.backendCode ?? "") && used.length > 0;
        if (!rejected) throw cause;
        // Drop the code just added rather than leaving the order unpriced.
        pricedWith = used.slice(0, -1);
        requestedInputs.current = inputsFor(pricedWith);
        setAppliedCodes(pricedWith);
        appAlert("Discount code not applied", `“${used[used.length - 1]}” isn't valid for these items.`);
        next = await price(pricedWith);
      }
      if (!latest()) return;
      setPriced({ quote: next, inputs: inputsFor(pricedWith) });
      setError(null);
    } catch (cause) {
      if (!latest()) return;
      setPriced(null);
      const fallback = ApiError.isApiError(cause) ? cause.userMessage : "Could not price your order.";
      setError(checkoutErrorMessage(ApiError.isApiError(cause) ? cause.backendCode : null, fallback));
    } finally {
      if (latest()) setQuoting(false);
    }
  }, [api, market, recipient, phoneValue, phoneError, phoneInput, selections, appliedCodes, payerCountry]);

  useEffect(() => { queueMicrotask(() => { if (addressId) void requote(addressId); }); }, [addressId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Anything not priced yet (typing the recipient or phone) is priced after a short pause.
  useEffect(() => {
    if (!addressId || inputs === requestedInputs.current) return;
    const timer = setTimeout(() => {
      if (inputs !== requestedInputs.current) void requote(addressId);
    }, REQUOTE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [inputs]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving a field prices it at once, unless that was already asked for.
  const priceTyped = () => {
    if (addressId && inputs !== requestedInputs.current) void requote(addressId);
  };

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
    if (!market || !addressId || !quote || !selectedPayment || !quoteCurrent) return;
    setPlacing(true);
    try {
      // Pay from the same country the quote used; a different one is refused (CHECKOUT_PAYER_COUNTRY_CHANGED).
      const placed = await api.place(quote.checkoutSessionId, selectedPayment.optionKey,
        quote.payerCountry ?? undefined);
      if (placed.paymentUrl && opensInAppPaymentPage(placed.paymentProvider)) {
        // ArifPay: its page opens inside the app and closes on our return page.
        handOffPaymentPage("shop", placed.orderId, placed);
        router.replace(shopPaymentRoute(placed.orderId) as never);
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
  }, [api, market, addressId, quote, selectedPayment, quoteCurrent, router, requote]);

  if (loading) return <LoadingScreen />;

  const inputStyle = [styles.input, { color: theme.textPrimary, backgroundColor: theme.surface, borderColor: theme.borderSubtle }];
  const itemCount = quote?.groups.reduce((sum, g) => sum + g.items.length, 0) ?? 0;
  const sellers = quote?.groups.length ?? 0;
  const subtitle = itemCount
    ? `${itemCount} item${itemCount === 1 ? "" : "s"} from ${sellers} seller${sellers === 1 ? "" : "s"}`
    : undefined;
  const chooseShipping = (shopId: string, optionKey: string) => {
    const next = { ...selections, [shopId]: optionKey };
    setSelections(next);
    void requote(addressId, next);
  };
  const shippingDetail = (option: CheckoutQuote["groups"][number]["shippingOptions"][number]) =>
    option.estimatedMinDays != null
      ? `${option.estimatedMinDays}–${option.estimatedMaxDays ?? option.estimatedMinDays} days`
      : undefined;

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView style={styles.root} edges={["top", "left", "right"]}>
        {/* Compact: a large title left too little room above the keyboard for the form. */}
        <LargeTitleHeader title="Checkout" subtitle={subtitle} back compact />
        <KeyboardAvoiding>
        <ScrollView contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
          <Card style={styles.cardBody}>
            <View style={styles.cardTitle}>
              <Ionicons name="location-outline" size={20} color={theme.textPrimary} />
              <ThemedText style={TextStyles.headline}>Delivery address</ThemedText>
            </View>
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
                <ChoiceRow key={address.id} label={address.formatted}
                  selected={addressId === address.id} onPress={() => setAddressId(address.id)} />
              ))
            )}
            {addingAddress ? (
              <View style={styles.fields}>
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
              <Pressable onPress={() => setAddingAddress(true)} accessibilityRole="button" style={styles.link}>
                <Ionicons name="add" size={16} color={theme.textBrand} />
                <ThemedText style={TextStyles.labelSmall} themeColor="textBrand">Add a new address</ThemedText>
              </Pressable>
            )}

            <View style={[styles.fields, styles.divided, { borderTopColor: theme.borderSubtle }]}>
              <ThemedText style={TextStyles.labelSmall}>Recipient name</ThemedText>
              <TextInput value={recipient} onChangeText={setRecipient}
                onEndEditing={priceTyped}
                placeholder="Who is receiving it?" placeholderTextColor={theme.textMuted}
                maxLength={180} accessibilityLabel="Recipient name" style={inputStyle} />
              {!recipient.trim() ? (
                <ThemedText style={TextStyles.caption} themeColor="textSecondary">
                  Add the recipient’s name to price your order.
                </ThemedText>
              ) : null}
            </View>

            <View style={styles.fields}>
              <ThemedText style={TextStyles.labelSmall}>Phone number (optional)</ThemedText>
              <TextInput value={phone} onChangeText={setPhone}
                onEndEditing={priceTyped}
                placeholder="+44 7700 900123" placeholderTextColor={theme.textMuted}
                keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel"
                maxLength={24} accessibilityLabel="Phone number" style={inputStyle} />
              <ThemedText style={[TextStyles.caption, { color: phoneError ? theme.error : theme.textSecondary }]}>
                {phoneError ?? "Couriers may call this number if there is a problem delivering."}
              </ThemedText>
            </View>
          </Card>

          <Card style={styles.cardBody}>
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
            <ThemedText style={TextStyles.caption} themeColor="textSecondary">
              Paying from another country? Choose where your card is from.
            </ThemedText>
          </Card>

          {error ? <ErrorState message={error} onRetry={() => addressId && void requote(addressId)} /> : null}
          {quoting ? <LoadingScreen /> : quote ? (
            <>
              {quote.groups.map((group) => (
                <Card key={group.shopId} style={styles.cardBody}>
                  <View style={styles.cardTitle}>
                    <Ionicons name="storefront-outline" size={18} color={theme.categoryShop} />
                    <ThemedText style={TextStyles.headline}>{group.shopName}</ThemedText>
                  </View>
                  {group.items.map((line) => (
                    <View key={`${line.variantId}-${line.productName}`} style={styles.item}>
                      <LineThumb uri={line.imageUrl} size={44} />
                      <ThemedText style={[TextStyles.secondary, styles.flex]} themeColor="textSecondary" numberOfLines={1}>
                        {line.quantity} × {line.productName}
                      </ThemedText>
                      <ThemedText style={TextStyles.labelSmall}>{formatMoney(line.lineTotal)}</ThemedText>
                    </View>
                  ))}
                  <ThemedText style={[TextStyles.overline, styles.overline]} themeColor="textSecondary">SHIPPING</ThemedText>
                  {needsOptionSheet(group.shippingOptions.length) ? (
                    <OptionSheetField
                      title={`${group.shopName} shipping`}
                      options={group.shippingOptions.map((option) => ({
                        id: option.optionKey,
                        label: option.name,
                        sublabel: [shippingDetail(option), formatMoney(option.amount)].filter(Boolean).join(" · "),
                      }))}
                      value={
                        selections[group.shopId] ?? group.selectedOptionKey
                      }
                      onChange={(optionKey) => {
                        if (optionKey != null) chooseShipping(group.shopId, optionKey);
                      }}
                      clearable={false}
                    />
                  ) : (
                    group.shippingOptions.map((option) => (
                      <ChoiceRow key={option.optionKey}
                        label={option.name}
                        detail={shippingDetail(option)}
                        trailing={formatMoney(option.amount)}
                        selected={(selections[group.shopId] ?? group.selectedOptionKey) === option.optionKey}
                        onPress={() => chooseShipping(group.shopId, option.optionKey)} />
                    ))
                  )}
                </Card>
              ))}

              <Card style={styles.cardBody}>
                <View style={styles.discount}>
                  <TextInput value={discountCode} onChangeText={setDiscountCode}
                    placeholder="Discount code" placeholderTextColor={theme.textMuted}
                    autoCapitalize="characters" accessibilityLabel="Discount code" style={[inputStyle, styles.flex]} />
                  <Pressable onPress={() => void applyDiscount()} accessibilityRole="button"
                    style={({ pressed }) => [styles.apply, { backgroundColor: theme.selected }, pressed && styles.pressed]}>
                    <ThemedText style={TextStyles.button}>Apply</ThemedText>
                  </Pressable>
                </View>
                {appliedCodes.length > 0 && (
                  <ThemedText style={[TextStyles.caption, { color: theme.success }]}>
                    Codes applied: {appliedCodes.join(", ")}
                  </ThemedText>
                )}
              </Card>

              <Card style={styles.cardBody}>
                {([["Subtotal", quote.totals.subtotal], ["Discount", quote.totals.discount],
                   ["Shipping", quote.totals.shipping], ["Tax", quote.totals.tax]] as const)
                  .map(([label, money]) => money.amountMinor !== 0 || label === "Subtotal" ? (
                    <SummaryRow key={label} label={label}
                      value={label === "Discount" ? `−${formatMoney(money)}` : formatMoney(money)} />
                  ) : null)}
                <View style={[styles.divided, { borderTopColor: theme.borderSubtle }]}>
                  <SummaryRow total label="Total" value={formatMoney(quote.totals.total)} />
                </View>
              </Card>

              {quote.paymentMethods.length > 0 ? (
                <Card style={styles.cardBody}>
                  <View style={styles.cardTitle}>
                    <Ionicons name="card-outline" size={20} color={theme.textPrimary} />
                    <ThemedText style={TextStyles.headline}>Payment method</ThemedText>
                  </View>
                  <View style={styles.fields} accessibilityRole="radiogroup">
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
                      quote.paymentMethods.map((method) => (
                        <ChoiceRow key={method.optionKey}
                          label={paymentMethodLabel(method.paymentMethod)}
                          selected={selectedPayment?.optionKey === method.optionKey}
                          onPress={() => setPaymentOptionKey(method.optionKey)} />
                      ))
                    )}
                  </View>
                </Card>
              ) : null}
              {Array.from(new Set(quote.blockingIssues.map((issue) => checkoutIssueMessage(issue, quote.groups.map((g) => g.shopName))))).map((issue) => (
                <ThemedText key={issue} style={[TextStyles.caption, { color: theme.error }]}>• {issue}</ThemedText>
              ))}
            </>
          ) : !error && addressId == null && !addingAddress ? (
            <ShopEmpty icon="location-outline" title="Add a delivery address"
              message="You need a shipping address to check out." />
          ) : null}
        </ScrollView>
        {quote?.canPlaceOrder && selectedPayment ? (
          <View style={[styles.bottomBar, {
            backgroundColor: theme.canvas, borderTopColor: theme.borderSubtle,
            paddingBottom: Math.max(insets.bottom, Spacing.three),
          }]}>
            <PrimaryButton label={`Pay ${formatMoney(quote.totals.total)}`}
              onPress={() => void placeOrder()} loading={placing} disabled={!quoteCurrent} />
            <SecureNote>Secure checkout</SecureNote>
          </View>
        ) : null}
        </KeyboardAvoiding>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  scroll: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.five, gap: 12 },
  cardBody: { padding: Spacing.three, gap: Spacing.two },
  cardTitle: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  fields: { gap: Spacing.two },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, marginTop: Spacing.one },
  input: {
    borderWidth: StyleSheet.hairlineWidth, borderRadius: BorderRadius.md,
    paddingHorizontal: 12, paddingVertical: 10, ...TextStyles.body,
  },
  link: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: Spacing.one },
  item: { flexDirection: "row", alignItems: "center", gap: 12 },
  overline: { marginTop: Spacing.one },
  discount: { flexDirection: "row", gap: Spacing.two },
  apply: { borderRadius: BorderRadius.md, paddingHorizontal: Spacing.three, justifyContent: "center" },
  pressed: { opacity: 0.7 },
  bottomBar: { gap: Spacing.two, paddingHorizontal: Spacing.three, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
