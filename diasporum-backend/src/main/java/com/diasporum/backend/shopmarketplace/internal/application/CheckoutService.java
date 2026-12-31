package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.trim;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.PaymentsApi.CollectionContext;
import com.diasporum.backend.payments.PaymentsApi.CollectionEligibility;
import com.diasporum.backend.payments.PaymentsApi.CollectionOption;
import com.diasporum.backend.payments.PaymentsApi.PayeeRef;
import com.diasporum.backend.shopmarketplace.internal.application.CartService.Line;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.CheckoutLine;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.HostedCheckout;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.HostedCheckoutRequest;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingProvider.Parcel;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingQuoteService.ShipContext;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.LineTax;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxLine;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxResult;
import com.diasporum.backend.shopmarketplace.internal.application.TaxProvider.TaxShipping;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.AddressView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutGroup;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutQuote;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutTotals;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Market;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Money;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PaymentMethodOption;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PlacedOrder;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.QuoteRequest;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Checkout quote and placement. Quotes are persisted (checkout_sessions/checkout_items) with
 * immutable prices, tax, shipping choices and the delivery-address snapshot; placement locks
 * the session, revalidates every item and price, creates ACTIVE inventory reservations and
 * splits the cart into one parent order plus one seller order per shop. Orders stay
 * PAYMENT_PENDING until a verified provider event arrives — a tapped button never pays.
 */
@Service
public class CheckoutService {
    private final JdbcTemplate jdbc;
    private final ShopSupport support;
    private final MarketService markets;
    private final CartService carts;
    private final DiscountService discounts;
    private final ShippingQuoteService shipping;
    private final TaxService tax;
    private final CommissionService commission;
    private final ShopProperties properties;
    private final List<PaymentProvider> paymentProviders;
    private final OrderLifecycleService lifecycle;
    private final PaymentsApi payments;
    private final AmountPrecision precision;
    private final SellerPayability payability;
    private final TransactionTemplate tx;

    public CheckoutService(ShopSupport support, MarketService markets, CartService carts, DiscountService discounts,
            ShippingQuoteService shipping, TaxService tax, CommissionService commission, ShopProperties properties,
            List<PaymentProvider> paymentProviders, OrderLifecycleService lifecycle, PaymentsApi payments,
            SellerPayability payability, AmountPrecision precision, PlatformTransactionManager transactionManager) {
        this.payability = payability;
        this.precision = precision;
        this.jdbc = support.jdbc();
        this.support = support;
        this.markets = markets;
        this.carts = carts;
        this.discounts = discounts;
        this.shipping = shipping;
        this.tax = tax;
        this.commission = commission;
        this.properties = properties;
        this.paymentProviders = List.copyOf(paymentProviders);
        this.lifecycle = lifecycle;
        this.payments = payments;
        this.tx = new TransactionTemplate(transactionManager);
    }

    /** Provider keys this module can execute right now (adapter present and configured). */
    private Set<String> executableProviders() {
        return paymentProviders.stream().filter(PaymentProvider::available).map(PaymentProvider::key)
                .collect(Collectors.toSet());
    }

    private PaymentProvider adapter(String providerKey) {
        return paymentProviders.stream().filter(p -> p.key().equals(providerKey) && p.available()).findFirst()
                .orElseThrow(() -> conflict("PAYMENT_PROVIDER_UNAVAILABLE"));
    }

    /**
     * Payment methods eligible for this checkout: market + buyer country + currency + amount, and
     * the complete funds flow to every seller (payout route, settlement funding, corridor).
     */
    private CollectionEligibility eligibility(UUID marketCountryId, UUID payerCountryId, String currency, long total,
            Collection<UUID> sellerIds) {
        List<PayeeRef> payees = sellerIds.stream().distinct().map(sellerId -> new PayeeRef(
                PaymentsApi.PAYEE_MARKETPLACE_SELLER, sellerId, jdbc.queryForObject(
                        "SELECT legal_country_id FROM marketplace_sellers WHERE id=?", UUID.class, sellerId))).toList();
        return payments.collectionOptions(new CollectionContext(marketCountryId, payerCountryId, currency, total, payees),
                executableProviders());
    }

    /**
     * Countries the buyer may be paying from, most specific first. An explicit {@code payerCountry}
     * (ISO2) is the only candidate. Without one, the buyer's profile (residence) country comes
     * first and the delivery country second: a GB resident paying for delivery in ET is routed as
     * a GB payer, and a buyer whose profile country has no route still gets the methods the
     * delivery country offers (as before payer countries existed).
     */
    private List<UUID> payerCountryCandidates(UUID actor, String payerCountry, UUID deliveryCountryId) {
        String iso2 = trim(payerCountry);
        if (iso2 != null) {
            if (!iso2.matches("^[A-Za-z]{2}$")) {
                throw badRequest("INVALID_PAYER_COUNTRY");
            }
            UUID id = jdbc.query("SELECT id FROM countries WHERE iso2=?", rs -> rs.next() ? rs.getObject(1, UUID.class)
                    : null, iso2.toUpperCase());
            if (id == null) {
                throw badRequest("INVALID_PAYER_COUNTRY");
            }
            return List.of(id);
        }
        UUID profileCountry = jdbc.query("SELECT current_country_id FROM profiles WHERE id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, actor);
        return profileCountry == null || profileCountry.equals(deliveryCountryId) ? List.of(deliveryCountryId)
                : List.of(profileCountry, deliveryCountryId);
    }

    /**
     * The first payer country that has a payment method; when none has, the last candidate (the
     * delivery country for a defaulted payer, as before payer countries existed) and its reasons.
     */
    private record PayerEligibility(UUID payerCountryId, CollectionEligibility eligibility) {
    }

    private PayerEligibility eligibilityForPayer(List<UUID> payerCandidates, UUID marketCountryId, String currency,
            long total, Collection<UUID> sellerIds) {
        PayerEligibility last = null;
        for (UUID candidate : payerCandidates) {
            CollectionEligibility e = eligibility(marketCountryId, candidate, currency, total, sellerIds);
            last = new PayerEligibility(candidate, e);
            if (!e.options().isEmpty()) {
                return last;
            }
        }
        return last;
    }

    private String iso2(UUID countryId) {
        return countryId == null ? null : jdbc.query("SELECT iso2 FROM countries WHERE id=?",
                rs -> rs.next() ? rs.getString(1).trim() : null, countryId);
    }

    // ------------------------------------------------------------------ quote

    @Transactional
    public CheckoutQuote quote(UUID actor, QuoteRequest req) {
        support.requireActive(actor);
        if (req == null || req.marketCountryId() == null || req.shippingAddressId() == null) {
            throw badRequest("CHECKOUT_REQUEST_INCOMPLETE");
        }
        String recipient = trim(req.recipientName());
        if (recipient == null || recipient.length() > 180) {
            throw badRequest("RECIPIENT_NAME_REQUIRED");
        }
        if (req.phone() != null && !req.phone().matches("^\\+[0-9]{6,15}$")) {
            throw badRequest("INVALID_PHONE");
        }
        Market market = markets.requireBrowsable(req.marketCountryId());
        if (!market.buyerCheckoutEnabled()) {
            throw conflict("CHECKOUT_UNAVAILABLE_IN_MARKET");
        }
        if (!market.shippingEnabled()) {
            throw conflict("SHIPPING_UNAVAILABLE_IN_MARKET");
        }
        String currency = markets.currency(market, req.currencyCode());
        UUID cartId = carts.activeCartId(actor, currency);
        if (cartId == null) {
            throw badRequest("CART_EMPTY");
        }
        AddressView address = carts.ownedAddress(actor, req.shippingAddressId());
        if (!address.countryId().equals(market.countryId())) {
            throw badRequest("ADDRESS_MARKET_MISMATCH");
        }
        List<UUID> payerCandidates = payerCountryCandidates(actor, req.payerCountry(), address.countryId());
        List<Line> lines = carts.lines(cartId, market.countryId(), currency);
        if (lines.isEmpty()) {
            throw badRequest("CART_EMPTY");
        }
        Map<UUID, List<Line>> byShop = new LinkedHashMap<>();
        lines.forEach(l -> byShop.computeIfAbsent(l.shopId(), k -> new ArrayList<>()).add(l));

        List<String> blocking = new ArrayList<>();
        // Shops whose seller cannot be paid are quoted like the rest (so the buyer sees what they
        // cost) but named in the blocking reasons; once removed, the rest of the cart can be placed.
        List<String> notPayable = new ArrayList<>();
        java.util.Set<UUID> notPayableShops = new java.util.HashSet<>();
        lines.forEach(l -> {
            if (SellerPayability.SELLER_NOT_PAYABLE.equals(l.issue())) {
                if (notPayableShops.add(l.shopId())) {
                    notPayable.add(SellerPayability.SELLER_NOT_PAYABLE + ":" + l.shopName());
                }
            } else if (l.issue() != null) {
                blocking.add(l.issue() + ":" + l.productName());
            }
        });

        // At most one discount code per shop; codes owned by other shops are rejected.
        Map<UUID, String> codeByShop = new LinkedHashMap<>();
        if (req.discountCodes() != null) {
            for (String raw : req.discountCodes()) {
                if (trim(raw) == null) {
                    continue;
                }
                // Kept as stored (upper case): the payment step records the redemption, and the usage
                // limits count unpaid orders, by matching the code in the checkout snapshot exactly.
                String code = raw.trim().toUpperCase(java.util.Locale.ROOT);
                // Codes are unique per shop only: resolve against the shops actually in this cart.
                UUID codeShop = jdbc.query("SELECT shop_id FROM discount_codes WHERE code=? AND status='ACTIVE' "
                        + "AND starts_at<=now() AND ends_at>now() AND shop_id::text = ANY(string_to_array(?, ',')) LIMIT 1",
                        rs -> rs.next() ? rs.getObject(1, UUID.class) : null, code,
                        byShop.keySet().stream().map(UUID::toString).collect(Collectors.joining(",")));
                if (codeShop == null || !byShop.containsKey(codeShop)) {
                    throw badRequest("DISCOUNT_CODE_INVALID");
                }
                if (codeByShop.put(codeShop, code) != null) {
                    throw badRequest("ONE_DISCOUNT_CODE_PER_SHOP");
                }
            }
        }

        UUID sessionId = UUID.randomUUID();
        Instant expiresAt = Instant.now().plus(properties.quoteTtl());
        jdbc.update("INSERT INTO checkout_sessions(id,user_id,cart_id,market_country_id,currency_code,status,expires_at) "
                + "VALUES(?,?,?,?,?,'OPEN',?)", sessionId, actor, cartId, market.countryId(), currency,
                java.sql.Timestamp.from(expiresAt));
        jdbc.update("UPDATE checkout_sessions SET status='EXPIRED',updated_at=now() WHERE user_id=? AND id<>? "
                + "AND status IN ('OPEN','QUOTED')", actor, sessionId);

        List<CheckoutGroup> groups = new ArrayList<>();
        List<ItemRow> itemRows = new ArrayList<>();
        String taxStatus = "NOT_REQUIRED";
        String taxProvider = null;
        long totalSubtotal = 0, totalDiscount = 0, totalShipping = 0, totalTax = 0;

        if (blocking.isEmpty()) {
            Map<UUID, ShopCalc> calc = new LinkedHashMap<>();
            for (Map.Entry<UUID, List<Line>> e : byShop.entrySet()) {
                UUID shopId = e.getKey();
                long subtotal = e.getValue().stream().mapToLong(l -> l.unitPrice() * l.quantity()).sum();
                long itemDiscount = 0;
                boolean freeShip = false;
                String code = codeByShop.get(shopId);
                if (code != null) {
                    freeShip = discounts.freeShippingCode(actor, shopId, code, subtotal, currency);
                    if (!freeShip) {
                        itemDiscount = discounts.apply(actor, shopId, code, subtotal, currency);
                    }
                }
                int weight = e.getValue().stream().mapToInt(l -> (l.weightGrams() == null ? 0 : l.weightGrams())
                        * l.quantity()).sum();
                try {
                    List<ShippingOption> options = shipping.optionsForShop(
                            new ShipContext(sessionId, market.countryId(), address, currency), shopId,
                            subtotal - itemDiscount, weight, parcelsFor(e.getValue(), shopId), freeShip);
                    if (options.isEmpty()) {
                        blocking.add("SHIPPING_UNAVAILABLE:" + e.getValue().getFirst().shopName());
                        continue;
                    }
                    String selectedKey = req.shippingSelections() == null ? null : req.shippingSelections().get(shopId);
                    ShippingOption selected = options.stream().filter(o -> o.optionKey().equals(selectedKey)).findFirst()
                            .orElseGet(() -> options.stream().min(Comparator.comparing(o -> o.amount().amountMinor()))
                                    .orElseThrow());
                    calc.put(shopId, new ShopCalc(subtotal, itemDiscount, freeShip, code, options, selected));
                } catch (ResponseStatusException ex) {
                    blocking.add((ex.getReason() == null ? "SHIPPING_UNAVAILABLE" : ex.getReason()) + ":"
                            + e.getValue().getFirst().shopName());
                }
            }

            if (blocking.isEmpty() && tax.taxRequired(market.countryId())) {
                List<TaxLine> taxLines = new ArrayList<>();
                List<TaxShipping> taxShipping = new ArrayList<>();
                Map<UUID, Long> lineDiscounts = new LinkedHashMap<>();
                for (Map.Entry<UUID, List<Line>> e : byShop.entrySet()) {
                    Map<UUID, Long> shares = discountShares(calc.get(e.getKey()).itemDiscount(), e.getValue());
                    lineDiscounts.putAll(shares);
                    for (Line l : e.getValue()) {
                        taxLines.add(new TaxLine(l.itemId().toString(),
                                l.unitPrice() * l.quantity() - shares.get(l.itemId()), l.quantity(),
                                taxCodeFor(l.categoryId())));
                    }
                    // Must carry the shipping prefix: the provider returns its tax under this reference.
                    taxShipping.add(new TaxShipping(TaxProvider.shippingReference(e.getKey()),
                            calc.get(e.getKey()).selected().amount().amountMinor()));
                }
                try {
                    TaxResult result = tax.calculate(market.countryId(), currency, address, taxLines, taxShipping);
                    taxProvider = providerKeyFor(market.countryId());
                    taxStatus = "CALCULATED";
                    Map<String, LineTax> itemTaxes = result.lineTaxes();
                    Map<String, LineTax> shipTaxes = result.shippingTaxes();
                    for (Map.Entry<UUID, List<Line>> e : byShop.entrySet()) {
                        UUID shopId = e.getKey();
                        ShopCalc sc = calc.get(shopId);
                        List<com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutLine> view =
                                new ArrayList<>();
                        long groupShipTax = shipTaxes.getOrDefault(TaxProvider.shippingReference(shopId),
                                new LineTax(0, null, null, null)).taxMinor();
                        long groupTax = groupShipTax;
                        for (Line l : e.getValue()) {
                            long lineDiscount = lineDiscounts.get(l.itemId());
                            long lineTax = itemTaxes.getOrDefault(l.itemId().toString(),
                                    new LineTax(0, null, null, null)).taxMinor();
                            long lineTotal = l.unitPrice() * l.quantity() - lineDiscount + lineTax;
                            groupTax += lineTax;
                            view.add(new com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutLine(
                                    l.variantId(), l.productId(), l.productName(), l.variantLabel(), l.imageId(), null,
                                    l.quantity(), Money.of(l.unitPrice(), currency), Money.of(lineDiscount, currency),
                                    Money.of(lineTax, currency), Money.of(lineTotal, currency)));
                            itemRows.add(new ItemRow(l, lineDiscount, lineTax, lineTotal, groupShipTax, sc));
                        }
                        long shippingAmount = sc.selected().amount().amountMinor();
                        long groupTotal = sc.subtotal() - sc.itemDiscount() + shippingAmount + groupTax;
                        groups.add(new CheckoutGroup(shopId, e.getValue().getFirst().shopName(), view,
                                Money.of(sc.subtotal(), currency), Money.of(sc.itemDiscount(), currency), sc.options(),
                                sc.selected().optionKey(), Money.of(shippingAmount, currency),
                                Money.of(groupTax, currency), Money.of(groupTotal, currency), sc.code(), List.of()));
                        totalSubtotal += sc.subtotal();
                        totalDiscount += sc.itemDiscount();
                        totalShipping += shippingAmount;
                        totalTax += groupTax;
                    }
                    long taxableSubtotal = totalSubtotal - totalDiscount;
                    tax.persist(sessionId, null, taxProvider, result, currency, taxableSubtotal, totalShipping);
                } catch (ResponseStatusException ex) {
                    taxStatus = "UNAVAILABLE";
                    blocking.add(ex.getReason() == null ? "TAX_UNAVAILABLE" : ex.getReason());
                }
            } else if (blocking.isEmpty()) {
                for (Map.Entry<UUID, List<Line>> e : byShop.entrySet()) {
                    UUID shopId = e.getKey();
                    ShopCalc sc = calc.get(shopId);
                    List<com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutLine> view =
                            new ArrayList<>();
                    Map<UUID, Long> shares = discountShares(sc.itemDiscount(), e.getValue());
                    for (Line l : e.getValue()) {
                        long lineDiscount = shares.get(l.itemId());
                        long lineTotal = l.unitPrice() * l.quantity() - lineDiscount;
                        view.add(new com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutLine(
                                l.variantId(), l.productId(), l.productName(), l.variantLabel(), l.imageId(), null,
                                l.quantity(), Money.of(l.unitPrice(), currency), Money.of(lineDiscount, currency),
                                Money.of(0, currency), Money.of(lineTotal, currency)));
                        itemRows.add(new ItemRow(l, lineDiscount, 0, lineTotal, sc));
                    }
                    long shippingAmount = sc.selected().amount().amountMinor();
                    long groupTotal = sc.subtotal() - sc.itemDiscount() + shippingAmount;
                    groups.add(new CheckoutGroup(shopId, e.getValue().getFirst().shopName(), view,
                            Money.of(sc.subtotal(), currency), Money.of(sc.itemDiscount(), currency), sc.options(),
                            sc.selected().optionKey(), Money.of(shippingAmount, currency), Money.of(0, currency),
                            Money.of(groupTotal, currency), sc.code(), List.of()));
                    totalSubtotal += sc.subtotal();
                    totalDiscount += sc.itemDiscount();
                    totalShipping += shippingAmount;
                }
            }
        }

        // Each shop's total is one line of the hosted checkout: the card provider must be able to
        // charge it as it is (a price saved before the precision rule, or a tax that is not a whole
        // 10 fils in KWD, can make it fractional).
        for (CheckoutGroup g : groups) {
            if (!precision.representable(g.total().amountMinor(), currency)) {
                blocking.add(com.diasporum.backend.payments.stripe.StripeAmounts.PRECISION_NOT_SUPPORTED + ":"
                        + g.shopName());
            }
        }
        List<PaymentMethodOption> methods = List.of();
        UUID payerCountryId = payerCandidates.getLast();
        if (blocking.isEmpty() && !groups.isEmpty()) {
            // Payment eligibility of what can actually be bought: the shops whose seller can be paid.
            long payableTotal = groups.stream().filter(g -> !notPayableShops.contains(g.shopId()))
                    .mapToLong(g -> g.total().amountMinor()).sum();
            PayerEligibility payer = eligibilityForPayer(payerCandidates, market.countryId(), currency, payableTotal,
                    lines.stream().filter(l -> !notPayableShops.contains(l.shopId())).map(Line::sellerId).toList());
            payerCountryId = payer.payerCountryId();
            CollectionEligibility eligibility = payer.eligibility();
            methods = eligibility.options().stream().map(o -> new PaymentMethodOption(o.optionKey(), o.paymentMethod(),
                    o.providerKey())).toList();
            if (methods.isEmpty()) {
                eligibility.blockingReasons().forEach(r -> blocking.add("PAYMENT_UNAVAILABLE:" + r));
            }
        }
        blocking.addAll(notPayable);
        boolean canPlace = blocking.isEmpty() && !groups.isEmpty();
        jdbc.update("UPDATE checkout_sessions SET status=?,quoted_at=now(),subtotal_amount_minor=?,"
                + "shipping_amount_minor=?,discount_amount_minor=?,tax_amount_minor=?,total_amount_minor=?,"
                + "payer_country_id=? WHERE id=?",
                canPlace ? "QUOTED" : "OPEN", totalSubtotal, totalShipping, totalDiscount, totalTax,
                totalSubtotal + totalShipping - totalDiscount + totalTax, payerCountryId, sessionId);
        for (ItemRow r : itemRows) {
            UUID shopId = r.line().shopId();
            ShopCalc sc = r.calc();
            Map<String, Object> snapshot = new HashMap<>();
            snapshot.put("cartItemId", r.line().itemId().toString());
            snapshot.put("shipOption", sc.selected().optionKey());
            snapshot.put("shipAmount", sc.selected().amount().amountMinor());
            snapshot.put("shipMethodId", sc.selected().methodId() == null ? "" : sc.selected().methodId().toString());
            snapshot.put("shipProvider", sc.selected().providerKey() == null ? "" : sc.selected().providerKey());
            snapshot.put("shipRateId", sc.selected().optionKey().startsWith("SHIPPO:")
                    ? sc.selected().optionKey().substring(7) : "");
            snapshot.put("shipName", sc.selected().name());
            snapshot.put("shipTax", r.shipTaxShare());
            snapshot.put("code", sc.code() == null ? "" : sc.code());
            snapshot.put("addr", Map.of("id", address.id().toString(), "line1", address.line1(),
                    "line2", address.line2() == null ? "" : address.line2(), "city", address.city(),
                    "region", address.region() == null ? "" : address.region(),
                    "postal", address.postalCode() == null ? "" : address.postalCode(),
                    "country", address.countryCode()));
            snapshot.put("recipient", recipient);
            snapshot.put("phone", req.phone() == null ? "" : req.phone());
            snapshot.put("shopId", shopId.toString());
            jdbc.update("INSERT INTO checkout_items(checkout_session_id,seller_id,shop_id,product_id,variant_id,"
                    + "product_name_snapshot,variant_label_snapshot,seller_sku_snapshot,quantity,currency_code,"
                    + "unit_price_minor,discount_amount_minor,tax_amount_minor,line_total_minor,attributes_snapshot) "
                    + "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?::jsonb)", sessionId, r.line().sellerId(), shopId,
                    r.line().productId(), r.line().variantId(), r.line().productName(), r.line().variantLabel(),
                    r.line().sku(), r.line().quantity(), currency, r.line().unitPrice(), r.itemDiscount(), r.itemTax(),
                    r.lineTotal(), ShopSupport.json(snapshot));
        }
        return new CheckoutQuote(sessionId, market.countryId(), currency, canPlace ? "QUOTED" : "BLOCKED",
                withImages(groups), new CheckoutTotals(Money.of(totalSubtotal, currency), Money.of(totalDiscount, currency),
                        Money.of(totalShipping, currency), Money.of(totalTax, currency),
                        Money.of(totalSubtotal + totalShipping - totalDiscount + totalTax, currency)),
                taxStatus, taxProvider, blocking, canPlace, expiresAt, address, canPlace ? methods : List.of(),
                iso2(payerCountryId));
    }

    private record ShopCalc(long subtotal, long itemDiscount, boolean freeShip, String code,
            List<ShippingOption> options, ShippingOption selected) {
    }

    private record ItemRow(Line line, long itemDiscount, long itemTax, long lineTotal, long shipTaxShare, ShopCalc calc) {
        ItemRow(Line line, long itemDiscount, long itemTax, long lineTotal, ShopCalc calc) {
            this(line, itemDiscount, itemTax, lineTotal, 0L, calc);
        }
    }

    private List<CheckoutGroup> withImages(List<CheckoutGroup> groups) {
        List<UUID> mediaIds = groups.stream().flatMap(g -> g.items().stream())
                .map(com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutLine::imageMediaId).toList();
        Map<UUID, String> urls = support.urls(mediaIds);
        return groups.stream().map(g -> new CheckoutGroup(g.shopId(), g.shopName(),
                g.items().stream().map(i -> new com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutLine(
                        i.variantId(), i.productId(), i.productName(), i.variantLabel(), i.imageMediaId(),
                        urls.get(i.imageMediaId()), i.quantity(), i.unitPrice(), i.discount(), i.tax(), i.lineTotal()))
                        .toList(), g.subtotal(), g.discount(), g.shippingOptions(), g.selectedOptionKey(), g.shipping(),
                g.tax(), g.total(), g.appliedDiscountCode(), g.issues())).toList();
    }

    /** Proportional share of a shop-level discount per line; rounding remainder on the last line. */
    private static Map<UUID, Long> discountShares(long groupDiscount, List<Line> lines) {
        Map<UUID, Long> shares = new LinkedHashMap<>();
        if (groupDiscount <= 0) {
            lines.forEach(l -> shares.put(l.itemId(), 0L));
            return shares;
        }
        long subtotal = lines.stream().mapToLong(l -> l.unitPrice() * l.quantity()).sum();
        long allocated = 0;
        for (int i = 0; i < lines.size(); i++) {
            Line l = lines.get(i);
            long share = i == lines.size() - 1 ? groupDiscount - allocated
                    : groupDiscount * l.unitPrice() * l.quantity() / subtotal;
            allocated += share;
            shares.put(l.itemId(), share);
        }
        return shares;
    }

    private List<Parcel> parcelsFor(List<Line> lines, UUID shopId) {
        Object[] d = jdbc.query("SELECT default_package_weight_grams,default_package_length_mm,default_package_width_mm,"
                + "default_package_height_mm FROM shop_shipping_profiles WHERE shop_id=? AND status='ACTIVE' "
                + "ORDER BY is_default DESC LIMIT 1", rs -> rs.next() ? new Object[] {rs.getObject(1, Integer.class),
                        rs.getObject(2, Integer.class), rs.getObject(3, Integer.class), rs.getObject(4, Integer.class)}
                : null, shopId);
        int weight = d != null && d[0] != null ? (Integer) d[0] : 500;
        int length = d != null && d[1] != null ? (Integer) d[1] : 200;
        int width = d != null && d[2] != null ? (Integer) d[2] : 200;
        int height = d != null && d[3] != null ? (Integer) d[3] : 100;
        List<Parcel> parcels = new ArrayList<>();
        for (Line l : lines) {
            int w = l.weightGrams() != null ? l.weightGrams() : weight;
            for (int i = 0; i < l.quantity(); i++) {
                parcels.add(new Parcel(w, length, width, height));
            }
        }
        return parcels;
    }

    private String taxCodeFor(UUID categoryId) {
        return jdbc.query("SELECT provider_tax_category_key FROM product_categories WHERE id=?",
                rs -> rs.next() ? rs.getString(1) : null, categoryId);
    }

    private String providerKeyFor(UUID marketCountryId) {
        return jdbc.query("SELECT provider_key FROM tax_provider_configurations WHERE is_enabled AND environment=? "
                + "AND (country_id=? OR country_id IS NULL) ORDER BY (country_id IS NOT NULL) DESC LIMIT 1",
                rs -> rs.next() ? rs.getString(1) : null, properties.taxEnvironment(), marketCountryId);
    }

    // ------------------------------------------------------------------ place

    public PlacedOrder place(UUID actor, UUID sessionId) {
        return place(actor, sessionId, null);
    }

    /**
     * @param paymentOptionKey one of the quote's {@code paymentMethods[].optionKey}; may be null only
     *     when exactly one method is eligible. Eligibility is re-resolved here — a route suspended
     *     between quote and place is never used.
     */
    /** Unpaid (PAYMENT_PENDING) orders one buyer may have at a time. */
    static final int MAX_UNPAID_ORDERS = 3;

    /** A provider checkout request older than this is considered abandoned and may be retried. */
    static final int CHECKOUT_CLAIM_SECONDS = 60;

    /**
     * Places the order, then opens the provider's hosted checkout (PAY-P2-4). The order, its stock
     * hold and a payment row are committed first; the provider is called with no transaction open,
     * so a slow provider never holds the checkout or inventory row locks; the checkout is recorded
     * in a second short transaction. Calling again for the same session returns the order and, if
     * its checkout could not be created, tries again.
     */
    public PlacedOrder place(UUID actor, UUID sessionId, String paymentOptionKey) {
        return place(actor, sessionId, paymentOptionKey, null);
    }

    /**
     * @param payerCountry optional ISO2; the order is paid from the payer country the quote used. A
     *     different one is refused ({@code CHECKOUT_PAYER_COUNTRY_CHANGED}): the buyer must quote again.
     */
    public PlacedOrder place(UUID actor, UUID sessionId, String paymentOptionKey, String payerCountry) {
        UUID orderId = tx.execute(s -> placeOrder(actor, sessionId, paymentOptionKey, payerCountry));
        return openCheckout(orderId);
    }

    private UUID placeOrder(UUID actor, UUID sessionId, String paymentOptionKey, String payerCountry) {
        support.requireActive(actor);
        Object[] session = jdbc.query("SELECT user_id,status,cart_id,market_country_id,currency_code::text,expires_at,"
                + "subtotal_amount_minor,shipping_amount_minor,discount_amount_minor,tax_amount_minor,total_amount_minor,"
                + "payer_country_id FROM checkout_sessions WHERE id=? FOR UPDATE", rs -> rs.next() ? new Object[] {
                        rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class),
                        rs.getObject(4, UUID.class), rs.getString(5).trim(), rs.getTimestamp(6).toInstant(), rs.getLong(7),
                        rs.getLong(8), rs.getLong(9), rs.getLong(10), rs.getLong(11), rs.getObject(12, UUID.class)}
                : null, sessionId);
        if (session == null || !actor.equals(session[0])) {
            throw notFound("CHECKOUT_NOT_FOUND");
        }
        UUID existing = jdbc.query("SELECT o.id FROM orders o WHERE o.checkout_session_id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, sessionId);
        if (existing != null) {
            return existing;
        }
        if (!"QUOTED".equals(session[1])) {
            throw conflict("CHECKOUT_NOT_QUOTED");
        }
        if (((Instant) session[5]).isBefore(Instant.now())) {
            jdbc.update("UPDATE checkout_sessions SET status='EXPIRED',updated_at=now() WHERE id=?", sessionId);
            throw conflict("CHECKOUT_EXPIRED");
        }
        if (executableProviders().isEmpty()) {
            throw conflict("PAYMENT_PROVIDER_UNAVAILABLE");
        }
        // Each unpaid order holds stock until its payment window ends; one account may not hoard
        // inventory by placing order after order without paying (PAY-P2-7).
        Integer unpaid = jdbc.queryForObject("SELECT count(*) FROM orders WHERE customer_user_id=? "
                + "AND status='PAYMENT_PENDING'", Integer.class, actor);
        if (unpaid >= MAX_UNPAID_ORDERS) {
            throw conflict("TOO_MANY_UNPAID_ORDERS");
        }
        if (properties.paymentReturnUrlFor(sessionId) == null || properties.paymentCancelUrlFor(sessionId) == null) {
            // Without them the buyer is stranded on the provider page after paying.
            throw conflict("PAYMENT_RETURN_URL_NOT_CONFIGURED");
        }
        UUID marketCountryId = (UUID) session[3];
        String currency = (String) session[4];
        List<ItemSnapshot> items = jdbc.query("SELECT id,seller_id,shop_id,product_id,variant_id,product_name_snapshot,"
                + "variant_label_snapshot,seller_sku_snapshot,quantity,unit_price_minor,discount_amount_minor,"
                + "tax_amount_minor,line_total_minor,attributes_snapshot::text FROM checkout_items "
                + "WHERE checkout_session_id=? ORDER BY shop_id,created_at", (rs, i) -> new ItemSnapshot(
                        rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class),
                        rs.getObject(4, UUID.class), rs.getObject(5, UUID.class), rs.getString(6), rs.getString(7),
                        rs.getString(8), rs.getInt(9), rs.getLong(10), rs.getLong(11), rs.getLong(12), rs.getLong(13),
                        ShopSupport.map(rs.getString(14))), sessionId);
        if (items.isEmpty()) {
            throw conflict("CHECKOUT_EMPTY");
        }
        revalidate(items, sessionId, marketCountryId, currency);
        // The payer country the quote used; sessions quoted before payer countries existed used the
        // delivery country.
        UUID payerCountryId = (UUID) session[11];
        if (payerCountryId == null) {
            payerCountryId = jdbc.query("SELECT a.country_id FROM addresses a WHERE a.id=?::uuid",
                    rs -> rs.next() ? rs.getObject(1, UUID.class) : null,
                    String.valueOf(((Map<?, ?>) items.getFirst().snapshot().get("addr")).get("id")));
        }
        if (trim(payerCountry) != null && !payerCountry.trim().equalsIgnoreCase(iso2(payerCountryId))) {
            throw conflict("CHECKOUT_PAYER_COUNTRY_CHANGED");
        }
        CollectionEligibility eligibility = eligibility(marketCountryId, payerCountryId, currency, (Long) session[10],
                items.stream().map(ItemSnapshot::sellerId).toList());
        CollectionOption option = selectOption(eligibility, paymentOptionKey);
        // Code limits count orders still awaiting payment, so they are re-checked here, under each
        // code's lock. Codes are locked before stock, the order every placement takes them in.
        discounts.lockAndCheckLimits(actor, sessionId);
        reserve(items, sessionId);
        UUID orderId = createOrder(actor, sessionId, session, items, marketCountryId, currency, option);
        jdbc.update("UPDATE checkout_sessions SET status='PAYMENT_PENDING',updated_at=now() WHERE id=?", sessionId);
        return orderId;
    }

    /**
     * Creates the provider checkout for an order whose payment has none yet, outside any
     * transaction. Only one caller at a time makes the provider call (a claim on the payment row);
     * the others get the order as it is. A failed call leaves the order pending without a payment
     * link: placing again retries, and the expiry job fails the order once its hold lapses.
     */
    private PlacedOrder openCheckout(UUID orderId) {
        Object[] pay = jdbc.query("SELECT mp.id,mp.provider_key,mp.provider_checkout_id,o.status,o.order_number,"
                + "o.currency_code::text FROM marketplace_payments mp JOIN orders o ON o.id=mp.order_id "
                + "WHERE mp.order_id=? ORDER BY mp.created_at DESC LIMIT 1", rs -> rs.next() ? new Object[] {
                        rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
                        rs.getString(6).trim()} : null, orderId);
        if (pay == null || pay[2] != null || !"PAYMENT_PENDING".equals(pay[3])) {
            return placedView(orderId);
        }
        UUID paymentId = (UUID) pay[0];
        PaymentProvider provider = adapter((String) pay[1]);
        Integer attempt = jdbc.query("UPDATE marketplace_payments SET checkout_attempts=checkout_attempts+1,"
                + "checkout_requested_at=now(),updated_at=now() WHERE id=? AND provider_checkout_id IS NULL "
                + "AND status='CREATED' AND (checkout_requested_at IS NULL OR checkout_requested_at<now()-? * interval "
                + "'1 second') RETURNING checkout_attempts", rs -> rs.next() ? rs.getInt(1) : null, paymentId,
                CHECKOUT_CLAIM_SECONDS);
        if (attempt == null) {
            return placedView(orderId); // another request is creating it right now
        }
        List<CheckoutLine> lines = jdbc.query("SELECT s.name,so.subtotal_amount_minor+so.shipping_amount_minor"
                + "-so.discount_amount_minor+so.tax_amount_minor FROM seller_orders so JOIN shops s ON s.id=so.shop_id "
                + "WHERE so.order_id=? ORDER BY so.seller_order_number", (rs, i) -> new CheckoutLine(
                        "Diasporum order from " + rs.getString(1), rs.getLong(2), 1), orderId);
        // A new key per attempt: an earlier attempt's session (if the provider created it before the
        // answer was lost) was never shown to the buyer and expires on its own.
        String key = "checkout-" + orderId + (attempt > 1 ? "-" + attempt : "");
        // The delivery contact phone, for providers that ask for the payer's phone (ArifPay).
        String phone = jdbc.query("SELECT phone_e164 FROM order_addresses WHERE order_id=? AND seller_order_id IS NULL "
                + "LIMIT 1", rs -> rs.next() ? rs.getString(1) : null, orderId);
        HostedCheckout hosted;
        try {
            hosted = provider.createHostedCheckout(new HostedCheckoutRequest(key, (String) pay[5], lines,
                    "order-" + orderId, properties.paymentReturnUrlFor(orderId), properties.paymentCancelUrlFor(orderId),
                    Instant.now().plus(properties.hostedCheckoutTtl()), Map.of("orderId", orderId.toString(),
                            "orderNumber", (String) pay[4]), phone));
        } catch (RuntimeException e) {
            jdbc.update("UPDATE marketplace_payments SET checkout_requested_at=NULL,updated_at=now() WHERE id=?",
                    paymentId);
            throw e;
        }
        Boolean recorded = tx.execute(s -> {
            if (jdbc.update("UPDATE marketplace_payments SET provider_payment_intent_id=?,provider_checkout_id=?,"
                    + "updated_at=now() WHERE id=? AND provider_checkout_id IS NULL AND status='CREATED'",
                    hosted.providerCheckoutId(), hosted.providerCheckoutId(), paymentId) == 0) {
                return false;
            }
            jdbc.update("INSERT INTO marketplace_payment_transactions(payment_id,transaction_type,provider_key,"
                    + "provider_transaction_id,amount_minor,currency_code,status,metadata) SELECT id,'AUTHORIZATION',"
                    + "provider_key,?,amount_minor,currency_code,'PENDING',?::jsonb FROM marketplace_payments WHERE id=?",
                    hosted.providerCheckoutId(), ShopSupport.json(Map.of("hostedUrl", hosted.url())), paymentId);
            // Stock stays held while this page can still be paid (it may be a retry opened later than
            // the order was placed), plus a grace period.
            jdbc.update("UPDATE inventory_reservations SET expires_at=GREATEST(expires_at,?) WHERE status='ACTIVE' "
                    + "AND checkout_session_id=(SELECT checkout_session_id FROM orders WHERE id=?)",
                    java.sql.Timestamp.from(hosted.expiresAt().plus(ShopProperties.RESERVATION_GRACE)), orderId);
            return true;
        });
        if (!Boolean.TRUE.equals(recorded)) {
            // The order was cancelled or failed while the provider was answering: close the new page.
            try {
                provider.expireHostedCheckout(hosted.providerCheckoutId());
            } catch (RuntimeException e) {
                // It expires on its own at expiresAt; nobody was given its link.
            }
        }
        return placedView(orderId);
    }

    private static CollectionOption selectOption(CollectionEligibility eligibility, String key) {
        if (eligibility.options().isEmpty()) {
            throw conflict("PAYMENT_UNAVAILABLE:" + String.join(",", eligibility.blockingReasons()));
        }
        if (key == null || key.isBlank()) {
            if (eligibility.options().size() == 1) {
                return eligibility.options().getFirst();
            }
            throw badRequest("PAYMENT_METHOD_REQUIRED");
        }
        return eligibility.options().stream().filter(o -> o.optionKey().equals(key)).findFirst()
                .orElseThrow(() -> conflict("PAYMENT_METHOD_UNAVAILABLE"));
    }

    private record ItemSnapshot(UUID checkoutItemId, UUID sellerId, UUID shopId, UUID productId, UUID variantId,
            String productName, String variantLabel, String sku, int quantity, long unitPrice, long discount, long tax,
            long lineTotal, Map<String, Object> snapshot) {
    }

    /** Revalidates live purchasability and that the quoted unit price is still the live price. */
    private void revalidate(List<ItemSnapshot> items, UUID sessionId, UUID marketCountryId, String currency) {
        for (ItemSnapshot item : items) {
            Object[] live = jdbc.query("SELECT p.status,v.status,s.status,ms.status,(p.deleted_at IS NULL),"
                    + CatalogQueryService.MARKET_ENABLED + ",price.amount_minor FROM product_variants v JOIN products p "
                    + "ON p.id=v.product_id JOIN shops s ON s.id=p.shop_id JOIN marketplace_sellers ms ON ms.id=s.seller_id "
                    + "LEFT JOIN LATERAL (" + String.format(CatalogQueryService.PRICE_FOR_VARIANT, "v.id") + ") price ON true "
                    + "WHERE v.id=?", rs -> rs.next() ? new Object[] {rs.getString(1), rs.getString(2), rs.getString(3),
                            rs.getString(4), rs.getBoolean(5), rs.getBoolean(6), rs.getObject(7, Long.class)} : null,
                    marketCountryId, marketCountryId, currency, item.variantId());
            boolean ok = live != null && (Boolean) live[4] && (Boolean) live[5] && live[6] != null
                    && (Long) live[6] == item.unitPrice()
                    && "ACTIVE".equals(live[1]) && "ACTIVE".equals(live[2]) && "ACTIVE".equals(live[3])
                    && ("PUBLISHED".equals(live[0]) || "OUT_OF_STOCK".equals(live[0]));
            if (!ok) {
                jdbc.update("UPDATE checkout_sessions SET status='EXPIRED',updated_at=now() WHERE id=?", sessionId);
                throw conflict("CHECKOUT_STALE_REQUOTE");
            }
        }
        // The shop and seller must still be trading and payable; funding and corridors are part of
        // the payment eligibility check that follows.
        UUID buyer = jdbc.query("SELECT user_id FROM checkout_sessions WHERE id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, sessionId);
        for (UUID sellerId : items.stream().map(ItemSnapshot::sellerId).distinct().toList()) {
            if (carts.isOwnSeller(buyer, sellerId)) {
                throw conflict("CANNOT_BUY_OWN_PRODUCT");
            }
        }
        for (UUID shopId : items.stream().map(ItemSnapshot::shopId).distinct().toList()) {
            Boolean ready = jdbc.queryForObject("SELECT ms.status='ACTIVE' AND s.status='ACTIVE' "
                    + "FROM shops s JOIN marketplace_sellers ms ON ms.id=s.seller_id WHERE s.id=?", Boolean.class, shopId);
            if (!Boolean.TRUE.equals(ready)) {
                throw conflict("SELLER_CANNOT_RECEIVE_PAYMENT");
            }
            // The seller's user account was suspended/deleted or the business closed since the quote.
            Boolean accountActive = jdbc.queryForObject("SELECT " + CatalogQueryService.SELLER_ACCOUNT_ACTIVE
                    + " FROM shops s JOIN marketplace_sellers ms ON ms.id=s.seller_id WHERE s.id=?", Boolean.class, shopId);
            if (!Boolean.TRUE.equals(accountActive)) {
                throw conflict("SELLER_UNAVAILABLE");
            }
        }
        // The seller lost its verified payout account or route since the quote: name the shop so
        // the buyer knows which items to remove.
        List<UUID> shopIds = items.stream().map(ItemSnapshot::shopId).distinct().toList();
        java.util.Set<UUID> payableShops = payability.payableShops(shopIds, currency);
        for (UUID shopId : shopIds) {
            if (!payableShops.contains(shopId)) {
                throw conflict(SellerPayability.SELLER_NOT_PAYABLE + ":"
                        + jdbc.queryForObject("SELECT name FROM shops WHERE id=?", String.class, shopId));
            }
        }
    }

    /**
     * Reserves stock per checkout item across the shop's active locations, most-available first.
     * Every stock row the checkout may draw from is locked first, in one statement and in id order
     * (so two checkouts never deadlock), and availability is read afterwards, in new statements.
     * Read by the locking statement itself it can be stale: under READ COMMITTED, a row that
     * another checkout locked (it inserts reservations but never updates the row) comes back,
     * once that checkout commits, with the values of this statement's earlier snapshot. That
     * misses the reservations just committed, and two buyers would both reserve the last unit.
     */
    private void reserve(List<ItemSnapshot> items, UUID sessionId) {
        UUID[] locked = jdbc.queryForList("SELECT ii.id FROM inventory_items ii JOIN inventory_locations l "
                + "ON l.id=ii.inventory_location_id WHERE ii.variant_id=ANY(?) AND l.status='ACTIVE' "
                + "ORDER BY ii.id FOR UPDATE OF ii", UUID.class,
                (Object) items.stream().map(ItemSnapshot::variantId).distinct().toArray(UUID[]::new))
                .toArray(UUID[]::new);
        for (ItemSnapshot item : items) {
            int remaining = item.quantity();
            List<Object[]> buckets = jdbc.query("SELECT ii.id,ii.quantity_on_hand-" + InventoryService.RESERVED + " AS available "
                    + "FROM inventory_items ii WHERE ii.id=ANY(?) AND ii.variant_id=? ORDER BY available DESC,ii.id",
                    (rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getInt(2)}, locked, item.variantId());
            List<Object[]> taken = new ArrayList<>();
            for (Object[] bucket : buckets) {
                if (remaining <= 0) {
                    break;
                }
                int take = Math.min(remaining, Math.max((Integer) bucket[1], 0));
                if (take > 0) {
                    taken.add(new Object[] {bucket[0], take});
                    remaining -= take;
                }
            }
            if (remaining > 0) {
                throw conflict("OUT_OF_STOCK:" + item.productName());
            }
            for (Object[] t : taken) {
                jdbc.update("INSERT INTO inventory_reservations(checkout_session_id,checkout_item_id,inventory_item_id,"
                        + "quantity,status,expires_at) VALUES(?,?,?,?,'ACTIVE',now()+? * interval '1 second')", sessionId,
                        item.checkoutItemId(), t[0], t[1], properties.reservationHold().toSeconds());
            }
        }
    }

    private UUID createOrder(UUID actor, UUID sessionId, Object[] session, List<ItemSnapshot> items, UUID marketCountryId,
            String currency, CollectionOption option) {
        PaymentProvider paymentProvider = adapter(option.providerKey());
        UUID orderId = UUID.randomUUID();
        String orderNumber = orderNumber();
        jdbc.update("INSERT INTO orders(id,order_number,checkout_session_id,customer_user_id,market_country_id,currency_code,"
                + "subtotal_amount_minor,shipping_amount_minor,discount_amount_minor,tax_amount_minor,total_amount_minor,"
                + "status) VALUES(?,?,?,?,?,?,?,?,?,?,?,'PAYMENT_PENDING')", orderId, orderNumber, sessionId, actor,
                marketCountryId, currency, session[6], session[7], session[8], session[9], session[10]);
        jdbc.update("INSERT INTO order_status_history(order_id,to_status,actor_user_id) VALUES(?,'PAYMENT_PENDING',?)",
                orderId, actor);

        Map<String, Object> ctx = items.getFirst().snapshot();
        @SuppressWarnings("unchecked")
        Map<String, String> addr = (Map<String, String>) ctx.get("addr");
        String recipient = String.valueOf(ctx.get("recipient"));
        String phone = String.valueOf(ctx.get("phone")).isEmpty() ? null : String.valueOf(ctx.get("phone"));
        insertOrderAddress(orderId, null, addr, recipient, phone);

        Map<UUID, List<ItemSnapshot>> byShop = new LinkedHashMap<>();
        items.forEach(i -> byShop.computeIfAbsent(i.shopId(), k -> new ArrayList<>()).add(i));
        Map<UUID, UUID> sellerOrderIds = new LinkedHashMap<>();
        // Who owes the collected tax is the market's decision, snapshotted on every seller order. A
        // platform-liable tax is not the seller's money: it is kept out of the seller's net (and so out
        // of every transfer) and booked to PLATFORM.TAX_PAYABLE when the payment is split.
        String calculationProvider = jdbc.query("SELECT provider_key FROM tax_calculations WHERE checkout_session_id=? "
                + "ORDER BY calculated_at DESC LIMIT 1", rs -> rs.next() ? rs.getString(1) : null, sessionId);
        // A collector without a tax engine (ArifPay) cannot carry platform filing: AUTO resolves to SELLER.
        String taxLiableParty = tax.liableParty(marketCountryId, calculationProvider,
                paymentProvider == null || paymentProvider.supportsPlatformTaxFiling());
        boolean platformTax = TaxService.LIABLE_PLATFORM.equals(taxLiableParty);
        int seq = 1;
        for (Map.Entry<UUID, List<ItemSnapshot>> e : byShop.entrySet()) {
            UUID shopId = e.getKey();
            UUID sellerId = e.getValue().getFirst().sellerId();
            Map<String, Object> groupCtx = e.getValue().getFirst().snapshot();
            long subtotal = e.getValue().stream().mapToLong(i -> i.unitPrice() * i.quantity()).sum();
            long discount = e.getValue().stream().mapToLong(ItemSnapshot::discount).sum();
            long itemTax = e.getValue().stream().mapToLong(ItemSnapshot::tax).sum();
            long shippingAmount = longOf(groupCtx.get("shipAmount"));
            long shipTax = longOf(groupCtx.get("shipTax"));
            long taxAmount = itemTax + shipTax;
            long gross = subtotal - discount + shippingAmount + taxAmount;
            // Commission is charged on the pre-tax amount only (lines net of discount, plus shipping).
            List<CommissionService.Line> commissionLines = e.getValue().stream().map(i -> new CommissionService.Line(
                    i.productId() == null ? null : jdbc.query("SELECT category_id FROM products WHERE id=?",
                            rs -> rs.next() ? rs.getObject(1, UUID.class) : null, i.productId()),
                    i.unitPrice() * i.quantity() - i.discount())).toList();
            long commissionAmount = commission.commission(shopId, commissionLines, shippingAmount, currency);
            UUID sellerOrderId = UUID.randomUUID();
            String policies = jdbc.queryForObject("SELECT COALESCE(jsonb_object_agg(policy_type,policy_text),'{}'::jsonb) FROM "
                    + "(SELECT DISTINCT ON (policy_type) policy_type,policy_text FROM shop_policies WHERE shop_id=? "
                    + "ORDER BY policy_type,effective_from DESC) p", String.class, shopId);
            jdbc.update("INSERT INTO seller_orders(id,order_id,seller_id,shop_id,seller_order_number,currency_code,"
                    + "subtotal_amount_minor,shipping_amount_minor,discount_amount_minor,tax_amount_minor,"
                    + "commission_amount_minor,seller_net_amount_minor,status,shop_policy_snapshot,tax_liable_party) "
                    + "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'PAYMENT_PENDING',?::jsonb,?)", sellerOrderId, orderId, sellerId,
                    shopId, orderNumber + "-" + seq++, currency, subtotal, shippingAmount, discount, taxAmount,
                    commissionAmount, gross - commissionAmount - (platformTax ? taxAmount : 0), policies,
                    taxLiableParty);
            jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,to_status) VALUES(?,'PAYMENT_PENDING')",
                    sellerOrderId);
            sellerOrderIds.put(shopId, sellerOrderId);
            insertOrderAddress(orderId, sellerOrderId, addr, recipient, phone);
            jdbc.update("UPDATE checkout_items SET attributes_snapshot=attributes_snapshot||?::jsonb "
                    + "WHERE checkout_session_id=? AND shop_id=?", ShopSupport.json(Map.of("sellerOrderId",
                            sellerOrderId.toString(), "shipName", String.valueOf(groupCtx.get("shipName")))),
                    sessionId, shopId);
        }
        for (ItemSnapshot item : items) {
            jdbc.update("INSERT INTO order_items(seller_order_id,checkout_item_id,product_id,variant_id,"
                    + "product_name_snapshot,variant_label_snapshot,seller_sku_snapshot,product_condition_snapshot,"
                    + "quantity,currency_code,unit_price_minor,discount_amount_minor,tax_amount_minor,line_total_minor) "
                    + "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", sellerOrderIds.get(item.shopId()), item.checkoutItemId(),
                    item.productId(), item.variantId(), item.productName(), item.variantLabel(), item.sku(),
                    conditionOf(item.productId()), item.quantity(), currency, item.unitPrice(), item.discount(),
                    item.tax(), item.lineTotal());
        }
        // The provider checkout is created after this transaction commits (openCheckout).
        jdbc.update("INSERT INTO marketplace_payments(id,order_id,provider_key,currency_code,amount_minor,status,"
                + "collection_route_id,provider_account_id,payment_method) VALUES(?,?,?,?,?,'CREATED',?,?,?)",
                UUID.randomUUID(), orderId, paymentProvider.key(), currency, session[10],
                option.collectionRouteId(), option.providerAccountId(), option.paymentMethod());
        lifecycle.linkTax(orderId, sessionId);
        return orderId;
    }

    private static long longOf(Object value) {
        return value instanceof Number n ? n.longValue() : 0;
    }

    private String conditionOf(UUID productId) {
        return jdbc.query("SELECT condition FROM products WHERE id=?", rs -> rs.next() ? rs.getString(1) : null, productId);
    }

    private void insertOrderAddress(UUID orderId, UUID sellerOrderId, Map<String, String> addr, String recipient,
            String phone) {
        jdbc.update("INSERT INTO order_addresses(order_id,seller_order_id,address_type,recipient_name,address_line_1,"
                + "address_line_2,city,region,postal_code,country_code,phone_e164) VALUES(?,?,'SHIPPING',?,?,?,?,?,?,?,?)",
                orderId, sellerOrderId, recipient, addr.get("line1"), nvl(addr.get("line2")), addr.get("city"),
                nvl(addr.get("region")), nvl(addr.get("postal")), addr.get("country"), phone);
    }

    private static String nvl(String value) {
        return value == null || value.isEmpty() ? null : value;
    }

    private String orderNumber() {
        return "SO-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase();
    }

    PlacedOrder placedView(UUID orderId) {
        Object[] o = jdbc.query("SELECT o.order_number,o.status,mp.status,mp.provider_key FROM orders o "
                + "LEFT JOIN marketplace_payments mp ON mp.order_id=o.id WHERE o.id=? ORDER BY mp.created_at DESC LIMIT 1",
                rs -> rs.next() ? new Object[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4)}
                        : null, orderId);
        String url = jdbc.query("SELECT metadata->>'hostedUrl' FROM marketplace_payment_transactions t JOIN "
                + "marketplace_payments mp ON mp.id=t.payment_id WHERE mp.order_id=? AND t.transaction_type='AUTHORIZATION' "
                + "ORDER BY t.occurred_at DESC LIMIT 1", rs -> rs.next() ? rs.getString(1) : null, orderId);
        return new PlacedOrder(orderId, (String) o[0], (String) o[1], o[2] == null ? null : (String) o[2], url,
                (String) o[3], properties.paymentReturnUrlPrefix());
    }
}
