package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.instant;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.pageSize;

import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.BuyerCaseView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Money;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Page;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Buyer-facing cases ({@code marketplace_disputes.dispute_type='BUYER_SELLER_CASE'}).
 *
 * <p>Flow: the buyer opens a case on one of their seller orders (NEEDS_RESPONSE); the seller
 * answers once (UNDER_REVIEW); a marketplace moderator for the order's market resolves it with a
 * refund through {@link OrderLifecycleService#refundSellerOrder} or declines it (CLOSED). The buyer
 * may withdraw while it is open. One case per seller order can be open; none can be opened once a
 * moderator decided one (declined or refunded), and after a withdrawal only one more (at most
 * {@link #MAX_WITHDRAWN_CASES} withdrawn). A case can be opened until the order is delivered and
 * then for {@code diasporum.shop.fulfilment.case-window} after delivery, whether or not the seller's earnings
 * were released meanwhile. An open case keeps unreleased earnings held (see
 * {@link OrderLifecycleService#releaseDueEarnings}); after release, its refund is taken back from the
 * seller (transfer reversal, or a receivable netted from later payouts).
 */
@Service
public class BuyerCaseService {
    static final Set<String> REASONS = Set.of("NOT_RECEIVED", "NOT_AS_DESCRIBED", "DAMAGED", "RETURN_REFUSED", "OTHER");
    static final String OPEN = "('OPEN','NEEDS_RESPONSE','UNDER_REVIEW')";
    /** Days the seller has to answer before the case is reviewed without their response. */
    static final int SELLER_RESPONSE_DAYS = 3;
    private static final Set<String> CLOSED_ORDER_STATUSES = Set.of("PAYMENT_PENDING", "CANCELLED", "REFUNDED");
    /**
     * Seller order {@code so} is inside the case window: not delivered yet, or delivered less than the
     * configured window ago (bind the window in seconds).
     */
    static final String CASE_WINDOW_OPEN = "(so.delivered_at IS NULL OR so.delivered_at+make_interval(secs=>?)>now())";
    /** Cases on seller order {@code so} a buyer may withdraw before no new one can be opened. */
    static final int MAX_WITHDRAWN_CASES = 2;
    /** A moderator already decided a case on seller order {@code so} (declined or refunded): that is final. */
    static final String CASE_DECIDED = "EXISTS(SELECT 1 FROM marketplace_disputes pd WHERE pd.seller_order_id=so.id "
            + "AND pd.dispute_type='BUYER_SELLER_CASE' AND pd.resolution IN ('DECLINED','REFUNDED'))";
    /** The buyer withdrew {@link #MAX_WITHDRAWN_CASES} cases on seller order {@code so}. */
    static final String CASE_LIMIT_REACHED = "((SELECT count(*) FROM marketplace_disputes pd WHERE "
            + "pd.seller_order_id=so.id AND pd.dispute_type='BUYER_SELLER_CASE' AND pd.resolution='WITHDRAWN')>="
            + MAX_WITHDRAWN_CASES + ")";
    /** No earlier case on seller order {@code so} rules out a new one. */
    static final String NEW_CASE_ALLOWED = "(NOT " + CASE_DECIDED + " AND NOT " + CASE_LIMIT_REACHED + ")";

    private static final String VIEW_SQL = "SELECT d.id,so.order_id,d.seller_order_id,so.seller_order_number,so.shop_id,"
            + "s.name AS shop_name,d.reason_code,d.buyer_statement,d.seller_response,d.seller_responded_at,"
            + "d.evidence_due_at,d.status,d.resolution,d.resolution_note,r.amount_minor AS refunded_minor,"
            + "d.amount_minor,d.currency_code::text AS currency,d.created_at,d.resolved_at,d.opened_by_user_id "
            + "FROM marketplace_disputes d JOIN seller_orders so ON so.id=d.seller_order_id "
            + "JOIN shops s ON s.id=so.shop_id LEFT JOIN marketplace_refunds r ON r.id=d.refund_id "
            + "WHERE d.dispute_type='BUYER_SELLER_CASE' ";

    private final JdbcTemplate jdbc;
    private final ShopSupport support;
    private final OrderLifecycleService lifecycle;
    private final SellerAccessPolicy policy;
    private final MarketplaceAdminService admin;
    private final ShopProperties properties;

    public BuyerCaseService(ShopSupport support, OrderLifecycleService lifecycle, SellerAccessPolicy policy,
            MarketplaceAdminService admin, ShopProperties properties) {
        this.properties = properties;
        this.jdbc = support.jdbc();
        this.support = support;
        this.lifecycle = lifecycle;
        this.policy = policy;
        this.admin = admin;
    }

    // ------------------------------------------------------------------ buyer

    @Transactional
    public BuyerCaseView open(UUID actor, UUID sellerOrderId, String reasonCode, String statement) {
        String reason = reasonCode == null ? "" : reasonCode.trim().toUpperCase();
        String text = ShopSupport.trim(statement);
        if (!REASONS.contains(reason)) {
            throw badRequest("INVALID_CASE_REASON");
        }
        if (text == null || text.length() > 5000) {
            throw badRequest("INVALID_CASE_STATEMENT");
        }
        // The seller order row lock serialises opens, so the earlier-case checks below cannot race.
        Object[] so = jdbc.query("SELECT so.order_id,so.status,so.refund_status,NOT " + CASE_WINDOW_OPEN + ","
                + "so.subtotal_amount_minor+so.shipping_amount_minor-so.discount_amount_minor+so.tax_amount_minor"
                + "-so.refunded_amount_minor,so.currency_code::text,so.shop_id," + CASE_DECIDED + ","
                + CASE_LIMIT_REACHED + " FROM seller_orders so "
                + "JOIN orders o ON o.id=so.order_id WHERE so.id=? AND o.customer_user_id=? FOR UPDATE OF so",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getBoolean(4), rs.getLong(5), rs.getString(6).trim(), rs.getObject(7, UUID.class),
                        rs.getBoolean(8), rs.getBoolean(9)} : null,
                (double) properties.fulfilment().caseWindow().toSeconds(), sellerOrderId, actor);
        if (so == null) {
            throw notFound("SELLER_ORDER_NOT_FOUND");
        }
        if (CLOSED_ORDER_STATUSES.contains((String) so[1]) || "REFUNDED".equals(so[2]) || (Long) so[4] <= 0) {
            throw conflict("CASE_NOT_ALLOWED_FOR_ORDER");
        }
        if ((Boolean) so[3]) {
            throw conflict("CASE_WINDOW_CLOSED");
        }
        // A moderator's decision is final: another case would hold the earnings and queue the order again.
        // After withdrawing, the buyer may open one more (the seller may not keep a promise), not endlessly.
        if ((Boolean) so[7]) {
            throw conflict("CASE_ALREADY_DECIDED");
        }
        if ((Boolean) so[8]) {
            throw conflict("CASE_LIMIT_REACHED");
        }
        UUID paymentId = jdbc.query("SELECT id FROM marketplace_payments WHERE order_id=? AND status IN "
                + "('SUCCEEDED','PARTIALLY_REFUNDED') ORDER BY created_at DESC LIMIT 1",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, so[0]);
        if (paymentId == null) {
            throw conflict("ORDER_NOT_PAID");
        }
        UUID caseId = UUID.randomUUID();
        try {
            jdbc.update("INSERT INTO marketplace_disputes(id,payment_id,seller_order_id,dispute_type,reason_code,"
                    + "amount_minor,currency_code,evidence_due_at,status,opened_by_user_id,buyer_statement) "
                    + "VALUES(?,?,?,'BUYER_SELLER_CASE',?,?,?,now()+make_interval(days=>?),'NEEDS_RESPONSE',?,?)",
                    caseId, paymentId, sellerOrderId, reason, so[4], so[5], SELLER_RESPONSE_DAYS, actor, text);
        } catch (DuplicateKeyException e) {
            throw conflict("CASE_ALREADY_OPEN");
        }
        notifySeller((UUID) so[6], "A buyer opened a case",
                "A buyer opened a case about an order. Respond within " + SELLER_RESPONSE_DAYS + " days.",
                "case-opened:" + caseId);
        return view(caseId);
    }

    @Transactional
    public BuyerCaseView withdraw(UUID actor, UUID caseId) {
        int updated = jdbc.update("UPDATE marketplace_disputes SET status='CLOSED',resolution='WITHDRAWN',"
                + "resolved_at=now(),resolved_by_user_id=?,updated_at=now() WHERE id=? AND opened_by_user_id=? "
                + "AND dispute_type='BUYER_SELLER_CASE' AND status IN " + OPEN, actor, caseId, actor);
        if (updated == 0) {
            BuyerCaseView existing = find(caseId);
            if (existing == null || !actor.equals(opener(caseId))) {
                throw notFound("CASE_NOT_FOUND");
            }
            throw conflict("CASE_NOT_OPEN");
        }
        BuyerCaseView view = view(caseId);
        notifySeller(view.shopId(), "Case withdrawn", "The buyer withdrew their case.", "case-withdrawn:" + caseId);
        return view;
    }

    public Page<BuyerCaseView> myCases(UUID actor, String cursor, Integer size) {
        return page("AND d.opened_by_user_id=? ", List.of(actor), cursor, size);
    }

    public BuyerCaseView myCase(UUID actor, UUID caseId) {
        if (!actor.equals(opener(caseId))) {
            throw notFound("CASE_NOT_FOUND");
        }
        return view(caseId);
    }

    // ------------------------------------------------------------------ seller

    /** Newest first; {@code filter} is OPEN or CLOSED, all cases when missing. */
    public Page<BuyerCaseView> shopCases(UUID actor, UUID shopId, String filter, String cursor, Integer size) {
        policy.requireShop(actor, shopId, SellerAccessPolicy.ORDERS);
        String wanted = filter == null || filter.isBlank() ? "ALL" : filter.trim().toUpperCase();
        String statuses = switch (wanted) {
            case "ALL" -> "";
            case "OPEN" -> "AND d.status IN " + OPEN + " ";
            case "CLOSED" -> "AND d.status NOT IN " + OPEN + " ";
            default -> throw badRequest("INVALID_CASE_FILTER");
        };
        return page("AND so.shop_id=? " + statuses, List.of(shopId), cursor, size);
    }

    public BuyerCaseView shopCase(UUID actor, UUID shopId, UUID caseId) {
        policy.requireShop(actor, shopId, SellerAccessPolicy.ORDERS);
        BuyerCaseView view = find(caseId);
        if (view == null || !shopId.equals(view.shopId())) {
            throw notFound("CASE_NOT_FOUND");
        }
        return view;
    }

    @Transactional
    public BuyerCaseView respond(UUID actor, UUID shopId, UUID caseId, String response) {
        policy.requireShop(actor, shopId, SellerAccessPolicy.ORDERS);
        String text = ShopSupport.trim(response);
        if (text == null || text.length() > 5000) {
            throw badRequest("INVALID_CASE_RESPONSE");
        }
        BuyerCaseView existing = find(caseId);
        if (existing == null || !shopId.equals(existing.shopId())) {
            throw notFound("CASE_NOT_FOUND");
        }
        int updated = jdbc.update("UPDATE marketplace_disputes SET seller_response=?,seller_responded_at=now(),"
                + "status='UNDER_REVIEW',updated_at=now() WHERE id=? AND status='NEEDS_RESPONSE' "
                + "AND seller_response IS NULL", text, caseId);
        if (updated == 0) {
            throw conflict("CASE_NOT_AWAITING_RESPONSE");
        }
        return view(caseId);
    }

    // ------------------------------------------------------------------ moderators

    /** Open cases, oldest first, narrowed to a country moderator's markets. */
    public Page<BuyerCaseView> openCases(UUID actor, String cursor, Integer size) {
        boolean global = admin.requireQueueModerator(actor);
        int limit = pageSize(size);
        String[] c = ShopSupport.decodeCursor(cursor, "CASES");
        List<BuyerCaseView> items = cases("AND d.status IN " + OPEN + " "
                + "AND so.order_id IN (SELECT o.id FROM orders o WHERE true "
                + MarketplaceAdminService.countryScope("o.market_country_id") + ") "
                + (c == null ? "" : "AND (d.created_at,d.id)>(?::timestamptz,?) ")
                + "ORDER BY d.created_at,d.id LIMIT ?", MarketplaceAdminService.queueArgs(global, actor, c, limit));
        String next = null;
        if (items.size() > limit) {
            items = new ArrayList<>(items.subList(0, limit));
            BuyerCaseView last = items.getLast();
            next = ShopSupport.cursor("CASES", last.createdAt().toString(), last.id());
        }
        return new Page<>(items, next);
    }

    /**
     * Resolves an open case. {@code REFUND} refunds {@code amountMinor} (default: everything still
     * refundable on the seller order) through the normal refund path, which also adjusts the
     * seller's held earnings and commission; {@code DECLINE} closes it without money moving and
     * requires a note for the buyer.
     */
    @Transactional
    public BuyerCaseView resolve(UUID actor, UUID caseId, String outcome, Long amountMinor, String note) {
        Object[] d = jdbc.query("SELECT d.status,d.seller_order_id,o.market_country_id,"
                + "so.subtotal_amount_minor+so.shipping_amount_minor-so.discount_amount_minor+so.tax_amount_minor"
                + "-so.refunded_amount_minor FROM marketplace_disputes d JOIN seller_orders so ON so.id=d.seller_order_id "
                + "JOIN orders o ON o.id=so.order_id WHERE d.id=? AND d.dispute_type='BUYER_SELLER_CASE' "
                + "FOR UPDATE OF d", rs -> rs.next() ? new Object[] {rs.getString(1), rs.getObject(2, UUID.class),
                        rs.getObject(3, UUID.class), rs.getLong(4)} : null, caseId);
        if (d == null) {
            throw notFound("CASE_NOT_FOUND");
        }
        admin.requireModerator(actor, (UUID) d[2]);
        if (!Set.of("OPEN", "NEEDS_RESPONSE", "UNDER_REVIEW").contains((String) d[0])) {
            throw conflict("CASE_NOT_OPEN");
        }
        String normalized = outcome == null ? "" : outcome.trim().toUpperCase();
        String text = ShopSupport.trim(note);
        if (text != null && text.length() > 2000) {
            throw badRequest("INVALID_RESOLUTION_NOTE");
        }
        UUID sellerOrderId = (UUID) d[1];
        switch (normalized) {
            case "REFUND" -> {
                long amount = amountMinor == null ? (Long) d[3] : amountMinor;
                if (amount <= 0) {
                    throw badRequest("INVALID_REFUND_AMOUNT");
                }
                UUID refundId = lifecycle.refundSellerOrder(sellerOrderId, amount, "CASE:" + caseId, actor,
                        "case:" + caseId);
                jdbc.update("UPDATE marketplace_disputes SET status='CLOSED',resolution='REFUNDED',refund_id=?,"
                        + "resolution_note=?,resolved_by_user_id=?,resolved_at=now(),updated_at=now() WHERE id=?",
                        refundId, text, actor, caseId);
            }
            case "DECLINE" -> {
                if (text == null) {
                    throw badRequest("RESOLUTION_NOTE_REQUIRED");
                }
                jdbc.update("UPDATE marketplace_disputes SET status='CLOSED',resolution='DECLINED',resolution_note=?,"
                        + "resolved_by_user_id=?,resolved_at=now(),updated_at=now() WHERE id=?", text, actor, caseId);
            }
            default -> throw badRequest("INVALID_CASE_OUTCOME");
        }
        admin.audit(actor, "SHOP_CASE_" + ("REFUND".equals(normalized) ? "REFUNDED" : "DECLINED"),
                "MARKETPLACE_DISPUTE", caseId);
        BuyerCaseView view = view(caseId);
        String body = "REFUND".equals(normalized) ? "Your case was resolved with a refund."
                : "Your case was reviewed and closed without a refund.";
        support.notify(opener(caseId), "MARKETPLACE_ORDER_UPDATE", "Case resolved", body, "SHOP_ORDER",
                view.orderId(), "case-resolved:" + caseId);
        notifySeller(view.shopId(), "Case resolved", "REFUND".equals(normalized)
                ? "A buyer case was resolved with a refund." : "A buyer case was closed without a refund.",
                "case-resolved:" + caseId);
        return view;
    }

    // ------------------------------------------------------------------ helpers

    private Page<BuyerCaseView> page(String filter, List<Object> filterArgs, String cursor, Integer size) {
        int limit = pageSize(size);
        String[] c = ShopSupport.decodeCursor(cursor, "CASES");
        List<Object> args = new ArrayList<>(filterArgs);
        if (c != null) {
            args.add(c[1]);
            args.add(UUID.fromString(c[2]));
        }
        args.add(limit + 1);
        List<BuyerCaseView> items = cases(filter
                + (c == null ? "" : "AND (d.created_at,d.id)<(?::timestamptz,?) ")
                + "ORDER BY d.created_at DESC,d.id DESC LIMIT ?", args.toArray());
        String next = null;
        if (items.size() > limit) {
            items = new ArrayList<>(items.subList(0, limit));
            BuyerCaseView last = items.getLast();
            next = ShopSupport.cursor("CASES", last.createdAt().toString(), last.id());
        }
        return new Page<>(items, next);
    }

    private BuyerCaseView find(UUID caseId) {
        return cases("AND d.id=?", caseId).stream().findFirst().orElse(null);
    }

    private List<BuyerCaseView> cases(String filter, Object... args) {
        List<UUID> buyers = new ArrayList<>();
        List<BuyerCaseView> rows = jdbc.query(VIEW_SQL + filter, (rs, i) -> {
            buyers.add(rs.getObject("opened_by_user_id", UUID.class));
            return map(rs);
        }, args);
        Map<UUID, String> names = support.displayNames(buyers);
        List<BuyerCaseView> named = new ArrayList<>();
        for (int i = 0; i < rows.size(); i++) {
            named.add(rows.get(i).withCustomer(names.getOrDefault(buyers.get(i), "Customer")));
        }
        return named;
    }

    private BuyerCaseView view(UUID caseId) {
        BuyerCaseView view = find(caseId);
        if (view == null) {
            throw notFound("CASE_NOT_FOUND");
        }
        return view;
    }

    private UUID opener(UUID caseId) {
        return jdbc.query("SELECT opened_by_user_id FROM marketplace_disputes WHERE id=? "
                + "AND dispute_type='BUYER_SELLER_CASE'", rs -> rs.next() ? rs.getObject(1, UUID.class) : null, caseId);
    }

    private void notifySeller(UUID shopId, String title, String body, String dedupeKey) {
        UUID sellerId = jdbc.queryForObject("SELECT seller_id FROM shops WHERE id=?", UUID.class, shopId);
        for (UUID recipient : policy.sellerRecipients(sellerId)) {
            support.notify(recipient, "MARKETPLACE_ORDER_UPDATE", title, body, "SHOP", shopId,
                    dedupeKey + ":" + recipient);
        }
    }

    private static BuyerCaseView map(ResultSet rs) throws SQLException {
        String currency = rs.getString("currency").trim();
        Long refunded = rs.getObject("refunded_minor", Long.class);
        return new BuyerCaseView(rs.getObject("id", UUID.class), rs.getObject("order_id", UUID.class),
                rs.getObject("seller_order_id", UUID.class), rs.getString("seller_order_number"),
                rs.getObject("shop_id", UUID.class), rs.getString("shop_name"), rs.getString("reason_code"),
                rs.getString("buyer_statement"), rs.getString("seller_response"), instant(rs, "seller_responded_at"),
                instant(rs, "evidence_due_at"), rs.getString("status"), rs.getString("resolution"),
                rs.getString("resolution_note"), refunded == null ? null : Money.of(refunded, currency),
                Money.of(rs.getLong("amount_minor"), currency), instant(rs, "created_at"), instant(rs, "resolved_at"),
                null);
    }
}
