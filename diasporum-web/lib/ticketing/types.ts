/**
 * `TicketingAdminController` (`/api/v1/admin/ticketing/**`) views. Ticket money is
 * `BigDecimal` in major units (sent as a JSON number); fee-rule fixed fees are integer minor
 * units. No imports: shared with unit-tested helpers.
 */

/** A backend `BigDecimal` in major units. Jackson writes a number; a string is tolerated. */
export type Decimal = number | string;

export const FEE_MODELS = ["BUYER_PAYS", "ORGANISER_ABSORBS", "SPLIT"] as const;
export type FeeModel = (typeof FEE_MODELS)[number];

/** `TicketFeeAdminService.FeeRuleView`. `countryId == null` is the global rule; `eventCategoryId == null` covers all categories. */
export interface FeeRule {
  id: string;
  countryId: string | null;
  countryCode: string | null;
  eventCategoryId: string | null;
  eventCategoryKey: string | null;
  commissionRateBps: number;
  fixedFeeMinor: number;
  currencyCode: string;
  feeModel: FeeModel | string;
  organiserSplitBps: number | null;
  minPayoutAmount: Decimal | null;
  payoutDelayDays: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/** `TicketingAdminController.FeeRuleRequest`. */
export interface FeeRuleBody {
  countryId: string | null;
  eventCategoryId: string | null;
  commissionRateBps: number;
  fixedFeeMinor: number;
  currencyCode: string;
  feeModel: FeeModel;
  organiserSplitBps: number | null;
  minPayoutAmount: number | null;
  payoutDelayDays: number;
}

export const PAYOUT_STATUSES = ["PENDING", "ON_HOLD", "PROCESSING", "COMPLETED", "FAILED", "CANCELLED"] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

/** `OrganiserPayoutService.PayoutView`. */
export interface OrganiserPayout {
  id: string;
  eventId: string;
  payoutAccountId: string;
  organiserUserId: string | null;
  businessAccountId: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  grossRevenue: Decimal;
  totalPlatformFees: Decimal;
  totalRefundsDeducted: Decimal;
  netPayoutAmount: Decimal;
  currencyCode: string;
  ticketsSoldCount: number;
  ticketsRefundedCount: number;
  status: PayoutStatus | string;
  disbursementMethod: string;
  requestedByUserId: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  transferReference: string | null;
  transferredByUserId: string | null;
  failureReason: string | null;
  createdAt: string;
  completedAt: string | null;
}

export const PAYOUT_ACCOUNT_STATUSES = ["PENDING", "VERIFIED", "REJECTED"] as const;
export type PayoutAccountStatus = (typeof PAYOUT_ACCOUNT_STATUSES)[number];

/** `PayoutAccountService.AccountView` — the admin view carries clear (unmasked) details. */
export interface PayoutAccount {
  id: string;
  organiserUserId: string | null;
  businessAccountId: string | null;
  payoutMethod: string;
  countryId: string | null;
  currencyCode: string;
  accountHolderName: string | null;
  bankName: string | null;
  iban: string | null;
  accountNumber: string | null;
  bankDetails: Record<string, string> | null;
  mobileMoneyProvider: string | null;
  mobileMoneyPhone: string | null;
  otherDetails: Record<string, string> | null;
  verificationStatus: PayoutAccountStatus | string;
  verifiedAt: string | null;
  verificationNotes: string | null;
  isDefault: boolean;
  createdAt: string;
  masked: boolean;
}

/** `TicketRefundService.ManualRefundView`: a refund an admin must pay back by hand. */
export interface ManualRefund {
  id: string;
  orderId: string;
  orderNumber: string | null;
  eventId: string;
  eventTitle: string | null;
  refundAmount: Decimal;
  currencyCode: string;
  status: string;
  reason: string | null;
  buyerName: string | null;
  buyerEmail: string | null;
  paymentProvider: string | null;
  providerFailedAt: string | null;
  providerFailureCode: string | null;
  createdAt: string;
}

/** `TicketRefundService.RefundView`. */
export interface TicketRefund {
  id: string;
  orderId: string;
  issuedTicketId: string | null;
  refundAmount: Decimal;
  platformFeeRefund: Decimal | null;
  currencyCode: string;
  refundType: string;
  status: string;
  reason: string | null;
  providerRefundId: string | null;
  requestedBy: string | null;
  approvedBy: string | null;
  createdAt: string;
  approvedAt: string | null;
  processedAt: string | null;
  providerFailedAt: string | null;
  providerFailureCode: string | null;
}

/** `EventService.CategoryRow` — `GET /events/categories?countryId=` (global rows have no country). */
export interface EventCategory {
  id: string;
  countryId: string | null;
  categoryKey: string;
  displayName: string;
  sortOrder: number;
}
