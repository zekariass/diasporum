"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { rejectPaymentProof, verifyPaymentProof } from "@/lib/billing/api";
import { checkRejection, proofError } from "@/lib/billing/proofs";
import { isApiError, type ApiError } from "@/lib/api/types";
import { consoleLoginPath } from "@/lib/console/access";
import type { FinanceState } from "@/lib/shop-finance/state";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs the admin call. Authorization is the backend's: `/admin/billing/**` requires a global
 * admin, so a forged action call from anyone else gets 403 and nothing changes.
 */
async function run(call: () => Promise<unknown>): Promise<string | null> {
  let failure: ApiError;
  try {
    await call();
    return null;
  } catch (e) {
    if (!isApiError(e)) throw e;
    failure = e;
  }
  if (failure.status === 401) redirect(consoleLoginPath("expired"));
  return proofError(failure.code, failure.message);
}

/**
 * Confirms the transfer arrived. The backend settles the payment once (a second verify is
 * refused with BILLING_PROOF_NOT_PENDING) and fulfils what it bought: a Premium subscription
 * or an ad deposit on the campaign's append-only ledger.
 */
export async function verifyProof(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { error: "Invalid proof." };
  const error = await run(() => verifyPaymentProof(id));
  if (error) return { error };
  refresh();
  return { done: "Verified. The payment is settled and the purchase fulfilled." };
}

/** Rejects the proof; the payment stays open so the member can send a new one. */
export async function rejectProof(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) return { error: "Invalid proof." };
  const reason = checkRejection(String(formData.get("reason") ?? ""));
  if (!reason.ok) return { error: reason.error };
  const error = await run(() => rejectPaymentProof(id, reason.value));
  if (error) return { error };
  refresh();
  return { done: "Rejected. The member sees your reason and can send a new proof." };
}
