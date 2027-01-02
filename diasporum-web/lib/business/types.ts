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
  providerKey: string | null;
  carrierName: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  status: string;
  shippedAt: string | null;
  items: { orderItemId: string; quantity: number }[];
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
  returns: { id: string; status: string }[];
  allowedActions: string[];
  createdAt: string;
  shipBy: string | null;
  refundStatus: string | null;
  platformTaxMinor: number;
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
}

export interface TicketSettings {
  ticketed: boolean;
  currencyCode: string | null;
  /** Null while the event follows Diasporum's default. */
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
