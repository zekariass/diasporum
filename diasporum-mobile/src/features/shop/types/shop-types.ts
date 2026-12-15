/**
 * Shop Marketplace API types — mirrors the backend ShopModels records exactly.
 * All money is integer minor units plus an ISO currency code; formatting is done
 * by money.ts, never by the backend.
 */

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Money {
  amountMinor: number;
  currencyCode: string;
  exponent: number;
}

export interface Market {
  countryId: string;
  countryName: string;
  iso2: string;
  flagEmoji: string | null;
  marketStatus: string;
  buyerCheckoutEnabled: boolean;
  sellerOnboardingEnabled: boolean;
  shippingEnabled: boolean;
  taxEnabled: boolean;
  defaultCurrency: string;
  supportedCurrencies: string[];
  disabledReason: string | null;
}

export interface Category {
  id: string;
  parentId: string | null;
  categoryKey: string;
  name: string;
  description: string | null;
  sortOrder: number;
  hasChildren: boolean;
}

export interface AttributeOption {
  id: string;
  optionKey: string;
  displayValue: string;
  sortOrder: number;
}

export interface AttributeDefinition {
  id: string;
  categoryId: string;
  attributeKey: string;
  displayName: string;
  dataType: "TEXT" | "NUMBER" | "BOOLEAN" | "ENUM" | "DATE" | string;
  required: boolean;
  filterable: boolean;
  variantLevel: boolean;
  validationConfig: Record<string, unknown> | null;
  sortOrder: number;
  options: AttributeOption[];
}

export interface ProductCard {
  id: string;
  shopId: string;
  shopName: string;
  name: string;
  brand: string | null;
  condition: string | null;
  imageMediaId: string | null;
  imageUrl: string | null;
  price: Money;
  compareAtPrice: Money | null;
  variantSummary: string | null;
  favouriteCount: number;
  favourited: boolean;
  available: boolean;
  publishedAt: string;
  /** Can be bought now. Absent on older backends. */
  purchasable?: boolean;
  /** Why not: SELLER_NOT_PAYABLE (shop can't take orders yet) or OUT_OF_STOCK. Absent on older backends. */
  unavailableReason?: string | null;
}

export interface SearchFilters {
  marketCountryId: string;
  currencyCode?: string;
  q?: string;
  categoryId?: string;
  shopId?: string;
  conditions?: string[];
  attributes?: Record<string, string[]>;
  brand?: string;
  minPriceMinor?: number;
  maxPriceMinor?: number;
  inStockOnly?: boolean;
  sort?: string;
  /** Discovery filter only — shops that market to this community. */
  communityId?: string;
}

export interface MediaItem {
  mediaId: string;
  url: string | null;
  role: string;
  displayOrder: number;
  altText: string | null;
}

export interface SellerBadge {
  shopId: string;
  shopName: string;
  slug: string;
  logoMediaId: string | null;
  logoUrl: string | null;
  shopStatus: string;
  sellerType: string;
  sellerVerificationStatus: string;
  sellerCountryName: string | null;
  ratingAverage: number | null;
  ratingCount: number;
  sellerUserId: string | null;
  sellerBusinessAccountId: string | null;
}

export interface VariantView {
  id: string;
  label: string;
  sku: string | null;
  status: string;
  attributes: AttributeValueView[];
  price: Money;
  compareAtPrice: Money | null;
  available: boolean;
  lowStock: boolean;
}

export interface AttributeValueView {
  definitionId: string;
  attributeKey: string;
  label: string;
  optionId: string | null;
  value: string | null;
}

export interface VariantAxis {
  definitionId: string;
  attributeKey: string;
  label: string;
  options: AttributeOption[];
}

export interface MarketAvailability {
  status: string;
  purchasable: boolean;
  reason: string | null;
}

export interface ShippingSummary {
  handlingMinDays: number | null;
  handlingMaxDays: number | null;
  /** price is the listed fixed price to this market; null when it depends on
   *  weight or carrier. Absent on older backends. */
  methods: { name: string; methodType: string; shipsToMarket: boolean; price?: Money | null }[];
  /** Null unless the seller chose to show it. Absent on older backends. */
  originTown?: string | null;
}

export interface ProductDetail {
  id: string;
  shop: SellerBadge;
  category: Category;
  name: string;
  slug: string;
  description: string | null;
  brand: string | null;
  condition: string | null;
  attributes: AttributeValueView[];
  media: MediaItem[];
  variants: VariantView[];
  variantAxes: VariantAxis[];
  marketAvailability: MarketAvailability;
  policies: Record<string, string>;
  shipping: ShippingSummary;
  ratingAverage: number | null;
  ratingCount: number;
  favouriteCount: number;
  favourited: boolean;
  status: string;
  tags: string[];
  publishedAt: string | null;
}

export interface ShopDetail {
  badge: SellerBadge;
  description: string | null;
  coverMediaId: string | null;
  coverUrl: string | null;
  gallery: MediaItem[];
  policies: Record<string, string>;
  productCount: number;
  publishedAt: string | null;
  communities: ShopCommunityView[];
  /** False with `unavailableReason` SELLER_NOT_PAYABLE: visible, but orders can't be taken yet. Absent on older backends. */
  purchasable?: boolean;
  unavailableReason?: string | null;
}

/** A community the shop markets to; `home` = the shop's own community. */
export interface ShopCommunityView {
  communityId: string;
  name: string;
  slug: string;
  home: boolean;
}

/** PUT /seller/shops/{id}/communities body — ≤10 ids; home needs an active membership. */
export interface ShopCommunitiesInput {
  communityIds: string[];
  homeCommunityId: string | null;
}

export interface Review {
  id: string;
  targetId: string;
  reviewerUserId: string;
  reviewerDisplayName: string;
  rating: number;
  text: string;
  status: string;
  sellerResponse: string | null;
  respondedAt: string | null;
  createdAt: string;
  productName: string | null;
  /** Photos attached to a product review; always [] for shop reviews. */
  media: MediaItem[];
}

// ------------------------------------------------------------------ seller

export interface Seller {
  id: string;
  sellerType: string;
  ownerUserId: string | null;
  businessAccountId: string | null;
  legalCountryId: string;
  legalCountryName: string;
  legalName: string;
  displayName: string;
  status: string;
  verificationStatus: string;
  createdAt: string;
}

export interface SellerAccess {
  seller: Seller;
  role: string;
  capabilities: string[];
}

export interface PaymentAccount {
  id: string | null;
  sellerId: string;
  providerKey: string | null;
  accountType: string | null;
  onboardingStatus: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  requirementsDue: string[];
  lastSyncedAt: string | null;
}

export interface Shop {
  id: string;
  sellerId: string;
  primaryMarketCountryId: string;
  name: string;
  slug: string;
  description: string | null;
  status: string;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string | null;
  /** Product pages name the dispatch town. Absent on older backends. */
  showOriginTown?: boolean;
}

export interface SellerShop {
  id: string;
  sellerId: string;
  sellerDisplayName: string;
  sellerType: string;
  sellerStatus: string;
  name: string;
  slug: string;
  status: string;
  logoMediaId: string | null;
  logoUrl: string | null;
  primaryMarketCountryId: string;
  role: string;
  capabilities: string[];
}

export interface PolicyView {
  policyType: string;
  versionNumber: number;
  text: string;
  effectiveFrom: string;
}

export interface AddressView {
  id: string;
  countryId: string;
  countryCode: string;
  countryName: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postalCode: string | null;
  formatted: string;
}

export interface AddressInput {
  countryId: string;
  line1: string;
  line2?: string | null;
  city: string;
  region?: string | null;
  postalCode?: string | null;
}

export interface ShippingProfile {
  id: string;
  origin: AddressView;
  handlingMinDays: number;
  handlingMaxDays: number;
  defaultWeightGrams: number | null;
  defaultLengthMm: number | null;
  defaultWidthMm: number | null;
  defaultHeightMm: number | null;
}

export interface ShippingProfileInput {
  origin: AddressInput;
  handlingMinDays: number;
  handlingMaxDays: number;
  defaultWeightGrams?: number | null;
  defaultLengthMm?: number | null;
  defaultWidthMm?: number | null;
  defaultHeightMm?: number | null;
}

export interface ReadinessCheck {
  key: string;
  ok: boolean;
  message: string;
}

export interface SellerShopDetail {
  shop: Shop;
  seller: Seller;
  logoMediaId: string | null;
  logoUrl: string | null;
  coverMediaId: string | null;
  coverUrl: string | null;
  gallery: MediaItem[];
  policies: PolicyView[];
  shippingProfile: ShippingProfile | null;
  role: string;
  capabilities: string[];
  readiness: ReadinessCheck[];
}

export interface OnboardingStep {
  key: string;
  label: string;
  status: string;
  detail: string | null;
}

export interface EligibleBusiness {
  id: string;
  name: string;
  role: string;
}

export interface SellerOnboarding {
  sellers: SellerAccess[];
  eligibleBusinesses: EligibleBusiness[];
  shops: SellerShop[];
  onboardingMarkets: Market[];
  steps: OnboardingStep[];
}

export interface Dashboard {
  shopId: string;
  shopStatus: string;
  grossLast30Days: Money[];
  ordersLast30Days: number | null;
  newOrders: number;
  awaitingDispatch: number;
  lowStock: number;
  openReturns: number;
  sellerStatus: string;
  sellerVerificationStatus: string;
  /** Null when the viewer cannot see finance or the seller has no payment account. */
  paymentAccount: PaymentAccount | null;
  recentActivity: ActivityItem[];
  financeVisible: boolean;
}

export interface ActivityItem {
  type: string;
  title: string;
  at: string;
  referenceId: string | null;
}

// ------------------------------------------------------------------ catalogue editing

export interface PriceInput {
  marketCountryId: string;
  currencyCode: string;
  amountMinor: number;
  compareAtAmountMinor?: number | null;
}

export interface AttributeValueInput {
  definitionId: string;
  optionId?: string | null;
  value?: string | null;
}

export interface VariantInput {
  id?: string | null;
  label: string;
  sku?: string | null;
  barcode?: string | null;
  weightGrams?: number | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  attributes?: AttributeValueInput[];
  prices: PriceInput[];
  initialStock?: number | null;
}

export interface ProductInput {
  categoryId: string;
  name: string;
  description?: string | null;
  brand?: string | null;
  condition?: string | null;
  attributes?: Record<string, unknown>;
  tags?: string[];
  mediaIds?: string[];
  marketCountryIds: string[];
  variants: VariantInput[];
}

export interface SellerPrice {
  marketCountryId: string;
  amount: Money;
  compareAt: Money | null;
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
  attributes: AttributeValueView[];
  prices: SellerPrice[];
  onHand: number;
  available: number;
}

export interface SellerProduct {
  id: string;
  shopId: string;
  categoryId: string;
  categoryName: string;
  name: string;
  slug: string;
  description: string | null;
  brand: string | null;
  condition: string | null;
  attributes: Record<string, unknown>;
  tags: string[];
  media: MediaItem[];
  marketCountryIds: string[];
  variants: SellerVariant[];
  status: string;
  moderationRequired: boolean;
  publishedAt: string | null;
  updatedAt: string | null;
  /** Machine codes explaining why the product cannot be published (e.g. MEDIA_REQUIRED). */
  publishIssues: string[];
}

export interface SellerProductRow {
  id: string;
  name: string;
  status: string;
  imageMediaId: string | null;
  imageUrl: string | null;
  price: Money | null;
  stockOnHand: number;
  stockAvailable: number;
  updatedAt: string | null;
}

export interface InventoryLocation {
  id: string;
  name: string;
  locationType: string;
  status: string;
  address: AddressView;
}

export interface InventoryRow {
  inventoryItemId: string;
  locationId: string;
  locationName: string;
  variantId: string;
  productId: string;
  productName: string;
  variantLabel: string;
  sku: string | null;
  onHand: number;
  reserved: number;
  available: number;
  lowStockThreshold: number;
  low: boolean;
}

export interface InventoryMovement {
  id: string;
  movementType: string;
  quantityDelta: number;
  reason: string | null;
  sourceType: string | null;
  sourceId: string | null;
  createdAt: string;
}

// ------------------------------------------------------------------ cart / checkout

export interface CartItem {
  id: string;
  productId: string;
  variantId: string;
  productName: string;
  variantLabel: string;
  imageMediaId: string | null;
  imageUrl: string | null;
  quantity: number;
  unitPrice: Money;
  lineTotal: Money;
  availableQuantity: number;
  /** e.g. OUT_OF_STOCK, SELLER_NOT_PAYABLE (the shop can't take orders yet; remove it to check out). */
  issue: string | null;
}

export interface CartGroup {
  shopId: string;
  shopName: string;
  logoMediaId: string | null;
  logoUrl: string | null;
  items: CartItem[];
  subtotal: Money;
  /** Cheapest fixed-price delivery the shop lists; null when none has one.
   *  Absent on older backends. */
  deliveryFrom?: Money | null;
}

export interface Cart {
  id: string;
  marketCountryId: string;
  currencyCode: string;
  groups: CartGroup[];
  itemCount: number;
  subtotal: Money;
  hasIssues: boolean;
  otherCurrencyCarts: { currencyCode: string; itemCount: number }[];
}

export interface ShippingOption {
  optionKey: string;
  methodId: string | null;
  name: string;
  methodType: string;
  providerKey: string | null;
  amount: Money;
  estimatedMinDays: number | null;
  estimatedMaxDays: number | null;
}

export interface CheckoutLine {
  variantId: string;
  productId: string;
  productName: string;
  variantLabel: string;
  imageMediaId: string | null;
  imageUrl: string | null;
  quantity: number;
  unitPrice: Money;
  discount: Money;
  tax: Money;
  lineTotal: Money;
}

export interface CheckoutGroup {
  shopId: string;
  shopName: string;
  items: CheckoutLine[];
  subtotal: Money;
  discount: Money;
  shippingOptions: ShippingOption[];
  /** The option the backend priced this quote with (default when the buyer has not chosen). */
  selectedOptionKey: string | null;
  shipping: Money;
  tax: Money;
  total: Money;
  appliedDiscountCode: string | null;
  issues: string[];
}

export interface CheckoutTotals {
  subtotal: Money;
  discount: Money;
  shipping: Money;
  tax: Money;
  total: Money;
}

export interface CheckoutQuote {
  checkoutSessionId: string;
  marketCountryId: string;
  currencyCode: string;
  status: string;
  groups: CheckoutGroup[];
  totals: CheckoutTotals;
  taxStatus: string;
  taxProvider: string | null;
  blockingIssues: string[];
  canPlaceOrder: boolean;
  expiresAt: string;
  shippingAddress: AddressView | null;
  /**
   * Payment methods eligible for this exact checkout, decided by the backend routing engine
   * (market, buyer country, currency, amount, every seller's payout route). Render only these.
   */
  paymentMethods: PaymentMethodOption[];
  /**
   * ISO2 of the country the buyer is paying from (what decides the payment methods offered). Defaults
   * to the profile country, then the delivery country. Absent on older backends.
   */
  payerCountry?: string | null;
}

export interface PaymentMethodOption {
  /** Opaque; send back as `paymentOptionKey` when placing the order. */
  optionKey: string;
  /** e.g. CARD, APPLE_PAY, MOBILE_MONEY — display only, never used to decide availability. */
  paymentMethod: string;
  providerKey: string;
}

export interface QuoteRequest {
  marketCountryId: string;
  currencyCode?: string;
  shippingAddressId: string;
  recipientName?: string;
  phone?: string;
  shippingSelections?: Record<string, string>;
  discountCodes?: string[];
  /** ISO2 of the country the card is from; omit to let the backend default it. */
  payerCountry?: string;
}

export interface PlacedOrder {
  orderId: string;
  orderNumber: string;
  status: string;
  paymentStatus: string | null;
  paymentUrl: string | null;
  /** Provider that collects this order (e.g. STRIPE, ARIFPAY); decides how the payment page opens. */
  paymentProvider?: string | null;
  /** Start of the backend return page; the in-app payment page closes when it is reached. */
  paymentReturnUrlPrefix?: string | null;
}

// ------------------------------------------------------------------ orders

export interface OrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  total: Money;
  placedAt: string | null;
  createdAt: string;
  itemCount: number;
  sellerOrderCount: number;
  previewMediaIds: string[];
  previewImageUrls: string[];
}

export interface TrackingEvent {
  eventCode: string;
  description: string;
  location: string | null;
  occurredAt: string;
}

export interface PackageView {
  id: string;
  packageNumber: number;
  weightGrams: number;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  labelStatus: string | null;
  labelCarrier: string | null;
  labelService: string | null;
  labelAvailable: boolean;
}

export interface ShipmentItemView {
  orderItemId: string;
  productName: string;
  quantity: number;
}

export interface Shipment {
  id: string;
  sellerOrderId: string;
  shipmentType: string;
  providerKey: string | null;
  carrierName: string | null;
  serviceName: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  status: string;
  shippedAt: string | null;
  deliveredAt: string | null;
  items: ShipmentItemView[];
  packages: PackageView[];
  events: TrackingEvent[];
}

export interface OrderItemView {
  id: string;
  sellerOrderId: string;
  productId: string;
  variantId: string;
  productName: string;
  variantLabel: string;
  condition: string | null;
  quantity: number;
  unitPrice: Money;
  discount: Money;
  tax: Money;
  lineTotal: Money;
  imageMediaId: string | null;
  imageUrl: string | null;
  reviewed: boolean;
  /** Units that can still be returned (never includes cancelled units). */
  returnableQuantity: number;
  /**
   * Units in a dispatched shipment (a purchased label or a seller-managed parcel handed over). Label-pending,
   * failed, lost, returned-to-sender and cancelled shipments do not count.
   */
  shippedQuantity: number;
  /** Units cancelled because the seller did not ship by the ship-by date. */
  cancelledQuantity: number;
}

/**
 * Refund state of a seller order. The fulfilment `status` is never PARTIALLY_REFUNDED / REFUNDED any more
 * (older payloads may still carry them, so the display stays tolerant).
 */
export type RefundStatus = "NONE" | "PARTIALLY_REFUNDED" | "REFUNDED";

export interface RefundView {
  id: string;
  amount: Money;
  status: string;
  reason: string | null;
  createdAt: string;
}

export interface ReturnItemView {
  orderItemId: string;
  productName: string;
  quantity: number;
  requestedResolution: string;
  reasonCode: string;
}

export interface ReturnRequestView {
  id: string;
  orderId: string;
  sellerOrderId: string;
  sellerOrderNumber: string;
  shopId: string;
  shopName: string;
  reasonCode: string;
  description: string | null;
  status: string;
  decisionReason: string | null;
  requestedAt: string;
  decidedAt: string | null;
  items: ReturnItemView[];
  mediaIds: string[];
  refunds: RefundView[];
  customerDisplayName: string | null;
}

export interface SellerOrderView {
  id: string;
  sellerOrderNumber: string;
  shopId: string;
  shopName: string;
  shopLogoMediaId: string | null;
  shopLogoUrl: string | null;
  status: string;
  items: OrderItemView[];
  subtotal: Money;
  discount: Money;
  shipping: Money;
  tax: Money;
  total: Money;
  shippingMethodName: string | null;
  shipments: Shipment[];
  returns: ReturnRequestView[];
  refunds: RefundView[];
  canRequestReturn: boolean;
  /** True while the buyer may confirm receipt of this seller order. */
  canConfirmDelivery: boolean;
  canReviewShop: boolean;
  shopReviewed: boolean;
  sellerUserId: string | null;
  sellerBusinessAccountId: string | null;
  createdAt: string;
  /** True while the buyer may open a case with the marketplace about this seller order. */
  canOpenCase: boolean;
  /** The buyer's currently open case on this seller order, if any. */
  openCaseId: string | null;
  /** ISO instant the seller must ship by; null for orders without a deadline (unpaid, or already closed out). */
  shipBy: string | null;
  /** True once the ship-by date has passed and some items are still undispatched: the buyer may cancel them. */
  canCancelUnshipped: boolean;
  refundStatus: RefundStatus;
}

// ------------------------------------------------------------------ buyer cases

export type CaseReasonCode =
  | "NOT_RECEIVED"
  | "NOT_AS_DESCRIBED"
  | "DAMAGED"
  | "RETURN_REFUSED"
  | "OTHER";

/** NEEDS_RESPONSE (waiting for the seller until sellerResponseDueAt), UNDER_REVIEW, CLOSED. */
export type CaseStatus = "NEEDS_RESPONSE" | "UNDER_REVIEW" | "CLOSED";

/** Set once a case is CLOSED. */
export type CaseResolution = "REFUNDED" | "DECLINED" | "WITHDRAWN";

/** A buyer case (marketplace dispute) on one seller order — mirrors ShopModels.BuyerCaseView. */
export interface BuyerCaseView {
  id: string;
  orderId: string;
  sellerOrderId: string;
  sellerOrderNumber: string;
  shopId: string;
  shopName: string;
  reasonCode: string;
  buyerStatement: string | null;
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

export interface OpenCaseInput {
  reasonCode: CaseReasonCode;
  statement: string;
}

export interface OrderAddress {
  recipientName: string | null;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postalCode: string | null;
  countryCode: string;
  phone: string | null;
}

export interface OrderDetail {
  id: string;
  orderNumber: string;
  status: string;
  totals: CheckoutTotals;
  placedAt: string | null;
  createdAt: string;
  paymentStatus: string | null;
  paymentFailure: string | null;
  paymentUrl: string | null;
  shippingAddress: OrderAddress | null;
  sellerOrders: SellerOrderView[];
  /** Provider that collects this order (e.g. STRIPE, ARIFPAY). */
  paymentProvider?: string | null;
  /** Start of the backend return page, for the in-app payment page. */
  paymentReturnUrlPrefix?: string | null;
}

// ------------------------------------------------------------------ seller orders

export interface SellerOrderSummary {
  id: string;
  sellerOrderNumber: string;
  status: string;
  subtotal: Money;
  total: Money;
  itemCount: number;
  customerDisplayName: string;
  createdAt: string;
  /** ISO instant the order must be shipped by; null when there is no deadline. */
  shipBy: string | null;
  refundStatus: RefundStatus;
}

export interface SellerOrderDetail {
  id: string;
  orderId: string;
  sellerOrderNumber: string;
  status: string;
  items: OrderItemView[];
  subtotal: Money;
  discount: Money;
  shipping: Money;
  tax: Money;
  /** Null when !financeVisible. */
  commission: Money | null;
  /** Null when !financeVisible. */
  sellerNet: Money | null;
  financeVisible: boolean;
  shippingMethodName: string | null;
  shippingAddress: OrderAddress | null;
  customerDisplayName: string;
  customerUserId: string;
  shipments: Shipment[];
  returns: ReturnRequestView[];
  allowedActions: string[];
  createdAt: string;
  shipBy: string | null;
  refundStatus: RefundStatus;
  /** Tax collected and kept by Diasporum as the liable party (0 when the seller is; absent on older backends). */
  platformTaxMinor?: number;
}

export interface ShipmentLineInput {
  orderItemId: string;
  quantity: number;
}

export interface PackageInput {
  weightGrams: number;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
}

export interface ShipmentInput {
  mode: string;
  items: ShipmentLineInput[];
  packages: PackageInput[];
  carrierName?: string | null;
  serviceName?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  inventoryLocationId?: string | null;
}

export interface RateView {
  rateId: string;
  providerKey: string;
  carrierName: string;
  serviceName: string;
  amount: Money;
  estimatedDays: number | null;
}

// ------------------------------------------------------------------ shipping config

export interface ShippingRules {
  baseRateMinor?: number | null;
  perKgRateMinor?: number | null;
  freeAboveMinor?: number | null;
  maxWeightGrams?: number | null;
  transitMinDays?: number | null;
  transitMaxDays?: number | null;
}

export interface ShippingMethodView {
  id: string;
  zoneId: string;
  name: string;
  methodType: string;
  currencyCode: string | null;
  status: string;
  rules: ShippingRules;
}

export interface ZoneCountry {
  id: string;
  name: string;
  iso2: string;
}

export interface ShippingZoneView {
  id: string;
  name: string;
  status: string;
  countries: ZoneCountry[];
  methods: ShippingMethodView[];
}

export interface ShippingConfig {
  profile: ShippingProfile | null;
  zones: ShippingZoneView[];
  shippoAvailable: boolean;
}

export interface ShippingMethodInput {
  name: string;
  methodType: string;
  currencyCode?: string | null;
  rules?: ShippingRules;
}

// ------------------------------------------------------------------ discounts / earnings

export interface DiscountCode {
  id: string;
  shopId: string;
  code: string;
  /** PERCENTAGE | FIXED_AMOUNT | FREE_SHIPPING. */
  discountType: string;
  /** Percent for PERCENTAGE, currency minor units for FIXED_AMOUNT, null for FREE_SHIPPING. */
  discountValue: number | null;
  currencyCode: string | null;
  minimumOrderAmountMinor: number | null;
  totalUsageLimit: number | null;
  perUserUsageLimit: number | null;
  startsAt: string | null;
  endsAt: string | null;
  status: string;
  redemptionCount: number;
}

export interface DiscountCodeInput {
  code: string;
  discountType: string;
  /** Omitted/null for FREE_SHIPPING (the backend rejects a value there). */
  discountValue: number | null;
  currencyCode?: string | null;
  minimumOrderAmountMinor?: number | null;
  totalUsageLimit?: number | null;
  perUserUsageLimit?: number | null;
  startsAt?: string | null;
  endsAt?: string | null;
}

export interface TransferView {
  id: string;
  sellerOrderId: string;
  sellerOrderNumber: string;
  gross: Money;
  commission: Money;
  transferAmount: Money;
  reversed: Money;
  status: string;
  failureCode: string | null;
  transferredAt: string | null;
  createdAt: string;
}

export interface PayoutView {
  id: string;
  amount: Money;
  status: string;
  arrivalDate: string | null;
  paidAt: string | null;
  failedAt: string | null;
  failureCode: string | null;
  createdAt: string;
}

export interface EarningsTotals {
  currencyCode: string;
  grossSales: Money;
  commission: Money;
  refunds: Money;
  sellerNet: Money;
  pendingTransfers: Money;
  transferred: Money;
  reversed: Money;
  paidOut: Money;
  /** All tax collected on the shop's orders (grossSales excludes it). */
  tax?: Money;
  /** The part of `tax` the platform collected and keeps as the liable party. */
  platformTax?: Money;
}

export interface Earnings {
  shopId: string;
  sellerId: string;
  totals: EarningsTotals[];
  transfers: TransferView[];
  payouts: PayoutView[];
  paymentAccount: PaymentAccount | null;
  /** Ledger buckets per currency — the source of truth for "what can be paid out". */
  balances: LedgerBalance[];
  /** Released earnings that cannot be paid out yet, with the backend's reason code. */
  blockedPayouts: BlockedPayout[];
  /** Every payout to the seller, newest first (absent on older backends). */
  payoutHistory?: SellerPayoutItem[];
}

/**
 * ORDER_PAYOUT: one order's earnings. BALANCE_PAYOUT: the seller's available balance (seller-wide).
 * MANUAL_PAYOUT: paid by Diasporum's finance team to registered bank / mobile money details.
 */
export type SellerPayoutKind = "ORDER_PAYOUT" | "BALANCE_PAYOUT" | "MANUAL_PAYOUT";

/** Seller-facing payout status; `reason` is a code for BLOCKED and FAILED only (never shown as is). */
export type SellerPayoutStatus = "BLOCKED" | "PENDING" | "PROCESSING" | "AWAITING_MANUAL_PAYMENT" | "PAID"
  | "PARTIALLY_REVERSED" | "REVERSED" | "FAILED" | "CANCELLED";

/**
 * How an order payout comes from what the buyer paid: orderTotal − commission − platformTaxMinor =
 * sellerNet; sellerNet − deductions (refunds, disputes, earlier debts) = the payout amount.
 */
export interface PayoutBreakdown {
  orderTotal: Money;
  commission: Money;
  /** Tax collected and kept by Diasporum because it is the liable party (0 when the seller is). */
  platformTaxMinor: number;
  sellerNet: Money;
  deductions: Money;
}

export interface SellerPayoutItem {
  id: string;
  kind: SellerPayoutKind | string;
  status: SellerPayoutStatus | string;
  reason: string | null;
  amount: Money;
  /** Taken back after it was paid (refunds or disputes). */
  reversed: Money;
  sellerOrderId: string | null;
  sellerOrderNumber: string | null;
  /** Set for payouts of one order. */
  breakdown: PayoutBreakdown | null;
  /** Masked destination, e.g. "Dashen Bank ****6789". */
  destinationLabel: string | null;
  createdAt: string;
  paidAt: string | null;
  updatedAt: string | null;
}

export interface LedgerBalance {
  currencyCode: string;
  /** Held until delivery + the market's hold period. */
  pending: Money;
  /** Releasable; negative means the seller owes the platform (refund after payout). */
  available: Money;
  /** In an in-flight payout. */
  reserved: Money;
  paidOut: Money;
}

export interface BlockedPayout {
  id: string;
  amount: Money;
  reason: string;
  createdAt: string;
}

export interface PayoutMethod {
  destinationType: "CONNECTED_ACCOUNT" | "BANK_ACCOUNT" | "MOBILE_MONEY" | string;
  providerKey: string;
  providerDisplayName: string;
  currencyCode: string;
}

/**
 * POST /seller/shops/{id}/payout-accounts. The manual rail (`providerKey` MANUAL_PAYOUT) carries the
 * bank or mobile money details; other rails send only the first three fields.
 */
export interface RegisterPayoutAccountInput {
  destinationType: string;
  providerKey: string;
  currencyCode: string;
  bankName?: string;
  accountHolderName?: string;
  accountNumber?: string;
  mobileMoneyNumber?: string;
}

export interface PayoutAccount {
  id: string;
  destinationType: string;
  providerKey: string;
  providerDisplayName: string;
  currencyCode: string | null;
  displayLabel: string | null;
  verificationStatus: string;
  onboardingStatus: string;
  isDefault: boolean;
  eligibleForPayout: boolean;
  ineligibleReason: string | null;
  createdAt: string;
}

export interface PayoutSettings {
  /** Only methods with an active route, enabled capability and implemented adapter for the seller's verified country. */
  availableMethods: PayoutMethod[];
  accounts: PayoutAccount[];
  sellerInitiatedPayouts: boolean;
  holdDays: number;
}

export interface OnboardingLink {
  url: string;
  expiresAt: string;
}

// ------------------------------------------------------------------ returns / reports

export type ReturnResolution = "REFUND" | "REPLACEMENT" | "EXCHANGE";

export interface ReturnRequestInput {
  reasonCode: string;
  description?: string;
  items: { orderItemId: string; quantity: number; resolution: ReturnResolution }[];
  mediaIds?: string[];
}

export interface ReportInput {
  reason: string;
  details?: string;
}

export interface ReportCreated {
  reportId: string;
}

/** Messaging conversation context types that belong to the shop marketplace
 * inbox (buyer↔seller chats about shops, products and orders). Matches
 * ConversationContextType in messaging-types. */
export const SHOP_CONTEXT_TYPES = new Set(["SHOP", "SHOP_PRODUCT", "SHOP_ORDER"]);
