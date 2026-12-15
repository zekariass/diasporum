"use server";

import { refresh } from "next/cache";
import { guarded, UUID_RE, type FinanceState } from "@/lib/shop-finance/action";
import { markManualPayoutFailed, markManualPayoutPaid } from "@/lib/shop-finance/api";
import { checkFailed, checkPaid } from "@/lib/shop-finance/validate";

/**
 * Records that finance staff paid the payout outside Diasporum. Double submits are safe: the
 * backend locks the row and refuses anything not still awaiting (MANUAL_PAYOUT_NOT_AWAITING).
 */
export async function markPaid(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = String(formData.get("id") ?? "");
  if (!UUID_RE.test(id)) return { error: "Invalid payout." };
  const input = checkPaid(String(formData.get("reference") ?? ""), String(formData.get("note") ?? ""));
  if (!input.ok) return { error: input.error };

  const result = await guarded(() => markManualPayoutPaid(id, input.value));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Marked as paid. The seller was notified." };
}

/** Records that the manual payment failed; the reserved money becomes available again. */
export async function markFailed(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = String(formData.get("id") ?? "");
  if (!UUID_RE.test(id)) return { error: "Invalid payout." };
  const reason = checkFailed(String(formData.get("reason") ?? ""));
  if (!reason.ok) return { error: reason.error };
  const rejectAccount = formData.get("rejectAccount") === "on";

  const result = await guarded(() => markManualPayoutFailed(id, { reason: reason.value, rejectAccount }));
  if (!result.ok) return { error: result.error };
  refresh();
  return {
    done: rejectAccount
      ? "Marked as failed and the account was rejected. The seller must add new details."
      : "Marked as failed. The money is available to the seller again.",
  };
}
