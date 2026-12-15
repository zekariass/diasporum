import "server-only";
import { apiFetch } from "@/lib/api/server";
import type {
  FailuresView,
  ManualPayoutDetails,
  ManualPayoutResult,
  ManualPayoutRow,
  MarketSetting,
  PayeeAccount,
  ProviderAccount,
  ReconciliationItem,
  ReconciliationRun,
} from "./types";
import { withListDefaults } from "./reconciliation";

/**
 * `AdminShopFinanceController` (`/admin/shop/finance/**`), `AdminShopMarketplaceController`
 * (`/admin/shop/markets`) and `PaymentsAdminController` (`/admin/payments/**`).
 * PLATFORM_ADMIN is enforced by the backend; every mutation is audited there.
 */

const enc = encodeURIComponent;

// ---- manual payouts

export function getManualPayouts(): Promise<ManualPayoutRow[]> {
  return apiFetch<ManualPayoutRow[]>("/admin/shop/finance/manual-payouts");
}

export function markManualPayoutPaid(id: string, body: { reference: string; note: string | null }) {
  return apiFetch<ManualPayoutResult>(`/admin/shop/finance/manual-payouts/${enc(id)}/paid`, { method: "POST", body });
}

export function markManualPayoutFailed(id: string, body: { reason: string; rejectAccount: boolean }) {
  return apiFetch<ManualPayoutResult>(`/admin/shop/finance/manual-payouts/${enc(id)}/failed`, { method: "POST", body });
}

/**
 * Bank / mobile-money details in clear. The backend writes an audit row for every call, so
 * this must only be called from an explicit "Reveal details" action — never from page loads —
 * and the result must not be cached or logged.
 */
export function revealManualDetails(payoutAccountId: string): Promise<ManualPayoutDetails> {
  return apiFetch<ManualPayoutDetails>(`/admin/payments/payee-accounts/${enc(payoutAccountId)}/manual-details`);
}

// ---- payee accounts

export function getPayeeAccounts(status?: string): Promise<PayeeAccount[]> {
  return apiFetch<PayeeAccount[]>("/admin/payments/payee-accounts", { query: { status } });
}

export function setPayeeAccountStatus(id: string, body: { status: string; reason: string }) {
  return apiFetch<PayeeAccount>(`/admin/payments/payee-accounts/${enc(id)}/status`, { method: "POST", body });
}

// ---- failures, early release, transfers

const FAILURE_KEYS = [
  "failedTransfers",
  "blockedPayouts",
  "failedBalancePayouts",
  "failedManualPayouts",
  "failedRefunds",
  "failedChargebackRecoveries",
  "sellerReceivables",
  "openDisputes",
] as const;

export async function getFailures(): Promise<FailuresView> {
  const raw = await apiFetch<Partial<Record<(typeof FAILURE_KEYS)[number], unknown[]>>>("/admin/shop/finance/failures");
  return withListDefaults(raw, FAILURE_KEYS) as unknown as FailuresView;
}

export function requeueTransfer(transferId: string): Promise<void> {
  return apiFetch<void>(`/admin/shop/finance/transfers/${enc(transferId)}/requeue`, { method: "POST" });
}

export function releaseEarly(sellerOrderId: string, reason: string): Promise<void> {
  return apiFetch<void>(`/admin/shop/finance/seller-orders/${enc(sellerOrderId)}/release`, {
    method: "POST",
    body: { reason },
  });
}

// ---- reconciliation

export function getReconciliationRuns(): Promise<ReconciliationRun[]> {
  return apiFetch<ReconciliationRun[]>("/admin/shop/finance/reconciliation/runs");
}

export function getReconciliationItems(runId: string, exceptionsOnly: boolean): Promise<ReconciliationItem[]> {
  return apiFetch<ReconciliationItem[]>(`/admin/shop/finance/reconciliation/runs/${enc(runId)}/items`, {
    query: { exceptionsOnly },
  });
}

export function runReconciliation(body: { from: string; to: string }): Promise<{ runId: string }> {
  return apiFetch<{ runId: string }>("/admin/shop/finance/reconciliation/runs", { method: "POST", body });
}

export function resolveReconciliationItem(itemId: string, reason: string): Promise<void> {
  return apiFetch<void>(`/admin/shop/finance/reconciliation/items/${enc(itemId)}/resolve`, {
    method: "POST",
    body: { reason },
  });
}

// ---- markets

export function getMarkets(): Promise<MarketSetting[]> {
  return apiFetch<MarketSetting[]>("/admin/shop/markets");
}

export interface MarketUpdate {
  marketStatus?: string;
  buyerCheckoutEnabled?: boolean;
  sellerOnboardingEnabled?: boolean;
  shippingEnabled?: boolean;
  taxEnabled?: boolean;
  defaultCurrency?: string;
  supportedCurrencies?: string[];
  disabledReason?: string;
  /** PLATFORM | SELLER | AUTO (back to the automatic decision). */
  taxLiableParty?: string;
}

export function updateMarket(countryId: string, body: MarketUpdate): Promise<MarketSetting> {
  return apiFetch<MarketSetting>(`/admin/shop/markets/${enc(countryId)}`, { method: "PUT", body });
}

// ---- provider accounts

export function getProviderAccounts(): Promise<ProviderAccount[]> {
  return apiFetch<ProviderAccount[]>("/admin/payments/provider-accounts");
}

export function setSettlementCurrencies(id: string, currencies: string[]): Promise<ProviderAccount> {
  return apiFetch<ProviderAccount>(`/admin/payments/provider-accounts/${enc(id)}/settlement-currencies`, {
    method: "POST",
    body: { currencies },
  });
}
