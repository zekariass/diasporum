import "server-only";
import { apiFetch } from "@/lib/api/server";
import type { FeatureConfiguration, PaymentProofView, PersonalPlanKey, ProofStatus } from "./types";

/** `BillingAdminController` — read side only for now. */
export function getExtendedFeatureConfigurations(planKey: PersonalPlanKey): Promise<FeatureConfiguration[]> {
  return apiFetch<FeatureConfiguration[]>("/admin/billing/extended-features", { query: { planKey } });
}

/** `BillingCountryAdminController` — manual bank-transfer proofs (Premium and ad deposits). */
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
