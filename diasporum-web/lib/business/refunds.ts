import type { StatusLook } from "./labels.ts";
import type { TicketOrder } from "./types.ts";

/** Rules and words for giving ticket money back. */

type Ticket = TicketOrder["tickets"][number];

const WAITS = ["PENDING", "APPROVED", "PROCESSING"];

/** Scanned tickets and tickets with a refund under way can't be handed back here. */
export const canRefund = (t: Ticket) => t.status === "VALID" && !WAITS.includes(t.refundStatus ?? "");

/** Adds amounts in whole units without the rounding of fractions in between. */
export const sum = (amounts: number[]) => Math.round(amounts.reduce((all, a) => all + Math.round(a * 100), 0)) / 100;

export function ticketLook(t: Ticket): StatusLook {
  if (t.status === "REFUNDED") return { label: "Refunded", tone: "red" };
  if (t.status === "CANCELLED") return { label: "Cancelled", tone: "red" };
  if (t.refundStatus === "PENDING") return { label: "Refund asked for", tone: "amber" };
  if (t.refundStatus === "APPROVED" || t.refundStatus === "PROCESSING") return { label: "Refund on its way", tone: "grey" };
  if (t.status === "CHECKED_IN") return { label: "Checked in", tone: "green" };
  if (t.refundStatus === "FAILED") return { label: "Refund failed", tone: "red" };
  return { label: "Valid", tone: "violet" };
}

/** "2 × Standard, 1 × VIP" */
export function ticketNames(names: string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, n]) => `${n} × ${name}`).join(", ");
}
