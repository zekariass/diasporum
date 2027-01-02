/**
 * Buyer ticketing wire types — field names are verbatim from the backend
 * records (TicketBuyerController / EventTicketingSetupService.TicketTypeView,
 * TicketReservationService.ReservationView, TicketOrderService.OrderView /
 * TicketView / OrderPage, TicketRefundService.RefundView).
 *
 * Money arrives as JSON numbers (BigDecimal, scale 2) in major units. The
 * client never derives totals — it only formats what the server returned.
 */

export type TicketOrderStatus =
  | "PENDING"
  | "RESERVED"
  | "PAYMENT_PENDING"
  | "PAID"
  | "CANCELLED"
  | "REFUND_REQUESTED"
  | "PARTIALLY_REFUNDED"
  | "REFUNDED"
  | "EXPIRED";

export type IssuedTicketStatus =
  | "VALID"
  | "CHECKED_IN"
  | "CANCELLED"
  | "REFUNDED"
  | "EXPIRED"
  | "TRANSFERRED";

export type FeePaidBy = "BUYER_PAYS" | "ORGANISER_ABSORBS" | "SPLIT";

/** GET /api/v1/events/{eventId}/ticket-types → { items } */
export interface TicketType {
  id: string;
  eventId: string;
  name: string;
  description: string | null;
  priceAmount: number;
  currencyCode: string;
  quantityTotal: number;
  quantitySold: number;
  quantityReserved: number;
  quantityAvailable: number;
  maxPerOrder: number;
  salesStartAt: string | null;
  salesEndAt: string | null;
  sortOrder: number;
  active: boolean;
}

/** GET /api/v1/events/{eventId}/tickets/quote — the order total before promo
 *  codes, priced by the server. */
export interface TicketQuote {
  currencyCode: string;
  quantity: number;
  subtotalAmount: number;
  platformFeeAmount: number;
  totalAmount: number;
  feePaidBy: string;
  /** Present when a promo code was sent with the quote (newer backends). */
  discountAmount?: number;
  promoCode?: string | null;
  refundPolicy?: string | null;
  refundableUntil?: string | null;
  available?: number;
}

/** POST /api/v1/events/{eventId}/tickets/reserve → 201 */
export interface Reservation {
  id: string;
  eventId: string;
  ticketTypeId: string;
  quantity: number;
  status: string;
  expiresAt: string;
}

export interface ReserveRequest {
  ticketTypeId: string;
  quantity: number;
}

/**
 * GET /api/v1/events/{eventId}/tickets/resume → the buyer's in-flight
 * checkout (ResumeView): the live hold, plus `orderId` when it already
 * became an order. Both null when there is nothing to resume.
 */
export interface CheckoutResume {
  reservation: Reservation | null;
  orderId: string | null;
}

/** Issued ticket (TicketView) — /me/tickets items and OrderView.tickets. */
export interface IssuedTicket {
  id: string;
  eventId: string;
  eventTitle: string;
  eventStartsAt: string;
  ticketTypeId: string;
  ticketTypeName: string;
  ticketCode: string;
  qrPayload: string;
  status: IssuedTicketStatus;
  checkedInAt: string | null;
  holderName: string | null;
  orderId: string;
}

/**
 * OrderView. `clientSecret` is only present on POST /ticket-orders while the
 * order is PAYMENT_PENDING; `tickets` is null on POST-while-pending and on
 * list items.
 */
export interface TicketOrder {
  id: string;
  eventId: string;
  orderNumber: string;
  status: TicketOrderStatus;
  currencyCode: string;
  subtotalAmount: number;
  discountAmount: number;
  platformFeeAmount: number;
  totalAmount: number;
  feePaidBy: FeePaidBy | null;
  quantity: number | null;
  ticketTypeId: string | null;
  paymentProvider: string | null;
  /** Organiser order list only; absent on older backends. */
  buyerName?: string | null;
  createdAt: string;
  paidAt: string | null;
  expiresAt: string | null;
  clientSecret: string | null;
  /** Provider-hosted payment page (ArifPay) while the order awaits payment; https only. */
  paymentUrl?: string | null;
  /** Start of the backend return page the hosted page sends the buyer back to. */
  paymentReturnUrlPrefix?: string | null;
  tickets: IssuedTicket[] | null;
  /** What the buyer should do next (newer backends). */
  nextAction?: "PAY" | "VIEW_TICKETS" | "AWAIT_REFUND" | "NONE" | null;
  /** Single-order view only: the event's refund rules and whether a request would be accepted now. */
  refundPolicy?: string | null;
  refundableUntil?: string | null;
  refundRequestable?: boolean | null;
}

export interface CreateOrderRequest {
  reservationId: string;
  promoCode?: string;
  /** Client-generated per attempt; retries of the same attempt reuse it. */
  idempotencyKey: string;
}

/** GET /api/v1/me/ticket-orders */
export interface TicketOrderPage {
  items: TicketOrder[];
  nextCursor: string | null;
}

/** RefundView — one row per ticket. */
export interface TicketRefund {
  id: string;
  orderId: string;
  issuedTicketId: string;
  refundAmount: number;
  platformFeeRefund: number;
  currencyCode: string;
  refundType: string;
  status: string;
  reason: string;
  providerRefundId: string | null;
  requestedBy: string;
  approvedBy: string | null;
  createdAt: string;
  approvedAt: string | null;
  processedAt: string | null;
}

/** A refund an admin has to pay by hand, with who to pay (admin endpoint only). */
export interface ManualRefund {
  id: string;
  orderId: string;
  orderNumber: string;
  eventId: string;
  eventTitle: string;
  refundAmount: number;
  currencyCode: string;
  buyerName: string | null;
  buyerEmail: string | null;
  paymentProvider: string | null;
  /** Set when the provider paid the refund and the money later came back. */
  providerFailedAt: string | null;
  providerFailureCode: string | null;
  createdAt: string;
}

export interface RefundRequest {
  /** Omit / empty = every VALID ticket on the order. */
  ticketIds?: string[];
  reason: string;
}

// ── Organiser ticketing setup (EventTicketingController /
//    EventTicketingSetupService records) ─────────────────────────────────────

export type RefundPolicy =
  | "NO_REFUNDS"
  | "ORGANISER_DISCRETION"
  | "REFUND_UNTIL_EVENT"
  | "REFUND_UNTIL_CUTOFF";

export type DiscountType = "PERCENTAGE" | "FIXED_AMOUNT";

/** GET / PUT /api/v1/events/{eventId}/ticketing */
export interface TicketingSettings {
  eventId: string;
  ticketed: boolean;
  currencyCode: string | null;
  /** Event override; null = platform default (see effectiveFeeModel). */
  feeModel: FeePaidBy | null;
  effectiveFeeModel: FeePaidBy;
  refundPolicy: RefundPolicy;
  refundCutoffHours: number | null;
  /** Currencies the platform enables for ticket sales. Absent on older backends. */
  allowedCurrencies?: string[];
}

/** PUT body. Omitted currency keeps the current one; null feeModel = default. */
export interface TicketingSettingsUpdate {
  ticketed: boolean;
  currencyCode?: string;
  feeModel?: FeePaidBy | null;
  refundPolicy?: RefundPolicy;
  refundCutoffHours?: number | null;
}

/** POST / PATCH ticket-types body — PATCH treats omitted fields as unchanged. */
export interface TicketTypeInput {
  name?: string;
  description?: string | null;
  priceAmount?: number;
  quantityTotal?: number;
  maxPerOrder?: number;
  salesStartAt?: string;
  salesEndAt?: string;
  sortOrder?: number;
  active?: boolean;
}

/** GET /api/v1/events/{eventId}/ticketing/promo-codes → { items } */
export interface PromoCode {
  id: string;
  eventId: string;
  code: string;
  discountType: DiscountType;
  discountValue: number;
  currencyCode: string | null;
  maxUses: number | null;
  usedCount: number;
  maxUsesPerUser: number | null;
  /** null = every ticket type. */
  applicableTicketTypeIds: string[] | null;
  validFrom: string;
  validUntil: string | null;
  active: boolean;
}

/**
 * POST / PUT promo-codes body. code and discountType are fixed after create.
 * On PUT a limit, end date or ticket list that is null or left out goes away.
 */
export interface PromoCodeInput {
  code?: string;
  discountType?: DiscountType;
  discountValue?: number;
  maxUses?: number | null;
  maxUsesPerUser?: number | null;
  applicableTicketTypeIds?: string[] | null;
  validFrom?: string;
  validUntil?: string | null;
  active?: boolean;
}

// ── Organiser sales dashboard (OrganiserPayoutService / TicketRefundService /
//    PayoutAccountService records) ───────────────────────────────────────────

/** SalesSummary.payout — whether the available balance can be paid out now. */
export interface PayoutEligibility {
  ledgerBalance: number;
  pendingPayouts: number;
  availableBalance: number;
  minPayoutAmount: number;
  payoutDelayDays: number;
  eligibleAt: string;
  feeConfigured: boolean;
  eligible: boolean;
  /** PAYOUT_NOT_YET_ELIGIBLE | PAYOUT_BELOW_MINIMUM | null */
  blockedReason: string | null;
}

/** GET /api/v1/events/{eventId}/ticketing/summary */
export interface SalesSummary {
  eventId: string;
  currencyCode: string | null;
  ordersPaid: number;
  ticketsSold: number;
  ticketsCheckedIn: number;
  ticketsRefunded: number;
  /** Ledger entry type (TICKET_SALE, PLATFORM_FEE, …) → { credit, debit }. */
  ledgerByEntryType: Record<string, { credit: number; debit: number }>;
  payout: PayoutEligibility;
}

/** GET /events/{id}/ticketing/sales-breakdown — per ticket type and per day (event timezone). */
export interface TypeSales {
  ticketTypeId: string;
  name: string;
  priceAmount: number;
  active: boolean;
  quantityTotal: number;
  quantitySold: number;
  quantityReserved: number;
  quantityAvailable: number;
  checkedIn: number;
  refunded: number;
  grossRevenue: number;
  discountsGiven: number;
}

export interface DaySales {
  date: string;
  orders: number;
  tickets: number;
  grossRevenue: number;
}

export interface SalesBreakdown {
  eventId: string;
  currencyCode: string | null;
  timezone: string | null;
  byType: TypeSales[];
  byDay: DaySales[];
}

export type OrganiserPayoutStatus =
  | "PENDING"
  | "ON_HOLD"
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

/** PayoutView */
export interface OrganiserPayout {
  id: string;
  eventId: string;
  payoutAccountId: string;
  periodStart: string;
  periodEnd: string;
  grossRevenue: number;
  totalPlatformFees: number;
  totalRefundsDeducted: number;
  netPayoutAmount: number;
  currencyCode: string;
  ticketsSoldCount: number;
  ticketsRefundedCount: number;
  status: OrganiserPayoutStatus | string;
  transferReference: string | null;
  failureReason: string | null;
  createdAt: string;
  completedAt: string | null;
}

/** AccountView (organiser-facing, masked). */
export interface PayoutAccount {
  id: string;
  businessAccountId: string | null;
  payoutMethod: string;
  currencyCode: string;
  accountHolderName: string | null;
  bankName: string | null;
  iban: string | null;
  accountNumber: string | null;
  mobileMoneyProvider: string | null;
  mobileMoneyPhone: string | null;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED" | string;
  isDefault: boolean;
  countryId?: string;
  /** Masked extra bank fields (sort_code, swift_code, …). */
  bankDetails?: Record<string, string> | null;
  otherDetails?: Record<string, string> | null;
  verificationNotes?: string | null;
  createdAt?: string;
}

export type PayoutMethod = "BANK_ACCOUNT" | "MOBILE_MONEY" | "OTHER";

/** GET /api/v1/payout-account-requirements?countryId= → { items } */
export interface PayoutFieldRequirement {
  payoutMethod: PayoutMethod;
  requiredFields: string[];
  optionalFields: string[];
  fieldLabels: Record<string, string>;
  /** Java regexes; the backend is the authority. */
  fieldPatterns: Record<string, string>;
}

/** POST /api/v1/me/payout-accounts (AccountCommand). */
export interface PayoutAccountCommand {
  businessAccountId?: string | null;
  payoutMethod: PayoutMethod;
  countryId: string;
  currencyCode: string;
  accountHolderName: string;
  bankName?: string;
  iban?: string;
  accountNumber?: string;
  bankDetails?: Record<string, string>;
  mobileMoneyProvider?: string;
  mobileMoneyPhone?: string;
  otherDetails?: Record<string, string>;
  isDefault?: boolean;
}

/** POST /api/v1/events/{eventId}/ticketing/refunds */
export interface OrganiserRefundRequest {
  orderId: string;
  /** Omit = every refundable ticket on the order. */
  ticketIds?: string[];
  refundType: "ORGANISER_INITIATED" | "EVENT_CANCELLED";
  reason: string;
}

// ── Door check-in (TicketCheckInService records) ─────────────────────────────

export type ScanOutcome =
  | "VALID"
  | "ALREADY_CHECKED_IN"
  | "INVALID"
  | "REFUNDED"
  | "CANCELLED"
  | "EXPIRED"
  | "TRANSFERRED"
  | "REFUND_PENDING";

/** POST /api/v1/tickets/check-in body (and batch items). */
export interface TicketScan {
  /** Scanned QR payload; or `ticketCode` for manual entry. */
  qrPayload?: string;
  ticketCode?: string;
  /** The event being scanned for — a ticket for another event is INVALID. */
  eventId: string;
  deviceId?: string;
  /** Device time; only honoured by the offline batch sync. */
  scannedAt?: string;
}

/** Every scan — including re-scans — answers 200 with one of these. */
export interface TicketScanResult {
  scanResult: ScanOutcome | string;
  ticketId: string | null;
  eventId: string | null;
  ticketCode: string | null;
  holderName: string | null;
  ticketTypeName: string | null;
  checkedInAt: string | null;
  logged: boolean;
}
