"use server";

import { refresh } from "next/cache";
import { guarded, UUID_RE, type FinanceState } from "@/lib/shop-finance/action";
import { releaseEarly, requeueTransfer } from "@/lib/shop-finance/api";
import { checkNote, RELEASE_REASON_MIN } from "@/lib/shop-finance/validate";

/** Releases one seller order's held earnings now. Open chargebacks, cases and returns block it. */
export async function releaseEarnings(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = String(formData.get("sellerOrderId") ?? "").trim();
  if (!UUID_RE.test(id)) return { error: "Enter a valid seller-order ID." };
  const reason = checkNote(String(formData.get("reason") ?? ""), RELEASE_REASON_MIN);
  if (!reason.ok) return { error: reason.error };

  const result = await guarded(() => releaseEarly(id, reason.value));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Earnings released." };
}

/** Puts a failed seller transfer back in the queue. */
export async function requeue(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = String(formData.get("id") ?? "");
  if (!UUID_RE.test(id)) return { error: "Invalid transfer." };
  const result = await guarded(() => requeueTransfer(id));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Requeued." };
}
