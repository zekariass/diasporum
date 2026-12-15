"use server";

import { refresh } from "next/cache";
import { guarded, UUID_RE, type FinanceState } from "@/lib/shop-finance/action";
import { revealManualDetails, setPayeeAccountStatus } from "@/lib/shop-finance/api";
import { checkNote } from "@/lib/shop-finance/validate";
import { PAYEE_STATUSES, type ManualPayoutDetails } from "@/lib/shop-finance/types";

export type RevealResult = { details: ManualPayoutDetails } | { error: string };

/**
 * Fetches the clear bank / mobile-money details of ONE manual payout account. Only called from
 * an explicit "Reveal details" click: the backend writes an audit row for every call. The
 * result goes straight back to the clicking client — nothing is cached, stored or logged here.
 */
export async function revealDetails(payoutAccountId: string): Promise<RevealResult> {
  if (!UUID_RE.test(payoutAccountId)) return { error: "Invalid payout account." };
  const result = await guarded(() => revealManualDetails(payoutAccountId));
  return result.ok ? { details: result.data } : { error: result.error };
}

/** Verifies / rejects / restricts a payee payout account (reason required, audited server-side). */
export async function changePayeeStatus(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!UUID_RE.test(id) || !(PAYEE_STATUSES as readonly string[]).includes(status)) {
    return { error: "Invalid payout-account request." };
  }
  const reason = checkNote(String(formData.get("reason") ?? ""), 3, "reason");
  if (!reason.ok) return { error: reason.error };

  const result = await guarded(() => setPayeeAccountStatus(id, { status, reason: reason.value }));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: `Account is now ${status.toLowerCase().replace(/_/g, " ")}.` };
}
