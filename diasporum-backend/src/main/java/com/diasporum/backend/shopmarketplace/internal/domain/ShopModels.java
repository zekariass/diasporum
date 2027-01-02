package com.diasporum.backend.shopmarketplace.internal.domain;

import java.time.Instant;
import java.util.Currency;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Shop Marketplace domain/view records. Amounts are integer currency minor units. */
public final class ShopModels {
    private ShopModels() {
    }

    /** A monetary amount with its ISO 4217 code and minor-unit exponent. */
    public record Money(long amountMinor, String currencyCode, int exponent) {
        public static Money of(long amountMinor, String currencyCode) {
            return new Money(amountMinor, currencyCode, exponent(currencyCode));
        }

        public static int exponent(String currencyCode) {
            try {
                int digits = Currency.getInstance(currencyCode).getDefaultFractionDigits();
                return Math.max(digits, 0);
            } catch (IllegalArgumentException e) {
                return 2;
            }
        }
    }

    public record Page<T>(List<T> items, String nextCursor) {
    }

    // ------------------------------------------------------------------ markets

    public record Market(UUID countryId, String countryName, String iso2, String flagEmoji,
            String marketStatus, boolean buyerCheckoutEnabled, boolean sellerOnboardingEnabled,
            boolean shippingEnabled, boolean taxEnabled, String defaultCurrency,
            List<String> supportedCurrencies, String disabledReason) {
    }

    // ------------------------------------------------------------------ catalogue

    public record Category(UUID id, UUID parentId, String categoryKey, String name,
            String description, int sortOrder, boolean hasChildren) {
    }

    public record AttributeOption(UUID id, String optionKey, String displayValue, int sortOrder) {
    }

    public record AttributeDefinition(UUID id, UUID categoryId, String attributeKey,
            String displayName, String dataType, boolean required, boolean filterable,
            boolean variantLevel, Map<String, Object> validationConfig, int sortOrder,
            List<AttributeOption> options) {
    }

    /**
     * {@code purchasable} = can be bought now; {@code unavailableReason} says why not
     * ({@code SELLER_NOT_PAYABLE}: the shop's seller cannot be paid yet, {@code OUT_OF_STOCK}).
     */
    public record ProductCard(UUID id, UUID shopId, String shopName, String name, String brand,
            String condition, UUID imageMediaId, String imageUrl, Money price, Money compareAtPrice,
            String variantSummary, long favouriteCount, boolean favourited, boolean available,
            Instant publishedAt, boolean purchasable, String unavailableReason) {
        public ProductCard(UUID id, UUID shopId, String shopName, String name, String brand, String condition,
                UUID imageMediaId, String imageUrl, Money price, Money compareAtPrice, String variantSummary,
                long favouriteCount, boolean favourited, boolean available, Instant publishedAt) {
            this(id, shopId, shopName, name, brand, condition, imageMediaId, imageUrl, price, compareAtPrice,
                    variantSummary, favouriteCount, favourited, available, publishedAt, available,
                    available ? null : "OUT_OF_STOCK");
        }

        /** The same card for a shop whose seller can ({@code true}) or cannot be paid. */
        public ProductCard withSellerPayable(boolean payable) {
            return payable ? this : new ProductCard(id, shopId, shopName, name, brand, condition, imageMediaId,
                    imageUrl, price, compareAtPrice, variantSummary, favouriteCount, favourited, available,
                    publishedAt, false, "SELLER_NOT_PAYABLE");
        }
    }

    public record SearchFilters(UUID marketCountryId, String currencyCode, String q, UUID categoryId,
            UUID shopId, List<String> conditions, String brand, Long minPriceMinor, Long maxPriceMinor,
            Map<String, List<String>> attributeOptions, boolean inStockOnly, String sort, UUID communityId) {
    }

    public record MediaItem(UUID mediaId, String url, String role, int displayOrder, String altText) {
    }

    public record AttributeValueView(UUID definitionId, String attributeKey, String label,
            UUID optionId, String value) {
    }

    public record VariantView(UUID id, String label, String sku, String status,
            List<AttributeValueView> attributes, Money price, Money compareAtPrice,
            boolean available, boolean lowStock) {
    }

    public record VariantAxis(UUID definitionId, String attributeKey, String label,
            List<AttributeOption> options) {
    }

    public record SellerBadge(UUID shopId, String shopName, String slug, UUID logoMediaId,
            String logoUrl, String shopStatus, String sellerType, String sellerVerificationStatus,
            String sellerCountryName, Double ratingAverage, long ratingCount,
            UUID sellerUserId, UUID sellerBusinessAccountId) {
    }

    /** price is the listed fixed price to this market; null when it depends on weight, carrier or
     *  currency, or the method does not ship there. */
    public record ShippingMethodSummary(String name, String methodType, boolean shipsToMarket, Money price) {
    }

    /** originTown is null unless the seller chose to show it. */
    public record ShippingSummary(Integer handlingMinDays, Integer handlingMaxDays,
            List<ShippingMethodSummary> methods, String originTown) {
    }

    public record MarketAvailability(String status, boolean purchasable, String reason) {
    }

    public record ProductDetail(UUID id, SellerBadge shop, Category category, String name,
            String slug, String description, String brand, String condition,
            List<AttributeValueView> attributes, List<MediaItem> media, List<VariantView> variants,
            List<VariantAxis> variantAxes, MarketAvailability marketAvailability,
            Map<String, String> policies, ShippingSummary shipping, Double ratingAverage,
            long ratingCount, long favouriteCount, boolean favourited, String status,
            List<String> tags, Instant publishedAt) {
    }

    /** {@code purchasable} false with {@code unavailableReason} SELLER_NOT_PAYABLE: visible, not buyable yet. */
    public record ShopDetail(SellerBadge badge, String description, UUID coverMediaId,
            String coverUrl, List<MediaItem> gallery, Map<String, String> policies,
            long productCount, Instant publishedAt, List<ShopCommunityView> communities,
            boolean purchasable, String unavailableReason) {
    }

    /** A community the shop markets to; {@code home} = the shop's own community. */
    public record ShopCommunityView(UUID communityId, String name, String slug, boolean home) {
    }

    public record Review(UUID id, UUID targetId, UUID reviewerUserId, String reviewerDisplayName,
            int rating, String text, String status, String sellerResponse, Instant respondedAt,
            Instant createdAt, String productName, List<MediaItem> media) {
    }

    // ------------------------------------------------------------------ sellers / shops

    public record Seller(UUID id, String sellerType, UUID ownerUserId, UUID businessAccountId,
            UUID legalCountryId, String legalCountryName, String legalName, String displayName,
            String status, String verificationStatus, Instant createdAt) {
    }

    public record SellerAccess(Seller seller, String role, List<String> capabilities) {
    }

    public record PaymentAccount(UUID id, UUID sellerId, String providerKey, String accountType,
            String onboardingStatus, boolean chargesEnabled, boolean payoutsEnabled,
            boolean detailsSubmitted, List<String> requirementsDue, Instant lastSyncedAt) {
    }

    public record Shop(UUID id, UUID sellerId, UUID primaryMarketCountryId, String name, String slug,
            String description, String status, Instant publishedAt, Instant createdAt,
            Instant updatedAt, boolean showOriginTown) {
    }

    public record SellerShop(UUID id, UUID sellerId, String sellerDisplayName, String sellerType,
            String sellerStatus, String name, String slug, String status, UUID logoMediaId,
            String logoUrl, UUID primaryMarketCountryId, String role, List<String> capabilities) {
    }

    public record PolicyView(String policyType, int versionNumber, String text, Instant effectiveFrom) {
    }

    public record AddressView(UUID id, UUID countryId, String countryCode, String countryName,
            String line1, String line2, String city, String region, String postalCode,
            String formatted) {
    }

    public record AddressInput(UUID countryId, String line1, String line2, String city,
            String region, String postalCode) {
    }

    public record ShippingProfile(UUID id, AddressView origin, int handlingMinDays,
            int handlingMaxDays, Integer defaultWeightGrams, Integer defaultLengthMm,
            Integer defaultWidthMm, Integer defaultHeightMm) {
    }

    public record ShippingProfileInput(AddressInput origin, int handlingMinDays, int handlingMaxDays,
            Integer defaultWeightGrams, Integer defaultLengthMm, Integer defaultWidthMm,
            Integer defaultHeightMm) {
    }

    public record ReadinessCheck(String key, boolean ok, String message) {
    }

    public record SellerShopDetail(Shop shop, Seller seller, UUID logoMediaId, String logoUrl,
            UUID coverMediaId, String coverUrl, List<MediaItem> gallery, List<PolicyView> policies,
            ShippingProfile shippingProfile, String role, List<String> capabilities,
            List<ReadinessCheck> readiness) {
    }

    public record OnboardingStep(String key, String label, String status, String detail) {
    }

    public record EligibleBusiness(UUID id, String name, String role) {
    }

    public record SellerOnboarding(List<SellerAccess> sellers, List<EligibleBusiness> eligibleBusinesses,
            List<SellerShop> shops, List<Market> onboardingMarkets, List<OnboardingStep> steps) {
    }

    public record Dashboard(UUID shopId, String shopStatus, List<Money> grossLast30Days,
            Long ordersLast30Days, long newOrders, long awaitingDispatch, long lowStock,
            long openReturns, long unansweredReviews, String sellerStatus, String sellerVerificationStatus,
            PaymentAccount paymentAccount, List<ActivityItem> recentActivity, boolean financeVisible) {
    }

    public record ActivityItem(String type, String title, Instant at, UUID referenceId) {
    }

    // ------------------------------------------------------------------ seller catalogue

    public record PriceInput(UUID marketCountryId, String currencyCode, long amountMinor,
            Long compareAtAmountMinor) {
    }

    public record AttributeValueInput(UUID definitionId, UUID optionId, String value) {
    }

    public record VariantInput(UUID id, String label, String sku, String barcode, Integer weightGrams,
            Integer lengthMm, Integer widthMm, Integer heightMm, List<AttributeValueInput> attributes,
            List<PriceInput> prices, Integer initialStock) {
    }

    public record ProductInput(UUID categoryId, String name, String description, String brand,
            String condition, Map<String, Object> attributes, List<String> tags, List<UUID> mediaIds,
            List<UUID> marketCountryIds, List<VariantInput> variants) {
    }

    public record SellerPrice(UUID marketCountryId, Money amount, Money compareAt) {
    }

    public record SellerVariant(UUID id, String label, String sku, String barcode, Integer weightGrams,
            Integer lengthMm, Integer widthMm, Integer heightMm, String status,
            List<AttributeValueView> attributes, List<SellerPrice> prices, int onHand,
            int available) {
    }

    public record SellerProduct(UUID id, UUID shopId, UUID categoryId, String categoryName,
            String name, String slug, String description, String brand, String condition,
            Map<String, Object> attributes, List<String> tags, List<MediaItem> media,
            List<UUID> marketCountryIds, List<SellerVariant> variants, String status,
            boolean moderationRequired, Instant publishedAt, Instant updatedAt,
            List<String> publishIssues) {
    }

    public record SellerProductRow(UUID id, String name, String status, UUID imageMediaId,
            String imageUrl, Money price, int stockOnHand, int stockAvailable, Instant updatedAt,
            String categoryName, boolean lowStock) {
    }

    /** {@code byStatus} leaves out statuses without products; {@code lowStock} counts what the seller still sells. */
    public record ProductCounts(long total, long lowStock, Map<String, Long> byStatus) {
    }

    // ------------------------------------------------------------------ inventory

    public record InventoryLocation(UUID id, String name, String locationType, String status,
            AddressView address) {
    }

    public record InventoryRow(UUID inventoryItemId, UUID locationId, String locationName,
            UUID variantId, UUID productId, String productName, String variantLabel, String sku,
            int onHand, int reserved, int available, int lowStockThreshold, boolean low) {
    }

    public record InventoryMovement(UUID id, String movementType, int quantityDelta, String reason,
            String sourceType, UUID sourceId, Instant createdAt) {
    }

    // ------------------------------------------------------------------ cart / wishlist

    public record CartItem(UUID id, UUID productId, UUID variantId, String productName,
            String variantLabel, UUID imageMediaId, String imageUrl, int quantity, Money unitPrice,
            Money lineTotal, int availableQuantity, String issue) {
    }

    /** deliveryFrom is the cheapest fixed-price delivery this shop lists for the market, null when
     *  none has a fixed price. Checkout quotes the amount actually charged. */
    public record CartGroup(UUID shopId, String shopName, UUID logoMediaId, String logoUrl,
            List<CartItem> items, Money subtotal, Money deliveryFrom) {
    }

    public record CurrencyCount(String currencyCode, int itemCount) {
    }

    public record Cart(UUID id, UUID marketCountryId, String currencyCode, List<CartGroup> groups,
            int itemCount, Money subtotal, boolean hasIssues, List<CurrencyCount> otherCurrencyCarts) {
    }

    // ------------------------------------------------------------------ checkout

    public record ShippingOption(String optionKey, UUID methodId, String name, String methodType,
            String providerKey, Money amount, Integer estimatedMinDays, Integer estimatedMaxDays) {
    }

    public record CheckoutLine(UUID variantId, UUID productId, String productName, String variantLabel,
            UUID imageMediaId, String imageUrl, int quantity, Money unitPrice, Money discount,
            Money tax, Money lineTotal) {
    }

    public record CheckoutGroup(UUID shopId, String shopName, List<CheckoutLine> items, Money subtotal,
            Money discount, List<ShippingOption> shippingOptions, String selectedOptionKey,
            Money shipping, Money tax, Money total, String appliedDiscountCode, List<String> issues) {
    }

    public record CheckoutTotals(Money subtotal, Money discount, Money shipping, Money tax, Money total) {
    }

    public record CheckoutQuote(UUID checkoutSessionId, UUID marketCountryId, String currencyCode,
            String status, List<CheckoutGroup> groups, CheckoutTotals totals, String taxStatus,
            String taxProvider, List<String> blockingIssues, boolean canPlaceOrder, Instant expiresAt,
            AddressView shippingAddress, List<PaymentMethodOption> paymentMethods, String payerCountry) {
    }

    /**
     * A buyer payment method that is eligible for this exact checkout (market, buyer country,
     * currency, amount, every seller's payout route and cross-border corridor). The client
     * renders only these and sends {@code optionKey} back when placing the order.
     */
    public record PaymentMethodOption(String optionKey, String paymentMethod, String providerKey) {
    }

    /** Optional body of POST /checkout/{sessionId}/place. */
    public record PlaceOrderRequest(String paymentOptionKey, String payerCountry) {
        public PlaceOrderRequest(String paymentOptionKey) {
            this(paymentOptionKey, null);
        }
    }

    /**
     * {@code payerCountry} (optional ISO2) is the country the buyer pays from, which decides the
     * payment methods offered; it may differ from the delivery country (a diaspora member in GB
     * paying for delivery in ET). The delivery address must still be in the market.
     */
    public record QuoteRequest(UUID marketCountryId, String currencyCode, UUID shippingAddressId,
            String recipientName, String phone, Map<UUID, String> shippingSelections,
            List<String> discountCodes, String payerCountry) {
        public QuoteRequest(UUID marketCountryId, String currencyCode, UUID shippingAddressId, String recipientName,
                String phone, Map<UUID, String> shippingSelections, List<String> discountCodes) {
            this(marketCountryId, currencyCode, shippingAddressId, recipientName, phone, shippingSelections,
                    discountCodes, null);
        }
    }

    /**
     * @param paymentProvider provider collecting the payment (e.g. STRIPE, ARIFPAY)
     * @param paymentReturnUrlPrefix where the hosted page sends the buyer back; an app showing the page
     *     in a WebView closes it on reaching this address, then reloads the order
     */
    public record PlacedOrder(UUID orderId, String orderNumber, String status, String paymentStatus,
            String paymentUrl, String paymentProvider, String paymentReturnUrlPrefix) {

        public PlacedOrder(UUID orderId, String orderNumber, String status, String paymentStatus, String paymentUrl) {
            this(orderId, orderNumber, status, paymentStatus, paymentUrl, null, null);
        }
    }

    // ------------------------------------------------------------------ orders

    public record OrderSummary(UUID id, String orderNumber, String status, Money total,
            Instant placedAt, Instant createdAt, int itemCount, int sellerOrderCount,
            List<UUID> previewMediaIds, List<String> previewImageUrls) {
    }

    public record TrackingEvent(String eventCode, String description, String location, Instant occurredAt) {
    }

    public record PackageView(UUID id, int packageNumber, int weightGrams, int lengthMm, int widthMm,
            int heightMm, String labelStatus, String labelCarrier, String labelService,
            boolean labelAvailable) {
    }

    public record ShipmentItemView(UUID orderItemId, String productName, int quantity) {
    }

    public record Shipment(UUID id, UUID sellerOrderId, String shipmentType, String providerKey,
            String carrierName, String serviceName, String trackingNumber, String trackingUrl,
            String status, Instant shippedAt, Instant deliveredAt, List<ShipmentItemView> items,
            List<PackageView> packages, List<TrackingEvent> events) {
    }

    public record OrderItemView(UUID id, UUID sellerOrderId, UUID productId, UUID variantId,
            String productName, String variantLabel, String condition, int quantity, Money unitPrice,
            Money discount, Money tax, Money lineTotal, UUID imageMediaId, String imageUrl,
            boolean reviewed, int returnableQuantity, int shippedQuantity, int cancelledQuantity) {
    }

    public record RefundView(UUID id, Money amount, String status, String reason, Instant createdAt) {
    }

    public record ReturnItemView(UUID orderItemId, String productName, int quantity,
            String requestedResolution, String reasonCode) {
    }

    public record ReturnRequestView(UUID id, UUID sellerOrderId, String sellerOrderNumber, UUID shopId,
            String shopName, String reasonCode, String description, String status, String decisionReason,
            Instant requestedAt, Instant decidedAt, List<ReturnItemView> items, List<UUID> mediaIds,
            List<RefundView> refunds, String customerDisplayName, UUID orderId) {
    }

    public record SellerOrderView(UUID id, String sellerOrderNumber, UUID shopId, String shopName,
            UUID shopLogoMediaId, String shopLogoUrl, String status, List<OrderItemView> items,
            Money subtotal, Money discount, Money shipping, Money tax, Money total,
            String shippingMethodName, List<Shipment> shipments, List<ReturnRequestView> returns,
            List<RefundView> refunds, boolean canRequestReturn, boolean canReviewShop,
            boolean shopReviewed, UUID sellerUserId, UUID sellerBusinessAccountId, Instant createdAt,
            boolean canConfirmDelivery, boolean canOpenCase, UUID openCaseId, Instant shipBy,
            boolean canCancelUnshipped, String refundStatus) {
    }

    /**
     * A buyer case (BUYER_SELLER_CASE dispute) on one seller order. Status: NEEDS_RESPONSE (waiting
     * for the seller until {@code sellerResponseDueAt}), UNDER_REVIEW, CLOSED. Resolution once
     * closed: REFUNDED, DECLINED or WITHDRAWN.
     */
    public record BuyerCaseView(UUID id, UUID orderId, UUID sellerOrderId, String sellerOrderNumber,
            UUID shopId, String shopName, String reasonCode, String buyerStatement, String sellerResponse,
            Instant sellerRespondedAt, Instant sellerResponseDueAt, String status, String resolution,
            String resolutionNote, Money refunded, Money disputedAmount, Instant createdAt,
            Instant resolvedAt, String customerDisplayName) {

        public BuyerCaseView withCustomer(String name) {
            return new BuyerCaseView(id, orderId, sellerOrderId, sellerOrderNumber, shopId, shopName, reasonCode,
                    buyerStatement, sellerResponse, sellerRespondedAt, sellerResponseDueAt, status, resolution,
                    resolutionNote, refunded, disputedAmount, createdAt, resolvedAt, name);
        }
    }

    public record OrderAddress(String recipientName, String line1, String line2, String city,
            String region, String postalCode, String countryCode, String phone) {
    }

    /** {@code paymentProvider}/{@code paymentReturnUrlPrefix}: as in {@link PlacedOrder}. */
    public record OrderDetail(UUID id, String orderNumber, String status, CheckoutTotals totals,
            Instant placedAt, Instant createdAt, String paymentStatus, String paymentFailure,
            String paymentUrl, OrderAddress shippingAddress, List<SellerOrderView> sellerOrders,
            String paymentProvider, String paymentReturnUrlPrefix) {

        public OrderDetail(UUID id, String orderNumber, String status, CheckoutTotals totals, Instant placedAt,
                Instant createdAt, String paymentStatus, String paymentFailure, String paymentUrl,
                OrderAddress shippingAddress, List<SellerOrderView> sellerOrders) {
            this(id, orderNumber, status, totals, placedAt, createdAt, paymentStatus, paymentFailure, paymentUrl,
                    shippingAddress, sellerOrders, null, null);
        }
    }

    // ------------------------------------------------------------------ seller orders

    public record SellerOrderSummary(UUID id, String sellerOrderNumber, String status, Money subtotal,
            Money total, int itemCount, String customerDisplayName, Instant createdAt, Instant shipBy,
            String refundStatus) {
    }

    /**
     * {@code platformTaxMinor} is the part of {@code tax} the platform collected and keeps because it
     * is the liable party (0 when the seller is): subtotal − discount + shipping + tax − commission −
     * platformTaxMinor = sellerNet.
     */
    public record SellerOrderDetail(UUID id, UUID orderId, String sellerOrderNumber, String status,
            List<OrderItemView> items, Money subtotal, Money discount, Money shipping, Money tax,
            Money commission, Money sellerNet, boolean financeVisible, String shippingMethodName,
            OrderAddress shippingAddress, String customerDisplayName, UUID customerUserId,
            List<Shipment> shipments, List<ReturnRequestView> returns, List<String> allowedActions,
            Instant createdAt, Instant shipBy, String refundStatus, long platformTaxMinor) {
    }

    public record ShipmentLineInput(UUID orderItemId, int quantity) {
    }

    public record PackageInput(int weightGrams, int lengthMm, int widthMm, int heightMm) {
    }

    public record ShipmentInput(String mode, List<ShipmentLineInput> items, List<PackageInput> packages,
            String carrierName, String serviceName, String trackingNumber, String trackingUrl,
            UUID inventoryLocationId) {
    }

    public record RateView(String rateId, String providerKey, String carrierName, String serviceName,
            Money amount, Integer estimatedDays) {
    }

    // ------------------------------------------------------------------ shipping config

    public record ShippingRules(Long baseRateMinor, Long perKgRateMinor, Long freeAboveMinor,
            Integer maxWeightGrams, Integer transitMinDays, Integer transitMaxDays) {
    }

    public record ShippingMethodView(UUID id, UUID zoneId, String name, String methodType,
            String currencyCode, String status, ShippingRules rules) {
    }

    public record ZoneCountry(UUID id, String name, String iso2) {
    }

    public record ShippingZoneView(UUID id, String name, String status, List<ZoneCountry> countries,
            List<ShippingMethodView> methods) {
    }

    public record ShippingConfig(ShippingProfile profile, List<ShippingZoneView> zones,
            boolean shippoAvailable) {
    }

    public record ShippingMethodInput(String name, String methodType, String currencyCode,
            ShippingRules rules) {
    }

    // ------------------------------------------------------------------ discounts

    public record DiscountCode(UUID id, UUID shopId, String code, String discountType,
            java.math.BigDecimal discountValue, String currencyCode, Long minimumOrderAmountMinor,
            Integer totalUsageLimit, Integer perUserUsageLimit, Instant startsAt, Instant endsAt,
            String status, long redemptionCount) {
    }

    public record DiscountCodeInput(String code, String discountType, java.math.BigDecimal discountValue,
            String currencyCode, Long minimumOrderAmountMinor, Integer totalUsageLimit,
            Integer perUserUsageLimit, Instant startsAt, Instant endsAt) {
    }

    // ------------------------------------------------------------------ finance

    public record TransferView(UUID id, UUID sellerOrderId, String sellerOrderNumber, Money gross,
            Money commission, Money transferAmount, Money reversed, String status, String failureCode,
            Instant transferredAt, Instant createdAt) {
    }

    public record PayoutView(UUID id, Money amount, String status, java.time.LocalDate arrivalDate,
            Instant paidAt, Instant failedAt, String failureCode, Instant createdAt) {
    }

    /**
     * Per-currency totals of the shop's orders. {@code grossSales} excludes tax; {@code tax} is all
     * tax collected and {@code platformTax} the part of it the platform keeps as the liable party, so
     * grossSales + tax − commission − platformTax = sellerNet.
     */
    public record EarningsTotals(String currencyCode, Money grossSales, Money commission,
            Money refunds, Money sellerNet, Money pendingTransfers, Money transferred, Money reversed,
            Money paidOut, Money tax, Money platformTax) {
    }

    public record Earnings(UUID shopId, UUID sellerId, List<EarningsTotals> totals,
            List<TransferView> transfers, List<PayoutView> payouts, PaymentAccount paymentAccount,
            List<LedgerBalance> balances, List<BlockedPayoutView> blockedPayouts,
            List<SellerPayoutItem> payoutHistory) {
    }

    /**
     * One payout to the seller, whatever moved it, newest first.
     *
     * <p>{@code kind}: ORDER_PAYOUT (one seller order's earnings, a transfer or a payout), BALANCE_PAYOUT
     * (a balance sweep of the seller's available balance, seller-wide) or MANUAL_PAYOUT (paid by
     * finance staff outside Dyaspor, for an order or a balance). {@code status}: BLOCKED, PENDING,
     * PROCESSING, AWAITING_MANUAL_PAYMENT, PAID, PARTIALLY_REVERSED, REVERSED, FAILED or CANCELLED.
     * {@code reason} is a machine code for BLOCKED and FAILED only (the client words it).
     * {@code breakdown} is set for payouts of one seller order.
     */
    public record SellerPayoutItem(UUID id, String kind, String status, String reason, Money amount,
            Money reversed, UUID sellerOrderId, String sellerOrderNumber, PayoutBreakdown breakdown,
            String destinationLabel, Instant createdAt, Instant paidAt, Instant updatedAt) {
    }

    /**
     * How an order payout's amount comes from what the buyer paid for the seller order:
     * orderTotal − commission − platformTaxMinor = sellerNet; sellerNet − deductions = the payout
     * amount. Deductions are refunds, chargebacks and earlier debts netted from this payout.
     * {@code platformTaxMinor} is tax the platform collected and keeps as the liable party.
     */
    public record PayoutBreakdown(Money orderTotal, Money commission, long platformTaxMinor, Money sellerNet,
            Money deductions) {
    }

    /**
     * Ledger-derived seller balance per currency. {@code pending} is held until delivery plus the
     * market's hold period; {@code available} is releasable (negative = the seller owes the
     * platform, e.g. a refund after payout); {@code reserved} is in an in-flight payout.
     */
    public record LedgerBalance(String currencyCode, Money pending, Money available, Money reserved,
            Money paidOut) {
    }

    /** Released earnings that could not be paid out, and why (no route, unverified account, ...). */
    public record BlockedPayoutView(UUID id, Money amount, String reason, Instant createdAt) {
    }

    public record PayoutSettings(List<PayoutMethodView> availableMethods, List<PayoutAccountView> accounts,
            boolean sellerInitiatedPayouts, int holdDays) {
    }

    public record PayoutMethodView(String destinationType, String providerKey, String providerDisplayName,
            String currencyCode) {
    }

    public record PayoutAccountView(UUID id, String destinationType, String providerKey, String providerDisplayName,
            String currencyCode, String displayLabel, String verificationStatus, String onboardingStatus,
            boolean isDefault, boolean eligibleForPayout, String ineligibleReason, Instant createdAt) {
    }

    /**
     * Registers a payout destination. For {@code providerKey} MANUAL_PAYOUT the seller's bank /
     * mobile-money details are included (stored encrypted; responses only ever show them masked).
     */
    public record RegisterPayoutAccountRequest(String destinationType, String providerKey, String currencyCode,
            String bankName, String accountHolderName, String accountNumber, String mobileMoneyNumber) {
        public RegisterPayoutAccountRequest(String destinationType, String providerKey, String currencyCode) {
            this(destinationType, providerKey, currencyCode, null, null, null, null);
        }

        @Override
        public String toString() {
            return "RegisterPayoutAccountRequest[" + destinationType + "," + providerKey + "," + currencyCode + "]";
        }
    }

    public record OnboardingLink(String url, Instant expiresAt) {
    }
}
