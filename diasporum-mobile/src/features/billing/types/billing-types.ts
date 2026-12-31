/** Wire shapes for /api/v1/me/billing (field names mirror the backend verbatim). */

export type BillingArrangement = "PREPAID" | "RECURRING";
export type BillingInterval = "MONTH" | "YEAR";

export interface BillingOption {
  planKey: string;
  planDisplayName: string;
  planId: string;
  priceId: string;
  amount: number;
  currencyCode: string;
  billingInterval: BillingInterval | string;
  intervalCount: number;
  billingArrangement: BillingArrangement | string;
  providerKey: string;
  providerDisplayName: string;
  methods: string[];
  requiresManualVerification: boolean;
  storeProductId?: string;
  storePriceLabel?: string;
}

export interface BillingOptionsView {
  countryId: string;
  countryIso2: string;
  defaultCurrency: string;
  supportedCurrencies: string[];
  recurringBillingEnabled: boolean;
  prepaidTermsEnabled: boolean;
  options: BillingOption[];
}

export interface CheckoutRequest {
  countryId: string;
  planKey: string;
  priceId: string;
  billingArrangement: string;
  billingInterval: string;
  intervalCount: number;
  currencyCode: string;
  providerKey: string;
  method: string;
  idempotencyKey: string;
}

export interface CheckoutResult {
  orderId: string;
  paymentId: string;
  subscriptionId: string | null;
  providerKey: string;
  status: string;
  instructions: string | null;
  details: Record<string, unknown> | null;
}

/** One thing a plan includes. `limit`/`remaining` null means no limit. */
export interface PlanBenefit {
  featureKey: string;
  limit: number | null;
  resetPeriod: "DAY" | "WEEK" | "MONTH" | "YEAR" | "NEVER" | string | null;
  quotaScope: string | null;
  remaining: number | null;
  settings: Record<string, number>;
}

/** GET /me/billing/benefits: what the member has, and what the plan on sale contains. */
export interface MemberBenefits {
  premium: boolean;
  benefits: PlanBenefit[];
  offer: {
    planKey: string;
    planName: string;
    description: string | null;
    benefits: PlanBenefit[];
  } | null;
}

/** POST /payments/{id}/confirm: the payment's state as the provider reports it. */
export interface PaymentState {
  paymentId: string;
  status: "PENDING" | "SUCCEEDED" | "FAILED" | "CANCELED" | string;
  subscriptionId: string | null;
}

export interface SubscriptionView {
  id: string;
  userId: string;
  planId: string;
  planKey: string;
  planDisplayName: string;
  status: string;
  billingArrangement: BillingArrangement | string;
  sourceType: string;
  countryId: string;
  currencyCode: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  providerKey: string | null;
  providerBillingId: string | null;
  sourceOrderId: string | null;
  renewalReminderSentAt: string | null;
}

/** The price option that paid for the current term, as it was sold. */
export interface PurchasedPrice {
  planDisplayName: string;
  currencyCode: string;
  amount: number;
  billingInterval: BillingInterval | string;
  intervalCount: number;
}

export interface ProofRequest {
  proofReference?: string | null;
  mediaObjectId?: string | null;
  /** The account paid into: a bank key, or the bank's name when it has none. */
  bank?: string | null;
  /** Last digits of the payer's account, or their phone number, where the bank needs it. */
  payerDetail?: string | null;
}

/** What the automatic check made of a transfer; null when nobody could check it yet. */
export type TransferCheck =
  | "VERIFIED"
  | "NOT_FOUND"
  | "MISMATCH"
  | "UNCLEAR"
  | "REFERENCE_USED"
  | "UNAVAILABLE"
  | string;

export interface ProofResult {
  id: string;
  /** VERIFIED: the payment is settled. PENDING: it is not yet. */
  status: string;
  check?: TransferCheck | null;
}

export interface TransferAccount {
  bank?: string | null;
  bankName?: string | null;
  accountName?: string | null;
  accountNumber: string;
}

/** GET /payments/{id}/transfer: where to pay, and where the transfer stands. */
export interface TransferView {
  paymentId: string;
  status: string;
  amount: number;
  currencyCode: string;
  paymentReference: string;
  accounts: TransferAccount[];
  proof: {
    status: string;
    check: TransferCheck | null;
    bank: string | null;
    reference: string | null;
    rejectionReason: string | null;
  } | null;
}

/** POST /store-purchases/restore: what the backend made of the store purchase. */
export interface StoreRestoreResult {
  status: "RESTORED" | "NOTHING_TO_RESTORE" | "PENDING" | string;
  subscription: SubscriptionView | null;
}
