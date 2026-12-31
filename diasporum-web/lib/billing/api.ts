import "server-only";
import { apiFetch } from "@/lib/api/server";
import type {
  BusinessPlan,
  CountryPaymentMethods,
  LocalPlatform,
  PaymentMethodsView,
  PaymentProofView,
  Plan,
  PriceInput,
  ProofStatus,
  TransferAccount,
} from "./types";

const ROOT = "/admin/billing";

export function getPlans(): Promise<Plan[]> {
  return apiFetch<Plan[]>(`${ROOT}/plans`);
}

export function updatePlan(
  planKey: string,
  body: { displayName: string; description: string; onSale: boolean },
): Promise<Plan> {
  return apiFetch<Plan>(`${ROOT}/plans/${encodeURIComponent(planKey)}`, { method: "PUT", body });
}

export function updatePlanFeature(
  planKey: string,
  featureKey: string,
  body: { enabled: boolean; quantityLimit: number | null; resetPeriod: string | null; settings: Record<string, number> },
): Promise<Plan> {
  return apiFetch<Plan>(`${ROOT}/plans/${encodeURIComponent(planKey)}/features/${encodeURIComponent(featureKey)}`, {
    method: "PUT",
    body,
  });
}

export function addPlanPrice(body: PriceInput): Promise<{ id: string }> {
  return apiFetch<{ id: string }>(`${ROOT}/plan-prices`, { method: "POST", body });
}

export function retirePlanPrice(priceId: string): Promise<void> {
  return apiFetch<void>(`${ROOT}/plan-prices/${encodeURIComponent(priceId)}/retire`, { method: "POST" });
}

export function searchBusinessPlans(q: string): Promise<BusinessPlan[]> {
  return apiFetch<BusinessPlan[]>(`${ROOT}/business-accounts`, { query: { q } });
}

export function setBusinessPlan(
  businessAccountId: string,
  body: { planKey: string; endsAt: string | null },
): Promise<BusinessPlan> {
  return apiFetch<BusinessPlan>(`${ROOT}/business-accounts/${encodeURIComponent(businessAccountId)}/plan`, {
    method: "PUT",
    body,
  });
}

/** `BillingCountryAdminController` — manual transfer proofs (Premium and ad deposits). */
export function getPaymentProofs(status: ProofStatus): Promise<PaymentProofView[]> {
  return apiFetch<PaymentProofView[]>("/admin/billing/payment-proofs", { query: { status, limit: 100 } });
}

/**
 * Verifies a proof: the payment settles and whatever it bought is fulfilled (subscription
 * activated, or the ad deposit added to the campaign ledger). Refused unless still PENDING.
 */
export function verifyPaymentProof(proofId: string): Promise<PaymentProofView> {
  return apiFetch<PaymentProofView>(`/admin/billing/payment-proofs/${encodeURIComponent(proofId)}/verify`, {
    method: "POST",
  });
}

/** Rejects a proof; the payment stays pending so the member can send a new one. */
export function rejectPaymentProof(proofId: string, reason: string): Promise<PaymentProofView> {
  return apiFetch<PaymentProofView>(`/admin/billing/payment-proofs/${encodeURIComponent(proofId)}/reject`, {
    method: "POST",
    body: { reason },
  });
}

/** `PaymentMethodsAdminController` — which methods each country and platform uses, and the accounts. */
export function getPaymentMethods(): Promise<PaymentMethodsView> {
  return apiFetch<PaymentMethodsView>(`${ROOT}/payment-methods`);
}

export function setLocalPlatforms(countryId: string, platforms: LocalPlatform[]): Promise<CountryPaymentMethods> {
  return apiFetch<CountryPaymentMethods>(`${ROOT}/payment-methods/${encodeURIComponent(countryId)}/platforms`, {
    method: "PUT",
    body: { platforms },
  });
}

export function setTransferAccounts(countryId: string, accounts: TransferAccount[]): Promise<CountryPaymentMethods> {
  return apiFetch<CountryPaymentMethods>(`${ROOT}/payment-methods/${encodeURIComponent(countryId)}/accounts`, {
    method: "PUT",
    body: { accounts },
  });
}

/** Switches a payment provider on or off everywhere it is used. */
export function setProviderActive(providerKey: string, active: boolean): Promise<unknown> {
  return apiFetch<unknown>(`/admin/payments/providers/${encodeURIComponent(providerKey)}`, {
    method: "PUT",
    body: { active },
  });
}
