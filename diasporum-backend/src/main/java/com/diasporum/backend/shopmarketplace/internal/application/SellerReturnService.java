package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.ORDERS;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.instant;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.pageSize;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.placeholders;

import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Money;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Page;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.RefundView;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The returns of one shop, as its sellers work through them: to answer, waiting for the parcel,
 * finished. Deciding and receiving a return is done by {@link SellerOrderService}.
 */
@Service
public class SellerReturnService {
    private static final Map<String, String> FILTERS = Map.of(
            "TO_ANSWER", "('REQUESTED','UNDER_REVIEW')",
            "WAITING", "('APPROVED','AWAITING_RETURN','RETURN_IN_TRANSIT','RECEIVED','INSPECTED','REFUND_PENDING')",
            "FINISHED", "('REFUNDED','REJECTED','CLOSED')");
    /** Refunds that count: asked for, on their way or paid. */
    private static final String COUNTED_REFUND = "status IN ('REQUESTED','PENDING','SUCCEEDED')";
    private static final String COLS = "rr.id,rr.seller_order_id,so.seller_order_number,rr.customer_user_id,"
            + "rr.reason_code,rr.description,rr.status,rr.decision_reason,rr.requested_at,rr.decided_at,"
            + "rr.resolved_at,so.delivered_at,so.currency_code::text AS currency,"
            + "so.subtotal_amount_minor+so.shipping_amount_minor-so.discount_amount_minor+so.tax_amount_minor"
            + "-(SELECT COALESCE(sum(amount_minor),0) FROM marketplace_refunds WHERE seller_order_id=so.id AND "
            + COUNTED_REFUND + ") AS remaining FROM return_requests rr JOIN seller_orders so ON so.id=rr.seller_order_id ";

    private final JdbcTemplate jdbc;
    private final ShopSupport support;
    private final SellerAccessPolicy policy;

    public SellerReturnService(ShopSupport support, SellerAccessPolicy policy) {
        this.jdbc = support.jdbc();
        this.support = support;
        this.policy = policy;
    }

    /** {@code value} is what the buyer paid for the returned quantity, tax included. */
    public record SellerReturnItem(UUID orderItemId, String productName, String variantLabel, int quantity,
            int orderedQuantity, String requestedResolution, String imageUrl, Money value) {
    }

    /**
     * {@code refundable} is the full refund of the items the buyer wants money back for, never more than
     * is left on the order; null when no money was asked for. {@code refund} is the one made for this
     * return. {@code photoUrls} (short-lived) are only filled when a single return is read.
     */
    public record SellerReturnView(UUID id, UUID sellerOrderId, String sellerOrderNumber, String customerDisplayName,
            String reasonCode, String description, String status, String decisionReason, Instant requestedAt,
            Instant decidedAt, Instant resolvedAt, Instant deliveredAt, List<SellerReturnItem> items,
            Money refundable, RefundView refund, int photoCount, List<String> photoUrls) {
    }

    /** {@code problems*} count the buyer cases ({@link BuyerCaseService}) of the shop. */
    public record SellerReturnCounts(long toAnswer, long waiting, long finished, long problemsToAnswer,
            long problemsOpen, long problemsClosed) {
    }

    @Transactional(readOnly = true)
    public SellerReturnCounts counts(UUID actor, UUID shopId) {
        policy.requireShop(actor, shopId, ORDERS);
        long[] returns = jdbc.queryForObject("SELECT count(*) FILTER (WHERE rr.status IN " + FILTERS.get("TO_ANSWER")
                + "),count(*) FILTER (WHERE rr.status IN " + FILTERS.get("WAITING") + "),count(*) FILTER (WHERE rr.status IN "
                + FILTERS.get("FINISHED") + ") FROM return_requests rr JOIN seller_orders so ON so.id=rr.seller_order_id "
                + "WHERE so.shop_id=?", (rs, i) -> new long[] {rs.getLong(1), rs.getLong(2), rs.getLong(3)}, shopId);
        return jdbc.queryForObject("SELECT count(*) FILTER (WHERE d.status='NEEDS_RESPONSE' AND d.seller_response IS NULL),"
                + "count(*) FILTER (WHERE d.status IN " + BuyerCaseService.OPEN + "),count(*) FILTER (WHERE d.status NOT IN "
                + BuyerCaseService.OPEN + ") FROM marketplace_disputes d JOIN seller_orders so ON so.id=d.seller_order_id "
                + "WHERE d.dispute_type='BUYER_SELLER_CASE' AND so.shop_id=?", (rs, i) -> new SellerReturnCounts(returns[0],
                        returns[1], returns[2], rs.getLong(1), rs.getLong(2), rs.getLong(3)), shopId);
    }

    /** Newest first; {@code filter} is TO_ANSWER, WAITING or FINISHED, all returns when missing. */
    @Transactional(readOnly = true)
    public Page<SellerReturnView> list(UUID actor, UUID shopId, String filter, String cursor, Integer size) {
        policy.requireShop(actor, shopId, ORDERS);
        String statuses = null;
        if (filter != null && !filter.isBlank()) {
            statuses = FILTERS.get(filter.trim().toUpperCase());
            if (statuses == null) {
                throw badRequest("INVALID_RETURN_FILTER");
            }
        }
        int limit = pageSize(size);
        String[] c = ShopSupport.decodeCursor(cursor, "RETURNS");
        List<Object> args = new ArrayList<>(List.of(shopId));
        if (c != null) {
            args.add(c[1]);
            args.add(UUID.fromString(c[2]));
        }
        args.add(limit + 1);
        List<SellerReturnView> items = views("WHERE so.shop_id=? " + (statuses == null ? "" : "AND rr.status IN " + statuses)
                + (c == null ? "" : " AND (rr.requested_at,rr.id)<(?::timestamptz,?)")
                + " ORDER BY rr.requested_at DESC,rr.id DESC LIMIT ?", args, false);
        String next = null;
        if (items.size() > limit) {
            items = new ArrayList<>(items.subList(0, limit));
            SellerReturnView last = items.getLast();
            next = ShopSupport.cursor("RETURNS", last.requestedAt().toString(), last.id());
        }
        return new Page<>(items, next);
    }

    @Transactional(readOnly = true)
    public SellerReturnView get(UUID actor, UUID shopId, UUID returnId) {
        policy.requireShop(actor, shopId, ORDERS);
        return views("WHERE so.shop_id=? AND rr.id=?", List.of(shopId, returnId), true).stream().findFirst()
                .orElseThrow(() -> notFound("RETURN_NOT_FOUND"));
    }

    private record Row(UUID id, UUID sellerOrderId, String number, UUID customer, String reason, String description,
            String status, String decisionReason, Instant requestedAt, Instant decidedAt, Instant resolvedAt,
            Instant deliveredAt, String currency, long remaining) {
    }

    private record Line(UUID orderItemId, String name, String variant, int quantity, int ordered, String resolution,
            UUID mediaId, long value) {
    }

    private List<SellerReturnView> views(String where, List<Object> args, boolean withPhotos) {
        List<Row> rows = jdbc.query("SELECT " + COLS + where, (rs, i) -> new Row(rs.getObject("id", UUID.class),
                rs.getObject("seller_order_id", UUID.class), rs.getString("seller_order_number"),
                rs.getObject("customer_user_id", UUID.class), rs.getString("reason_code"), rs.getString("description"),
                rs.getString("status"), rs.getString("decision_reason"), instant(rs, "requested_at"),
                instant(rs, "decided_at"), instant(rs, "resolved_at"), instant(rs, "delivered_at"),
                rs.getString("currency").trim(), rs.getLong("remaining")), args.toArray());
        if (rows.isEmpty()) {
            return new ArrayList<>();
        }
        List<UUID> ids = rows.stream().map(Row::id).toList();
        Map<UUID, List<Line>> lines = lines(ids);
        Map<UUID, List<UUID>> photos = photos(ids);
        Map<UUID, RefundView> refunds = refunds(ids);
        Map<UUID, String> names = support.displayNames(rows.stream().map(Row::customer).toList());
        List<UUID> images = new ArrayList<>(lines.values().stream().flatMap(Collection::stream).map(Line::mediaId).toList());
        if (withPhotos) {
            photos.values().forEach(images::addAll);
        }
        Map<UUID, String> urls = support.urls(images);
        List<SellerReturnView> views = new ArrayList<>();
        for (Row r : rows) {
            List<Line> own = lines.getOrDefault(r.id(), List.of());
            List<UUID> ownPhotos = photos.getOrDefault(r.id(), List.of());
            boolean moneyBack = own.stream().anyMatch(l -> "REFUND".equals(l.resolution()));
            long wanted = own.stream().filter(l -> "REFUND".equals(l.resolution())).mapToLong(Line::value).sum();
            views.add(new SellerReturnView(r.id(), r.sellerOrderId(), r.number(),
                    names.getOrDefault(r.customer(), "Customer"), r.reason(), r.description(), r.status(),
                    r.decisionReason(), r.requestedAt(), r.decidedAt(), r.resolvedAt(), r.deliveredAt(),
                    own.stream().map(l -> new SellerReturnItem(l.orderItemId(), l.name(), l.variant(), l.quantity(),
                            l.ordered(), l.resolution(), urls.get(l.mediaId()), Money.of(l.value(), r.currency()))).toList(),
                    moneyBack ? Money.of(Math.max(0, Math.min(wanted, r.remaining())), r.currency()) : null,
                    refunds.get(r.id()), ownPhotos.size(),
                    withPhotos ? ownPhotos.stream().map(urls::get).filter(java.util.Objects::nonNull).toList() : List.of()));
        }
        return views;
    }

    private Map<UUID, List<Line>> lines(List<UUID> ids) {
        Map<UUID, List<Line>> result = new HashMap<>();
        // The value is worked out as the refund is (SellerOrderService.receiveReturn).
        jdbc.query("SELECT ri.return_request_id,ri.order_item_id,oi.product_name_snapshot,oi.variant_label_snapshot,"
                + "ri.quantity,oi.quantity,ri.requested_resolution,(SELECT m.media_id FROM product_media m WHERE "
                + "m.product_id=oi.product_id AND m.media_role='IMAGE' ORDER BY m.display_order LIMIT 1),"
                + "oi.line_total_minor*ri.quantity/oi.quantity FROM return_request_items ri JOIN order_items oi "
                + "ON oi.id=ri.order_item_id WHERE ri.return_request_id IN (" + placeholders(ids.size())
                + ") ORDER BY oi.created_at,oi.id", rs -> {
                    result.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>()).add(new Line(
                            rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), rs.getInt(5), rs.getInt(6),
                            rs.getString(7), rs.getObject(8, UUID.class), rs.getLong(9)));
                }, ids.toArray());
        return result;
    }

    private Map<UUID, List<UUID>> photos(List<UUID> ids) {
        Map<UUID, List<UUID>> result = new HashMap<>();
        jdbc.query("SELECT return_request_id,media_id FROM return_request_media WHERE return_request_id IN ("
                + placeholders(ids.size()) + ") ORDER BY created_at,media_id", rs -> {
                    result.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>())
                            .add(rs.getObject(2, UUID.class));
                }, ids.toArray());
        return result;
    }

    private Map<UUID, RefundView> refunds(List<UUID> ids) {
        Map<UUID, RefundView> result = new HashMap<>();
        jdbc.query("SELECT id,currency_code::text,amount_minor,status,reason,created_at FROM marketplace_refunds "
                + "WHERE reason IN (" + placeholders(ids.size()) + ") AND seller_order_id IN (SELECT seller_order_id "
                + "FROM return_requests WHERE id IN (" + placeholders(ids.size()) + ")) ORDER BY created_at", rs -> {
                    String reason = rs.getString(5);
                    result.put(UUID.fromString(reason.substring(reason.indexOf(':') + 1)), new RefundView(
                            rs.getObject(1, UUID.class), Money.of(rs.getLong(3), rs.getString(2).trim()),
                            rs.getString(4), reason, instant(rs, "created_at")));
                }, java.util.stream.Stream.concat(ids.stream().map(id -> (Object) ("RETURN:" + id)),
                        ids.stream().map(id -> (Object) id)).toArray());
        return result;
    }
}
