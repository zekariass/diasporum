"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createRateCard, deleteBoostPack, deleteRateCard, saveBoostPack, updateRateCard } from "@/lib/ads/api";
import { boostPackError, checkPack } from "@/lib/ads/boost-packs";
import { parseMinor } from "@/lib/ads/format";
import type { ChargeModel } from "@/lib/ads/types";
import { isApiError, type ApiError } from "@/lib/api/types";
import { consoleLoginPath } from "@/lib/console/access";
import { consolePath } from "@/lib/console/config";
import type { FinanceState } from "@/lib/shop-finance/state";

export interface RateCardState {
  error?: string;
  rateError?: string;
  currencyError?: string;
  countryError?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHARGE_MODELS: ChargeModel[] = ["FLAT", "CPM", "CPC"];

function invalid(state: RateCardState): RateCardState {
  return { error: "Invalid rate-card request.", ...state };
}

/**
 * Creates a rate row. The identity (country × charge model) is unique — the backend
 * rejects duplicates with AD_RATE_DUPLICATE, and enforces one currency per country.
 */
export async function createRate(_prev: RateCardState, formData: FormData): Promise<RateCardState> {
  const rawCountry = String(formData.get("countryId") ?? "");
  const countryId = rawCountry === "" ? null : rawCountry;
  const chargeModel = String(formData.get("chargeModel") ?? "") as ChargeModel;
  const currencyCode = String(formData.get("currencyCode") ?? "").trim().toUpperCase();
  const rateInput = String(formData.get("rate") ?? "");

  if ((countryId !== null && !UUID.test(countryId)) || !CHARGE_MODELS.includes(chargeModel)) return invalid({});

  const problems: RateCardState = {};
  if (!/^[A-Z]{3}$/.test(currencyCode)) problems.currencyError = "Enter a three-letter ISO currency code.";
  const rateMinor = parseMinor(rateInput, currencyCode);
  if (!problems.currencyError && rateMinor === null) {
    problems.rateError = `Enter a positive amount with at most the decimals ${currencyCode} uses.`;
  }
  if (Object.keys(problems).length > 0) return problems;

  return run(() => createRateCard({ countryId, chargeModel, rateMinor: rateMinor as number, currencyCode }));
}

/** Updates the rate of an existing row; identity and currency stay immutable. */
export async function updateRate(_prev: RateCardState, formData: FormData): Promise<RateCardState> {
  const id = String(formData.get("id") ?? "");
  const currencyCode = String(formData.get("currencyCode") ?? "").trim().toUpperCase();
  const rateInput = String(formData.get("rate") ?? "");
  if (!UUID.test(id)) return invalid({});

  const rateMinor = parseMinor(rateInput, currencyCode);
  if (rateMinor === null) return { rateError: `Enter a positive amount with at most the decimals ${currencyCode} uses.` };

  return run(() => updateRateCard(id, { rateMinor }));
}

/** Toggles a row active/inactive. Inactive rows stop resolving for new campaigns. */
export async function toggleRate(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "");
  const active = String(formData.get("active") ?? "") === "true";
  if (!UUID.test(id)) return;
  try {
    await updateRateCard(id, { active: !active });
  } catch (e) {
    if (isApiError(e) && e.status === 401) redirect(consoleLoginPath("expired"));
    throw e;
  }
  revalidatePath(consolePath("/ad-pricing"));
}

/** Deletes a row entirely (audited server-side). */
export async function removeRate(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return;
  try {
    await deleteRateCard(id);
  } catch (e) {
    if (isApiError(e) && e.status === 401) redirect(consoleLoginPath("expired"));
    throw e;
  }
  revalidatePath(consolePath("/ad-pricing"));
}

async function run(call: () => Promise<unknown>): Promise<RateCardState> {
  let failure: ApiError | null = null;
  try {
    await call();
  } catch (e) {
    if (!isApiError(e)) throw e;
    failure = e;
  }
  if (failure) {
    if (failure.status === 401) redirect(consoleLoginPath("expired"));
    return rateCardError(failure);
  }
  revalidatePath(consolePath("/ad-pricing"));
  return {};
}

function rateCardError(e: ApiError): RateCardState {
  switch (e.code) {
    case "AD_RATE_DUPLICATE":
      return { countryError: "That country already has a rate for this charge model — edit the existing row instead." };
    case "AD_RATE_CURRENCY_MISMATCH":
      return { currencyError: "All rates for one country must use the same currency." };
    case "AD_RATE_CURRENCY_INVALID":
      return { currencyError: "That currency isn't enabled on the platform." };
    case "AD_RATE_COUNTRY_INVALID":
      return { countryError: "That country isn't active on the platform." };
    case "AD_RATE_INVALID":
      return { rateError: "The rate must be a positive amount." };
    case "AD_RATE_MODEL_INVALID":
      return { error: "Unknown charge model." };
    case "AD_RATE_CARD_NOT_FOUND":
      return { error: "That rate row no longer exists — reload the page." };
    case "PLATFORM_ADMIN_REQUIRED":
      return { error: "Your account no longer has platform-admin access." };
  }
  return { error: `${e.message} (${e.code})` };
}

export async function savePack(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = String(formData.get("id") ?? "") || null;
  if (id !== null && !UUID.test(id)) return { error: "Invalid pack." };
  const pack = checkPack({
    views: String(formData.get("views") ?? ""),
    days: String(formData.get("days") ?? ""),
    storeProductId: String(formData.get("storeProductId") ?? ""),
    active: formData.get("active") === "on",
  });
  if (!pack.ok) return { error: pack.error };
  return runPack(() => saveBoostPack(id, pack.value), "Saved.");
}

export async function removePack(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { error: "Invalid pack." };
  return runPack(() => deleteBoostPack(id), "Deleted.");
}

async function runPack(call: () => Promise<unknown>, done: string): Promise<FinanceState> {
  let failure: ApiError | null = null;
  try {
    await call();
  } catch (e) {
    if (!isApiError(e)) throw e;
    failure = e;
  }
  if (failure?.status === 401) redirect(consoleLoginPath("expired"));
  if (failure) return { error: boostPackError(failure.code, failure.message) };
  revalidatePath(consolePath("/ad-pricing"));
  return { done };
}
