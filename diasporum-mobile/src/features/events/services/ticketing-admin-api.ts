/**
 * Platform-admin ticketing API — TicketingAdminController
 * (/api/v1/admin/ticketing): the payout queue and its transitions, and
 * payout account verification, and the refunds that must be paid by hand. Responses carry clear (unmasked) account
 * details because admins perform the manual transfer. 403
 * PLATFORM_ADMIN_REQUIRED for everyone else.
 */

import type { ApiClient } from "@/core/api/api-client";
import type { ManualRefund, OrganiserPayout, PayoutAccount } from "../types/ticket-types";

const AUTH = { authenticated: true } as const;
const BASE = "/api/v1/admin/ticketing";

export function createTicketingAdminApi(client: ApiClient) {
  return {
    /** No status = the open queue (PENDING, ON_HOLD, PROCESSING), oldest first. */
    payouts: (status?: string) =>
      client.get<{ items: OrganiserPayout[] }>(
        `${BASE}/payouts${status ? `?status=${encodeURIComponent(status)}` : ""}`,
        AUTH,
      ),

    approvePayout: (id: string) => client.post<OrganiserPayout>(`${BASE}/payouts/${id}/approve`, {}, AUTH),
    holdPayout: (id: string) => client.post<OrganiserPayout>(`${BASE}/payouts/${id}/hold`, {}, AUTH),
    releasePayout: (id: string) => client.post<OrganiserPayout>(`${BASE}/payouts/${id}/release`, {}, AUTH),

    /** Records the manual transfer (only after approval). */
    completePayout: (id: string, transferReference: string) =>
      client.post<OrganiserPayout>(`${BASE}/payouts/${id}/complete`, { transferReference }, AUTH),

    /** Cancels a requested / held payout. */
    rejectPayout: (id: string, reason: string) =>
      client.post<OrganiserPayout>(`${BASE}/payouts/${id}/reject`, { reason }, AUTH),

    /** Marks an approved transfer as failed. */
    failPayout: (id: string, reason: string) =>
      client.post<OrganiserPayout>(`${BASE}/payouts/${id}/fail`, { reason }, AUTH),

    /** Every account (≤ 500, oldest first), or one verification status. */
    accounts: (status?: string) =>
      client.get<{ items: PayoutAccount[] }>(
        `${BASE}/payout-accounts${status ? `?status=${encodeURIComponent(status)}` : ""}`,
        AUTH,
      ),

    verifyAccount: (id: string, notes?: string) =>
      client.post<PayoutAccount>(`${BASE}/payout-accounts/${id}/verify`, notes ? { notes } : {}, AUTH),

    rejectAccount: (id: string, notes: string) =>
      client.post<PayoutAccount>(`${BASE}/payout-accounts/${id}/reject`, { notes }, AUTH),

    /** Refunds the payment provider can't make, or made and got back from the bank. */
    manualRefunds: () => client.get<{ items: ManualRefund[] }>(`${BASE}/ticket-refunds/manual`, AUTH),

    /** Records that the buyer was paid outside the provider. */
    completeManualRefund: (id: string, transferReference: string) =>
      client.post<unknown>(`${BASE}/ticket-refunds/${id}/complete-manually`, { transferReference }, AUTH),
  };
}

export type TicketingAdminApi = ReturnType<typeof createTicketingAdminApi>;
