"use server";

import { refresh } from "next/cache";
import { guarded, UUID_RE, type FinanceState } from "@/lib/shop-finance/action";
import { approveCorridor, createCorridor, setCorridorActive } from "@/lib/payment-routes/api";
import { checkComplianceReference, checkCorridorCountries, checkCurrency, checkNotes } from "@/lib/payment-routes/validate";

function text(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "");
}

/**
 * Creates a corridor (inactive, unapproved). Always created settling in its own currency: the
 * platform books no FX, so a corridor that converts could never be activated.
 */
export async function createCorridorAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const marketCountryId = text(formData, "marketCountryId");
  const payeeCountryId = text(formData, "payeeCountryId");
  if (!UUID_RE.test(marketCountryId)) return { error: "Choose the market the buyers shop in." };
  if (!UUID_RE.test(payeeCountryId)) return { error: "Choose the country the sellers are paid in." };
  const pair = checkCorridorCountries(marketCountryId, payeeCountryId);
  if (!pair.ok) return { error: pair.error };
  const currency = checkCurrency(text(formData, "transactionCurrency"), "Corridor currency");
  if (!currency.ok) return { error: currency.error };
  const notes = checkNotes(text(formData, "notes"));
  if (!notes.ok) return { error: notes.error };

  const result = await guarded(() =>
    createCorridor({
      marketCountryId,
      payeeCountryId,
      transactionCurrency: currency.value,
      settlementCurrency: currency.value,
      notes: notes.value,
    }),
  );
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Corridor created. Record the compliance approval, then activate it." };
}

/** Records the compliance approval (reference required, audited). Approving does not activate. */
export async function approveCorridorAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = text(formData, "id");
  if (!UUID_RE.test(id)) return { error: "Invalid corridor." };
  const reference = checkComplianceReference(text(formData, "complianceReference"));
  if (!reference.ok) return { error: reference.error };

  const result = await guarded(() => approveCorridor(id, reference.value));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Approval recorded. The corridor is still inactive until you activate it." };
}

/**
 * Switches a corridor on or off. Activation needs an approval, the same currency end to end
 * (CORRIDOR_REQUIRES_FX) and a currency some provider account settles (CURRENCY_NOT_SETTLEABLE).
 */
export async function setCorridorActiveAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = text(formData, "id");
  if (!UUID_RE.test(id)) return { error: "Invalid corridor." };
  const active = text(formData, "active") === "true";

  const result = await guarded(() => setCorridorActive(id, active));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: active ? "Corridor activated." : "Corridor deactivated." };
}
