/** Backend shapes used by the business dashboard (shop seller API and the daily reports). */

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
