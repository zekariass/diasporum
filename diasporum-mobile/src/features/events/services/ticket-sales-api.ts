/**
 * Organiser sales dashboard API — the read side of EventTicketingController
 * (summary, orders, refunds, payout history), refund decisions, organiser
 * refunds, and OrganiserPayoutController (payout accounts list + payout
 * requests). Authenticated; manager-only reads, finance-manager-only money
 * actions (403 NOT_EVENT_FINANCE_MANAGER otherwise).
 */

import type { ApiClient } from "@/core/api/api-client";
import type {
  OrganiserPayout,
  OrganiserRefundRequest,
  PayoutAccount,
  SalesBreakdown,
  SalesSummary,
  TicketOrderPage,
  TicketRefund,
} from "../types/ticket-types";

const AUTH = { authenticated: true } as const;

function query(params: [string, string | number | undefined | null][]): string {
  const parts = params
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

export function createTicketSalesApi(client: ApiClient) {
  const base = (eventId: string) => `/api/v1/events/${eventId}/ticketing`;
  return {
    summary: (eventId: string) => client.get<SalesSummary>(`${base(eventId)}/summary`, AUTH),

    /** Per ticket type and per day; older backends 404, so callers treat failure as "no breakdown". */
    salesBreakdown: (eventId: string) =>
      client.get<SalesBreakdown>(`${base(eventId)}/sales-breakdown`, AUTH),

    /** Newest first; list items carry no tickets. */
    orders: (eventId: string, cursor?: string | null, limit = 20) =>
      client.get<TicketOrderPage>(
        `${base(eventId)}/orders${query([
          ["cursor", cursor],
          ["limit", limit],
        ])}`,
        AUTH,
      ),

    /** One row per ticket; `status` filters (e.g. PENDING). */
    refunds: (eventId: string, status?: string) =>
      client.get<{ items: TicketRefund[] }>(`${base(eventId)}/refunds${query([["status", status]])}`, AUTH),

    /** Organiser-initiated refunds are approved and sent immediately. */
    refundOrder: (eventId: string, req: OrganiserRefundRequest) =>
      client.post<{ items: TicketRefund[] }>(`${base(eventId)}/refunds`, req, AUTH),

    approveRefund: (refundId: string) =>
      client.post<TicketRefund>(`/api/v1/ticket-refunds/${refundId}/approve`, {}, AUTH),

    rejectRefund: (refundId: string, note?: string) =>
      client.post<TicketRefund>(
        `/api/v1/ticket-refunds/${refundId}/reject`,
        note ? { note } : {},
        AUTH,
      ),

    payouts: (eventId: string) =>
      client.get<{ items: OrganiserPayout[] }>(`${base(eventId)}/payouts`, AUTH),

    /** The viewer's payout accounts (or the business account's, when given). */
    payoutAccounts: (businessAccountId?: string | null) =>
      client.get<{ items: PayoutAccount[] }>(
        `/api/v1/me/payout-accounts${query([["businessAccountId", businessAccountId]])}`,
        AUTH,
      ),

    /** Requests the whole available balance; the key makes retries safe. */
    requestPayout: (eventId: string, payoutAccountId: string, idempotencyKey: string) =>
      client.post<OrganiserPayout>(
        "/api/v1/organiser-payouts",
        { eventId, payoutAccountId, idempotencyKey },
        AUTH,
      ),
  };
}

export type TicketSalesApi = ReturnType<typeof createTicketSalesApi>;
