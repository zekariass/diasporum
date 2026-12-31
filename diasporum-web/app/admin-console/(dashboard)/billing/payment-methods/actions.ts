"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { isApiError, type ApiError } from "@/lib/api/types";
import { getPaymentMethods, setLocalPlatforms, setProviderActive, setTransferAccounts } from "@/lib/billing/api";
import { checkAccounts, PLATFORMS, paymentMethodsError } from "@/lib/billing/payment-methods";
import { consoleLoginPath } from "@/lib/console/access";
import type { FinanceState } from "@/lib/shop-finance/state";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Authorization is the backend's: `/admin/**` requires a global admin and audits every change. */
async function run(call: () => Promise<unknown>, done: string): Promise<FinanceState> {
  let failure: ApiError | null = null;
  try {
    await call();
  } catch (e) {
    if (!isApiError(e)) throw e;
    failure = e;
  }
  if (failure?.status === 401) redirect(consoleLoginPath("expired"));
  if (failure) return { error: paymentMethodsError(failure.code, failure.message) };
  refresh();
  return { done };
}

export async function savePlatforms(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const countryId = String(formData.get("countryId") ?? "");
  if (!UUID.test(countryId)) return { error: "Invalid country." };
  const platforms = PLATFORMS.map((p) => p.key).filter((key) => formData.get(key) === "on");
  return run(() => setLocalPlatforms(countryId, platforms), "Saved. The apps use this from now on.");
}

export async function saveAccounts(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const countryId = String(formData.get("countryId") ?? "");
  if (!UUID.test(countryId)) return { error: "Invalid country." };
  let problem: string | null = null;
  const result = await run(async () => {
    const { checkedBanks } = await getPaymentMethods();
    const accounts = checkAccounts(String(formData.get("accounts") ?? ""), checkedBanks.map((b) => b.key));
    if (!accounts.ok) problem = accounts.error;
    else await setTransferAccounts(countryId, accounts.value);
  }, "Accounts saved. Members see them on their next transfer.");
  return problem ? { error: problem } : result;
}

export async function toggleMethod(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const providerKey = String(formData.get("providerKey") ?? "");
  const active = formData.get("active") === "true";
  if (!/^[A-Z_]{2,40}$/.test(providerKey)) return { error: "Invalid payment method." };
  return run(() => setProviderActive(providerKey, active), active ? "Switched on." : "Switched off.");
}
