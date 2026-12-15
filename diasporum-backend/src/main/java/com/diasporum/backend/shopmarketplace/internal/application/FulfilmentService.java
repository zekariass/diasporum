package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Seller-order fulfilment state: what counts as dispatched, the ship-by deadline and what happens
 * when it is missed.
 *
 * <p>A shipment counts as dispatched once the seller has committed to a carrier: a purchased label
 * (LABEL_CREATED onwards) or a seller-managed shipment recorded with its carrier (READY_TO_DISPATCH
 * onwards). A SHIPPO shipment still waiting for its label (LABEL_PENDING — e.g. a rate lookup that
 * was never followed by a purchase) holds its items but does not dispatch them; failed, returned and
 * lost parcels dispatch nothing either.
 *
 * <p>Every paid seller order gets a ship-by deadline (paid time + the shop's maximum handling time +
 * a grace). Once it has passed, the buyer may cancel whatever has not been dispatched; some days
 * later ({@code diasporum.shop.fulfilment.auto-cancel-after-ship-by}) a job does it for them. If
 * nothing was dispatched the whole seller order is cancelled and fully refunded (shipping included);
 * otherwise only the undispatched items are cancelled and their line totals refunded, and the rest
 * of the order carries on (so its earnings can be released once it is delivered). Committed stock is
 * not put back: as with a seller cancel, the seller adjusts inventory if the goods are really there.
 */
@Service
public class FulfilmentService {
    private static final Logger log = LoggerFactory.getLogger(FulfilmentService.class);

    /** Shipment states that dispatch nothing: undeliverable parcels and SHIPPO shipments without a label. */
    static final String NOT_DISPATCHED = "('CANCELLED','FAILED','RETURNED_TO_SENDER','LOST','LABEL_PENDING')";

    /**
     * The shop's maximum handling days for seller order {@code so} (default active shipping profile),
     * or the bound parameter when the shop has none.
     */
    static final String HANDLING_DAYS_SQL = "COALESCE((SELECT sp.handling_time_max_days FROM shop_shipping_profiles sp "
            + "WHERE sp.shop_id=so.shop_id AND sp.status='ACTIVE' ORDER BY sp.is_default DESC,sp.created_at LIMIT 1),?)";

    /** Seller-order states that may still have undispatched items to cancel. */
    static final Set<String> OPEN = Set.of("PLACED", "ACCEPTED", "PROCESSING", "PARTIALLY_DISPATCHED");
    private static final String OPEN_SQL = "('PLACED','ACCEPTED','PROCESSING','PARTIALLY_DISPATCHED')";

    /** Units of seller order {@code alias} neither cancelled nor in a dispatched shipment. */
    static String undispatchedUnits(String alias) {
        return "((SELECT COALESCE(sum(oi.quantity-oi.cancelled_quantity),0) FROM order_items oi WHERE oi.seller_order_id="
                + alias + ".id)-COALESCE((SELECT sum(si.quantity) FROM shipment_items si JOIN shipments sh "
                + "ON sh.id=si.shipment_id WHERE sh.seller_order_id=" + alias + ".id AND sh.status NOT IN "
                + NOT_DISPATCHED + "),0))";
    }

    /**
     * The undispatched part of seller order {@code alias} may be cancelled now (its ship-by date has
     * passed). Already refunded money is not refunded twice: the refund is capped at what is left.
     */
    static String buyerCancellable(String alias) {
        return "(" + alias + ".status IN " + OPEN_SQL + " AND " + alias + ".ship_by_at<=now() AND "
                + undispatchedUnits(alias) + ">0)";
    }

    private final JdbcTemplate jdbc;
    private final ShopSupport support;
    private final OrderLifecycleService lifecycle;
    private final SellerAccessPolicy policy;
    private final ShopProperties properties;
    private final TransactionTemplate requiresNew;

    public FulfilmentService(ShopSupport support, OrderLifecycleService lifecycle, SellerAccessPolicy policy,
            ShopProperties properties, PlatformTransactionManager transactionManager) {
        this.jdbc = support.jdbc();
        this.support = support;
        this.lifecycle = lifecycle;
        this.policy = policy;
        this.properties = properties;
        this.requiresNew = new TransactionTemplate(transactionManager);
        this.requiresNew.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    // ------------------------------------------------------------------ dispatch state

    /**
     * Derives the seller order's fulfilment state from its shipments. The order becomes DELIVERED
     * only when every item still to be fulfilled is in a dispatched shipment and every such shipment
     * was delivered as confirmed by a carrier integration; that starts the short payout hold. A
     * delivery the seller reported on an untracked shipment leaves the order DISPATCHED: it is settled
     * by the buyer's confirmation or by the longer untracked auto-confirm window. When parcels fail,
     * are returned or are lost (or a label-less shipment is cancelled), their items are unshipped
     * again and the order goes back to PARTIALLY_DISPATCHED or PROCESSING with its dispatch clock
     * cleared, so no payout runs until it is reshipped (or cancelled), delivered and confirmed.
     * Cancelled items need no shipping.
     */
    void refreshDispatchState(UUID sellerOrderId) {
        Integer unshipped = jdbc.queryForObject("SELECT " + undispatchedUnits("so") + " FROM seller_orders so "
                + "WHERE so.id=?", Integer.class, sellerOrderId);
        boolean anyDispatched = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM shipments WHERE seller_order_id=? "
                + "AND status NOT IN " + NOT_DISPATCHED + ")", Boolean.class, sellerOrderId);
        boolean anyShipped = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM shipments WHERE seller_order_id=? "
                + "AND status IN ('IN_TRANSIT','OUT_FOR_DELIVERY','DELIVERED'))", Boolean.class, sellerOrderId);
        String current = jdbc.queryForObject("SELECT status FROM seller_orders WHERE id=?", String.class, sellerOrderId);
        if (!Set.of("PLACED", "ACCEPTED", "PROCESSING", "PARTIALLY_DISPATCHED", "DISPATCHED").contains(current)) {
            return;
        }
        if (unshipped != null && unshipped <= 0 && anyDispatched) {
            boolean carrierDelivered = jdbc.queryForObject("SELECT NOT EXISTS(SELECT 1 FROM shipments "
                    + "WHERE seller_order_id=? AND status NOT IN " + NOT_DISPATCHED + " AND (status<>'DELIVERED' "
                    + "OR provider_key IS DISTINCT FROM 'SHIPPO'))", Boolean.class, sellerOrderId);
            String next = carrierDelivered ? "DELIVERED" : "DISPATCHED";
            jdbc.update("UPDATE seller_orders SET status=?,dispatched_at=COALESCE(dispatched_at,now()),"
                    + "delivered_at=CASE WHEN ?='DELIVERED' THEN now() ELSE delivered_at END,updated_at=now() WHERE id=?",
                    next, next, sellerOrderId);
        } else if (unshipped != null && unshipped > 0
                && (anyShipped || Set.of("PARTIALLY_DISPATCHED", "DISPATCHED").contains(current))) {
            // Not everything is on its way (any more): no dispatch clock, so nothing is released.
            jdbc.update("UPDATE seller_orders SET status=?,dispatched_at=NULL,funds_release_eligible_at=NULL,"
                    + "updated_at=now() WHERE id=? AND delivered_at IS NULL", anyShipped ? "PARTIALLY_DISPATCHED"
                            : "PROCESSING", sellerOrderId);
        }
        jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status) "
                + "SELECT ?,?,status FROM seller_orders WHERE id=? AND status<>?", sellerOrderId, current,
                sellerOrderId, current);
    }

    /**
     * A parcel failed, came back or was lost: its items must be reshipped, so the seller gets a fresh
     * handling window (the deadline never moves earlier).
     */
    void extendShipBy(UUID sellerOrderId) {
        jdbc.update("UPDATE seller_orders so SET ship_by_at=GREATEST(COALESCE(so.ship_by_at,now()),now()"
                + "+make_interval(days=>" + HANDLING_DAYS_SQL + ")+make_interval(secs=>?)),updated_at=now() "
                + "WHERE so.id=? AND so.status IN " + OPEN_SQL, properties.fulfilment().defaultHandlingDays(),
                (double) properties.fulfilment().shipByGrace().toSeconds(), sellerOrderId);
    }

    // ------------------------------------------------------------------ missed ship-by deadline

    /**
     * The buyer cancels what has not been dispatched of a seller order whose ship-by deadline has
     * passed, and is refunded for it.
     */
    @Transactional
    public void buyerCancelUndispatched(UUID actor, UUID sellerOrderId) {
        Object[] so = jdbc.query("SELECT o.customer_user_id," + buyerCancellable("so") + " FROM seller_orders so "
                + "JOIN orders o ON o.id=so.order_id WHERE so.id=? FOR UPDATE OF so", rs -> rs.next()
                        ? new Object[] {rs.getObject(1, UUID.class), rs.getBoolean(2)} : null, sellerOrderId);
        if (so == null || !actor.equals(so[0])) {
            throw notFound("SELLER_ORDER_NOT_FOUND");
        }
        if (!(Boolean) so[1]) {
            throw conflict("SELLER_ORDER_NOT_CANCELLABLE");
        }
        cancelUndispatched(sellerOrderId, actor, true);
    }

    /**
     * Cancels and refunds the undispatched part of seller orders whose ship-by deadline passed more
     * than {@code auto-cancel-after-ship-by} ago. Each is claimed with SKIP LOCKED and handled in its
     * own transaction, so instances never double-process and one failure never blocks the rest.
     */
    public int autoCancelOverdue() {
        String due = buyerCancellable("so") + " AND so.ship_by_at+make_interval(secs=>?)<=now() "
                + "AND NOT EXISTS(SELECT 1 FROM marketplace_disputes d JOIN marketplace_payments mp ON mp.id=d.payment_id "
                + "WHERE mp.order_id=so.order_id AND d.dispute_type='CHARGEBACK' "
                + "AND d.status IN ('OPEN','NEEDS_RESPONSE','UNDER_REVIEW','LOST'))";
        double after = (double) properties.fulfilment().autoCancelAfterShipBy().toSeconds();
        int cancelled = 0;
        for (UUID sellerOrderId : jdbc.queryForList("SELECT so.id FROM seller_orders so WHERE " + due
                + " ORDER BY so.ship_by_at LIMIT 100", UUID.class, after)) {
            try {
                Boolean done = requiresNew.execute(status -> {
                    if (jdbc.queryForList("SELECT so.id FROM seller_orders so WHERE so.id=? AND " + due
                            + " FOR UPDATE OF so SKIP LOCKED", UUID.class, sellerOrderId, after).isEmpty()) {
                        return false; // shipped or cancelled meanwhile, or another instance holds it
                    }
                    cancelUndispatched(sellerOrderId, null, false);
                    return true;
                });
                if (Boolean.TRUE.equals(done)) {
                    cancelled++;
                }
            } catch (RuntimeException e) {
                log.warn("Marketplace job auto-cancel-overdue failed for {}: {}", sellerOrderId, e.toString());
            }
        }
        return cancelled;
    }

    /**
     * Cancels every undispatched unit of a locked seller order. Label-less SHIPPO shipments are
     * cancelled first (their items were never dispatched). With nothing dispatched the seller order
     * is cancelled and refunded in full; otherwise the undispatched units' line totals are refunded
     * (capped at what is still refundable) and the rest of the order continues.
     */
    private void cancelUndispatched(UUID sellerOrderId, UUID actor, boolean byBuyer) {
        Object[] so = jdbc.query("SELECT status,order_id,seller_id,subtotal_amount_minor+shipping_amount_minor"
                + "-discount_amount_minor+tax_amount_minor-refunded_amount_minor FROM seller_orders WHERE id=? FOR UPDATE",
                rs -> rs.next() ? new Object[] {rs.getString(1), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class),
                        rs.getLong(4)} : null, sellerOrderId);
        if (so == null) {
            throw notFound("SELLER_ORDER_NOT_FOUND");
        }
        if (!OPEN.contains((String) so[0])) {
            throw conflict("SELLER_ORDER_NOT_CANCELLABLE");
        }
        UUID orderId = (UUID) so[1];
        jdbc.update("UPDATE shipments SET status='CANCELLED',updated_at=now() WHERE seller_order_id=? "
                + "AND status='LABEL_PENDING'", sellerOrderId);
        record Line(UUID id, int quantity, int cancel, long lineTotal) {
        }
        List<Line> lines = jdbc.query("SELECT oi.id,oi.quantity,oi.quantity-oi.cancelled_quantity-COALESCE((SELECT "
                + "sum(si.quantity) FROM shipment_items si JOIN shipments sh ON sh.id=si.shipment_id WHERE "
                + "si.order_item_id=oi.id AND sh.status NOT IN " + NOT_DISPATCHED + "),0),oi.line_total_minor "
                + "FROM order_items oi WHERE oi.seller_order_id=? ORDER BY oi.id FOR UPDATE OF oi",
                (rs, i) -> new Line(rs.getObject(1, UUID.class), rs.getInt(2), Math.max(0, rs.getInt(3)), rs.getLong(4)),
                sellerOrderId).stream().filter(l -> l.cancel() > 0).toList();
        if (lines.isEmpty()) {
            throw conflict("NOTHING_TO_CANCEL");
        }
        boolean anyDispatched = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM shipments WHERE seller_order_id=? "
                + "AND status NOT IN " + NOT_DISPATCHED + ")", Boolean.class, sellerOrderId);
        long remaining = (Long) so[3];
        long amount = anyDispatched ? Math.min(remaining, lines.stream()
                .mapToLong(l -> Math.multiplyExact(l.lineTotal(), l.cancel()) / l.quantity()).sum()) : remaining;
        for (Line l : lines) {
            jdbc.update("UPDATE order_items SET cancelled_quantity=cancelled_quantity+? WHERE id=?", l.cancel(), l.id());
        }
        int cancelledUnits = jdbc.queryForObject("SELECT COALESCE(sum(cancelled_quantity),0) FROM order_items "
                + "WHERE seller_order_id=?", Integer.class, sellerOrderId);
        String reason = byBuyer ? "BUYER_CANCELLED_NOT_SHIPPED" : "AUTO_CANCELLED_NOT_SHIPPED";
        if (amount > 0) {
            // One key per cancellation step (the cumulative cancelled units), so a retry never refunds twice.
            lifecycle.refundSellerOrder(sellerOrderId, amount, reason, actor,
                    "ship-by-cancel:" + sellerOrderId + ":" + cancelledUnits);
        }
        String note = byBuyer ? "Cancelled by the buyer: not shipped by the ship-by date"
                : "Cancelled automatically: not shipped by the ship-by date";
        if (!anyDispatched) {
            String before = jdbc.queryForObject("SELECT status FROM seller_orders WHERE id=?", String.class, sellerOrderId);
            if (!"CANCELLED".equals(before)) {
                jdbc.update("UPDATE seller_orders SET status='CANCELLED',updated_at=now() WHERE id=?", sellerOrderId);
                jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status,reason,"
                        + "actor_user_id) VALUES(?,?,'CANCELLED',?,?)", sellerOrderId, before, note, actor);
            }
        } else {
            jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status,reason,"
                    + "actor_user_id) SELECT id,status,status,?,? FROM seller_orders WHERE id=?", note, actor,
                    sellerOrderId);
            refreshDispatchState(sellerOrderId);
        }
        lifecycle.refreshParentStatus(orderId);

        String what = anyDispatched ? "The items that were not shipped" : "Your order";
        UUID customer = jdbc.queryForObject("SELECT customer_user_id FROM orders WHERE id=?", UUID.class, orderId);
        support.notify(customer, "MARKETPLACE_ORDER_UPDATE", byBuyer ? "Order cancelled" : "Order cancelled automatically",
                what + (anyDispatched ? " were" : " was") + " cancelled because the seller did not ship in time. "
                        + "A refund is on its way.", "SHOP_ORDER", orderId,
                "ship-by-cancel:" + sellerOrderId + ":" + cancelledUnits);
        for (UUID recipient : policy.sellerRecipients((UUID) so[2])) {
            support.notify(recipient, "MARKETPLACE_ORDER_UPDATE", "Order cancelled",
                    (byBuyer ? "The buyer cancelled " : "We cancelled ")
                            + (anyDispatched ? "the unshipped items of an order" : "an order")
                            + " that was not shipped by its ship-by date, and refunded the buyer.",
                    "SELLER_ORDER", sellerOrderId, "ship-by-cancel:" + sellerOrderId + ":" + cancelledUnits + ":"
                            + recipient);
        }
    }
}
