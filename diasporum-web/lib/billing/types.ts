/** `BillingAdminService.FeatureConfigurationView` — `GET /admin/billing/extended-features?planKey=`. */
export interface FeatureConfiguration {
  featureKey: string;
  displayName: string;
  /** e.g. PER_COMMUNITY / PER_USER — the unit a quota is counted against. */
  quotaScope: string;
  featureActive: boolean;
  /** Whether the plan grants the feature. */
  enabled: boolean;
  /** Null = unlimited (when enabled). */
  quantityLimit: number | null;
  resetPeriod: string | null;
}

/** Personal plans seeded by V1 (`billing_plans`); extended-community features are personal. */
export const PERSONAL_PLANS = [
  { key: "FREE", label: "Free" },
  { key: "SILVER", label: "Silver" },
  { key: "GOLD", label: "Gold" },
] as const;

export type PersonalPlanKey = (typeof PERSONAL_PLANS)[number]["key"];

/** Proof statuses of `billing_payment_proofs`. */
export const PROOF_STATUSES = ["PENDING", "VERIFIED", "REJECTED"] as const;
export type ProofStatus = (typeof PROOF_STATUSES)[number];

/**
 * `BillingModels.PaymentProofView` — `GET /admin/billing/payment-proofs?status=`. A proof is a
 * member's evidence of a manual bank transfer. `purpose` says what the payment buys:
 * SUBSCRIPTION (Premium) or AD_DEPOSIT (ad campaign funds, `purposeReferenceId` = campaign).
 */
export interface PaymentProofView {
  id: string;
  paymentId: string;
  submittedByUserId: string;
  proofReference: string | null;
  mediaObjectId: string | null;
  notes: string | null;
  status: ProofStatus | string;
  verifiedByUserId: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  purpose: string | null;
  purposeReferenceId: string | null;
  /** Major units (BigDecimal), e.g. 1500.00. */
  amount: number | null;
  currencyCode: string | null;
  providerKey: string | null;
}
