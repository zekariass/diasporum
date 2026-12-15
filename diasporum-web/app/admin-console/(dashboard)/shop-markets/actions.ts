"use server";

import { refresh } from "next/cache";
import { guarded, UUID_RE, type FinanceState } from "@/lib/shop-finance/action";
import { updateMarket } from "@/lib/shop-finance/api";
import { MARKET_STATUSES } from "@/lib/shop-finance/types";
import { isTaxLiability, parseCurrencyList } from "@/lib/shop-finance/validate";

/**
 * Saves one market's settings. Tax liability is PLATFORM, SELLER, or AUTO (the tax provider
 * decides); only new orders follow a change. Newly offered currencies must be settleable by a
 * platform provider account without FX (MARKET_CURRENCY_NOT_SETTLEABLE otherwise).
 */
export async function saveMarket(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const countryId = String(formData.get("countryId") ?? "");
  const marketStatus = String(formData.get("marketStatus") ?? "");
  const taxLiableParty = String(formData.get("taxLiableParty") ?? "");
  if (!UUID_RE.test(countryId)) return { error: "Invalid market." };
  if (!(MARKET_STATUSES as readonly string[]).includes(marketStatus)) return { error: "Choose a market status." };
  if (!isTaxLiability(taxLiableParty)) return { error: "Choose who is liable for tax." };

  const defaultCurrency = String(formData.get("defaultCurrency") ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(defaultCurrency)) return { error: "The default currency must be a three-letter code." };
  const supported = parseCurrencyList(String(formData.get("supportedCurrencies") ?? ""));
  if (!supported.ok) return { error: `Supported currencies: ${supported.error}` };
  const currencies = supported.value.includes(defaultCurrency) ? supported.value : [defaultCurrency, ...supported.value];

  const result = await guarded(() =>
    updateMarket(countryId, {
      marketStatus,
      buyerCheckoutEnabled: formData.get("buyerCheckoutEnabled") === "on",
      sellerOnboardingEnabled: formData.get("sellerOnboardingEnabled") === "on",
      shippingEnabled: formData.get("shippingEnabled") === "on",
      taxEnabled: formData.get("taxEnabled") === "on",
      defaultCurrency,
      supportedCurrencies: currencies,
      disabledReason: String(formData.get("disabledReason") ?? "").trim() || undefined,
      taxLiableParty,
    }),
  );
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Market saved." };
}
