import "server-only";
import { apiFetch } from "@/lib/api/server";
import type {
  EventCategory,
  FeeRule,
  FeeRuleBody,
  ManualRefund,
  OrganiserPayout,
  PayoutAccount,
  TicketRefund,
} from "./types";

/**
 * `TicketingAdminController` (`/admin/ticketing/**`): fee rules, the organiser payout queue,
 * payout account verification and refunds. PLATFORM_ADMIN is enforced by the backend; every
 * state change is checked there (PAYOUT_STATE_INVALID and friends) and audited.
 */

const enc = encodeURIComponent;
const BASE = "/admin/ticketing";

// ---- fee rules ----

/** Active rules (or the full history with `includeInactive`), optionally for one country. */
export async function getFeeRules(filter: { countryId?: string | null; includeInactive?: boolean } = {}): Promise<FeeRule[]> {
  const res = await apiFetch<{ items: FeeRule[] }>(`${BASE}/fee-rules`, {
    query: { countryId: filter.countryId ?? undefined, includeInactive: filter.includeInactive ? true : undefined },
  });
  return res.items;
}

/** Publishes the rule for its scope; the scope's current active rule is deactivated in the same step. */
export function publishFeeRule(body: FeeRuleBody): Promise<FeeRule> {
  return apiFetch<FeeRule>(`${BASE}/fee-rules`, { method: "POST", body });
}

/** Deactivates a rule with no replacement: the scope falls back to the next broader rule. */
export function deactivateFeeRule(id: string): Promise<FeeRule> {
  return apiFetch<FeeRule>(`${BASE}/fee-rules/${enc(id)}/deactivate`, { method: "POST" });
}

// ---- payouts ----

/** Payouts with one status, or the open ones (PENDING, ON_HOLD, PROCESSING) when none is given. Oldest first. */
export async function getPayouts(status?: string | null): Promise<OrganiserPayout[]> {
  const res = await apiFetch<{ items: OrganiserPayout[] }>(`${BASE}/payouts`, { query: { status: status || undefined } });
  return res.items;
}

/** PENDING / ON_HOLD → PROCESSING. Refused unless the payout account is verified and no dispute is open. */
export function approvePayout(id: string): Promise<OrganiserPayout> {
  return apiFetch<OrganiserPayout>(`${BASE}/payouts/${enc(id)}/approve`, { method: "POST" });
}

/** PENDING → ON_HOLD. */
export function holdPayout(id: string): Promise<OrganiserPayout> {
  return apiFetch<OrganiserPayout>(`${BASE}/payouts/${enc(id)}/hold`, { method: "POST" });
}

/** ON_HOLD → PENDING. */
export function releasePayout(id: string): Promise<OrganiserPayout> {
  return apiFetch<OrganiserPayout>(`${BASE}/payouts/${enc(id)}/release`, { method: "POST" });
}

/** PROCESSING → COMPLETED with the reference of the transfer made outside Diasporum; debits the organiser ledger. */
export function completePayout(id: string, transferReference: string): Promise<OrganiserPayout> {
  return apiFetch<OrganiserPayout>(`${BASE}/payouts/${enc(id)}/complete`, { method: "POST", body: { transferReference } });
}

/** PENDING / ON_HOLD → CANCELLED (the organiser is told). */
export function rejectPayout(id: string, reason: string): Promise<OrganiserPayout> {
  return apiFetch<OrganiserPayout>(`${BASE}/payouts/${enc(id)}/reject`, { method: "POST", body: { reason } });
}

/** PROCESSING → FAILED: the transfer did not go through. */
export function failPayout(id: string, reason: string): Promise<OrganiserPayout> {
  return apiFetch<OrganiserPayout>(`${BASE}/payouts/${enc(id)}/fail`, { method: "POST", body: { reason } });
}

// ---- payout accounts ----

/** Organiser payout accounts, optionally with one verification status. The rows carry clear details. */
export async function getPayoutAccounts(status?: string | null): Promise<PayoutAccount[]> {
  const res = await apiFetch<{ items: PayoutAccount[] }>(`${BASE}/payout-accounts`, { query: { status: status || undefined } });
  return res.items;
}

/** One account with clear details, for the transfer step. */
export function getPayoutAccount(id: string): Promise<PayoutAccount> {
  return apiFetch<PayoutAccount>(`${BASE}/payout-accounts/${enc(id)}`);
}

/** Marks the account VERIFIED (payouts to it can then be approved) or REJECTED. */
export function setPayoutAccountVerified(id: string, verified: boolean, notes: string | null): Promise<PayoutAccount> {
  return apiFetch<PayoutAccount>(`${BASE}/payout-accounts/${enc(id)}/${verified ? "verify" : "reject"}`, {
    method: "POST",
    body: { notes },
  });
}

// ---- refunds ----

/** Refunds the platform must pay back by hand: providers without a refund API, or refunds the provider returned. */
export async function getManualRefunds(): Promise<ManualRefund[]> {
  return (await apiFetch<{ items: ManualRefund[] }>(`${BASE}/ticket-refunds/manual`)).items;
}

/** Records that the buyer was paid back outside the provider; completes the refund. */
export function completeManualRefund(id: string, transferReference: string): Promise<TicketRefund> {
  return apiFetch<TicketRefund>(`${BASE}/ticket-refunds/${enc(id)}/complete-manually`, {
    method: "POST",
    body: { transferReference },
  });
}

/** Admin-override refund of an order's tickets (every refundable ticket when `ticketIds` is empty). */
export async function createOverrideRefund(body: { orderId: string; ticketIds: string[]; reason: string }): Promise<TicketRefund[]> {
  return (await apiFetch<{ items: TicketRefund[] }>(`${BASE}/ticket-refunds`, { method: "POST", body })).items;
}

// ---- reference data ----

/** Event categories usable in a country: the global ones plus the country's own (only global ones without a country). */
export async function getEventCategories(countryId?: string | null): Promise<EventCategory[]> {
  const res = await apiFetch<{ items: EventCategory[] }>("/events/categories", { query: { countryId: countryId ?? undefined } });
  return res.items;
}
