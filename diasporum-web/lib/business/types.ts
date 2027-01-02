/** Backend shapes used by the business dashboard (shop seller API and the daily reports). */

import type { PlanLimit } from "./team.ts";

export interface Money {
  amountMinor: number;
  currencyCode: string;
  exponent: number;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export type Capability =
  | "SHOP_ADMIN"
  | "CATALOG_EDIT"
  | "LISTING_LIFECYCLE"
  | "INVENTORY"
  | "ORDERS"
  | "FINANCE"
  | "PAYMENTS";

/** `GET /business-accounts` item. */
export interface BusinessAccount {
  id: string;
  accountName: string;
  status: string;
  role: string;
}

/** Someone on a business team, or invited to it. */
export interface TeamMember {
  userId: string;
  username: string | null;
  displayName: string | null;
  role: string;
  membershipStatus: "PENDING" | "ACTIVE";
  invitationExpired: boolean;
  invitedByName: string | null;
  invitedAt: string;
  invitationExpiresAt: string | null;
  acceptedAt: string | null;
}

export interface BusinessPlan {
  /** The newest one, whatever its state; null on the free plan. */
  subscription: { displayName: string; status: string } | null;
  limits: PlanLimit[];
}

export interface SellerShop {
  id: string;
  sellerId: string;
  name: string;
  status: string;
  primaryMarketCountryId: string;
  role: string;
  capabilities: Capability[];
}

/** `GET /shop/seller/onboarding` (the parts used here). */
export interface SellerOnboarding {
  sellers: { seller: { id: string; businessAccountId: string | null } }[];
  shops: SellerShop[];
}

export interface DailySeries {
  total: number;
  previousTotal: number;
  byDay: { date: string; value: number }[];
}

export interface ShopDailyReport {
  days: number;
  timezone: string;
  financeVisible: boolean;
  orders: DailySeries;
  sales: { currencyCode: string; exponent: number; sales: DailySeries }[];
}

export interface SoldRow {
  id: string | null;
  name: string;
  units: number;
  sales: Money | null;
}

export interface ShopProductReport {
  days: number;
  currencyCode: string | null;
  products: SoldRow[];
  categories: SoldRow[];
}

export interface EventDailyReport {
  eventCount: number;
  tickets: DailySeries;
  nextEvent: {
    id: string;
    title: string;
    startsAt: string;
    endsAt: string | null;
    timezone: string;
    locationName: string | null;
    ticketed: boolean;
    ticketsSold: number;
    ticketsTotal: number;
  } | null;
  /** Orders whose buyer waits for a yes or no to a refund, and the event of the one waiting longest. */
  refundRequests: number;
  refundEventId: string | null;
}

export interface AdDailyReport {
  campaignCount: number;
  waitingForFunds: number;
  views: DailySeries;
  clicks: DailySeries;
}

export interface DirectoryDailyReport {
  profileCount: number;
  unansweredReviews: number;
  /** The profile whose review has waited longest for a reply. */
  unansweredProfileId: string | null;
  enquiries: DailySeries;
  saves: DailySeries;
}

export interface ShopDashboard {
  shopStatus: string;
  sellerStatus: string;
  newOrders: number;
  awaitingDispatch: number;
  lowStock: number;
  openReturns: number;
  /** Published reviews of the shop without a reply. */
  unansweredReviews: number;
}

export interface ProductCounts {
  total: number;
  lowStock: number;
  byStatus: Record<string, number>;
}

export interface SellerOrderSummary {
  id: string;
  sellerOrderNumber: string;
  status: string;
  total: Money;
  itemCount: number;
  customerDisplayName: string;
  createdAt: string;
  shipBy: string | null;
  refundStatus: string | null;
}

export interface OrderItem {
  id: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  unitPrice: Money;
  lineTotal: Money;
  tax: Money;
  imageUrl: string | null;
  cancelledQuantity: number;
}

export interface Shipment {
  id: string;
  /** SHIPPO for one with a label bought on Dyaspor. */
  providerKey: string | null;
  carrierName: string | null;
  serviceName: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  status: string;
  shippedAt: string | null;
  items: { orderItemId: string; quantity: number }[];
  packages: { weightGrams: number; lengthMm: number; widthMm: number; heightMm: number; labelAvailable: boolean }[];
}

/** What a delivery company asks for a parcel. It can be bought for an hour. */
export interface LabelRate {
  rateId: string;
  carrierName: string;
  serviceName: string;
  amount: Money;
  estimatedDays: number | null;
}

export interface SellerOrderDetail {
  id: string;
  sellerOrderNumber: string;
  status: string;
  items: OrderItem[];
  subtotal: Money;
  discount: Money;
  shipping: Money;
  tax: Money;
  commission: Money | null;
  sellerNet: Money | null;
  financeVisible: boolean;
  shippingMethodName: string | null;
  shippingAddress: {
    recipientName: string;
    line1: string;
    line2: string | null;
    city: string;
    region: string | null;
    postalCode: string | null;
    countryCode: string;
    phone: string | null;
  } | null;
  customerDisplayName: string;
  shipments: Shipment[];
  returns: { id: string; status: string; reasonCode: string }[];
  allowedActions: string[];
  createdAt: string;
  shipBy: string | null;
  refundStatus: string | null;
  platformTaxMinor: number;
}

/** `GET …/returns` item; `photoUrls` are only there when one return is read. */
export interface SellerReturn {
  id: string;
  sellerOrderId: string;
  sellerOrderNumber: string;
  customerDisplayName: string;
  reasonCode: string;
  description: string | null;
  status: string;
  /** What the seller wrote when answering. */
  decisionReason: string | null;
  requestedAt: string;
  decidedAt: string | null;
  resolvedAt: string | null;
  deliveredAt: string | null;
  items: {
    orderItemId: string;
    productName: string;
    variantLabel: string;
    quantity: number;
    orderedQuantity: number;
    requestedResolution: string;
    imageUrl: string | null;
    value: Money;
  }[];
  /** The most that can go back for this return; null when the buyer didn't ask for money. */
  refundable: Money | null;
  refund: { amount: Money; status: string; createdAt: string } | null;
  photoCount: number;
  photoUrls: string[];
}

export interface ReturnCounts {
  toAnswer: number;
  waiting: number;
  finished: number;
  problemsToAnswer: number;
  problemsOpen: number;
  problemsClosed: number;
}

export interface ShopReturnReport {
  financeVisible: boolean;
  requested: DailySeries;
  problems: DailySeries;
  refunded: { currencyCode: string; exponent: number; sales: DailySeries }[];
  reasons: { reasonCode: string; count: number }[];
}

/** A discount code of a shop. `discountValue` is a percentage, or minor units of `currencyCode`; null for free delivery. */
export interface DiscountCode {
  id: string;
  code: string;
  discountType: string;
  discountValue: number | null;
  currencyCode: string | null;
  minimumOrderAmountMinor: number | null;
  totalUsageLimit: number | null;
  perUserUsageLimit: number | null;
  startsAt: string;
  endsAt: string;
  status: string;
  /** Paid orders so far. */
  redemptionCount: number;
}

/** `codes`: those used at least once. `orders`: in these days; `totals`: since the code was made, empty without the right to see money. */
export interface ShopCodeReport {
  financeVisible: boolean;
  orders: DailySeries;
  moneyOff: CurrencySeries[];
  codes: { id: string; code: string; orders: number; totals: { sold: Money; moneyOff: Money }[] }[];
}

/** One side of a conversation, as the other side sees it. */
export interface ChatSide {
  userId: string;
  businessAccountId: string | null;
  displayName: string;
  avatarUrl: string | null;
  /** SHOP, BUSINESS_LISTING…, with the id of that shop or profile. */
  publicProfileType: string | null;
  publicProfileId: string | null;
}

export interface Conversation {
  id: string;
  contextType: string;
  contextId: string | null;
  status: string;
  self: ChatSide;
  other: ChatSide;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  unreadCount: number;
  archivedAt: string | null;
  section: string;
  contextTitle: string | null;
  contextSubtitle: string | null;
}

export interface ConversationThread {
  conversation: Conversation;
  /** What it is about; missing for a general chat. */
  context?: { title: string | null; subtitle: string | null; imageUrl: string | null; status: string | null; available: boolean };
}

export interface ChatMessage {
  id: string;
  sequenceNo: number;
  senderId: string;
  senderBusinessAccountId: string | null;
  /** The member who wrote it for the business; only the business sees this. */
  actorDisplayName: string | null;
  body: string | null;
  createdAt: string;
  attachments: { assetId: string; purpose: string; mimeType: string; sizeBytes: number | null }[];
}

export interface ConversationReport {
  conversations: DailySeries;
  mailboxes: { mailbox: string; count: number }[];
}

/** A problem a buyer reported about an order; Dyaspor decides it after the seller's one answer. */
export interface BuyerProblem {
  id: string;
  sellerOrderId: string;
  sellerOrderNumber: string;
  customerDisplayName: string;
  reasonCode: string;
  buyerStatement: string;
  sellerResponse: string | null;
  sellerRespondedAt: string | null;
  sellerResponseDueAt: string | null;
  status: string;
  resolution: string | null;
  resolutionNote: string | null;
  refunded: Money | null;
  disputedAmount: Money;
  createdAt: string;
  resolvedAt: string | null;
}

export interface SellerProductRow {
  id: string;
  name: string;
  status: string;
  imageUrl: string | null;
  price: Money | null;
  stockOnHand: number;
  updatedAt: string;
  categoryName: string | null;
  lowStock: boolean;
}

export interface AttributeValue {
  definitionId: string;
  optionId: string | null;
  value: string | null;
}

export interface SellerVariant {
  id: string;
  label: string;
  sku: string | null;
  barcode: string | null;
  weightGrams: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  status: string;
  attributes: AttributeValue[];
  prices: { marketCountryId: string; amount: Money; compareAt: Money | null }[];
  onHand: number;
}

export interface SellerProduct {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  description: string | null;
  brand: string | null;
  condition: string | null;
  attributes: Record<string, unknown>;
  tags: string[];
  media: { mediaId: string; url: string | null; displayOrder: number }[];
  marketCountryIds: string[];
  variants: SellerVariant[];
  status: string;
  updatedAt: string;
  publishIssues: string[];
}

export interface InventoryRow {
  inventoryItemId: string;
  locationId: string;
  locationName: string;
  variantId: string;
  productId: string;
  variantLabel: string;
  onHand: number;
  reserved: number;
  lowStockThreshold: number;
  low: boolean;
}

export interface Category {
  id: string;
  parentId: string | null;
  name: string;
}

export interface Market {
  countryId: string;
  countryName: string;
  defaultCurrency: string;
}

export interface AttributeDefinition {
  id: string;
  attributeKey: string;
  displayName: string;
  dataType: "TEXT" | "NUMBER" | "BOOLEAN" | "DATE" | "ENUM";
  required: boolean;
  variantLevel: boolean;
  options: { id: string; optionKey: string; displayValue: string }[];
}

// ---------------------------------------------------------------- shop reviews

/** A review of the shop, or of a product it sold (then without a reply). */
export interface BuyerReview {
  id: string;
  reviewerDisplayName: string | null;
  rating: number;
  text: string | null;
  status: string;
  sellerResponse: string | null;
  createdAt: string;
  /** Null for a review of the shop. */
  productName: string | null;
  media: { mediaId: string; url: string }[];
}

export interface ShopReviewReport {
  shop: RatingSummary;
  products: RatingSummary;
  unanswered: number;
  /** Of the shop and its products together. */
  received: DailySeries;
  mostReviewed: { id: string; name: string; averageRating: number; reviewCount: number }[];
}

// ---------------------------------------------------------------- shop settings

export interface ShippingProfile {
  origin: {
    countryId: string;
    countryName: string;
    line1: string;
    line2: string | null;
    city: string;
    region: string | null;
    postalCode: string | null;
  };
  /** Days between the order and sending it. */
  handlingMinDays: number;
  handlingMaxDays: number;
  /** Used for products without their own parcel size. */
  defaultWeightGrams: number | null;
  defaultLengthMm: number | null;
  defaultWidthMm: number | null;
  defaultHeightMm: number | null;
}

/** `GET /shop/seller/shops/{id}` (the parts used here). */
export interface SellerShopDetail {
  shop: {
    id: string;
    primaryMarketCountryId: string;
    name: string;
    description: string | null;
    status: string;
    /** Null until the shop is approved, and again once a paused shop changed. */
    publishedAt: string | null;
    showOriginTown: boolean;
  };
  logoMediaId: string | null;
  logoUrl: string | null;
  coverMediaId: string | null;
  coverUrl: string | null;
  gallery: { mediaId: string; url: string | null }[];
  policies: { policyType: string; text: string; effectiveFrom: string }[];
  shippingProfile: ShippingProfile | null;
  readiness: { key: string; ok: boolean }[];
}

/** A community where buyers can look for the shop. */
export interface ShopCommunity {
  communityId: string;
  name: string;
  /** The shop's own community, shown first on its page. */
  home: boolean;
}

export interface ShippingMethod {
  id: string;
  name: string;
  methodType: string;
  currencyCode: string | null;
  rules: {
    baseRateMinor: number | null;
    perKgRateMinor: number | null;
    freeAboveMinor: number | null;
    maxWeightGrams: number | null;
    transitMinDays: number | null;
    transitMaxDays: number | null;
  };
}

export interface ShippingZone {
  id: string;
  name: string;
  countries: Place[];
  methods: ShippingMethod[];
}

/** `GET /shop/seller/shops/{id}/shipping` (the parts used here). */
export interface ShippingConfig {
  profile: ShippingProfile | null;
  zones: ShippingZone[];
  /** Whether delivery companies can give live prices here. */
  shippoAvailable: boolean;
}

// ---------------------------------------------------------------- events

/** `GET /me/events/managed` item. */
export interface ManagedEvent {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  timezone: string;
  locationName: string | null;
  status: string;
  cancelledAt: string | null;
  ticketed: boolean;
  ticketTypes: number;
  ticketsSold: number;
  ticketsTotal: number;
  /** Valid tickets, plus people who said they are going and hold none. */
  attending: number;
  onSale: boolean;
}

export interface ManagedEventPage {
  items: ManagedEvent[];
  total: number;
  upcoming: number;
  page: number;
  size: number;
}

/** `GET /events/{id}` (the parts used here). */
export interface EventDetail {
  event: {
    id: string;
    countryId: string;
    communityId: string | null;
    visibilityScope: string;
    businessAccountId: string | null;
    categoryId: string | null;
    title: string;
    description: string;
    eventMode: string;
    startsAt: string;
    endsAt: string | null;
    timezone: string;
    locationName: string | null;
    externalUrl: string | null;
    capacity: number | null;
    status: string;
    cancelledAt: string | null;
    coverMediaId: string | null;
    publicListing: boolean;
  };
  category: EventCategory | null;
  counts: EventCounts;
  canManage: boolean;
  /** No ticket can be bought right now, though some are switched on. */
  soldOut: boolean;
  communityName: string | null;
  /** Null without tickets that are switched on. */
  tickets: object | null;
  targetCommunities: { id: string; name: string }[];
}

export interface EventCounts {
  going: number;
  interested: number;
  waitlisted: number;
  attending: number;
}

export interface EventCategory {
  id: string;
  /** Null when it is used in every country. */
  countryId: string | null;
  displayName: string;
}

export interface SingleEventReport {
  tickets: DailySeries;
  going: DailySeries;
}

/** A community the signed-in person belongs to. */
export interface MyCommunity {
  communityId: string;
  communityName: string;
  destinationCountryId: string;
  /** DEFAULT for the person's own home community. */
  accessType?: string;
}

export interface TicketSettings {
  ticketed: boolean;
  currencyCode: string | null;
  /** Null while the event follows Dyaspor's default. */
  feeModel: string | null;
  effectiveFeeModel: string;
  refundPolicy: string;
  refundCutoffHours: number | null;
  allowedCurrencies: string[];
}

export interface TicketType {
  id: string;
  name: string;
  description: string | null;
  priceAmount: number;
  currencyCode: string;
  quantityTotal: number;
  quantitySold: number;
  quantityReserved: number;
  quantityAvailable: number;
  maxPerOrder: number;
  salesStartAt: string;
  salesEndAt: string;
  active: boolean;
}

/** A promo code of an event. `discountValue` is a percentage, or whole units of `currencyCode` off each ticket. */
export interface PromoCode {
  id: string;
  code: string;
  discountType: string;
  discountValue: number;
  currencyCode: string | null;
  maxUses: number | null;
  /** Orders, also those being paid right now. */
  usedCount: number;
  maxUsesPerUser: number | null;
  /** Null: every ticket. */
  applicableTicketTypeIds: string[] | null;
  validFrom: string;
  validUntil: string | null;
  active: boolean;
}

/** Amounts are in minor units. `codes`: those used at least once. `orders`: in these days; `sold` and `moneyOff`: since the code was made. */
export interface PromoCodeReport {
  currencyCode: string | null;
  exponent: number;
  tickets: DailySeries;
  moneyOff: DailySeries;
  codes: { id: string; code: string; orders: number; sold: number; moneyOff: number }[];
}

export interface TicketSummary {
  ordersPaid: number;
  ledgerByEntryType: Record<string, { credit?: number; debit?: number } | undefined>;
  payout: {
    ledgerBalance: number;
    pendingPayouts: number;
    availableBalance: number;
    minPayoutAmount: number;
    eligibleAt: string;
    eligible: boolean;
    blockedReason: string | null;
  };
}

/** What can be paid out for one event, and why not yet. */
export type EventPayout = TicketSummary["payout"];

export interface TicketOrder {
  id: string;
  orderNumber: string;
  buyerName: string | null;
  currencyCode: string;
  totalAmount: number;
  boughtAt: string;
  tickets: {
    id: string;
    ticketTypeName: string;
    status: string;
    /** What goes back for this ticket; 0 for a free one. */
    amount: number;
    /** Of its latest refund. */
    refundStatus: string | null;
  }[];
}

export interface TicketOrderPage {
  items: TicketOrder[];
  total: number;
}

export interface RefundRequest {
  orderId: string;
  orderNumber: string;
  buyerName: string | null;
  reason: string;
  requestedAt: string;
  currencyCode: string;
  amount: number;
  refundIds: string[];
  ticketTypeNames: string[];
}

export interface TicketRefundReport {
  /** Null before tickets were set up. */
  currencyCode: string | null;
  exponent: number;
  /** In minor units, by the day the money went back. */
  amount: DailySeries;
  tickets: DailySeries;
}

export interface EventPayoutRecord {
  id: string;
  netPayoutAmount: number;
  currencyCode: string;
  status: string;
  failureReason: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface EventMoney {
  eventId: string;
  title: string;
  startsAt: string;
  currencyCode: string;
  payout: EventPayout;
  payouts: EventPayoutRecord[];
}

export interface EventMoneyReport {
  currencies: { currencyCode: string; exponent: number; earned: DailySeries; paidOut: DailySeries }[];
}

/** Where event money goes; the numbers are masked. */
export interface EventPayoutAccount {
  id: string;
  payoutMethod: string;
  currencyCode: string | null;
  accountHolderName: string | null;
  bankName: string | null;
  iban: string | null;
  accountNumber: string | null;
  mobileMoneyProvider: string | null;
  mobileMoneyPhone: string | null;
  verificationStatus: string;
  /** Why it was turned down. */
  verificationNotes: string | null;
  isDefault: boolean;
}

/** What an account of one kind needs in a country. */
export interface PayoutFields {
  payoutMethod: string;
  requiredFields: string[];
  optionalFields: string[];
  fieldLabels: Record<string, unknown>;
  fieldPatterns: Record<string, unknown>;
}

export interface CurrencySeries {
  currencyCode: string;
  exponent: number;
  sales: DailySeries;
}

export interface ShopMoneyReport {
  earned: CurrencySeries[];
  paidOut: CurrencySeries[];
}

export interface ShopPayout {
  id: string;
  kind: string;
  status: string;
  /** Code of why it is on hold or failed. */
  reason: string | null;
  amount: Money;
  reversed: Money;
  sellerOrderId: string | null;
  sellerOrderNumber: string | null;
  breakdown: { orderTotal: Money; commission: Money; platformTaxMinor: number; sellerNet: Money; deductions: Money } | null;
  destinationLabel: string | null;
  createdAt: string;
  paidAt: string | null;
}

/** `GET …/earnings`, without the parts the dashboard doesn't use. */
export interface ShopEarnings {
  balances: {
    currencyCode: string;
    pending: Money;
    /** Negative when the shop owes money, such as after a refund for an order that was paid out. */
    available: Money;
    reserved: Money;
    paidOut: Money;
  }[];
  payoutHistory: ShopPayout[];
}

/** Where a shop's money goes. Numbers are masked. */
export interface ShopPayoutAccount {
  id: string;
  /** CONNECTED_ACCOUNT is one the payment company holds, set up on its own page. */
  destinationType: string;
  providerKey: string;
  providerDisplayName: string;
  displayLabel: string | null;
  currencyCode: string | null;
  verificationStatus: string;
  onboardingStatus: string;
  isDefault: boolean;
  eligibleForPayout: boolean;
  ineligibleReason: string | null;
}

/** A way to be paid that exists in the seller's country. */
export interface PayoutMethod {
  destinationType: string;
  providerKey: string;
  providerDisplayName: string;
  currencyCode: string;
}

export interface ShopPayoutSettings {
  availableMethods: PayoutMethod[];
  accounts: ShopPayoutAccount[];
  /** Days between delivery and payout. */
  holdDays: number;
}

export interface TicketSales {
  currencyCode: string | null;
  byType: {
    ticketTypeId: string;
    name: string;
    priceAmount: number;
    active: boolean;
    quantityTotal: number;
    quantitySold: number;
    grossRevenue: number;
  }[];
}

export interface Guest {
  orderId: string;
  orderNumber: string;
  name: string | null;
  ticketTypeName: string;
  tickets: number;
  checkedIn: number;
  boughtAt: string;
}

/** The totals cover everything that matches, not just this page. */
export interface GuestPage {
  items: Guest[];
  total: number;
  tickets: number;
  checkedIn: number;
  page: number;
  size: number;
}

export interface ParticipantPage {
  items: { profile: { id: string; username: string | null; displayName: string | null }; rsvpStatus: string }[];
  counts: EventCounts;
}

// ---------------------------------------------------------------- directory

/** `GET /me/businesses` item, and the `business` of `GET /businesses/{id}` (the parts used here). */
export interface DirectoryProfile {
  id: string;
  name: string;
  status: string;
  countryId: string;
  visibilityScope: string;
  businessAccountId: string | null;
  category: { id: string; name: string } | null;
  description: string;
  phone: string | null;
  email: string | null;
  websiteUrl: string | null;
  communityId: string | null;
  averageRating: number | null;
  reviewCount: number;
  canManage: boolean;
  logoMediaId: string | null;
  /** Only when one profile is read. */
  selectedCommunityIds: string[] | null;
}

export interface OpeningHours {
  /** 1 is Monday. */
  dayOfWeek: number;
  /** "09:00:00"; closing at or before the opening time means the next day. */
  openTime: string | null;
  closeTime: string | null;
  closed: boolean;
}

export interface BusinessLocation {
  id: string;
  locationName: string | null;
  phone: string | null;
  primary: boolean;
  /** Hidden from the profile when false. */
  active: boolean;
  timezone: string;
  address: {
    addressLine1: string | null;
    addressLine2: string | null;
    city: string | null;
    region: string | null;
    postalCode: string | null;
    formattedAddress: string | null;
    latitude: number | null;
    longitude: number | null;
  };
  hours: OpeningHours[];
}

export interface ProfileDetail {
  business: DirectoryProfile;
  /** The main one first. */
  locations: BusinessLocation[];
  media: { mediaId: string; role: string }[];
}

export interface Review {
  id: string;
  rating: number;
  body: string | null;
  ownerResponse: string | null;
  createdAt: string;
  reviewer: { displayName: string | null; username: string | null } | null;
}

export interface RatingSummary {
  averageRating: number | null;
  reviewCount: number;
  /** Reviews per number of stars, "1" to "5". */
  distribution: Record<string, number>;
}

// ---------------------------------------------------------------- ads (campaigns: lib/ads/types.ts)

/** `GET /ads/pricing`: what ads cost in the signed-in person's country. */
export interface AdPricing {
  rates: { chargeModel: string; rateMinor: number; currencyCode: string }[];
}

/** `GET /ads/campaigns/{id}/metrics`: one row per day, ad, place and community. */
export interface AdMetricRow {
  /** Day in the campaign's own timezone. */
  date: string;
  impressions: number;
  clicks: number;
}

/** `GET /ads/campaigns/{id}/funding` */
export interface AdFunding {
  currencyCode: string;
  amountDueMinor: number;
  minAmountMinor: number;
  maxAmountMinor: number;
  fundable: boolean;
  reason: string | null;
  methods: AdPaymentMethod[];
}

export interface AdPaymentMethod {
  providerKey: string;
  displayName: string;
  methods: string[];
  /** A transfer the person makes themselves; done in the app. */
  requiresManualVerification: boolean;
}

/** `POST /ads/campaigns/{id}/deposits` */
export interface AdCheckout {
  paymentId: string;
  status: string;
  details: { paymentUrl?: string } | null;
}

/** `GET /ads/deposits` */
export interface AdDeposit {
  paymentId: string;
  campaignId: string;
  status: string;
}

/** A community or country to show ads in. */
export interface Place {
  id: string;
  name: string;
}


/** `GET /feed/mine` (the parts used here). */
export interface OwnPost {
  sourceId: string;
  communityId: string | null;
  title: string | null;
  body: string | null;
  publishedAt: string;
}
