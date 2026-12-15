"use server";

import { refresh } from "next/cache";
import { guarded, UUID_RE, type FinanceState } from "@/lib/shop-finance/action";
import {
  createCollectionRoute,
  createPayoutRoute,
  setCollectionRouteActive,
  setPayoutRouteActive,
} from "@/lib/payment-routes/api";
import { DESTINATION_TYPES } from "@/lib/payment-routes/types";
import { checkCode, checkCurrency, checkLimits, checkPriority, checkReason } from "@/lib/payment-routes/validate";

function text(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "");
}

/** Shared checks of the currency, priority and amount window every route form carries. */
function commonFields(formData: FormData) {
  const currency = checkCurrency(text(formData, "currencyCode"));
  if (!currency.ok) return { error: currency.error } as const;
  const priority = checkPriority(text(formData, "priority"));
  if (!priority.ok) return { error: priority.error } as const;
  const limits = checkLimits(text(formData, "minAmount"), text(formData, "maxAmount"), currency.value);
  if (!limits.ok) return { error: limits.error } as const;
  const providerAccountId = text(formData, "providerAccountId");
  if (!UUID_RE.test(providerAccountId)) return { error: "Choose a provider account." } as const;
  return { currency: currency.value, priority: priority.value, limits: limits.value, providerAccountId } as const;
}

/**
 * Creates a buyer payment route (inactive). Activate it afterwards: the database then checks the
 * provider account, capability and settlement currency.
 */
export async function createCollectionRouteAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const marketCountryId = text(formData, "marketCountryId");
  const buyerCountryId = text(formData, "buyerCountryId");
  if (!UUID_RE.test(marketCountryId)) return { error: "Choose the market the buyers shop in." };
  if (buyerCountryId !== "" && !UUID_RE.test(buyerCountryId)) return { error: "Choose a valid buyer country." };
  const method = checkCode(text(formData, "paymentMethod"), "Payment method");
  if (!method.ok) return { error: method.error };
  const common = commonFields(formData);
  if ("error" in common) return { error: common.error };

  const result = await guarded(() =>
    createCollectionRoute({
      marketCountryId,
      buyerCountryId: buyerCountryId === "" ? null : buyerCountryId,
      currencyCode: common.currency,
      paymentMethod: method.value,
      providerAccountId: common.providerAccountId,
      priority: common.priority,
      minAmountMinor: common.limits.minAmountMinor,
      maxAmountMinor: common.limits.maxAmountMinor,
    }),
  );
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Route created and inactive. Activate it when you are ready for buyers to see it." };
}

/** Creates a seller payout route (inactive). */
export async function createPayoutRouteAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const payeeCountryId = text(formData, "payeeCountryId");
  const destinationType = text(formData, "destinationType");
  if (!UUID_RE.test(payeeCountryId)) return { error: "Choose the country sellers are paid in." };
  if (!(DESTINATION_TYPES as readonly string[]).includes(destinationType)) return { error: "Choose how sellers are paid." };
  const common = commonFields(formData);
  if ("error" in common) return { error: common.error };

  const result = await guarded(() =>
    createPayoutRoute({
      payeeCountryId,
      currencyCode: common.currency,
      destinationType,
      providerAccountId: common.providerAccountId,
      priority: common.priority,
      minAmountMinor: common.limits.minAmountMinor,
      maxAmountMinor: common.limits.maxAmountMinor,
    }),
  );
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Route created and inactive. Activate it when you are ready." };
}

/**
 * Switches a route on or off. Switching off needs a reason (shown to other admins, audited).
 * Switching on can be refused by the database (ROUTE_PROVIDER_ACCOUNT_NOT_ACTIVE,
 * ROUTE_CAPABILITY_NOT_ENABLED, ROUTE_SETTLEMENT_CURRENCY_NOT_SUPPORTED).
 */
export async function setRouteActiveAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const kind = text(formData, "kind");
  const id = text(formData, "id");
  const active = text(formData, "active") === "true";
  if (!UUID_RE.test(id) || (kind !== "collection" && kind !== "payout")) return { error: "Invalid route." };
  let reason: string | null = null;
  if (!active) {
    const checked = checkReason(text(formData, "reason"));
    if (!checked.ok) return { error: checked.error };
    reason = checked.value;
  }

  const result = await guarded(async () => {
    if (kind === "collection") await setCollectionRouteActive(id, active, reason);
    else await setPayoutRouteActive(id, active, reason);
  });
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: active ? "Route activated." : "Route deactivated." };
}
