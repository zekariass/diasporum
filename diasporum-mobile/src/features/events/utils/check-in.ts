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
  /** What the door should do: let them in, look closer, or stop them. */
  verdict?: "admit" | "check" | "stop" | "later";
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
      return { tone: "success", icon: "checkmark-circle", title: "Checked in", body: who(r), verdict: "admit" };
    case "ALREADY_CHECKED_IN": {
      const at = timeOf(r.checkedInAt);
      return {
        tone: "warning",
        icon: "alert-circle",
        title: "Already checked in",
        body: at ? `${who(r)} — scanned at ${at}` : who(r),
        verdict: "check",
      };
    }
    case "REFUNDED":
      return { tone: "error", icon: "close-circle", title: "Ticket refunded", body: `${who(r)} — don't admit.`, verdict: "stop" };
    case "CANCELLED":
      return { tone: "error", icon: "close-circle", title: "Ticket cancelled", body: `${who(r)} — don't admit.`, verdict: "stop" };
    case "EXPIRED":
      return { tone: "error", icon: "close-circle", title: "Ticket expired", body: `${who(r)} — don't admit.`, verdict: "stop" };
    case "REFUND_PENDING":
      return {
        tone: "error",
        icon: "close-circle",
        title: "Refund in progress",
        body: `${who(r)} — a refund has been requested, so don't admit.`,
        verdict: "stop",
      };
    case "TRANSFERRED":
      return {
        tone: "error",
        icon: "close-circle",
        title: "Ticket transferred",
        body: "This ticket was moved to someone else. Ask for the new one.",
        verdict: "stop",
      };
    default:
      return {
        tone: "error",
        icon: "close-circle",
        title: r.ticketId ? "Wrong event" : "Not a ticket for this event",
        body: r.ticketId ? "This ticket is for a different event." : "No ticket matches this code.",
        verdict: "stop",
      };
  }
}

export const OFFLINE_VIEW: ScanView = {
  tone: "info",
  icon: "cloud-offline",
  title: "Saved offline",
  body: "No connection — this scan will be checked when you're back online. Let them in if the ticket looks right.",
  verdict: "later",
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

// ── Feedback (vibration) ─────────────────────────────────────────────────────

/**
 * Vibration pattern for a scan outcome (ms, starting with a pause as
 * `Vibration.vibrate` expects): one short buzz to admit, two to look closer,
 * a long one to stop. Quiet for an offline save.
 */
export function feedbackPattern(view: ScanView): number[] | null {
  switch (view.verdict) {
    case "admit":
      return [0, 60];
    case "check":
      return [0, 80, 80, 80];
    case "stop":
      return [0, 350];
    default:
      return null;
  }
}

// ── Offline sync ─────────────────────────────────────────────────────────────

/** Where a failed sync call leaves the queue. */
export type SyncFailure = "offline" | "forbidden" | "rejected" | "retry";

/**
 * - offline: no connection / timeout — keep everything and try again later.
 * - forbidden: the signed-in person may no longer scan for this event — keep
 *   the scans (an organiser can sort it out) but stop retrying them one by one.
 * - rejected: the server refused these particular scans (400 / 404 / 409 …) —
 *   they can never succeed as sent.
 * - retry: a server hiccup (5xx / anything else) — keep and retry later.
 */
export function classifySyncFailure(input: { network: boolean; status?: number | null }): SyncFailure {
  if (input.network) return "offline";
  const status = input.status ?? 0;
  if (status === 401 || status === 403) return "forbidden";
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) return "rejected";
  return "retry";
}

export interface SyncSummary {
  total: number;
  checkedIn: number;
  /** Someone else (or an earlier scan) had already checked these tickets in. */
  alreadyCheckedIn: number;
  /** Refunded, cancelled, expired, transferred, wrong event or unknown. */
  notValid: number;
}

export function summariseSync(results: TicketScanResult[]): SyncSummary {
  const out: SyncSummary = { total: results.length, checkedIn: 0, alreadyCheckedIn: 0, notValid: 0 };
  for (const r of results) {
    if (r.scanResult === "VALID") out.checkedIn += 1;
    else if (r.scanResult === "ALREADY_CHECKED_IN") out.alreadyCheckedIn += 1;
    else out.notValid += 1;
  }
  return out;
}

/** The scans a door person has to look at after a sync (everything but clean check-ins). */
export function syncConflicts(results: TicketScanResult[]): TicketScanResult[] {
  return results.filter((r) => r.scanResult !== "VALID");
}

/** "3 saved scans synced: 2 checked in, 1 needs a look." — one line for the sync card. */
export function syncSummaryLine(s: SyncSummary): string {
  const noun = s.total === 1 ? "saved scan" : "saved scans";
  const parts: string[] = [];
  if (s.checkedIn) parts.push(`${s.checkedIn} checked in`);
  if (s.alreadyCheckedIn) parts.push(`${s.alreadyCheckedIn} already checked in`);
  if (s.notValid) parts.push(`${s.notValid} not valid`);
  return `${s.total} ${noun} synced${parts.length ? `: ${parts.join(", ")}` : ""}.`;
}

/** Removes `done` from the queue (by identity, as the queue holds the same objects). */
export function withoutScans(queue: TicketScan[], done: TicketScan[]): TicketScan[] {
  return queue.filter((s) => !done.includes(s));
}
