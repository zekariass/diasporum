package com.diasporum.backend.shopmarketplace.internal.application;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.PaymentsApi.PayeeRef;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * What the shop marketplace does when a Diasporum account is deleted.
 *
 * <h3>Rules</h3>
 * <ol>
 *   <li><b>Never lose a seller's money, never break an order.</b> Deleting an account is
 *       <em>refused</em> ({@link #blocker}) while the user, as an individual seller, has an open
 *       order to fulfil, a positive ledger balance (SELLER.PENDING / PAYABLE / RESERVED), a payout or
 *       transfer in flight, or an open return / dispute. The seller settles first, then deletes. A
 *       buyer is never blocked: the buyer's open orders carry on and keep their delivery address
 *       until they are settled (rule 3).</li>
 *   <li><b>Erased at once</b> (inside the erasure transaction): carts, wishlists, the buyer's
 *       reviews, private saved / dispatch addresses, the individual seller's names, shops (closed,
 *       renamed "Closed shop", description / policies / media removed), products (archived, text
 *       removed), promotions (cancelled), tax registration numbers, provider metadata, and - through
 *       {@link PaymentsApi#erasePayeePayoutData} - the seller's bank / mobile-money details.</li>
 *   <li><b>Kept, anonymised later</b>: an order's delivery / billing address, the buyer's return
 *       and dispute free text and the seller's dispute response are anonymised once every seller
 *       order of the order is finished (no open order, return, dispute or refund) and a retention
 *       period has passed since its last activity (default 120 days: the card-network chargeback
 *       window; {@code diasporum.shop.erasure.order-retention}). {@link #finishPending} does that
 *       sweep. It also finishes a seller whose erasure had to wait because money appeared after
 *       the deletion was requested.</li>
 *   <li><b>Kept as financial / tax records</b>: orders, order lines, seller orders, amounts, the
 *       append-only ledger, payments, refunds, transfers, payouts, chargebacks, tax calculations,
 *       tax documents, discount redemptions, audit trails. They keep pointing at the anonymised
 *       account; nothing is deleted from them and no ledger row is touched.</li>
 * </ol>
 * Every step is idempotent: running it again changes nothing.
 */
@Service
public class AccountErasureService {

    private static final Logger log = LoggerFactory.getLogger(AccountErasureService.class);

    static final String REMOVED = "[Removed]";
    static final String DELETED_USER = "Deleted user";
    static final String CLOSED_SHOP = "Closed shop";

    /** Seller-order statuses in which somebody still has to act (PAYMENT_PENDING times out by age instead). */
    static final String ACTIVE_ORDER_STATUSES = "('PLACED','ACCEPTED','PROCESSING','PARTIALLY_DISPATCHED','DISPATCHED',"
            + "'CANCEL_REQUESTED','RETURN_REQUESTED')";

    private final JdbcTemplate jdbc;
    private final PaymentsApi payments;
    private final TransactionTemplate requiresNew;
    private final Duration orderRetention;

    public AccountErasureService(ShopSupport support, PaymentsApi payments, PlatformTransactionManager transactionManager,
            @Value("${diasporum.shop.erasure.order-retention:P120D}") Duration orderRetention) {
        this.jdbc = support.jdbc();
        this.payments = payments;
        this.requiresNew = new TransactionTemplate(transactionManager);
        this.requiresNew.setPropagationBehavior(org.springframework.transaction.TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.orderRetention = orderRetention;
    }

    // ------------------------------------------------------------------ the veto

    /**
     * Why the account cannot be deleted yet, as a machine code, or null when it can. Only an
     * individual seller's own shop matters; a Business Account's shops belong to the workspace.
     */
    @Transactional(readOnly = true)
    public String blocker(UUID userId) {
        UUID sellerId = sellerOf(userId);
        return sellerId == null ? null : sellerBlocker(sellerId);
    }

    private String sellerBlocker(UUID sellerId) {
        if (exists("SELECT EXISTS(SELECT 1 FROM seller_orders WHERE seller_id=? AND status IN " + ACTIVE_ORDER_STATUSES
                + ")", sellerId)
                || exists("SELECT EXISTS(SELECT 1 FROM seller_orders so JOIN orders o ON o.id=so.order_id "
                        + "WHERE so.seller_id=? AND so.status='PAYMENT_PENDING' AND o.status='PAYMENT_PENDING')", sellerId)) {
            return "ACCOUNT_DELETION_OPEN_SELLER_ORDERS";
        }
        if (exists("SELECT EXISTS(SELECT 1 FROM (SELECT e.currency_code,sum(CASE e.entry_side WHEN 'CREDIT' THEN "
                + "e.amount_minor ELSE -e.amount_minor END) AS owed FROM marketplace_ledger_entries e WHERE e.seller_id=? "
                + "AND e.ledger_account_code IN ('SELLER.PENDING','SELLER.PAYABLE','SELLER.RESERVED') "
                + "GROUP BY e.currency_code) b WHERE b.owed>0)", sellerId)) {
            return "ACCOUNT_DELETION_SELLER_BALANCE_OUTSTANDING";
        }
        if (exists("SELECT EXISTS(SELECT 1 FROM marketplace_payouts WHERE marketplace_seller_id=? AND status IN "
                + "('BLOCKED','PENDING','AWAITING_MANUAL_PAYMENT','PROCESSING')) OR EXISTS(SELECT 1 FROM seller_transfers st "
                + "JOIN seller_orders so ON so.id=st.seller_order_id WHERE so.seller_id=? AND st.status IN "
                + "('PENDING','PROCESSING'))", sellerId, sellerId)) {
            return "ACCOUNT_DELETION_SELLER_PAYOUT_PENDING";
        }
        if (exists("SELECT EXISTS(SELECT 1 FROM return_requests r JOIN seller_orders so ON so.id=r.seller_order_id "
                + "WHERE so.seller_id=? AND r.status NOT IN " + OrderLifecycleService.OPEN_RETURN_EXCLUDED + ") "
                + "OR EXISTS(SELECT 1 FROM marketplace_disputes d JOIN seller_orders so ON so.id=d.seller_order_id "
                + "WHERE so.seller_id=? AND d.status IN ('OPEN','NEEDS_RESPONSE','UNDER_REVIEW')) "
                + "OR EXISTS(SELECT 1 FROM marketplace_refunds f JOIN seller_orders so ON so.id=f.seller_order_id "
                + "WHERE so.seller_id=? AND f.status IN ('REQUESTED','PENDING'))", sellerId, sellerId, sellerId)) {
            return "ACCOUNT_DELETION_OPEN_CASES";
        }
        return null;
    }

    /** Refuses the deletion request with the blocker's code. */
    public void requireDeletable(UUID userId) {
        String blocker = blocker(userId);
        if (blocker != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, blocker);
        }
    }

    // ------------------------------------------------------------------ the erasure

    /** Erases / anonymises everything the shop holds for {@code userId}. Safe to repeat. */
    @Transactional
    public void erase(UUID userId) {
        eraseBuyerData(userId);
        UUID sellerId = sellerOf(userId);
        if (sellerId != null) {
            eraseSeller(sellerId, userId);
        }
        scrubPrivateAddresses(userId);
        anonymiseSettledOrders(userId);
    }

    private void eraseBuyerData(UUID userId) {
        jdbc.update("DELETE FROM shopping_cart_items WHERE cart_id IN (SELECT id FROM shopping_carts WHERE user_id=?)", userId);
        jdbc.update("DELETE FROM shopping_carts WHERE user_id=?", userId);
        jdbc.update("DELETE FROM wishlist_items WHERE wishlist_id IN (SELECT id FROM wishlists WHERE user_id=?)", userId);
        jdbc.update("DELETE FROM wishlists WHERE user_id=?", userId);
        // Like directory reviews: the author's reviews go (review media rows cascade); the average
        // shop / product rating is computed from the remaining reviews.
        jdbc.update("DELETE FROM product_reviews WHERE reviewer_user_id=?", userId);
        jdbc.update("DELETE FROM shop_reviews WHERE reviewer_user_id=?", userId);
    }

    /**
     * An individual seller: names, shops and everything that identifies or advertises them go at
     * once; the seller is closed and its payout details deleted as soon as nothing is owed.
     */
    private void eraseSeller(UUID sellerId, UUID userId) {
        jdbc.update("UPDATE marketplace_sellers SET legal_name='Deleted seller',display_name=?,updated_at=now() "
                + "WHERE id=? AND (legal_name<>'Deleted seller' OR display_name<>?)", CLOSED_SHOP, sellerId, CLOSED_SHOP);
        // Shops: gone from browse and search (the account is no longer ACTIVE, and now the shop is CLOSED);
        // buyers' order history still renders, with "Closed shop" as the shop name.
        jdbc.update("UPDATE shops SET name=?,slug='closed-' || replace(id::text,'-',''),description=NULL,"
                + "show_origin_town=false,status='CLOSED',closed_at=COALESCE(closed_at,now()),updated_at=now() "
                + "WHERE seller_id=? AND (name<>? OR status<>'CLOSED' OR description IS NOT NULL OR show_origin_town)",
                CLOSED_SHOP, sellerId, CLOSED_SHOP);
        String shopIds = "(SELECT id FROM shops WHERE seller_id=?)";
        jdbc.update("UPDATE shop_policies SET policy_text=? WHERE shop_id IN " + shopIds + " AND policy_text<>?",
                REMOVED, sellerId, REMOVED);
        jdbc.update("DELETE FROM shop_media WHERE shop_id IN " + shopIds, sellerId);
        jdbc.update("UPDATE products SET status='ARCHIVED',deleted_at=COALESCE(deleted_at,now()),description=NULL,"
                + "updated_at=now() WHERE shop_id IN " + shopIds + " AND (status<>'ARCHIVED' OR deleted_at IS NULL "
                + "OR description IS NOT NULL)", sellerId);
        jdbc.update("UPDATE product_variants SET status='ARCHIVED',updated_at=now() WHERE status<>'ARCHIVED' "
                + "AND product_id IN (SELECT id FROM products WHERE shop_id IN " + shopIds + ")", sellerId);
        jdbc.update("UPDATE marketplace_promotions SET status='CANCELLED',updated_at=now() WHERE shop_id IN " + shopIds
                + " AND status NOT IN ('ENDED','CANCELLED')", sellerId);
        jdbc.update("UPDATE discount_codes SET status='CANCELLED' WHERE shop_id IN " + shopIds
                + " AND status IN ('ACTIVE','PAUSED')", sellerId);
        jdbc.update("UPDATE shop_shipping_profiles SET status='INACTIVE',is_default=false,updated_at=now() WHERE shop_id IN "
                + shopIds + " AND (status<>'INACTIVE' OR is_default)", sellerId);
        jdbc.update("UPDATE inventory_locations SET status='INACTIVE',updated_at=now() WHERE shop_id IN " + shopIds
                + " AND status<>'INACTIVE'", sellerId);
        // Tax IDs: the registration row stays (REVOKED) so history is intact; the number goes.
        jdbc.update("UPDATE tax_registrations SET registration_number='REDACTED-' || id,status='REVOKED',updated_at=now() "
                + "WHERE seller_id=? AND registration_number NOT LIKE 'REDACTED-%'", sellerId);
        jdbc.update("UPDATE seller_payment_accounts SET provider_metadata='{}'::jsonb,requirements_due='[]'::jsonb,"
                + "updated_at=now() WHERE seller_id=? AND (provider_metadata<>'{}'::jsonb OR requirements_due<>'[]'::jsonb)",
                sellerId);
        scrubSettledSellerOrders(sellerId);
        finishSeller(sellerId, userId);
    }

    /**
     * Deletes the seller's payout details and closes the seller, once nothing is owed to them and
     * no payout is in flight. Until then the seller stays as it is (its shops are hidden anyway,
     * its open orders time out or complete, and payouts still reach its payout account).
     *
     * @return true when this call closed the seller (its payout details are gone)
     */
    private boolean finishSeller(UUID sellerId, UUID userId) {
        if (sellerBlocker(sellerId) != null) {
            log.info("Erasure of seller {} (user {}) is waiting for money or orders to settle", sellerId, userId);
            return false;
        }
        UUID country = jdbc.queryForObject("SELECT legal_country_id FROM marketplace_sellers WHERE id=?", UUID.class, sellerId);
        int kept = payments.erasePayeePayoutData(new PayeeRef(PaymentsApi.PAYEE_MARKETPLACE_SELLER, sellerId, country));
        if (kept > 0) {
            return false;
        }
        return jdbc.update("UPDATE marketplace_sellers SET status='CLOSED',closed_at=COALESCE(closed_at,now()),"
                + "updated_at=now() WHERE id=? AND status<>'CLOSED'", sellerId) > 0;
    }

    /**
     * Private addresses owned by the user: the address book and a seller's dispatch / stock
     * addresses. Scrubbed in place (rows may still be referenced, and other tables' foreign keys
     * stay valid); a Business Account shop's addresses and the profile's current address are left
     * alone (the profile trigger protects the latter).
     */
    private void scrubPrivateAddresses(UUID userId) {
        jdbc.update("UPDATE addresses a SET address_line_1=NULL,address_line_2=NULL,city=NULL,region=NULL,postal_code=NULL,"
                + "formatted_address='Address removed',latitude=NULL,longitude=NULL,location=NULL,discovery_location=NULL,"
                + "owner_user_id=NULL,updated_at=now() WHERE a.owner_user_id=? AND a.visibility='PRIVATE' "
                + "AND NOT EXISTS(SELECT 1 FROM profiles p WHERE p.current_address_id=a.id) "
                + "AND NOT EXISTS(SELECT 1 FROM inventory_locations l JOIN shops s ON s.id=l.shop_id "
                + "JOIN marketplace_sellers ms ON ms.id=s.seller_id WHERE l.address_id=a.id AND ms.owner_user_id IS NULL) "
                + "AND NOT EXISTS(SELECT 1 FROM shop_shipping_profiles sp JOIN shops s ON s.id=sp.shop_id "
                + "JOIN marketplace_sellers ms ON ms.id=s.seller_id WHERE sp.origin_address_id=a.id "
                + "AND ms.owner_user_id IS NULL)", userId);
    }

    // ------------------------------------------------------------------ retention: order personal data

    /**
     * A seller order ({@code so}) that nobody needs the buyer's personal data for any more: nothing
     * left to ship, return or refund, no open dispute, and either cancelled (never shipped) or quiet
     * for the retention period.
     */
    private static final String SETTLED = "so.status NOT IN " + ACTIVE_ORDER_STATUSES + " AND (so.status='CANCELLED' "
            + "OR (so.updated_at <= ? AND COALESCE(so.delivered_at,so.updated_at) <= ?)) "
            + "AND NOT EXISTS(SELECT 1 FROM return_requests r WHERE r.seller_order_id=so.id AND r.status NOT IN "
            + OrderLifecycleService.OPEN_RETURN_EXCLUDED + ") "
            + "AND NOT EXISTS(SELECT 1 FROM marketplace_disputes d WHERE d.seller_order_id=so.id "
            + "AND d.status IN ('OPEN','NEEDS_RESPONSE','UNDER_REVIEW')) "
            + "AND NOT EXISTS(SELECT 1 FROM marketplace_refunds f WHERE f.seller_order_id=so.id "
            + "AND f.status IN ('REQUESTED','PENDING'))";

    private Timestamp cutoff() {
        return Timestamp.from(Instant.now().minus(orderRetention));
    }

    /**
     * Anonymises the personal data of finished orders placed by {@code userId} (or, with null, by
     * any erased user): delivery / billing name, company, address and phone, the buyer's return
     * descriptions and dispute statement. Amounts, items, statuses and the country (for tax) stay.
     *
     * @return the number of orders anonymised
     */
    @Transactional
    public int anonymiseSettledOrders(UUID userId) {
        Timestamp cutoff = cutoff();
        List<UUID> orders = jdbc.queryForList("SELECT o.id FROM orders o WHERE "
                + (userId == null ? "EXISTS(SELECT 1 FROM users u WHERE u.id=o.customer_user_id AND u.deleted_at IS NOT NULL)"
                        : "o.customer_user_id=?")
                + " AND EXISTS(SELECT 1 FROM order_addresses oa WHERE oa.order_id=o.id AND oa.recipient_name<>?) "
                + "AND NOT EXISTS(SELECT 1 FROM seller_orders so WHERE so.order_id=o.id AND NOT (" + SETTLED + ")) "
                + "ORDER BY o.created_at LIMIT 200", UUID.class,
                userId == null ? new Object[] {DELETED_USER, cutoff, cutoff} : new Object[] {userId, DELETED_USER, cutoff, cutoff});
        for (UUID orderId : orders) {
            jdbc.update("UPDATE order_addresses SET recipient_name=?,company_name=NULL,address_line_1='Removed',"
                    + "address_line_2=NULL,city='Removed',region=NULL,postal_code=NULL,phone_e164=NULL WHERE order_id=? "
                    + "AND recipient_name<>?", DELETED_USER, orderId, DELETED_USER);
            String sellerOrders = "(SELECT id FROM seller_orders WHERE order_id=?)";
            jdbc.update("UPDATE return_requests SET description=NULL,decision_reason=NULL WHERE seller_order_id IN "
                    + sellerOrders + " AND (description IS NOT NULL OR decision_reason IS NOT NULL)", orderId);
            jdbc.update("DELETE FROM return_request_media WHERE return_request_id IN (SELECT id FROM return_requests "
                    + "WHERE seller_order_id IN " + sellerOrders + ")", orderId);
            jdbc.update("UPDATE marketplace_disputes SET buyer_statement=? WHERE seller_order_id IN " + sellerOrders
                    + " AND buyer_statement IS NOT NULL AND buyer_statement<>?", REMOVED, orderId, REMOVED);
        }
        return orders.size();
    }

    /** A deleted seller's finished orders: the policy snapshot and the free-text dispute response go. */
    private void scrubSettledSellerOrders(UUID sellerId) {
        Timestamp cutoff = cutoff();
        jdbc.update("UPDATE seller_orders so SET shop_policy_snapshot='{}'::jsonb WHERE so.seller_id=? AND "
                + "so.shop_policy_snapshot<>'{}'::jsonb AND " + SETTLED, sellerId, cutoff, cutoff);
        jdbc.update("UPDATE marketplace_disputes d SET seller_response=? FROM seller_orders so WHERE d.seller_order_id=so.id "
                + "AND so.seller_id=? AND d.seller_response IS NOT NULL AND d.seller_response<>? AND " + SETTLED,
                REMOVED, sellerId, REMOVED, cutoff, cutoff);
    }

    // ------------------------------------------------------------------ follow-up sweep

    /**
     * Completes erasures that had to wait: sellers of deleted accounts whose money / orders have
     * since settled, and orders of deleted buyers that have reached the end of their retention.
     * Each item runs in its own transaction; one failure never blocks the rest.
     *
     * @return the number of sellers finished plus orders anonymised
     */
    public int finishPending() {
        int done = 0;
        List<Object[]> sellers = jdbc.query("SELECT ms.id,ms.owner_user_id FROM marketplace_sellers ms JOIN users u "
                + "ON u.id=ms.owner_user_id WHERE u.deleted_at IS NOT NULL AND (ms.status<>'CLOSED' OR EXISTS(SELECT 1 "
                + "FROM payee_payout_accounts p WHERE p.marketplace_seller_id=ms.id AND p.revoked_at IS NULL) "
                + "OR EXISTS(SELECT 1 FROM seller_orders so WHERE so.seller_id=ms.id AND (so.shop_policy_snapshot<>'{}'::jsonb))) "
                + "ORDER BY ms.created_at LIMIT 100", (rs, i) -> new Object[] {rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class)});
        for (Object[] seller : sellers) {
            try {
                Boolean closed = requiresNew.execute(status -> {
                    scrubSettledSellerOrders((UUID) seller[0]);
                    return finishSeller((UUID) seller[0], (UUID) seller[1]);
                });
                if (Boolean.TRUE.equals(closed)) {
                    done++;
                }
            } catch (RuntimeException e) {
                log.warn("Erasure follow-up failed for seller {}: {}", seller[0], e.toString());
            }
        }
        try {
            Integer orders = requiresNew.execute(status -> anonymiseSettledOrders(null));
            done += orders == null ? 0 : orders;
        } catch (RuntimeException e) {
            log.warn("Order anonymisation sweep failed: {}", e.toString());
        }
        return done;
    }

    // ------------------------------------------------------------------ helpers

    private UUID sellerOf(UUID userId) {
        return jdbc.query("SELECT id FROM marketplace_sellers WHERE owner_user_id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, userId);
    }

    private boolean exists(String sql, Object... args) {
        return Boolean.TRUE.equals(jdbc.queryForObject(sql, Boolean.class, args));
    }
}
