import { toMinor } from "./currency.ts";
import { money, shortTime } from "./format.ts";
import type { StatusLook } from "./labels.ts";
import type { BuyerProblem, Money, ReturnCounts, SellerReturn } from "./types.ts";

/** Words and rules for returns, and for the problems buyers report about an order. */

export const RETURN_TABS = [
  { show: "TO_ANSWER", label: "To answer" },
  { show: "WAITING", label: "Waiting for parcel" },
  { show: "FINISHED", label: "Finished" },
  { show: "PROBLEMS", label: "Problems" },
] as const;

export type ReturnTab = (typeof RETURN_TABS)[number]["show"];

/** Without a choice: what needs an answer. Problems come first when they are all that does, since those have a deadline. */
export function returnTab(value: string, counts: ReturnCounts): ReturnTab {
  return RETURN_TABS.find((t) => t.show === value)?.show ?? (counts.toAnswer === 0 && counts.problemsToAnswer > 0 ? "PROBLEMS" : "TO_ANSWER");
}

export function tabCount(tab: ReturnTab, counts: ReturnCounts): number {
  return { TO_ANSWER: counts.toAnswer, WAITING: counts.waiting, FINISHED: counts.finished, PROBLEMS: counts.problemsOpen }[tab];
}

const REASONS: Record<string, string> = {
  NOT_AS_DESCRIBED: "Not as described",
  DAMAGED: "Arrived damaged",
  WRONG_ITEM: "Wrong item",
  MISSING_PARTS: "Missing parts",
  CHANGED_MIND: "Changed their mind",
  NOT_RECEIVED: "Never arrived",
  RETURN_REFUSED: "Their return was refused",
  OTHER: "Another reason",
};

export const reasonLabel = (code: string) => REASONS[code] ?? REASONS.OTHER;

const RETURNS: Record<string, StatusLook> = {
  REQUESTED: { label: "To answer", tone: "amber" },
  UNDER_REVIEW: { label: "To answer", tone: "amber" },
  REFUND_PENDING: { label: "Refund on its way", tone: "grey" },
  REFUNDED: { label: "Refunded", tone: "green" },
  REJECTED: { label: "Declined", tone: "red" },
  CLOSED: { label: "Finished", tone: "grey" },
};

/** The payment company took the refund on and sent it back later: the return is over, the buyer has nothing. */
export const refundFailed = (r: Pick<SellerReturn, "refund">) => r.refund?.status === "FAILED";

export function returnStatus(r: Pick<SellerReturn, "status" | "refund">): StatusLook {
  if (refundFailed(r)) return { label: "Refund failed", tone: "red" };
  return RETURNS[r.status] ?? { label: "Waiting for parcel", tone: "violet" };
}

export const toAnswer = (r: { status: string }) => r.status === "REQUESTED" || r.status === "UNDER_REVIEW";
export const waitingForParcel = (r: { status: string }) => ["AWAITING_RETURN", "RETURN_IN_TRANSIT", "RECEIVED", "INSPECTED"].includes(r.status);

/** "refund", "replacement" or "different one"; several when the items differ. */
export function wants(items: SellerReturn["items"]): string {
  const words: Record<string, string> = { REFUND: "a refund", REPLACEMENT: "a replacement", EXCHANGE: "a different one" };
  return [...new Set(items.map((i) => words[i.requestedResolution] ?? "a refund"))].join(" and ");
}

/** What the return is about in money: what was given back, or else what the buyer asks for. Null without any. */
export const atStake = (r: SellerReturn): Money | null => r.refund?.amount ?? (r.status === "REJECTED" ? null : r.refundable);

/** What happened so far, oldest first. */
export function returnSteps(r: SellerReturn, timezone: string, now: Date): { label: string; at: string }[] {
  const time = (iso: string) => shortTime(iso, timezone, now);
  const steps: { label: string; at: string }[] = [];
  if (r.deliveredAt) steps.push({ label: "Delivered", at: time(r.deliveredAt) });
  steps.push({ label: "Asked for", at: time(r.requestedAt) });
  if (r.decidedAt) steps.push({ label: r.status === "REJECTED" ? "Declined" : "Approved", at: time(r.decidedAt) });
  if (r.refund) steps.push({ label: refundFailed(r) ? `Refund of ${money(r.refund.amount)} failed` : `Refunded ${money(r.refund.amount)}`, at: time(r.refund.createdAt) });
  else if (r.resolvedAt) steps.push({ label: "Parcel received", at: time(r.resolvedAt) });
  return steps;
}

/** The amount to give back when a parcel arrived, or what is wrong with it. `text` is only read for a part. */
export function refundAmount(all: boolean, text: string, refundable: Money): { amountMinor: number } | { error: string } {
  if (all) return { amountMinor: refundable.amountMinor };
  const amountMinor = toMinor(text, refundable.exponent);
  if (amountMinor === null || amountMinor === 0) return { error: `Write how much to give back, in ${refundable.currencyCode}.` };
  if (amountMinor > refundable.amountMinor) return { error: `You can give back up to ${money(refundable)} for this return.` };
  return { amountMinor };
}

const CASE_CLOSED: Record<string, StatusLook> = {
  REFUNDED: { label: "Buyer refunded", tone: "red" },
  DECLINED: { label: "Closed, no refund", tone: "green" },
  WITHDRAWN: { label: "Buyer took it back", tone: "grey" },
};

export const needsAnswer = (p: BuyerProblem) => p.status === "NEEDS_RESPONSE" && p.sellerResponse === null;

export function problemStatus(p: BuyerProblem): StatusLook {
  if (needsAnswer(p)) return { label: "To answer", tone: "amber" };
  if (p.status === "CLOSED") return CASE_CLOSED[p.resolution ?? ""] ?? { label: "Closed", tone: "grey" };
  return { label: "Diasporum is checking", tone: "violet" };
}
