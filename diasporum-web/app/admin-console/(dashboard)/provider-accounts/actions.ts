"use server";

import { refresh } from "next/cache";
import { guarded, UUID_RE, type FinanceState } from "@/lib/shop-finance/action";
import { setSettlementCurrencies } from "@/lib/shop-finance/api";
import { parseCurrencyList } from "@/lib/shop-finance/validate";

/**
 * Declares the currencies a provider account settles without FX. Refused while an active
 * collection route of the account collects a currency left out (SETTLEMENT_CURRENCY_IN_USE).
 */
export async function saveSettlementCurrencies(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = String(formData.get("id") ?? "");
  if (!UUID_RE.test(id)) return { error: "Invalid provider account." };
  const currencies = parseCurrencyList(String(formData.get("currencies") ?? ""));
  if (!currencies.ok) return { error: currencies.error };

  const result = await guarded(() => setSettlementCurrencies(id, currencies.value));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Settlement currencies saved." };
}
