"use server";

import { refresh } from "next/cache";
import { guardedCall } from "@/lib/console/action";
import type { FinanceState } from "@/lib/shop-finance/state";
import {
  approvePayout,
  completeManualRefund,
  completePayout,
  createOverrideRefund,
  deactivateFeeRule,
  failPayout,
  getEventCategories,
  getPayoutAccount,
  holdPayout,
  publishFeeRule,
  rejectPayout,
  releasePayout,
  setPayoutAccountVerified,
} from "@/lib/ticketing/api";
import { accountDetailRows, formatAmount } from "@/lib/ticketing/describe";
import { TICKETING_MESSAGES } from "@/lib/ticketing/messages";
import type { EventCategory } from "@/lib/ticketing/types";
import { checkFeeRule, checkNotes, checkReason, checkReference, isUuid, parseIdList } from "@/lib/ticketing/validate";

/*
 * Ticketing admin actions. Authorization is the backend's: the bearer comes from the caller's
 * own session cookie and `/admin/ticketing/**` requires PLATFORM_ADMIN, so a non-admin (or a
 * forged action call) gets 403 and nothing changes. Every state change is audited there.
 */

function text(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "");
}

const guarded = <T,>(call: () => Promise<T>) => guardedCall(TICKETING_MESSAGES, call);

const PAYOUT_DONE: Record<string, string> = {
  approve: "Payout approved. Make the transfer, then record it here as complete.",
  hold: "Payout put on hold.",
  release: "Hold released. The payout is pending again.",
  reject: "Payout cancelled. The organiser was told why.",
  complete: "Payout recorded as complete. The organiser was notified.",
  fail: "Payout marked as failed. The organiser was told why.",
};

/** Moves one organiser payout through its workflow (approve, hold, release, cancel, complete, fail). */
export async function payoutAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = text(formData, "id");
  const action = text(formData, "action");
  if (!isUuid(id) || !(action in PAYOUT_DONE)) return { error: "Invalid payout request." };

  let call: () => Promise<unknown>;
  if (action === "complete") {
    const reference = checkReference(text(formData, "reference"));
    if (!reference.ok) return { error: reference.error };
    call = () => completePayout(id, reference.value);
  } else if (action === "reject" || action === "fail") {
    const reason = checkReason(text(formData, "reason"));
    if (!reason.ok) return { error: reason.error };
    call = () => (action === "reject" ? rejectPayout(id, reason.value) : failPayout(id, reason.value));
  } else {
    call = () => (action === "approve" ? approvePayout(id) : action === "hold" ? holdPayout(id) : releasePayout(id));
  }

  const result = await guarded(call);
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: PAYOUT_DONE[action] };
}

/** Verifies or rejects an organiser payout account. Rejecting needs notes; the organiser sees them. */
export async function verifyPayoutAccountAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = text(formData, "id");
  const decision = text(formData, "decision");
  if (!isUuid(id) || (decision !== "verify" && decision !== "reject")) return { error: "Invalid payout-account request." };
  const notes = checkNotes(text(formData, "notes"), decision === "reject");
  if (!notes.ok) return { error: notes.error };

  const result = await guarded(() => setPayoutAccountVerified(id, decision === "verify", notes.value));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: decision === "verify" ? "Account verified. Its payouts can now be approved." : "Account rejected." };
}

export type RevealAccountResult = { rows: { label: string; value: string }[] } | { error: string };

/**
 * Fetches the clear details of ONE payout account, only on an explicit "Reveal details" click.
 * The rows go straight back to the clicking client: nothing is cached, stored or logged here.
 */
export async function revealPayoutAccount(id: string): Promise<RevealAccountResult> {
  if (!isUuid(id)) return { error: "Invalid payout account." };
  const result = await guarded(() => getPayoutAccount(id));
  return result.ok ? { rows: accountDetailRows(result.data) } : { error: result.error };
}

/** Records that a refund was paid back to the buyer outside the payment provider. */
export async function completeManualRefundAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = text(formData, "id");
  if (!isUuid(id)) return { error: "Invalid refund." };
  const reference = checkReference(text(formData, "reference"));
  if (!reference.ok) return { error: reference.error };

  const result = await guarded(() => completeManualRefund(id, reference.value));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Refund recorded as paid. The tickets are voided and the organiser's balance adjusted." };
}

/** Admin-override refund of an order's tickets (all refundable ones when no ticket IDs are given). */
export async function overrideRefundAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const orderId = text(formData, "orderId").trim();
  if (!isUuid(orderId)) return { error: "Enter the order ID (a UUID)." };
  const ticketIds = parseIdList(text(formData, "ticketIds"));
  if (!ticketIds.ok) return { error: ticketIds.error };
  const reason = checkReason(text(formData, "reason"));
  if (!reason.ok) return { error: reason.error };

  const result = await guarded(() => createOverrideRefund({ orderId, ticketIds: ticketIds.value, reason: reason.value }));
  if (!result.ok) return { error: result.error };
  refresh();
  const refunds = result.data;
  if (refunds.length === 0) return { done: "No paid tickets to refund: free tickets on the order were cancelled." };
  const total = refunds.reduce((sum, r) => sum + Number(r.refundAmount), 0);
  const statuses = [...new Set(refunds.map((r) => r.status.toLowerCase().replace(/_/g, " ")))].join(", ");
  return {
    done: `${refunds.length} ${refunds.length === 1 ? "refund" : "refunds"} created for ${formatAmount(total, refunds[0].currencyCode)} (${statuses}). Ones the provider can't pay appear under Refunds paid by hand.`,
  };
}

/** Publishes a fee rule; the scope's current active rule is replaced in the same step. */
export async function publishFeeRuleAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const rule = checkFeeRule({
    countryId: text(formData, "countryId"),
    eventCategoryId: text(formData, "eventCategoryId"),
    commissionPercent: text(formData, "commissionPercent"),
    fixedFee: text(formData, "fixedFee"),
    currencyCode: text(formData, "currencyCode"),
    feeModel: text(formData, "feeModel"),
    organiserSplitPercent: text(formData, "organiserSplitPercent"),
    minPayoutAmount: text(formData, "minPayoutAmount"),
    payoutDelayDays: text(formData, "payoutDelayDays"),
  });
  if (!rule.ok) return { error: rule.error };

  const result = await guarded(() => publishFeeRule(rule.value));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Fee rule published. New ticket orders in its scope are priced with it; existing orders keep their fee." };
}

/** Deactivates a fee rule with no replacement. */
export async function deactivateFeeRuleAction(_prev: FinanceState, formData: FormData): Promise<FinanceState> {
  const id = text(formData, "id");
  if (!isUuid(id)) return { error: "Invalid fee rule." };
  const result = await guarded(() => deactivateFeeRule(id));
  if (!result.ok) return { error: result.error };
  refresh();
  return { done: "Fee rule deactivated." };
}

export type CategoriesResult = { items: EventCategory[] } | { error: string };

/** Event categories for the fee-rule form: global ones plus the chosen country's own. */
export async function loadEventCategories(countryId: string | null): Promise<CategoriesResult> {
  if (countryId !== null && !isUuid(countryId)) return { error: "Invalid country." };
  const result = await guarded(() => getEventCategories(countryId));
  return result.ok ? { items: result.data } : { error: result.error };
}
