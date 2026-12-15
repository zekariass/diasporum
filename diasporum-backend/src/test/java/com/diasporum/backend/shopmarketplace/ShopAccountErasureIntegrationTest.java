package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.identity.internal.application.AccountDeletionService;
import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.PaymentsApi.PayeeRef;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.AccountErasureService;
import com.diasporum.backend.shopmarketplace.internal.application.CartService;
import com.diasporum.backend.shopmarketplace.internal.application.CatalogQueryService;
import com.diasporum.backend.shopmarketplace.internal.application.CheckoutService;
import com.diasporum.backend.shopmarketplace.internal.application.ManualPayoutSettlementService;
import com.diasporum.backend.shopmarketplace.internal.application.OrderLifecycleService;
import com.diasporum.backend.shopmarketplace.internal.application.OrderService;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentService;
import com.diasporum.backend.shopmarketplace.internal.application.ProductService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerPayoutService;
import com.diasporum.backend.shopmarketplace.internal.application.SellerService;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingConfigService;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.AddressInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.CheckoutQuote;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.OrderDetail;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PriceInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ProductInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.QuoteRequest;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.RegisterPayoutAccountRequest;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SearchFilters;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerProduct;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingMethodInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingMethodView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingProfileInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingRules;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShippingZoneView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.VariantInput;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Account erasure for the shop marketplace and payments, on real migrated PostgreSQL: a seller
 * (shop, products, dispatch address, tax number, manual bank payout account, paid and open orders)
 * and a buyer (cart, wishlist, saved address, reviews, finished and open orders) delete their
 * accounts through the real deletion service.
 *
 * <p>Rules under test: a seller's deletion is refused while money or orders are outstanding;
 * personal data is gone afterwards; every financial row and amount is untouched; the shop vanishes
 * from discovery while buyers' order history still renders; an open order keeps its delivery
 * address until it is finished and past retention; erasure is idempotent.
 */
@SpringBootTest(properties = {"diasporum.shop.moderation-mode=AUTO_APPROVE",
        "diasporum.shop.jobs.enabled=false", "diasporum.shop.tax-environment=TEST",
        "diasporum.payments.payout-data-key=" + ShopCountryCoverageIntegrationTest.PAYOUT_KEY,
        "diasporum.shop.erasure.order-retention=P30D",
        "diasporum.shop.payment-return-url=https://api.test/api/v1/shop/checkout/return?result=success&orderId={ORDER_ID}",
        "diasporum.shop.payment-cancel-url=https://api.test/api/v1/shop/checkout/return?result=cancelled&orderId={ORDER_ID}"})
@Testcontainers
@Import(ShopPaymentLifecycleIntegrationTest.ProviderConfig.class)
class ShopAccountErasureIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";
    private static final String KEY = RecordingPaymentProvider.KEY;

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @Autowired RecordingPaymentProvider provider;
    @Autowired SellerService sellers;
    @Autowired ProductService products;
    @Autowired CartService carts;
    @Autowired CheckoutService checkout;
    @Autowired ShippingConfigService shipping;
    @Autowired CatalogQueryService catalog;
    @Autowired OrderLifecycleService lifecycle;
    @Autowired OrderService orders;
    @Autowired PaymentService payments;
    @Autowired PaymentsApi paymentsApi;
    @Autowired PaymentsAdminService paymentsAdmin;
    @Autowired SellerPayoutService sellerPayouts;
    @Autowired ManualPayoutSettlementService manualPayouts;
    @Autowired AccountDeletionService deletion;
    @Autowired AccountErasureService erasure;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;

    UUID et;
    UUID gb;
    UUID sellerUser;
    UUID buyerUser;
    UUID sellerId;
    UUID shopId;
    UUID methodId;
    UUID variantId;
    UUID productId;
    UUID categoryId;
    UUID providerAccountId;
    UUID manualAccountId;
    UUID payeeAccount;
    UUID admin;

    @BeforeEach
    void setup() {
        provider.reset();
        jdbc.execute("TRUNCATE tax_transaction_reversals,payment_reconciliation_items,payment_reconciliation_runs,"
                + "marketplace_payout_attempts,marketplace_payout_items,marketplace_payouts,payee_payout_account_events,"
                + "payee_payout_accounts,settlement_funding_routes,marketplace_payout_routes,marketplace_collection_routes,"
                + "marketplace_payment_corridors,payment_provider_accounts,payment_provider_capability_history,"
                + "payment_provider_capabilities,marketplace_ledger_entries,marketplace_ledger_transactions,"
                + "seller_payout_records,seller_transfers,marketplace_refunds,marketplace_payment_transactions,"
                + "marketplace_payments,marketplace_chargeback_allocations,marketplace_disputes,seller_payment_accounts,"
                + "order_items,seller_orders,orders,checkout_items,checkout_sessions,inventory_reservations,"
                + "inventory_movements,inventory_items,product_variant_prices,product_variant_attribute_values,"
                + "product_variants,product_market_availability,product_media,products,shipping_method_rules,"
                + "shipping_methods,shipping_zone_countries,shipping_zones,shop_shipping_profiles,inventory_locations,"
                + "shop_policies,shop_media,shop_communities,shops,shopping_cart_items,shopping_carts,wishlist_items,"
                + "wishlists,discount_redemptions,discount_codes,addresses,tax_calculations,marketplace_sellers,"
                + "media_objects,marketplace_webhook_events,marketplace_country_settings,tax_provider_configurations,"
                + "marketplace_commission_rules,product_categories CASCADE");
        et = country("ET");
        gb = country("GB");
        sellerUser = user("er-seller");
        buyerUser = user("er-buyer");
        admin = admin();
        jdbc.update("INSERT INTO marketplace_country_settings(country_id,market_status,buyer_checkout_enabled,"
                + "seller_onboarding_enabled,shipping_enabled,tax_enabled,default_currency,supported_currencies) "
                + "VALUES(?,'ACTIVE',true,true,true,true,'ETB',ARRAY['ETB','USD'])", et);
        jdbc.update("INSERT INTO tax_provider_configurations(provider_key,country_id,environment,is_enabled,"
                + "non_secret_configuration) VALUES('NO_COLLECTION',?,'TEST',true,"
                + "'{\"approvalReference\":\"test-approval\"}'::jsonb)", et);
        categoryId = UUID.randomUUID();
        jdbc.update("INSERT INTO product_categories(id,category_key,is_active) VALUES(?,?,true)", categoryId,
                "er-cat-" + categoryId.toString().substring(0, 8));
        sellerId = sellers.createSeller(sellerUser, "INDIVIDUAL", null, et, "Addis Legal", "Addis Crafts").id();
        shopId = sellers.createShop(sellerUser, sellerId, "Addis Crafts", "Handmade by Abebe", et).shop().id();
        sellers.updateShippingProfile(sellerUser, shopId, new ShippingProfileInput(
                new AddressInput(et, "1 Bole Rd", null, "Addis Ababa", null, "1000"), 1, 3, null, null, null, null));
        ShippingZoneView zone = shipping.saveZone(sellerUser, shopId, null, "Ethiopia", List.of(et));
        ShippingMethodView method = shipping.saveMethod(sellerUser, shopId, zone.id(), null,
                new ShippingMethodInput("Courier", "FLAT_RATE", "USD", new ShippingRules(500L, null, null, null, 2, 5)));
        methodId = method.id();
        sellers.updatePolicy(sellerUser, shopId, "RETURNS", "14-day returns. Call Abebe on 0911223344.");
        sellers.submitShop(sellerUser, shopId);
        UUID image = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,access_scope,status,"
                + "mime_type) VALUES(?,?,'test-bucket',?,'PRODUCT','PUBLIC','READY','image/jpeg')", image, sellerUser,
                "k/" + image);
        SellerProduct product = products.create(sellerUser, shopId, new ProductInput(categoryId, "Scarf",
                "Woven, email abebe@example.com", "Brand", "NEW", Map.of(), List.of(), List.of(image), List.of(et),
                List.of(new VariantInput(null, "One size", "SKU-SC", null, 200, null, null, null, List.of(),
                        List.of(new PriceInput(et, "USD", 3000, null)), 20))));
        products.publish(sellerUser, shopId, product.id());
        productId = product.id();
        variantId = product.variants().getFirst().id();
        configureRouting();
        // The seller is paid by the manual rail: bank details registered and verified by finance.
        configureManualRail();
        jdbc.update("UPDATE payee_payout_accounts SET verification_status='PENDING_VERIFICATION',is_default=false "
                + "WHERE marketplace_seller_id=? AND provider_key=?", sellerId, KEY);
        manualAccountPayee = sellerPayouts.register(sellerUser, shopId, new RegisterPayoutAccountRequest("BANK_ACCOUNT",
                "MANUAL_PAYOUT", "USD", "Dashen Bank", "Abebe Kebede", "1000 2345 6789", null)).accounts().stream()
                .filter(a -> "MANUAL_PAYOUT".equals(a.providerKey())).findFirst().orElseThrow().id();
        paymentsAdmin.setPayeeAccountStatus(admin, manualAccountPayee, "VERIFIED", "Bank letter checked by finance");
        // Personal data the shop keeps beside the order flow.
        jdbc.update("INSERT INTO tax_registrations(registrant_type,seller_id,country_id,tax_type,registration_number,status) "
                + "VALUES('SELLER',?,?,'VAT','ET-TIN-0012345','ACTIVE')", sellerId, et);
        jdbc.update("UPDATE seller_payment_accounts SET provider_metadata='{\"email\":\"abebe@example.com\"}'::jsonb "
                + "WHERE seller_id=?", sellerId);
    }

    UUID manualAccountPayee;

    private void configureRouting() {
        jdbc.update("INSERT INTO payment_providers(provider_key,display_name,integration_type,is_active,adapter_status,"
                + "operational_status) VALUES(?,'Test pay','API',true,'IMPLEMENTED','OPERATIONAL') "
                + "ON CONFLICT (provider_key) DO UPDATE SET is_active=true,adapter_status='IMPLEMENTED',"
                + "operational_status='OPERATIONAL'", KEY);
        capability(KEY, "COLLECT_PAYMENT", gb, "USD", "CARD");
        capability(KEY, "CONNECTED_ACCOUNT_ONBOARDING", et, "USD", null);
        capability(KEY, "CREATE_TRANSFER", et, "USD", null);
        providerAccountId = account(KEY, "platform");
        jdbc.update("INSERT INTO marketplace_collection_routes(market_country_id,buyer_country_id,currency_code,"
                + "payment_method,provider_account_id,is_active) VALUES(?,?,'USD','CARD',?,true)", et, gb,
                providerAccountId);
        jdbc.update("INSERT INTO marketplace_payout_routes(payee_country_id,currency_code,destination_type,"
                + "provider_account_id,is_active) VALUES(?,'USD','CONNECTED_ACCOUNT',?,true)", et, providerAccountId);
        jdbc.update("INSERT INTO settlement_funding_routes(collection_account_id,payout_account_id,currency_code,"
                + "funding_mechanism,is_active,compliance_approved_at,compliance_reference) "
                + "VALUES(?,?,'USD','SAME_PROVIDER_BALANCE',true,now(),'TEST-APPROVAL')", providerAccountId,
                providerAccountId);
        UUID spa = jdbc.queryForObject("INSERT INTO seller_payment_accounts(seller_id,provider_key,connected_account_id,"
                + "account_type,onboarding_status,charges_enabled,payouts_enabled,details_submitted) "
                + "VALUES(?,?,'acct_et','EXPRESS','COMPLETE',true,true,true) RETURNING id", UUID.class, sellerId, KEY);
        payeeAccount = paymentsApi.upsertConnectedAccount(new PayeeRef(PaymentsApi.PAYEE_MARKETPLACE_SELLER, sellerId, et),
                KEY, spa, "acct_et", et, sellerUser);
        paymentsApi.syncConnectedAccount(spa, true, true, false, false);
    }

    private void configureManualRail() {
        jdbc.update("UPDATE payment_providers SET is_active=true,operational_status='OPERATIONAL' WHERE provider_key=?",
                PaymentsApi.MANUAL_PAYOUT_PROVIDER);
        capability(PaymentsApi.MANUAL_PAYOUT_PROVIDER, "PAYOUT_TO_BANK", et, "USD", null);
        manualAccountId = account(PaymentsApi.MANUAL_PAYOUT_PROVIDER, "treasury");
        jdbc.update("INSERT INTO marketplace_payout_routes(payee_country_id,currency_code,destination_type,"
                + "provider_account_id,is_active) VALUES(?,'USD','BANK_ACCOUNT',?,true)", et, manualAccountId);
        jdbc.update("INSERT INTO settlement_funding_routes(collection_account_id,payout_account_id,currency_code,"
                + "funding_mechanism,is_active,compliance_approved_at,compliance_reference) "
                + "VALUES(?,?,'USD','PLATFORM_TREASURY_TRANSFER',true,now(),'TREASURY-APPROVAL')", providerAccountId,
                manualAccountId);
    }

    private UUID capability(String providerKey, String capability, UUID country, String currency, String method) {
        return jdbc.queryForObject("INSERT INTO payment_provider_capabilities(provider_key,capability,platform_country_id,"
                + "country_id,currency_code,payment_method,verification_status,source_url,verified_on,is_enabled) "
                + "VALUES(?,?,?,?,?,?,'VERIFIED_SUPPORTED','https://example.invalid/docs',current_date,true) RETURNING id",
                UUID.class, providerKey, capability, gb, country, currency, method);
    }

    private UUID account(String providerKey, String label) {
        return jdbc.queryForObject("INSERT INTO payment_provider_accounts(provider_key,account_label,merchant_country_id,"
                + "environment,secret_reference,status,compliance_approved_at,compliance_reference) "
                + "VALUES(?,?,?,'TEST','TEST_SECRET','ACTIVE',now(),'TEST-APPROVAL') RETURNING id", UUID.class,
                providerKey, label, gb);
    }

    private UUID country(String iso2) {
        return jdbc.queryForObject("SELECT id FROM countries WHERE iso2=?", UUID.class, iso2);
    }

    private UUID user(String subject) {
        UUID userId = IdentityTestSupport.provision(ctx, ISSUER, subject + "-" + UUID.randomUUID());
        jdbc.update("UPDATE profiles SET profile_completed_at=now() WHERE id=?", userId);
        return userId;
    }

    private UUID admin() {
        UUID admin = user("er-admin");
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')", admin);
        return admin;
    }

    // ------------------------------------------------------------------ order helpers

    /** A 35.00 USD order from the buyer, paid; returns the seller order. */
    private UUID paidOrder() {
        carts.add(buyerUser, variantId, 1, et, "USD");
        UUID address = carts.createAddress(buyerUser, new AddressInput(et, "9 Piassa", null, "Addis Ababa", null, "1000")).id();
        CheckoutQuote quote = checkout.quote(buyerUser, new QuoteRequest(et, "USD", address, "Buyer", "+251911000000",
                Map.of(shopId, "METHOD:" + methodId), List.of(), "GB"));
        assertTrue(quote.canPlaceOrder(), () -> "blocking=" + quote.blockingIssues());
        UUID orderId = checkout.place(buyerUser, quote.checkoutSessionId(), null, null).orderId();
        provider.markPaid(jdbc.queryForObject("SELECT provider_checkout_id FROM marketplace_payments WHERE order_id=?",
                String.class, orderId));
        payments.reconcilePayment(orderId);
        return jdbc.queryForObject("SELECT id FROM seller_orders WHERE order_id=?", UUID.class, orderId);
    }

    private UUID orderOf(UUID sellerOrderId) {
        return jdbc.queryForObject("SELECT order_id FROM seller_orders WHERE id=?", UUID.class, sellerOrderId);
    }

    /** Delivered long ago, earnings released, manual payout paid by finance: nothing outstanding. */
    private void settle(UUID sellerOrderId, int daysAgo) {
        jdbc.update("UPDATE seller_orders SET status='DELIVERED',dispatched_at=now()-make_interval(days=>?+1),"
                + "delivered_at=now()-make_interval(days=>?),updated_at=now()-make_interval(days=>?) WHERE id=?",
                daysAgo, daysAgo, daysAgo, sellerOrderId);
        if (Boolean.FALSE.equals(jdbc.queryForObject("SELECT funds_released_at IS NOT NULL FROM seller_orders WHERE id=?",
                Boolean.class, sellerOrderId))) {
            lifecycle.releaseSellerOrder(sellerOrderId);
        }
        UUID payout = jdbc.queryForObject("SELECT p.id FROM marketplace_payouts p JOIN marketplace_payout_items i "
                + "ON i.payout_id=p.id WHERE i.seller_order_id=?", UUID.class, sellerOrderId);
        manualPayouts.markPaid(admin, payout, "FT-" + payout.toString().substring(0, 8), null);
        jdbc.update("UPDATE seller_orders SET updated_at=now()-make_interval(days=>?) WHERE id=?", daysAgo, sellerOrderId);
    }

    private long balance(String account) {
        return jdbc.queryForObject("SELECT COALESCE(sum(CASE entry_side WHEN 'CREDIT' THEN amount_minor "
                + "ELSE -amount_minor END),0) FROM marketplace_ledger_entries WHERE ledger_account_code=?", Long.class,
                account);
    }

    private void requestAndErase(UUID user) {
        deletion.request(user, "DELETE");
        jdbc.update("UPDATE privacy_data_requests SET scheduled_for=now()-interval '1 minute' WHERE user_id=?", user);
        deletion.eraseDue();
        assertEquals("DELETED", jdbc.queryForObject("SELECT account_status::text FROM users WHERE id=?", String.class, user));
    }

    /** Every financial row and amount the erasure must leave exactly as it was. */
    private String financialSnapshot() {
        return String.join("|",
                jdbc.queryForObject("SELECT count(*)||':'||COALESCE(sum(total_amount_minor),0)||':'||string_agg(DISTINCT "
                        + "customer_user_id::text,',') FROM orders", String.class),
                jdbc.queryForObject("SELECT count(*)||':'||COALESCE(sum(subtotal_amount_minor+shipping_amount_minor"
                        + "+commission_amount_minor+seller_net_amount_minor),0) FROM seller_orders", String.class),
                jdbc.queryForObject("SELECT count(*)||':'||COALESCE(sum(line_total_minor),0) FROM order_items", String.class),
                jdbc.queryForObject("SELECT count(*)||':'||COALESCE(sum(amount_minor),0) FROM marketplace_ledger_entries",
                        String.class),
                jdbc.queryForObject("SELECT count(*)||':'||COALESCE(sum(amount_minor),0) FROM marketplace_payments",
                        String.class),
                jdbc.queryForObject("SELECT count(*)||':'||COALESCE(sum(amount_minor),0) FROM marketplace_payouts",
                        String.class),
                jdbc.queryForObject("SELECT count(*) FROM payee_payout_accounts", String.class),
                jdbc.queryForObject("SELECT count(*) FROM checkout_sessions", String.class),
                jdbc.queryForObject("SELECT count(*) FROM discount_redemptions", String.class));
    }

    private int rowsMentioning(String table, String... needles) {
        String patterns = String.join(",", java.util.Arrays.stream(needles).map(n -> "'%" + n + "%'").toList());
        return jdbc.queryForObject("SELECT count(*) FROM " + table + " t WHERE t::text ILIKE ANY (ARRAY[" + patterns + "])",
                Integer.class);
    }

    // ------------------------------------------------------------------ the veto

    @Test
    void aSellerCannotDeleteTheAccountWhileOrdersOrMoneyAreOutstanding() {
        UUID so = paidOrder(); // PLACED: the seller still has to ship it
        assertEquals("ACCOUNT_DELETION_OPEN_SELLER_ORDERS", erasure.blocker(sellerUser));
        ResponseStatusException refused = assertThrows(ResponseStatusException.class,
                () -> deletion.request(sellerUser, "DELETE"));
        assertEquals(409, refused.getStatusCode().value());
        assertEquals("ACCOUNT_DELETION_OPEN_SELLER_ORDERS", refused.getReason());
        assertEquals("ACTIVE", jdbc.queryForObject("SELECT account_status::text FROM users WHERE id=?", String.class,
                sellerUser));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM privacy_data_requests WHERE user_id=?",
                Integer.class, sellerUser));

        // Delivered, but the earnings are still held: money is owed to the seller.
        jdbc.update("UPDATE seller_orders SET status='DELIVERED',delivered_at=now(),updated_at=now() WHERE id=?", so);
        assertTrue(balance("SELLER.PENDING") > 0);
        assertEquals("ACCOUNT_DELETION_SELLER_BALANCE_OUTSTANDING", erasure.blocker(sellerUser));

        // Released into a manual payout that finance has not paid yet.
        lifecycle.releaseSellerOrder(so);
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM marketplace_payouts WHERE "
                + "status='AWAITING_MANUAL_PAYMENT'", Integer.class));
        assertEquals("ACCOUNT_DELETION_SELLER_BALANCE_OUTSTANDING", erasure.blocker(sellerUser));

        // Finance pays it: nothing is owed any more.
        settle(so, 9);
        assertNull(erasure.blocker(sellerUser));
        assertEquals("DELETION_PENDING", deletion.request(sellerUser, "DELETE").status());
        assertEquals("DELETION_PENDING", deletion.request(sellerUser, "DELETE").status(), "repeating is harmless");
    }

    @Test
    void anOpenReturnOrDisputeAlsoBlocksTheDeletion() {
        UUID so = paidOrder();
        settle(so, 9);
        assertNull(erasure.blocker(sellerUser));
        jdbc.update("INSERT INTO return_requests(seller_order_id,customer_user_id,reason_code,description,status) "
                + "VALUES(?,?,'DAMAGED','Broken, call me','REQUESTED')", so, buyerUser);
        assertEquals("ACCOUNT_DELETION_OPEN_CASES", erasure.blocker(sellerUser));
        jdbc.update("UPDATE return_requests SET status='CLOSED' WHERE seller_order_id=?", so);
        assertNull(erasure.blocker(sellerUser));
    }

    @Test
    void aBuyerIsNeverBlocked() {
        paidOrder(); // an open order of the buyer
        assertNull(erasure.blocker(buyerUser));
        assertEquals("DELETION_PENDING", deletion.request(buyerUser, "DELETE").status());
    }

    // ------------------------------------------------------------------ the seller

    @Test
    void aSettledSellersPersonalDataIsGoneAndEveryFinancialRowIsKept() {
        UUID so = paidOrder();
        settle(so, 9);
        UUID orderId = orderOf(so);
        OrderDetail before = orders.detail(buyerUser, orderId);
        assertEquals("Addis Crafts", before.sellerOrders().getFirst().shopName());
        UUID origin = jdbc.queryForObject("SELECT origin_address_id FROM shop_shipping_profiles WHERE shop_id=?", UUID.class,
                shopId);
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM payee_manual_payout_details", Integer.class));
        String financial = financialSnapshot();
        String buyerAddress = jdbc.queryForObject("SELECT string_agg(t::text,',' ORDER BY id) FROM order_addresses t WHERE order_id=? "
                + "AND address_type='SHIPPING'", String.class, orderId);

        requestAndErase(sellerUser);

        // Identity and privacy request completed in the same run.
        assertEquals("COMPLETED", jdbc.queryForObject("SELECT status::text FROM privacy_data_requests WHERE user_id=?",
                String.class, sellerUser));
        // Seller and shop: renamed, closed, hidden.
        assertEquals("Deleted seller", jdbc.queryForObject("SELECT legal_name FROM marketplace_sellers WHERE id=?",
                String.class, sellerId));
        assertEquals("Closed shop", jdbc.queryForObject("SELECT display_name FROM marketplace_sellers WHERE id=?",
                String.class, sellerId));
        assertEquals("CLOSED", jdbc.queryForObject("SELECT status FROM marketplace_sellers WHERE id=?", String.class,
                sellerId));
        assertEquals("Closed shop", jdbc.queryForObject("SELECT name FROM shops WHERE id=?", String.class, shopId));
        assertTrue(jdbc.queryForObject("SELECT slug FROM shops WHERE id=?", String.class, shopId).startsWith("closed-"));
        assertNull(jdbc.queryForObject("SELECT description FROM shops WHERE id=?", String.class, shopId));
        assertEquals("CLOSED", jdbc.queryForObject("SELECT status FROM shops WHERE id=?", String.class, shopId));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM shop_policies WHERE policy_text<>'[Removed]' "
                + "AND shop_id=?", Integer.class, shopId));
        assertEquals("ARCHIVED", jdbc.queryForObject("SELECT status FROM products WHERE id=?", String.class, productId));
        assertNull(jdbc.queryForObject("SELECT description FROM products WHERE id=?", String.class, productId));
        // The shop is gone from browse and search; a direct link is a 404.
        assertEquals("SHOP_NOT_FOUND", assertThrows(ResponseStatusException.class,
                () -> catalog.shop(buyerUser, shopId)).getReason());
        assertTrue(catalog.search(buyerUser, new SearchFilters(et, "USD", null, null, null, List.of(), null, null, null,
                Map.of(), false, null, null), null, 20).items().isEmpty());
        // Dispatch address, tax number, provider metadata.
        assertNull(jdbc.queryForObject("SELECT address_line_1 FROM addresses WHERE id=?", String.class, origin));
        assertNull(jdbc.queryForObject("SELECT city FROM addresses WHERE id=?", String.class, origin));
        assertNull(jdbc.queryForObject("SELECT owner_user_id FROM addresses WHERE id=?", UUID.class, origin));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM addresses WHERE owner_user_id=?", Integer.class,
                sellerUser));
        assertTrue(jdbc.queryForObject("SELECT registration_number FROM tax_registrations WHERE seller_id=?", String.class,
                sellerId).startsWith("REDACTED-"));
        assertEquals("{}", jdbc.queryForObject("SELECT provider_metadata::text FROM seller_payment_accounts WHERE "
                + "seller_id=?", String.class, sellerId));
        // Payout details: deleted; the accounts are revoked and keep only the audit trail.
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM payee_manual_payout_details", Integer.class));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM payee_payout_accounts WHERE "
                + "verification_status<>'REVOKED' OR is_default", Integer.class));
        assertTrue(jdbc.queryForObject("SELECT count(*) FROM payee_payout_account_events WHERE event_type="
                + "'STATUS_CHANGED' AND to_value='REVOKED'", Integer.class) >= 2, "the audit trail records the revocation");
        assertEquals("Erased payout account", jdbc.queryForObject("SELECT display_label FROM payee_payout_accounts "
                + "WHERE id=?", String.class, manualAccountPayee));
        // No personal data of the seller is left in any table the shop or payments owns.
        for (String table : List.of("marketplace_sellers", "shops", "shop_policies", "products", "addresses",
                "payee_payout_accounts", "payee_manual_payout_details", "tax_registrations", "seller_payment_accounts")) {
            assertEquals(0, rowsMentioning(table, "Abebe", "Dashen", "Addis Legal", "Addis Crafts", "Bole", "0911223344",
                    "ET-TIN"), table);
        }

        // Financial and tax records are untouched, and so is the buyer's order.
        assertEquals(financial, financialSnapshot());
        assertEquals(buyerAddress, jdbc.queryForObject("SELECT string_agg(t::text,',' ORDER BY id) FROM order_addresses t WHERE order_id=? "
                + "AND address_type='SHIPPING'", String.class, orderId), "the buyer's data is not the seller's to erase");
        OrderDetail after = orders.detail(buyerUser, orderId);
        assertEquals(before.totals(), after.totals());
        assertEquals("Closed shop", after.sellerOrders().getFirst().shopName());
        assertEquals(before.sellerOrders().getFirst().total(), after.sellerOrders().getFirst().total());
        assertEquals(before.sellerOrders().getFirst().items().size(), after.sellerOrders().getFirst().items().size());

        // Running it again changes nothing.
        erasure.erase(sellerUser);
        assertEquals(0, erasure.finishPending());
        assertEquals(financial, financialSnapshot());
    }

    @Test
    void aSellerWhoseMoneyAppearsAfterTheRequestIsClosedOnlyOnceItIsSettled() {
        // The race the veto cannot prevent: an order was already being paid when deletion was requested.
        UUID so = paidOrder();
        erasure.erase(sellerUser); // as if erased with the order open
        // Hidden and anonymised at once...
        assertEquals("Closed shop", jdbc.queryForObject("SELECT name FROM shops WHERE id=?", String.class, shopId));
        assertEquals("Deleted seller", jdbc.queryForObject("SELECT legal_name FROM marketplace_sellers WHERE id=?",
                String.class, sellerId));
        assertEquals("ARCHIVED", jdbc.queryForObject("SELECT status FROM products WHERE id=?", String.class, productId));
        // ...but the seller is not closed and the bank details are kept: money is still to be paid.
        assertEquals("ACTIVE", jdbc.queryForObject("SELECT status FROM marketplace_sellers WHERE id=?", String.class,
                sellerId));
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM payee_manual_payout_details", Integer.class));
        assertEquals("VERIFIED", jdbc.queryForObject("SELECT verification_status FROM payee_payout_accounts WHERE id=?",
                String.class, manualAccountPayee));
        jdbc.update("UPDATE users SET account_status='DELETED',deleted_at=now() WHERE id=?", sellerUser);
        assertEquals(0, erasure.finishPending(), "nothing settled yet");
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM payee_manual_payout_details", Integer.class));

        // The order is delivered, released and paid out by finance - to the account that is still there.
        jdbc.update("UPDATE seller_orders SET status='DELIVERED',delivered_at=now(),updated_at=now() WHERE id=?", so);
        lifecycle.releaseSellerOrder(so);
        UUID payout = jdbc.queryForObject("SELECT id FROM marketplace_payouts WHERE status='AWAITING_MANUAL_PAYMENT'",
                UUID.class);
        assertEquals(manualAccountPayee, jdbc.queryForObject("SELECT payee_payout_account_id FROM marketplace_payouts "
                + "WHERE id=?", UUID.class, payout));
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM payee_manual_payout_details", Integer.class));
        assertEquals(0, erasure.finishPending(), "a payout is in flight");
        assertEquals("ACTIVE", jdbc.queryForObject("SELECT status FROM marketplace_sellers WHERE id=?", String.class,
                sellerId));
        manualPayouts.markPaid(admin, payout, "FT-LATE", null);
        String financial = financialSnapshot();

        assertEquals(1, erasure.finishPending());
        assertEquals("CLOSED", jdbc.queryForObject("SELECT status FROM marketplace_sellers WHERE id=?", String.class,
                sellerId));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM payee_manual_payout_details", Integer.class));
        assertEquals(0, rowsMentioning("payee_payout_accounts", "Dashen", "Abebe"));
        assertEquals(financial, financialSnapshot());
        assertEquals(0, erasure.finishPending(), "and it is done");
    }

    @Test
    void manualPayoutDetailsStayImmutableExceptThroughTheErasurePath() {
        assertThrows(DataAccessException.class, () -> jdbc.update("DELETE FROM payee_manual_payout_details"));
        assertThrows(DataAccessException.class, () -> jdbc.update("UPDATE payee_manual_payout_details "
                + "SET account_holder_name='Someone Else'"));
        // Not even with the erasure switch on: only deletion is ever allowed.
        org.springframework.transaction.support.TransactionTemplate tx = new org.springframework.transaction.support
                .TransactionTemplate(ctx.getBean(org.springframework.transaction.PlatformTransactionManager.class));
        assertThrows(DataAccessException.class, () -> tx.executeWithoutResult(s -> {
            jdbc.queryForObject("SELECT set_config('diasporum.erase_payout_details','on',true)", String.class);
            jdbc.update("UPDATE payee_manual_payout_details SET account_holder_name='Someone Else'");
        }));
        assertEquals(1, (int) jdbc.queryForObject("SELECT count(*) FROM payee_manual_payout_details WHERE "
                + "account_holder_name='Abebe Kebede'", Integer.class));
    }

    // ------------------------------------------------------------------ the buyer

    @Test
    void aBuyersPersonalDataGoesButAnOpenOrderKeepsItsAddressUntilItIsFinished() {
        UUID finished = paidOrder();
        settle(finished, 40); // delivered 40 days ago, retention is 30 days
        UUID open = paidOrder();
        UUID finishedOrder = orderOf(finished);
        UUID openOrder = orderOf(open);
        // Cart, wishlist, address book and reviews.
        carts.add(buyerUser, variantId, 1, et, "USD");
        carts.addToWishlist(buyerUser, productId);
        jdbc.update("INSERT INTO shop_reviews(shop_id,seller_order_id,reviewer_user_id,rating,review_text,status) "
                + "VALUES(?,?,?,5,'Great, I live at 9 Piassa','PUBLISHED')", shopId, finished, buyerUser);
        jdbc.update("INSERT INTO return_requests(seller_order_id,customer_user_id,reason_code,description,status) "
                + "VALUES(?,?,'DAMAGED','Box was open, phone me on 0911000000','CLOSED')", finished, buyerUser);
        assertTrue(jdbc.queryForObject("SELECT count(*) FROM addresses WHERE owner_user_id=?", Integer.class, buyerUser) > 0);
        String financial = financialSnapshot();

        requestAndErase(buyerUser);

        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM shopping_carts WHERE user_id=?", Integer.class,
                buyerUser));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM wishlists WHERE user_id=?", Integer.class, buyerUser));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM shop_reviews WHERE reviewer_user_id=?",
                Integer.class, buyerUser));
        assertEquals(0, (int) jdbc.queryForObject("SELECT count(*) FROM addresses WHERE owner_user_id=?", Integer.class,
                buyerUser));
        assertEquals(0, rowsMentioning("addresses", "Piassa"));
        // The finished order is anonymised: no name, street, city or phone; country and amounts stay.
        var anonymised = jdbc.queryForMap("SELECT DISTINCT recipient_name,address_line_1,city,postal_code,phone_e164,country_code "
                + "FROM order_addresses WHERE order_id=? AND address_type='SHIPPING'", finishedOrder);
        assertEquals("Deleted user", anonymised.get("recipient_name"));
        assertEquals("Removed", anonymised.get("address_line_1"));
        assertEquals("Removed", anonymised.get("city"));
        assertNull(anonymised.get("postal_code"));
        assertNull(anonymised.get("phone_e164"));
        assertEquals("ET", anonymised.get("country_code").toString().trim());
        assertNull(jdbc.queryForObject("SELECT description FROM return_requests WHERE seller_order_id=?", String.class,
                finished));
        // The open order still needs its address: the seller has to ship to it.
        assertEquals("Buyer", jdbc.queryForObject("SELECT DISTINCT recipient_name FROM order_addresses WHERE order_id=? "
                + "AND address_type='SHIPPING'", String.class, openOrder));
        assertEquals("9 Piassa", jdbc.queryForObject("SELECT DISTINCT address_line_1 FROM order_addresses WHERE order_id=? "
                + "AND address_type='SHIPPING'", String.class, openOrder));
        // Financial rows are all there.
        assertEquals(financial, financialSnapshot());

        // Delivered but still inside the retention window: still kept.
        jdbc.update("UPDATE seller_orders SET status='DELIVERED',delivered_at=now(),updated_at=now() WHERE id=?", open);
        assertEquals(0, erasure.finishPending());
        assertEquals("Buyer", jdbc.queryForObject("SELECT DISTINCT recipient_name FROM order_addresses WHERE order_id=? "
                + "AND address_type='SHIPPING'", String.class, openOrder));
        // An open case also keeps it, however old the order.
        jdbc.update("UPDATE seller_orders SET delivered_at=now()-interval '40 days',updated_at=now()-interval '40 days' "
                + "WHERE id=?", open);
        jdbc.update("INSERT INTO return_requests(seller_order_id,customer_user_id,reason_code,description,status) "
                + "VALUES(?,?,'DAMAGED','Cracked','REQUESTED')", open, buyerUser);
        assertEquals(0, erasure.finishPending());
        assertEquals("Buyer", jdbc.queryForObject("SELECT DISTINCT recipient_name FROM order_addresses WHERE order_id=? "
                + "AND address_type='SHIPPING'", String.class, openOrder));
        // Finished and past retention: the sweep anonymises it.
        jdbc.update("UPDATE return_requests SET status='CLOSED' WHERE seller_order_id=?", open);
        assertEquals(1, erasure.finishPending());
        assertEquals("Deleted user", jdbc.queryForObject("SELECT DISTINCT recipient_name FROM order_addresses WHERE order_id=? "
                + "AND address_type='SHIPPING'", String.class, openOrder));
        assertNull(jdbc.queryForObject("SELECT description FROM return_requests WHERE seller_order_id=?", String.class, open));
        assertEquals(financial, financialSnapshot());
        assertEquals(0, erasure.finishPending(), "idempotent");
        assertFalse(rowsMentioning("order_addresses", "Piassa", "0911000000") > 0);
    }

    @Test
    void aCancelledOrderNeedsNoRetention() {
        UUID so = paidOrder();
        jdbc.update("UPDATE seller_orders SET status='CANCELLED',updated_at=now() WHERE id=?", so);
        erasure.erase(buyerUser);
        assertEquals("Deleted user", jdbc.queryForObject("SELECT DISTINCT recipient_name FROM order_addresses WHERE order_id=? "
                + "AND address_type='SHIPPING'", String.class, orderOf(so)));
    }
}
