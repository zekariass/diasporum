/**
 * Shop-finance and payments admin DTOs. Shapes follow the backend exactly:
 * - `AdminShopFinanceController` rows come straight from SQL, so keys are snake_case;
 * - `PaymentsAdminController` rows are camel-cased by `PaymentsAdminService.rows`;
 * - `MarketSetting` is a Java record (camelCase).
 * Money is integer minor units alongside a currency code.
 */

/** `GET /admin/shop/finance/manual-payouts` — masked destination only. */
export interface ManualPayoutRow {
  id: string;
  payout_type: string;
  seller_id: string;
  seller_name: string;
  currency: string;
  amount_minor: number;
  payee_payout_account_id: string;
  destination_type: "BANK_ACCOUNT" | "MOBILE_MONEY" | string;
  destination_country: string;
  destination_label: string;
  account_status: string;
  created_at: string;
}

/** Result of marking a manual payout paid or failed. */
export interface ManualPayoutResult {
  id: string;
  status: string;
  settlement_reference: string | null;
}

/** `GET /admin/payments/payee-accounts` */
export interface PayeeAccount {
  id: string;
  payeeType: string;
  marketplaceSellerId: string | null;
  providerKey: string;
  destinationType: string;
  destinationCountryIso2: string;
  currencyCode: string;
  displayLabel: string | null;
  verificationStatus: string;
  onboardingStatus: string;
  isDefault: boolean;
  statusReason: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** `GET /admin/payments/payee-accounts/{id}/manual-details` — sensitive; never cache or log. */
export interface ManualPayoutDetails {
  payoutAccountId: string;
  destinationType: string;
  destinationCountry: string;
  currencyCode: string;
  verificationStatus: string;
  bankName: string | null;
  accountHolderName: string | null;
  accountNumber: string | null;
  mobileMoneyNumber: string | null;
}

export const PAYEE_STATUSES = [
  "PENDING_VERIFICATION",
  "VERIFIED",
  "REJECTED",
  "RESTRICTED",
  "SUSPENDED",
  "EXPIRED",
  "REVOKED",
] as const;
export type PayeeStatus = (typeof PAYEE_STATUSES)[number];

/** Only the provider key of the manual rail is verified by hand in the console. */
export const MANUAL_PAYOUT_PROVIDER = "MANUAL_PAYOUT";

/** `GET /admin/shop/finance/failures` */
export interface FailuresView {
  failedTransfers: {
    id: string;
    seller_order_id: string;
    currency: string;
    transfer_amount_minor: number;
    failure_code: string | null;
    attempt_count: number;
    updated_at: string;
  }[];
  blockedPayouts: {
    id: string;
    marketplace_seller_id: string;
    currency: string;
    amount_minor: number;
    blocked_reason: string | null;
    updated_at: string;
  }[];
  failedBalancePayouts: {
    id: string;
    marketplace_seller_id: string;
    currency: string;
    amount_minor: number;
    failure_code: string | null;
    attempt_count: number;
    updated_at: string;
  }[];
  failedManualPayouts: {
    id: string;
    payout_type: string;
    marketplace_seller_id: string;
    currency: string;
    amount_minor: number;
    reason: string | null;
    settled_at: string | null;
  }[];
  failedRefunds: {
    id: string;
    payment_id: string;
    seller_order_id: string | null;
    currency: string;
    amount_minor: number;
    failure_code: string | null;
    updated_at: string;
  }[];
  failedChargebackRecoveries: {
    id: string;
    dispute_id: string;
    seller_order_id: string | null;
    seller_id: string;
    currency: string;
    seller_share_minor: number;
    updated_at: string;
  }[];
  sellerReceivables: { seller_id: string; currency: string; available_minor: number }[];
  openDisputes: {
    id: string;
    payment_id: string;
    provider_dispute_id: string | null;
    amount_minor: number;
    currency: string;
    status: string;
    evidence_due_at: string | null;
    provider_fee_minor: number | null;
    provider_fee_currency: string | null;
  }[];
}

/** `GET /admin/shop/finance/reconciliation/runs` — `summary` is a JSON document as text. */
export interface ReconciliationRun {
  id: string;
  scope: string;
  provider_key: string | null;
  period_start: string;
  period_end: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  summary: string | null;
}

/** Item types a run can contain; PAYOUT covers balance-sweep payouts. */
export interface ReconciliationItem {
  id: string;
  item_type: "PAYMENT" | "REFUND" | "TRANSFER" | "PAYOUT" | string;
  reference_id: string;
  provider_reference: string | null;
  currency: string;
  expected_amount_minor: number | null;
  actual_amount_minor: number | null;
  status: string;
  resolved_at: string | null;
  resolution_note: string | null;
}

/** `GET /admin/shop/markets` (`MarketSetting`). `taxLiableParty` null = automatic. */
export interface MarketSetting {
  countryId: string;
  countryName: string;
  iso2: string;
  marketStatus: "DISABLED" | "BROWSING_ONLY" | "ACTIVE" | "SUSPENDED";
  buyerCheckoutEnabled: boolean;
  sellerOnboardingEnabled: boolean;
  shippingEnabled: boolean;
  taxEnabled: boolean;
  defaultCurrency: string | null;
  supportedCurrencies: string[];
  enabledAt: string | null;
  disabledReason: string | null;
  taxLiableParty: "PLATFORM" | "SELLER" | null;
}

export const MARKET_STATUSES = ["DISABLED", "BROWSING_ONLY", "ACTIVE", "SUSPENDED"] as const;

/** `GET /admin/payments/provider-accounts` (camel-cased row; secrets are references only). */
export interface ProviderAccount {
  id: string;
  providerKey: string;
  accountLabel: string;
  merchantCountryId: string;
  merchantCountryIso2: string;
  environment: string;
  status: string;
  statusReason: string | null;
  complianceApprovedAt: string | null;
  complianceReference: string | null;
  /** null = undeclared (nothing checked). May arrive as an array or a Postgres literal. */
  settlementCurrencies: unknown;
}
