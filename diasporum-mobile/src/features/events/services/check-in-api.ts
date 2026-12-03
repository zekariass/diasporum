/**
 * Door check-in API — TicketCheckInController (/api/v1/tickets). Organisers
 * and event staff only (403 NOT_EVENT_ORGANIZER otherwise). A scan never
 * fails for a bad ticket: the outcome is in `scanResult`.
 */

import type { ApiClient } from "@/core/api/api-client";
import type { TicketScan, TicketScanResult } from "../types/ticket-types";

const AUTH = { authenticated: true } as const;

export function createCheckInApi(client: ApiClient) {
  return {
    checkIn: (scan: TicketScan) =>
      client.post<TicketScanResult>("/api/v1/tickets/check-in", scan, AUTH),

    /** Offline scans (≤ 500), applied in scannedAt order and logged as offline. */
    syncOffline: (scans: TicketScan[]) =>
      client.post<{ items: TicketScanResult[] }>("/api/v1/tickets/check-in/batch", { scans }, AUTH),
  };
}

export type CheckInApi = ReturnType<typeof createCheckInApi>;
