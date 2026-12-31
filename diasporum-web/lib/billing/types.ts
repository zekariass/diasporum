/** `PlanCatalogService` — `GET /admin/billing/plans`. */
export type FeatureKind = "SWITCH" | "QUOTA" | "LIMIT";

export interface PlanSetting {
  name: string;
  label: string;
  min: number;
  max: number;
  value: number;
}

export interface PlanFeature {
  featureKey: string;
  displayName: string;
  description: string | null;
  group: string;
  kind: FeatureKind;
  quotaScope: string | null;
  /** "No limit" would make no sense here, so a number must be given. */
  limitRequired: boolean;
  enabled: boolean;
  /** Null = no limit. */
  quantityLimit: number | null;
  resetPeriod: string | null;
  settings: PlanSetting[];
}

export interface PlanPrice {
  id: string;
  /** Null = every country without its own price. */
  countryId: string | null;
  countryName: string | null;
  currencyCode: string;
  /** Major units. */
  amount: number;
  billingInterval: string;
  intervalCount: number;
  billingArrangement: string;
  storeProductId: string | null;
}

export interface Plan {
  planKey: string;
  accountType: "PERSONAL" | "BUSINESS";
  displayName: string;
  description: string | null;
  free: boolean;
  onSale: boolean;
  subscribers: number;
  features: PlanFeature[];
  prices: PlanPrice[];
}

export interface BusinessPlan {
  businessAccountId: string;
  businessName: string;
  planKey: string;
  planName: string;
  /** Null = until changed. */
  endsAt: string | null;
}

export interface PriceInput {
  planKey: string;
  countryId: string | null;
  currencyCode: string;
  amount: string;
  billingInterval: string;
  intervalCount: number;
  billingArrangement: string;
  storeProductId: string | null;
}

/** Proof statuses of `billing_payment_proofs`. */
export const PROOF_STATUSES = ["PENDING", "VERIFIED", "REJECTED"] as const;
export type ProofStatus = (typeof PROOF_STATUSES)[number];

/**
 * `BillingModels.PaymentProofView` — `GET /admin/billing/payment-proofs?status=`. A proof is a
 * member's evidence of a manual transfer. `purpose` says what the payment buys:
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
  /** The account paid into: a checked bank's key, or the bank's name. */
  bank: string | null;
  /** Last digits of the payer's account, or their phone number. */
  payerDetail: string | null;
  /** What the automatic check (veritas.et) made of it; null = not checked. */
  checkStatus: string | null;
  checkDetail: string | null;
  verifiedAutomatically: boolean;
}

export type LocalPlatform = "IOS" | "ANDROID";

export interface TransferAccount {
  /** Key of a bank whose receipts are checked automatically; null = any other bank. */
  bank: string | null;
  bankName: string;
  accountName: string;
  accountNumber: string;
}

export interface CountryPaymentMethods {
  countryId: string;
  iso2: string;
  name: string;
  /** Where the country's own methods replace the app store. */
  localPaymentPlatforms: LocalPlatform[];
  /** `ready`: switched on and set up, so members are offered it. */
  methods: { providerKey: string; displayName: string; active: boolean; ready: boolean }[];
  accounts: TransferAccount[];
}

/** `PaymentMethodsAdminService.View` — `GET /admin/billing/payment-methods`. */
export interface PaymentMethodsView {
  storeReady: boolean;
  transferCheckReady: boolean;
  checkedBanks: { key: string; name: string }[];
  countries: CountryPaymentMethods[];
}
