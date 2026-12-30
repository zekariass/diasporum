"use server";

import { refresh } from "next/cache";
import { addPlanPrice, retirePlanPrice, setBusinessPlan, updatePlan, updatePlanFeature } from "@/lib/billing/api";
import { billingError, checkAmount, checkEndDate, checkLimit } from "@/lib/billing/plans";
import { guarded, UUID_RE, type FinanceState } from "@/lib/shop-finance/action";

const text = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
const KEY = /^[A-Z][A-Z0-9_]{1,80}$/;

async function run(call: () => Promise<unknown>, done: string): Promise<FinanceState> {
  const result = await guarded(call, billingError);
  if (!result.ok) return { error: result.error };
  refresh();
  return { done };
}

export async function savePlan(_prev: FinanceState, data: FormData): Promise<FinanceState> {
  const planKey = text(data, "planKey");
  const displayName = text(data, "displayName");
  if (!KEY.test(planKey)) return { error: "Invalid plan." };
  if (!displayName) return { error: "Give the plan a name." };
  return run(
    () => updatePlan(planKey, { displayName, description: text(data, "description"), onSale: data.get("onSale") === "on" }),
    "Plan saved.",
  );
}

export async function saveFeature(_prev: FinanceState, data: FormData): Promise<FinanceState> {
  const planKey = text(data, "planKey");
  const featureKey = text(data, "featureKey");
  if (!KEY.test(planKey) || !KEY.test(featureKey)) return { error: "Invalid feature." };
  const enabled = data.get("enabled") === "on";
  const limit = data.has("limit")
    ? checkLimit(text(data, "limit"), enabled && data.get("limitRequired") === "true")
    : ({ ok: true, value: null } as const);
  if (!limit.ok) return { error: limit.error };

  const settings: Record<string, number> = {};
  for (const [name, value] of data.entries()) {
    if (!name.startsWith("setting.")) continue;
    const number = Number(value);
    if (!Number.isInteger(number)) return { error: "Settings must be whole numbers." };
    settings[name.slice("setting.".length)] = number;
  }
  return run(
    () =>
      updatePlanFeature(planKey, featureKey, {
        enabled,
        quantityLimit: limit.value,
        resetPeriod: text(data, "resetPeriod") || null,
        settings,
      }),
    "Saved.",
  );
}

export async function addPrice(_prev: FinanceState, data: FormData): Promise<FinanceState> {
  const planKey = text(data, "planKey");
  const countryId = text(data, "countryId") || null;
  const currencyCode = text(data, "currencyCode").toUpperCase();
  const [billingInterval, count] = text(data, "term").split(":");
  if (!KEY.test(planKey) || (countryId && !UUID_RE.test(countryId))) return { error: "Invalid plan or country." };
  if (!/^[A-Z]{3}$/.test(currencyCode)) return { error: "Enter a three-letter currency code, for example GBP." };
  const amount = checkAmount(text(data, "amount"));
  if (!amount.ok) return { error: amount.error };
  return run(
    () =>
      addPlanPrice({
        planKey,
        countryId,
        currencyCode,
        amount: amount.value,
        billingInterval,
        intervalCount: Number(count) || 1,
        billingArrangement: text(data, "billingArrangement"),
        storeProductId: text(data, "storeProductId") || null,
      }),
    "Price added.",
  );
}

export async function retirePrice(_prev: FinanceState, data: FormData): Promise<FinanceState> {
  const id = text(data, "id");
  if (!UUID_RE.test(id)) return { error: "Invalid price." };
  return run(() => retirePlanPrice(id), "Price retired.");
}

export async function assignBusinessPlan(_prev: FinanceState, data: FormData): Promise<FinanceState> {
  const id = text(data, "id");
  const planKey = text(data, "planKey");
  if (!UUID_RE.test(id) || !KEY.test(planKey)) return { error: "Invalid business or plan." };
  const endsAt = checkEndDate(text(data, "endsAt"));
  if (!endsAt.ok) return { error: endsAt.error };
  return run(() => setBusinessPlan(id, { planKey, endsAt: endsAt.value }), "Plan changed.");
}
