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
  createdAt: string;
  paidAt: string | null;
  expiresAt: string | null;
  clientSecret: string | null;
  tickets: IssuedTicket[] | null;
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

export interface RefundRequest {
  /** Omit / empty = every VALID ticket on the order. */
  ticketIds?: string[];
  reason: string;
}
