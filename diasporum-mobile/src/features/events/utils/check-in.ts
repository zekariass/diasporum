/**
 * Door check-in — pure helpers: how each scan outcome is shown to staff,
 * de-duplicating a code the camera keeps reporting while it stays in frame,
 * and the offline queue (scans made without a connection, synced later).
 */

import type { TicketScan, TicketScanResult } from "../types/ticket-types";
import type { StatusTone } from "./ticket-order-state";

export interface ScanView {
  tone: Exclude<StatusTone, "neutral">;
  icon: "checkmark-circle" | "alert-circle" | "close-circle" | "cloud-offline";
  title: string;
  body: string;
}

function timeOf(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function who(r: TicketScanResult): string {
  return [r.holderName, r.ticketTypeName].filter(Boolean).join(" · ") || (r.ticketCode ?? "Ticket");
}

export function scanView(r: TicketScanResult): ScanView {
  switch (r.scanResult) {
    case "VALID":
      return { tone: "success", icon: "checkmark-circle", title: "Checked in", body: who(r) };
    case "ALREADY_CHECKED_IN": {
      const at = timeOf(r.checkedInAt);
      return {
        tone: "warning",
        icon: "alert-circle",
        title: "Already checked in",
        body: at ? `${who(r)} — at ${at}` : who(r),
      };
    }
    case "REFUNDED":
      return { tone: "error", icon: "close-circle", title: "Ticket refunded", body: `${who(r)} — don't admit.` };
    case "CANCELLED":
      return { tone: "error", icon: "close-circle", title: "Ticket cancelled", body: `${who(r)} — don't admit.` };
    case "EXPIRED":
      return { tone: "error", icon: "close-circle", title: "Ticket expired", body: `${who(r)} — don't admit.` };
    case "REFUND_PENDING":
      return { tone: "error", icon: "close-circle", title: "Refund in progress", body: `${who(r)} — don't admit.` };
    case "TRANSFERRED":
      return { tone: "error", icon: "close-circle", title: "Ticket transferred", body: "This ticket was moved to someone else. Ask for the new one." };
    default:
      return {
        tone: "error",
        icon: "close-circle",
        title: "Not valid for this event",
        body: r.ticketId ? "This ticket is for a different event." : "No ticket matches this code.",
      };
  }
}

export const OFFLINE_VIEW: ScanView = {
  tone: "info",
  icon: "cloud-offline",
  title: "Saved offline",
  body: "No connection — this scan will be checked when you're back online.",
};

/**
 * Cameras report the same code many times a second while it's in frame:
 * ignore a repeat of the last code within `windowMs`.
 */
export function isRepeatScan(
  last: { code: string; at: number } | null,
  code: string,
  now: number,
  windowMs = 3000,
): boolean {
  return !!last && last.code === code && now - last.at < windowMs;
}

/** Adds a scan to the offline queue unless the same code is already queued. */
export function enqueueOffline(queue: TicketScan[], scan: TicketScan): TicketScan[] {
  const key = (s: TicketScan) => s.qrPayload ?? s.ticketCode;
  if (queue.some((s) => key(s) === key(scan))) return queue;
  return [...queue, scan];
}

/** Batches of at most `size` (the backend accepts 500 per request). */
export function batches<T>(items: T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
