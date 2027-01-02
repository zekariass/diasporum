package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.CATALOG_EDIT;
import static com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.FINANCE;
import static com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.ORDERS;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.instant;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.placeholders;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.trim;

import com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.Access;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingProvider.Parcel;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingProvider.PurchasedLabel;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingProvider.ShipAddress;
import com.diasporum.backend.shopmarketplace.internal.application.ShippingProvider.TrackingUpdate;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Money;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.OrderAddress;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.OrderItemView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PackageInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Page;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.RateView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ReturnRequestView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Review;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerOrderDetail;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerOrderSummary;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Shipment;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShipmentInput;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShipmentLineInput;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Seller-side fulfilment: sellers only ever see their own seller orders. Shipments support
 * multiple parcels, provider-bought labels (Shippo) and seller-managed external tracking.
 * Manual tracking is never presented as a provider label.
 */
@Service
public class SellerOrderService {
    private static final Set<String> FILTERS = Set.of("ALL", "TO_SEND", "PLACED", "ACCEPTED", "PROCESSING",
            "PARTIALLY_DISPATCHED", "DISPATCHED", "DELIVERED", "CANCEL_REQUESTED", "CANCELLED",
            "RETURN_REQUESTED", "PARTIALLY_RETURNED", "RETURNED", "PARTIALLY_REFUNDED", "REFUNDED");

    private final JdbcTemplate jdbc;
    private final ShopSupport support;
    private final SellerAccessPolicy policy;
    private final OrderService orders;
    private final OrderLifecycleService lifecycle;
    private final ShippingQuoteService quotes;
    private final List<ShippingProvider> providers;
    private final ShopProperties properties;
    private final CatalogQueryService catalog;
    private final FulfilmentService fulfilment;

    private final LedgerService ledger;
    private final org.springframework.transaction.support.TransactionTemplate tx;
    /** How long a rate shown to the seller can be used to buy a label. */
    static final java.time.Duration LABEL_RATE_OFFER_TTL = java.time.Duration.ofHours(1);

    /**
     * Shipment status may only move forward (PAY-P2-17). Delivered and cancelled shipments are
     * final; a failure state can follow any in-flight state but nothing can follow a failure.
     * Binds the new status twice.
     */
    private static final String FORWARD_ONLY = " AND status NOT IN ('CANCELLED','DELIVERED')"
            + " AND (?::text IN ('FAILED','RETURNED_TO_SENDER','LOST') OR " + rank("status") + " < " + rank("?::text") + ")";

    private static String rank(String expr) {
        return "(CASE " + expr + " WHEN 'LABEL_PENDING' THEN 0 WHEN 'LABEL_CREATED' THEN 1 WHEN 'READY_TO_DISPATCH'"
                + " THEN 2 WHEN 'IN_TRANSIT' THEN 3 WHEN 'OUT_FOR_DELIVERY' THEN 4 WHEN 'DELIVERED' THEN 5 ELSE 6 END)";
    }

    public SellerOrderService(ShopSupport support, SellerAccessPolicy policy, OrderService orders,
            OrderLifecycleService lifecycle, ShippingQuoteService quotes, List<ShippingProvider> providers,
            ShopProperties properties, CatalogQueryService catalog, LedgerService ledger, FulfilmentService fulfilment,
            org.springframework.transaction.PlatformTransactionManager transactionManager) {
        this.ledger = ledger;
        this.fulfilment = fulfilment;
        this.tx = new org.springframework.transaction.support.TransactionTemplate(transactionManager);
        this.jdbc = support.jdbc();
        this.support = support;
        this.policy = policy;
        this.orders = orders;
        this.lifecycle = lifecycle;
        this.quotes = quotes;
        this.providers = providers;
        this.properties = properties;
        this.catalog = catalog;
    }

    /**
     * Locks the seller order and proves it belongs to {@code shopId}; with a shipment, also that
     * the shipment belongs to the seller order. Every shipment action goes through this so one
     * shop can never read or change another shop's shipments, labels or tracking.
     */
    private void requireShipmentScope(UUID shopId, UUID sellerOrderId, UUID shipmentId) {
        if (!Boolean.TRUE.equals(jdbc.query("SELECT 1 FROM seller_orders WHERE id=? AND shop_id=? FOR UPDATE",
                (org.springframework.jdbc.core.ResultSetExtractor<Boolean>) rs -> rs.next(), sellerOrderId, shopId))) {
            throw notFound("SELLER_ORDER_NOT_FOUND");
        }
        if (shipmentId != null && !Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM shipments "
                + "WHERE id=? AND seller_order_id=?)", Boolean.class, shipmentId, sellerOrderId))) {
            throw notFound("SHIPMENT_NOT_FOUND");
        }
    }

    // ------------------------------------------------------------------ list / detail

    public Page<SellerOrderSummary> list(UUID actor, UUID shopId, String filter, String q, String cursor,
            Integer size) {
        policy.requireShop(actor, shopId, ORDERS);
        String f = filter == null ? "ALL" : filter.toUpperCase();
        if (!FILTERS.contains(f)) {
            throw badRequest("INVALID_ORDER_FILTER");
        }
        int limit = ShopSupport.pageSize(size);
        List<Object> args = new ArrayList<>(List.of(shopId));
        StringBuilder sql = new StringBuilder("SELECT so.id,so.seller_order_number,so.status,so.currency_code::text,"
                + "so.subtotal_amount_minor,so.subtotal_amount_minor+so.shipping_amount_minor-so.discount_amount_minor"
                + "+so.tax_amount_minor AS total,so.created_at,o.customer_user_id,"
                + "(SELECT COALESCE(sum(oi.quantity),0) FROM order_items oi WHERE oi.seller_order_id=so.id) AS item_count,"
                + "so.ship_by_at,so.refund_status FROM seller_orders so JOIN orders o ON o.id=so.order_id WHERE so.shop_id=?");
        if (Set.of("PARTIALLY_REFUNDED", "REFUNDED").contains(f)) {
            // Refunds no longer overwrite the fulfilment status: these filters read the refund state.
            sql.append(" AND so.refund_status=?");
            args.add(f);
        } else if ("TO_SEND".equals(f)) {
            sql.append(" AND so.status IN ('ACCEPTED','PROCESSING','PARTIALLY_DISPATCHED')");
        } else if (!"ALL".equals(f)) {
            sql.append(" AND so.status=?");
            args.add(f);
        }
        if (trim(q) != null) {
            sql.append(" AND (so.seller_order_number ILIKE ? OR EXISTS(SELECT 1 FROM order_items i WHERE i.seller_order_id=so.id "
                    + "AND i.product_name_snapshot ILIKE ?) OR EXISTS(SELECT 1 FROM order_addresses a WHERE "
                    + "a.seller_order_id=so.id AND a.recipient_name ILIKE ?))");
            String like = "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            args.addAll(List.of(like, like, like));
        }
        String[] c = ShopSupport.decodeCursor(cursor, "CREATED");
        if (c != null) {
            sql.append(" AND (so.created_at,so.id)<(?::timestamptz,?)");
            args.add(c[1]);
            args.add(UUID.fromString(c[2]));
        }
        sql.append(" ORDER BY so.created_at DESC,so.id DESC LIMIT ?");
        args.add(limit + 1);
        List<Object[]> raw = jdbc.query(sql.toString(), (rs, i) -> new Object[] {rs.getObject(1, UUID.class),
                rs.getString(2), rs.getString(3), rs.getString(4).trim(), rs.getLong(5), rs.getLong(6),
                instant(rs, "created_at"), rs.getObject(8, UUID.class), rs.getInt(9), instant(rs, "ship_by_at"),
                rs.getString(11)}, args.toArray());
        String next = null;
        List<Object[]> page = raw;
        if (raw.size() > limit) {
            page = new ArrayList<>(raw.subList(0, limit));
            next = ShopSupport.cursor("CREATED", ((java.time.Instant) page.getLast()[6]).toString(), (UUID) page.getLast()[0]);
        }
        Map<UUID, String> names = support.displayNames(page.stream().map(r -> (UUID) r[7]).toList());
        return new Page<>(page.stream().map(r -> new SellerOrderSummary((UUID) r[0], (String) r[1], (String) r[2],
                Money.of((Long) r[4], (String) r[3]), Money.of((Long) r[5], (String) r[3]), (Integer) r[8],
                names.getOrDefault((UUID) r[7], "Customer"), (java.time.Instant) r[6], (java.time.Instant) r[9],
                (String) r[10])).toList(), next);
    }

    public SellerOrderDetail detail(UUID actor, UUID shopId, UUID sellerOrderId) {
        Access access = policy.requireShop(actor, shopId, null);
        Object[] so = jdbc.query("SELECT so.order_id,so.status,so.currency_code::text,so.subtotal_amount_minor,"
                + "so.shipping_amount_minor,so.discount_amount_minor,so.tax_amount_minor,so.commission_amount_minor,"
                + "so.seller_net_amount_minor,so.seller_order_number,so.created_at,o.customer_user_id,so.ship_by_at,"
                + "so.refund_status," + FulfilmentService.undispatchedUnits("so") + " AS undispatched,"
                + OrderLifecycleService.PLATFORM_TAX_SQL + " AS platform_tax "
                + "FROM seller_orders so JOIN orders o ON o.id=so.order_id WHERE so.id=? AND so.shop_id=?",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3).trim(),
                        rs.getLong(4), rs.getLong(5), rs.getLong(6), rs.getLong(7), rs.getLong(8), rs.getLong(9),
                        rs.getString(10), instant(rs, "created_at"), rs.getObject(12, UUID.class),
                        instant(rs, "ship_by_at"), rs.getString(14), rs.getInt(15), rs.getLong(16)} : null,
                sellerOrderId, shopId);
        if (so == null) {
            throw notFound("SELLER_ORDER_NOT_FOUND");
        }
        boolean finance = access.has(FINANCE);
        String currency = (String) so[2];
        List<OrderItemView> items = orders.sellerOrders(actor, (UUID) so[0], currency, true).stream()
                .filter(v -> v.id().equals(sellerOrderId)).flatMap(v -> v.items().stream()).toList();
        OrderAddress address = jdbc.query("SELECT recipient_name,address_line_1,address_line_2,city,region,postal_code,"
                + "country_code,phone_e164 FROM order_addresses WHERE seller_order_id=? AND address_type='SHIPPING' "
                + "LIMIT 1", (rs, i) -> new OrderAddress(rs.getString(1), rs.getString(2), rs.getString(3),
                        rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8)),
                sellerOrderId).stream().findFirst().orElse(null);
        List<Shipment> shipments = orders.shipments(List.of(sellerOrderId)).getOrDefault(sellerOrderId, List.of());
        List<ReturnRequestView> returns = returnsOf(sellerOrderId);
        String shipName = jdbc.query("SELECT ci.attributes_snapshot->>'shipName' FROM checkout_items ci "
                + "WHERE ci.attributes_snapshot->>'sellerOrderId'=? LIMIT 1", rs -> rs.next() ? rs.getString(1) : null,
                sellerOrderId.toString());
        List<String> actions = new ArrayList<>();
        String status = (String) so[1];
        if ("PLACED".equals(status)) {
            actions.add("ACCEPT");
            actions.add("CANCEL");
        }
        if (Set.of("PLACED", "ACCEPTED", "PROCESSING", "PARTIALLY_DISPATCHED").contains(status)
                && !"REFUNDED".equals(so[13]) && (Integer) so[14] > 0) {
            actions.add("CREATE_SHIPMENT");
        }
        if (Set.of("DELIVERED", "RETURN_REQUESTED", "PARTIALLY_RETURNED").contains(status)) {
            actions.add("HANDLE_RETURNS");
        }
        return new SellerOrderDetail(sellerOrderId, (UUID) so[0], (String) so[9], status, items,
                Money.of((Long) so[3], currency), Money.of((Long) so[5], currency), Money.of((Long) so[4], currency),
                Money.of((Long) so[6], currency), finance ? Money.of((Long) so[7], currency) : null,
                finance ? Money.of((Long) so[8], currency) : null, finance, shipName, address,
                support.displayNames(List.of((UUID) so[11])).getOrDefault((UUID) so[11], "Customer"), (UUID) so[11],
                shipments, returns, actions, (java.time.Instant) so[10], (java.time.Instant) so[12], (String) so[13],
                (Long) so[15]);
    }

    private List<ReturnRequestView> returnsOf(UUID sellerOrderId) {
        return orders.sellerOrders(jdbc.queryForObject("SELECT customer_user_id FROM orders o JOIN seller_orders so "
                + "ON so.order_id=o.id WHERE so.id=?", UUID.class, sellerOrderId),
                jdbc.queryForObject("SELECT order_id FROM seller_orders WHERE id=?", UUID.class, sellerOrderId),
                jdbc.queryForObject("SELECT currency_code::text FROM seller_orders WHERE id=?", String.class,
                        sellerOrderId).trim(), true)
                .stream().filter(v -> v.id().equals(sellerOrderId)).flatMap(v -> v.returns().stream()).toList();
    }

    // ------------------------------------------------------------------ actions

    @Transactional
    public SellerOrderDetail accept(UUID actor, UUID shopId, UUID sellerOrderId) {
        policy.requireShop(actor, shopId, ORDERS);
        if (jdbc.update("UPDATE seller_orders SET status='ACCEPTED',accepted_at=now(),updated_at=now() WHERE id=? "
                + "AND shop_id=? AND status='PLACED'", sellerOrderId, shopId) == 0) {
            throw conflict("SELLER_ORDER_NOT_ACCEPTABLE");
        }
        jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status,actor_user_id) "
                + "VALUES(?,'PLACED','ACCEPTED',?)", sellerOrderId, actor);
        return detail(actor, shopId, sellerOrderId);
    }

    @Transactional
    public SellerOrderDetail markProcessing(UUID actor, UUID shopId, UUID sellerOrderId) {
        policy.requireShop(actor, shopId, ORDERS);
        if (jdbc.update("UPDATE seller_orders SET status='PROCESSING',updated_at=now() WHERE id=? AND shop_id=? "
                + "AND status='ACCEPTED'", sellerOrderId, shopId) == 0) {
            throw conflict("SELLER_ORDER_NOT_PROCESSABLE");
        }
        jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status,actor_user_id) "
                + "VALUES(?,'ACCEPTED','PROCESSING',?)", sellerOrderId, actor);
        return detail(actor, shopId, sellerOrderId);
    }

    /** Seller-cancel only before anything shipped; fully refunds the seller order. */
    @Transactional
    public SellerOrderDetail cancel(UUID actor, UUID shopId, UUID sellerOrderId, String reason) {
        policy.requireShop(actor, shopId, ORDERS);
        Object[] so = jdbc.query("SELECT status,currency_code::text,subtotal_amount_minor+shipping_amount_minor"
                + "-discount_amount_minor+tax_amount_minor FROM seller_orders WHERE id=? AND shop_id=? FOR UPDATE",
                rs -> rs.next() ? new Object[] {rs.getString(1), rs.getString(2).trim(), rs.getLong(3)} : null,
                sellerOrderId, shopId);
        if (so == null) {
            throw notFound("SELLER_ORDER_NOT_FOUND");
        }
        // A parcel that failed, came back or was lost does not stop the seller cancelling and refunding,
        // nor does a SHIPPO shipment that never got its label (it is cancelled with the order).
        boolean shipped = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM shipments WHERE seller_order_id=? "
                + "AND status NOT IN " + FulfilmentService.NOT_DISPATCHED + ")", Boolean.class, sellerOrderId);
        if (shipped || !Set.of("PLACED", "ACCEPTED", "PROCESSING").contains(so[0])) {
            throw conflict("SELLER_ORDER_NOT_CANCELLABLE");
        }
        jdbc.update("UPDATE shipments SET status='CANCELLED',updated_at=now() WHERE seller_order_id=? "
                + "AND status='LABEL_PENDING'", sellerOrderId);
        long remaining = jdbc.queryForObject("SELECT subtotal_amount_minor+shipping_amount_minor-discount_amount_minor"
                + "+tax_amount_minor-refunded_amount_minor FROM seller_orders WHERE id=?", Long.class, sellerOrderId);
        if (remaining > 0) {
            lifecycle.refundSellerOrder(sellerOrderId, remaining,
                    "SELLER_CANCELLED" + (trim(reason) == null ? "" : ":" + reason.trim()), actor,
                    "so-cancel:" + sellerOrderId);
        }
        String before = jdbc.queryForObject("SELECT status FROM seller_orders WHERE id=?", String.class, sellerOrderId);
        if (!"CANCELLED".equals(before)) { // a full refund of an unshipped order already cancelled it
            jdbc.update("UPDATE seller_orders SET status='CANCELLED',updated_at=now() WHERE id=?", sellerOrderId);
            jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status,reason,"
                    + "actor_user_id) VALUES(?,?,'CANCELLED',?,?)", sellerOrderId, before, trim(reason), actor);
        }
        lifecycle.refreshParentStatus(jdbc.queryForObject("SELECT order_id FROM seller_orders WHERE id=?", UUID.class,
                sellerOrderId));
        return detail(actor, shopId, sellerOrderId);
    }

    // ------------------------------------------------------------------ shipments

    /** Seller-order states in which items can still be shipped. */
    private static final Set<String> SHIPPABLE = Set.of("PLACED", "ACCEPTED", "PROCESSING", "PARTIALLY_DISPATCHED");

    private Object[] shippable(UUID actor, UUID shopId, UUID sellerOrderId) {
        policy.requireShop(actor, shopId, ORDERS);
        Object[] so = jdbc.query("SELECT so.status,so.order_id,so.currency_code::text,so.refund_status FROM seller_orders so "
                + "WHERE so.id=? AND so.shop_id=? FOR UPDATE", rs -> rs.next() ? new Object[] {rs.getString(1),
                        rs.getObject(2, UUID.class), rs.getString(3).trim(), rs.getString(4)} : null, sellerOrderId, shopId);
        if (so == null) {
            throw notFound("SELLER_ORDER_NOT_FOUND");
        }
        // A partial refund leaves the rest shippable; a fully refunded order has nothing left to ship.
        if (!SHIPPABLE.contains(so[0]) || "REFUNDED".equals(so[3])) {
            throw conflict("SELLER_ORDER_NOT_SHIPPABLE");
        }
        return so;
    }

    @Transactional
    public Shipment createShipment(UUID actor, UUID shopId, UUID sellerOrderId, ShipmentInput in) {
        Object[] so = shippable(actor, shopId, sellerOrderId);
        String mode = in == null || in.mode() == null ? "EXTERNAL" : in.mode().toUpperCase();
        if (!Set.of("EXTERNAL", "SHIPPO").contains(mode)) {
            throw badRequest("INVALID_SHIPMENT_MODE");
        }
        if (in.items() == null || in.items().isEmpty()) {
            throw badRequest("SHIPMENT_ITEMS_REQUIRED");
        }
        Map<UUID, Integer> shipped = new HashMap<>();
        for (ShipmentLineInput line : in.items()) {
            if (line.quantity() < 1) {
                throw badRequest("SHIPMENT_QUANTITY_INVALID");
            }
            // Cancelled units need no shipping; units in a label-pending shipment are taken until that
            // shipment gets its label or is cancelled.
            Integer remaining = jdbc.query("SELECT oi.quantity-oi.cancelled_quantity-COALESCE((SELECT sum(si.quantity) "
                    + "FROM shipment_items si "
                    + "JOIN shipments sh ON sh.id=si.shipment_id WHERE si.order_item_id=oi.id "
                    + "AND sh.status NOT IN " + UNDELIVERABLE + "),0) FROM order_items oi WHERE oi.id=? "
                    + "AND oi.seller_order_id=?",
                    rs -> rs.next() ? rs.getInt(1) : null, line.orderItemId(), sellerOrderId);
            if (remaining == null) {
                throw notFound("ORDER_ITEM_NOT_FOUND");
            }
            if (line.quantity() > remaining) {
                throw conflict("SHIPMENT_EXCEEDS_UNSHIPPED");
            }
            shipped.merge(line.orderItemId(), line.quantity(), Integer::sum);
        }
        List<PackageInput> packages = in.packages() == null || in.packages().isEmpty()
                ? List.of(new PackageInput(500, 200, 200, 100)) : in.packages();
        for (PackageInput p : packages) {
            if (p.weightGrams() <= 0 || p.lengthMm() <= 0 || p.widthMm() <= 0 || p.heightMm() <= 0) {
                throw badRequest("PACKAGE_DIMENSIONS_INVALID");
            }
        }
        if ("EXTERNAL".equals(mode) && trim(in.carrierName()) == null) {
            throw badRequest("CARRIER_NAME_REQUIRED");
        }
        UUID locationId = in.inventoryLocationId();
        if (locationId != null && !Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM "
                + "inventory_locations WHERE id=? AND shop_id=? AND status='ACTIVE')", Boolean.class, locationId, shopId))) {
            throw badRequest("INVALID_DISPATCH_LOCATION");
        }
        UUID shipmentId = UUID.randomUUID();
        jdbc.update("INSERT INTO shipments(id,seller_order_id,inventory_location_id,shipment_type,provider_key,"
                + "carrier_name,service_name,tracking_number,tracking_url,status) VALUES(?,?,?,'OUTBOUND',?,?,?,?,?,?)",
                shipmentId, sellerOrderId, locationId, "SHIPPO".equals(mode) ? "SHIPPO" : "MANUAL",
                trim(in.carrierName()), trim(in.serviceName()), trim(in.trackingNumber()), trim(in.trackingUrl()),
                "SHIPPO".equals(mode) ? "LABEL_PENDING" : "READY_TO_DISPATCH");
        int number = 1;
        for (PackageInput p : packages) {
            jdbc.update("INSERT INTO shipment_packages(shipment_id,package_number,weight_grams,length_mm,width_mm,"
                    + "height_mm) VALUES(?,?,?,?,?,?)", shipmentId, number++, p.weightGrams(), p.lengthMm(),
                    p.widthMm(), p.heightMm());
        }
        for (Map.Entry<UUID, Integer> e : shipped.entrySet()) {
            jdbc.update("INSERT INTO shipment_items(shipment_id,order_item_id,quantity) VALUES(?,?,?)", shipmentId,
                    e.getKey(), e.getValue());
        }
        // A label-pending SHIPPO shipment dispatches nothing yet; an EXTERNAL one recorded with its
        // carrier does.
        fulfilment.refreshDispatchState(sellerOrderId);
        lifecycle.refreshParentStatus((UUID) so[1]);
        return orders.shipments(List.of(sellerOrderId)).getOrDefault(sellerOrderId, List.of()).stream()
                .filter(s -> s.id().equals(shipmentId)).findFirst().orElseThrow();
    }

    /**
     * Cancels a shipment that has not been dispatched: a SHIPPO shipment still waiting for its label
     * (e.g. after an abandoned rate lookup) or a seller-managed one not yet handed to the carrier. Its
     * items become unshipped again. A shipment with a purchased label must have the label voided
     * first. An earlier label purchase whose outcome is unknown is looked up at the provider first, so
     * a label that was bought is recorded (and must be voided) rather than abandoned.
     */
    public SellerOrderDetail cancelShipment(UUID actor, UUID shopId, UUID sellerOrderId, UUID shipmentId) {
        policy.requireShop(actor, shopId, ORDERS);
        Object[] pending = tx.execute(s -> {
            requireShipmentScope(shopId, sellerOrderId, shipmentId);
            return jdbc.query("SELECT provider_rate_id,purchase_key,updated_at>now()-interval '2 minutes' "
                    + "FROM shipping_label_purchases WHERE shipment_id=? AND status='REQUESTED'", rs -> rs.next()
                            ? new Object[] {rs.getString(1), rs.getString(2), rs.getBoolean(3)} : null, shipmentId);
        });
        if (pending != null) {
            if ((Boolean) pending[2]) {
                throw conflict("LABEL_PURCHASE_IN_PROGRESS");
            }
            ShippingProvider shippo = quotes.provider("SHIPPO");
            if (shippo == null || !shippo.available()) {
                throw conflict("SHIPPING_PROVIDER_UNAVAILABLE");
            }
            PurchasedLabel found = shippo.findPurchasedLabel((String) pending[0], (String) pending[1]);
            if (found != null && "PURCHASED".equals(found.status())) {
                tx.executeWithoutResult(s -> recordLabelOutcome(sellerOrderId, shipmentId, (String) pending[0], found));
                throw conflict("LABEL_VOID_REQUIRED");
            }
        }
        tx.executeWithoutResult(s -> {
            requireShipmentScope(shopId, sellerOrderId, shipmentId);
            String status = jdbc.queryForObject("SELECT status FROM shipments WHERE id=? FOR UPDATE", String.class,
                    shipmentId);
            if ("LABEL_CREATED".equals(status)) {
                throw conflict("LABEL_VOID_REQUIRED");
            }
            if (!Set.of("LABEL_PENDING", "READY_TO_DISPATCH").contains(status)) {
                throw conflict("SHIPMENT_NOT_CANCELLABLE");
            }
            if (Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM shipping_label_purchases WHERE "
                    + "shipment_id=? AND status='REQUESTED' AND updated_at>now()-interval '2 minutes')", Boolean.class,
                    shipmentId))) {
                throw conflict("LABEL_PURCHASE_IN_PROGRESS");
            }
            // An unresolved purchase the provider has no label for never happened.
            jdbc.update("UPDATE shipping_label_purchases SET status='FAILED',failure_message='SHIPMENT_CANCELLED',"
                    + "updated_at=now() WHERE shipment_id=? AND status='REQUESTED'", shipmentId);
            jdbc.update("DELETE FROM shipment_label_rate_offers WHERE shipment_id=?", shipmentId);
            jdbc.update("UPDATE shipments SET status='CANCELLED',updated_at=now() WHERE id=?", shipmentId);
            jdbc.update("INSERT INTO shipping_tracking_events(shipment_id,provider_key,provider_event_id,event_code,"
                    + "description,occurred_at) VALUES(?,'MANUAL',?,'CANCELLED','Shipment cancelled by the seller',now()) "
                    + "ON CONFLICT DO NOTHING", shipmentId, "cancel-" + shipmentId);
            fulfilment.refreshDispatchState(sellerOrderId);
            lifecycle.refreshParentStatus(parentOrderId(sellerOrderId));
        });
        return detail(actor, shopId, sellerOrderId);
    }

    /** Shippo rates for a LABEL_PENDING shipment — the provider is backend-only. */
    public List<RateView> labelRates(UUID actor, UUID shopId, UUID sellerOrderId, UUID shipmentId) {
        policy.requireShop(actor, shopId, ORDERS);
        requireShipmentScope(shopId, sellerOrderId, shipmentId);
        Object[] shipment = jdbc.query("SELECT provider_key,status FROM shipments WHERE id=? AND seller_order_id=?",
                rs -> rs.next() ? new Object[] {rs.getString(1), rs.getString(2)} : null, shipmentId, sellerOrderId);
        if (shipment == null || !"SHIPPO".equals(shipment[0]) || !"LABEL_PENDING".equals(shipment[1])) {
            throw conflict("SHIPMENT_NOT_LABELABLE");
        }
        ShippingProvider shippo = quotes.provider("SHIPPO");
        if (shippo == null || !shippo.available()) {
            throw conflict("SHIPPING_PROVIDER_UNAVAILABLE");
        }
        ShipAddress[] addresses = addresses(sellerOrderId, shopId);
        List<Parcel> parcels = jdbc.query("SELECT weight_grams,length_mm,width_mm,height_mm FROM shipment_packages "
                + "WHERE shipment_id=? ORDER BY package_number", (rs, i) -> new Parcel(rs.getInt(1), rs.getInt(2),
                        rs.getInt(3), rs.getInt(4)), shipmentId);
        var rates = shippo.rates(addresses[0], addresses[1], parcels);
        // Remember exactly what was offered: buyLabel accepts nothing else, and the
        // offered amount is what the seller is charged. The offer behind a purchase that is running or
        // whose outcome is unknown stays: recording that label needs its price.
        jdbc.update("DELETE FROM shipment_label_rate_offers o WHERE o.shipment_id=? AND NOT EXISTS(SELECT 1 FROM "
                + "shipping_label_purchases p WHERE p.shipment_id=o.shipment_id AND p.status='REQUESTED' "
                + "AND p.provider_rate_id=o.provider_rate_id)", shipmentId);
        for (var r : rates) {
            jdbc.update("INSERT INTO shipment_label_rate_offers(shipment_id,provider_key,provider_rate_id,"
                    + "carrier_name,service_name,amount_minor,currency_code,expires_at)"
                    + " VALUES(?,'SHIPPO',?,?,?,?,?,now() + make_interval(secs => ?))"
                    + " ON CONFLICT DO NOTHING", shipmentId, r.rateId(), r.carrier(), r.serviceName(),
                    r.amountMinor(), r.currency().toUpperCase(), (double) LABEL_RATE_OFFER_TTL.toSeconds());
        }
        return rates.stream()
                .map(r -> new RateView(r.rateId(), "SHIPPO", r.carrier(), r.serviceName(),
                        Money.of(r.amountMinor(), r.currency().toUpperCase()), r.estimatedDays())).toList();
    }

    private ShipAddress[] addresses(UUID sellerOrderId, UUID shopId) {
        OrderAddress to = jdbc.query("SELECT recipient_name,address_line_1,address_line_2,city,region,postal_code,"
                + "country_code,phone_e164 FROM order_addresses WHERE seller_order_id=? AND address_type='SHIPPING' "
                + "LIMIT 1", (rs, i) -> new OrderAddress(rs.getString(1), rs.getString(2), rs.getString(3),
                        rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8)),
                sellerOrderId).stream().findFirst().orElse(null);
        if (to == null) {
            throw conflict("SHIPPING_ADDRESS_MISSING");
        }
        com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.AddressView from = jdbc.query(
                "SELECT " + ShopSupport.ADDRESS_COLS + " FROM shop_shipping_profiles sp JOIN addresses a "
                        + "ON a.id=sp.origin_address_id JOIN countries c ON c.id=a.country_id WHERE sp.shop_id=? "
                        + "AND sp.status='ACTIVE' ORDER BY sp.is_default DESC,sp.created_at LIMIT 1",
                (rs, i) -> ShopSupport.address(rs), shopId).stream().findFirst()
                .orElseThrow(() -> conflict("SHOP_SHIPPING_PROFILE_REQUIRED"));
        String shopName = jdbc.queryForObject("SELECT name FROM shops WHERE id=?", String.class, shopId);
        return new ShipAddress[] {
                new ShipAddress(shopName, from.line1(), from.line2(), from.city(), from.region(), from.postalCode(),
                        from.countryCode(), null),
                new ShipAddress(to.recipientName(), to.line1(), to.line2(), to.city(), to.region(), to.postalCode(),
                        to.countryCode(), to.phone())};
    }

    /** What phase 1 of a label purchase decided. */
    private record LabelIntent(String rateId, String unresolvedRateId) {
    }

    /**
     * Purchases the selected provider rate; never two labels for one shipment (PAY-P2-4). Shippo
     * has no idempotency keys, so the purchase runs in three steps: a committed intent, the
     * provider call outside any transaction (with the deterministic key {@code label-<shipment>}),
     * and a second transaction that records the label. An earlier attempt with an unknown
     * outcome is first looked up at the provider by that key.
     */
    public Shipment buyLabel(UUID actor, UUID shopId, UUID sellerOrderId, UUID shipmentId, String rateId) {
        policy.requireShop(actor, shopId, ORDERS);
        requireShipmentScope(shopId, sellerOrderId, shipmentId);
        ShippingProvider shippo = quotes.provider("SHIPPO");
        if (shippo == null || !shippo.available()) {
            throw conflict("SHIPPING_PROVIDER_UNAVAILABLE");
        }
        String key = "label-" + shipmentId;
        LabelIntent intent = tx.execute(s -> claimLabelPurchase(sellerOrderId, shipmentId, rateId, key));
        PurchasedLabel label = null;
        String boughtRate = intent.rateId();
        if (intent.unresolvedRateId() != null) {
            label = shippo.findPurchasedLabel(intent.unresolvedRateId(), key);
            if (label != null) {
                boughtRate = intent.unresolvedRateId(); // the earlier attempt did buy it
            }
        }
        if (label == null) {
            label = shippo.purchaseLabel(intent.rateId(), key);
        }
        PurchasedLabel result = label;
        String rate = boughtRate;
        tx.executeWithoutResult(s -> recordLabelOutcome(sellerOrderId, shipmentId, rate, result));
        if ("UNCERTAIN".equals(label.status())) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "LABEL_PURCHASE_UNCERTAIN");
        }
        if (!"PURCHASED".equals(label.status())) {
            throw conflict("LABEL_PURCHASE_FAILED:" + (label.failureMessage() == null ? "PROVIDER" : label.failureMessage()));
        }
        return orders.shipments(List.of(sellerOrderId)).getOrDefault(sellerOrderId, List.of()).stream()
                .filter(sh -> sh.id().equals(shipmentId)).findFirst().orElseThrow();
    }

    /** Phase 1: validates the request and commits a REQUESTED purchase intent. */
    private LabelIntent claimLabelPurchase(UUID sellerOrderId, UUID shipmentId, String rateId, String key) {
        Object[] shipment = jdbc.query("SELECT provider_key,status FROM shipments WHERE id=? AND seller_order_id=? "
                + "FOR UPDATE", rs -> rs.next() ? new Object[] {rs.getString(1), rs.getString(2)} : null,
                shipmentId, sellerOrderId);
        if (shipment == null || !"SHIPPO".equals(shipment[0])) {
            throw notFound("SHIPMENT_NOT_FOUND");
        }
        if ("CANCELLED".equals(shipment[1])) {
            throw conflict("SHIPMENT_CANCELLED");
        }
        if (!"LABEL_PENDING".equals(shipment[1])) {
            throw conflict("LABEL_ALREADY_PURCHASED");
        }
        // A cancelled or fully refunded order gets no label.
        if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT status IN ('PLACED','ACCEPTED','PROCESSING',"
                + "'PARTIALLY_DISPATCHED') AND refund_status<>'REFUNDED' FROM seller_orders WHERE id=?", Boolean.class,
                sellerOrderId))) {
            throw conflict("SELLER_ORDER_NOT_SHIPPABLE");
        }
        // Only a rate the platform offered for this shipment, still valid, can be bought.
        String currency = jdbc.query("SELECT currency_code FROM shipment_label_rate_offers"
                + " WHERE shipment_id=? AND provider_key='SHIPPO' AND provider_rate_id=? AND expires_at>now()",
                rs -> rs.next() ? rs.getString(1) : null, shipmentId, rateId);
        if (currency == null) {
            throw conflict("LABEL_RATE_NOT_OFFERED");
        }
        // The cost is recovered from the seller's balance in the order currency.
        String orderCurrency = jdbc.queryForObject("SELECT currency_code FROM seller_orders WHERE id=?", String.class,
                sellerOrderId);
        if (!currency.trim().equals(orderCurrency.trim())) {
            throw conflict("LABEL_CURRENCY_MISMATCH");
        }
        Object[] previous = jdbc.query("SELECT status,provider_rate_id,updated_at>now()-interval '2 minutes' "
                + "FROM shipping_label_purchases WHERE shipment_id=? FOR UPDATE", rs -> rs.next()
                ? new Object[] {rs.getString(1), rs.getString(2), rs.getBoolean(3)} : null, shipmentId);
        String unresolved = null;
        if (previous != null && "REQUESTED".equals(previous[0])) {
            if ((Boolean) previous[2]) {
                throw conflict("LABEL_PURCHASE_IN_PROGRESS");
            }
            unresolved = (String) previous[1]; // an attempt whose outcome is unknown
        }
        jdbc.update("INSERT INTO shipping_label_purchases(shipment_id,provider_key,provider_rate_id,purchase_key,status) "
                + "VALUES(?,'SHIPPO',?,?,'REQUESTED') ON CONFLICT(shipment_id) DO UPDATE SET provider_rate_id=EXCLUDED."
                + "provider_rate_id,status='REQUESTED',failure_message=NULL,attempt_count=shipping_label_purchases."
                + "attempt_count+1,updated_at=now()", shipmentId, rateId, key);
        return new LabelIntent(rateId, unresolved);
    }

    /** Phase 3: records what the provider did. Idempotent (a completed intent is left alone). */
    private void recordLabelOutcome(UUID sellerOrderId, UUID shipmentId, String rateId, PurchasedLabel label) {
        String status = jdbc.query("SELECT status FROM shipping_label_purchases WHERE shipment_id=? FOR UPDATE",
                rs -> rs.next() ? rs.getString(1) : null, shipmentId);
        if (!"REQUESTED".equals(status)) {
            return;
        }
        switch (label.status()) {
            case "PURCHASED" -> {
                Object[] offer = jdbc.queryForObject("SELECT amount_minor,currency_code FROM shipment_label_rate_offers"
                        + " WHERE shipment_id=? AND provider_key='SHIPPO' AND provider_rate_id=?",
                        (rs, i) -> new Object[] {rs.getLong(1), rs.getString(2).trim()}, shipmentId, rateId);
                long labelCost = (Long) offer[0];
                String labelCurrency = (String) offer[1];
                Object[] sellerOrder = jdbc.queryForObject("SELECT order_id,seller_id FROM seller_orders WHERE id=?",
                        (rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)},
                        sellerOrderId);
                UUID packageId = jdbc.queryForObject("SELECT id FROM shipment_packages WHERE shipment_id=? ORDER BY "
                        + "package_number LIMIT 1", UUID.class, shipmentId);
                jdbc.update("INSERT INTO shipping_labels(shipment_package_id,provider_key,provider_label_id,"
                        + "provider_transaction_id,carrier_name,service_name,label_cost_minor,currency_code,status,"
                        + "purchased_at) VALUES(?,'SHIPPO',?,?,?,?,?,?,'PURCHASED',now())", packageId,
                        label.providerLabelId(), label.providerTransactionId(), label.carrier(), label.serviceName(),
                        labelCost, labelCurrency);
                // The platform paid the carrier; the seller owes the platform the label cost. One posting per
                // label: after a void the same shipment can get another one.
                ledger.post("SHIPPING_LABEL", "shipping-label-" + label.providerTransactionId(), (UUID) sellerOrder[0], sellerOrderId,
                        null, labelCurrency, "Shipping label " + label.carrier() + " " + label.serviceName(),
                        List.of(LedgerService.Entry.seller(LedgerService.SELLER_PAYABLE, "DEBIT",
                                        (UUID) sellerOrder[1], labelCost),
                                LedgerService.Entry.credit("PLATFORM.CASH", labelCost)));
                jdbc.update("UPDATE shipments SET status='LABEL_CREATED',carrier_name=COALESCE(?,carrier_name),"
                        + "service_name=COALESCE(?,service_name),tracking_number=?,tracking_url=?,updated_at=now() "
                        + "WHERE id=?", label.carrier(), label.serviceName(), label.trackingNumber(),
                        label.trackingUrl(), shipmentId);
                jdbc.update("UPDATE shipping_label_purchases SET status='COMPLETED',provider_rate_id=?,updated_at=now() "
                        + "WHERE shipment_id=?", rateId, shipmentId);
                // A purchased label dispatches the shipment's items.
                fulfilment.refreshDispatchState(sellerOrderId);
                lifecycle.refreshParentStatus((UUID) sellerOrder[0]);
            }
            case "FAILED" -> jdbc.update("UPDATE shipping_label_purchases SET status='FAILED',failure_message=?,"
                    + "updated_at=now() WHERE shipment_id=?", label.failureMessage(), shipmentId);
            default -> // Unknown: the next attempt looks the key up first, so it may retry at once.
                jdbc.update("UPDATE shipping_label_purchases SET failure_message=?,updated_at=now()-interval "
                        + "'3 minutes' WHERE shipment_id=?", label.failureMessage(), shipmentId);
        }
    }

    /** Fresh label URL on demand; provider URLs are treated as non-permanent. */
    public String labelUrl(UUID actor, UUID shopId, UUID sellerOrderId, UUID shipmentId) {
        policy.requireShop(actor, shopId, ORDERS);
        requireShipmentScope(shopId, sellerOrderId, shipmentId);
        String transaction = jdbc.query("SELECT l.provider_transaction_id FROM shipping_labels l JOIN shipment_packages p "
                + "ON p.id=l.shipment_package_id WHERE p.shipment_id=? AND l.status='PURCHASED' "
                + "ORDER BY l.purchased_at DESC LIMIT 1", rs -> rs.next() ? rs.getString(1) : null, shipmentId);
        if (transaction == null) {
            throw notFound("LABEL_NOT_FOUND");
        }
        ShippingProvider shippo = quotes.provider("SHIPPO");
        return shippo == null ? null : shippo.labelUrl(transaction);
    }

    /** Cancels a label that was not used yet and gives the seller back what it cost. */
    @Transactional
    public Shipment voidLabel(UUID actor, UUID shopId, UUID sellerOrderId, UUID shipmentId) {
        policy.requireShop(actor, shopId, ORDERS);
        requireShipmentScope(shopId, sellerOrderId, shipmentId);
        Object[] label = jdbc.query("SELECT l.id,l.provider_transaction_id,l.label_cost_minor,l.currency_code FROM "
                + "shipping_labels l JOIN shipment_packages p ON p.id=l.shipment_package_id WHERE p.shipment_id=? "
                + "AND l.status='PURCHASED' LIMIT 1 FOR UPDATE OF l", rs -> rs.next() ? new Object[] {
                        rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3), rs.getString(4)} : null, shipmentId);
        if (label == null) {
            throw notFound("LABEL_NOT_FOUND");
        }
        String status = jdbc.queryForObject("SELECT status FROM shipments WHERE id=?", String.class, shipmentId);
        if (!"LABEL_CREATED".equals(status)) {
            throw conflict("LABEL_NOT_VOIDABLE");
        }
        ShippingProvider shippo = quotes.provider("SHIPPO");
        if (shippo == null || !shippo.voidLabel((String) label[1])) {
            throw conflict("LABEL_VOID_FAILED");
        }
        jdbc.update("UPDATE shipping_labels SET status='VOIDED' WHERE id=?", label[0]);
        if (label[3] != null) {
            Object[] sellerOrder = jdbc.queryForObject("SELECT order_id,seller_id FROM seller_orders WHERE id=?",
                    (rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)}, sellerOrderId);
            long cost = (Long) label[2];
            ledger.post("SHIPPING_LABEL", "shipping-label-void-" + label[0], (UUID) sellerOrder[0], sellerOrderId, null,
                    ((String) label[3]).trim(), "Shipping label cancelled",
                    List.of(LedgerService.Entry.debit("PLATFORM.CASH", cost), LedgerService.Entry.seller(
                            LedgerService.SELLER_PAYABLE, "CREDIT", (UUID) sellerOrder[1], cost)));
        }
        jdbc.update("UPDATE shipments SET status='LABEL_PENDING',tracking_number=NULL,tracking_url=NULL,updated_at=now() "
                + "WHERE id=?", shipmentId);
        // Without its label the shipment no longer counts as dispatched.
        fulfilment.refreshDispatchState(sellerOrderId);
        lifecycle.refreshParentStatus(parentOrderId(sellerOrderId));
        return orders.shipments(List.of(sellerOrderId)).getOrDefault(sellerOrderId, List.of()).stream()
                .filter(s -> s.id().equals(shipmentId)).findFirst().orElseThrow();
    }

    /** Marks a shipment dispatched; derives DISPATCHED/PARTIALLY_DISPATCHED on the seller order. */
    @Transactional
    public SellerOrderDetail dispatch(UUID actor, UUID shopId, UUID sellerOrderId, UUID shipmentId) {
        policy.requireShop(actor, shopId, ORDERS);
        requireShipmentScope(shopId, sellerOrderId, shipmentId);
        String status = jdbc.query("SELECT status FROM shipments WHERE id=? AND seller_order_id=? FOR UPDATE",
                rs -> rs.next() ? rs.getString(1) : null, shipmentId, sellerOrderId);
        if (status == null) {
            throw notFound("SHIPMENT_NOT_FOUND");
        }
        if (!Set.of("READY_TO_DISPATCH", "LABEL_CREATED", "IN_TRANSIT").contains(status)) {
            throw conflict("SHIPMENT_NOT_DISPATCHABLE");
        }
        jdbc.update("UPDATE shipments SET status='IN_TRANSIT',shipped_at=COALESCE(shipped_at,now()),updated_at=now() "
                + "WHERE id=?", shipmentId);
        jdbc.update("INSERT INTO shipping_tracking_events(shipment_id,provider_key,event_code,description,occurred_at) "
                + "VALUES(?,COALESCE((SELECT provider_key FROM shipments WHERE id=?),'MANUAL'),'DISPATCHED',"
                + "'Shipment dispatched',now()) ON CONFLICT DO NOTHING", shipmentId, shipmentId);
        fulfilment.refreshDispatchState(sellerOrderId);
        lifecycle.refreshParentStatus(jdbc.queryForObject("SELECT order_id FROM seller_orders WHERE id=?", UUID.class,
                sellerOrderId));
        UUID customer = jdbc.queryForObject("SELECT o.customer_user_id FROM orders o JOIN seller_orders so "
                + "ON so.order_id=o.id WHERE so.id=?", UUID.class, sellerOrderId);
        support.notify(customer, "MARKETPLACE_SHIPMENT_UPDATE", "Order shipped",
                "Your order is on its way.", "SHOP_ORDER", parentOrderId(sellerOrderId), "dispatched:" + shipmentId);
        return detail(actor, shopId, sellerOrderId);
    }

    /**
     * Shipment states in which the parcel will not reach the buyer. Its items count as unshipped
     * again (the seller can reship them, or cancel and refund), and it never counts as delivered.
     */
    static final String UNDELIVERABLE = "('CANCELLED','FAILED','RETURNED_TO_SENDER','LOST')";

    /** Parcel outcomes after which its items must be reshipped (the seller gets a fresh ship-by window). */
    private static final Set<String> LOST_PARCEL = Set.of("FAILED", "RETURNED_TO_SENDER", "LOST");

    /** Seller-recorded tracking event for external/manual shipments. */
    @Transactional
    public Shipment addTrackingEvent(UUID actor, UUID shopId, UUID sellerOrderId, UUID shipmentId, String eventCode,
            String description) {
        policy.requireShop(actor, shopId, ORDERS);
        requireShipmentScope(shopId, sellerOrderId, shipmentId);
        String provider = jdbc.query("SELECT provider_key,status FROM shipments WHERE id=? AND seller_order_id=?",
                rs -> rs.next() ? rs.getString(1) : null, shipmentId, sellerOrderId);
        if (provider == null) {
            throw notFound("SHIPMENT_NOT_FOUND");
        }
        if ("SHIPPO".equals(provider)) {
            throw conflict("TRACKING_PROVIDER_MANAGED");
        }
        String code = eventCode == null ? "UPDATE" : eventCode.toUpperCase();
        jdbc.update("INSERT INTO shipping_tracking_events(shipment_id,provider_key,provider_event_id,event_code,"
                + "description,occurred_at) VALUES(?,'MANUAL',?,?,?,now())", shipmentId,
                "manual-" + UUID.randomUUID(), code, description == null ? code : description);
        // A seller-reported DELIVERED marks the parcel only: refreshDispatchState keeps the seller
        // order DISPATCHED until the buyer confirms or the untracked auto-confirm window passes.
        String mapped = switch (code) {
            case "IN_TRANSIT" -> "IN_TRANSIT";
            case "OUT_FOR_DELIVERY" -> "OUT_FOR_DELIVERY";
            case "DELIVERED" -> "DELIVERED";
            case "RETURNED", "RETURNED_TO_SENDER" -> "RETURNED_TO_SENDER";
            case "FAILED", "FAILURE" -> "FAILED";
            case "LOST" -> "LOST";
            default -> null;
        };
        if (mapped != null) {
            int moved = jdbc.update("UPDATE shipments SET status=?,delivered_at=CASE WHEN 'DELIVERED'=? THEN now() "
                    + "ELSE delivered_at END,updated_at=now() WHERE id=?" + FORWARD_ONLY, mapped, mapped, shipmentId,
                    mapped, mapped);
            fulfilment.refreshDispatchState(sellerOrderId);
            if (moved == 1 && LOST_PARCEL.contains(mapped)) {
                fulfilment.extendShipBy(sellerOrderId);
            }
            lifecycle.refreshParentStatus(jdbc.queryForObject("SELECT order_id FROM seller_orders WHERE id=?",
                    UUID.class, sellerOrderId));
            if ("DELIVERED".equals(mapped)) {
                UUID customer = jdbc.queryForObject("SELECT o.customer_user_id FROM orders o JOIN seller_orders so "
                        + "ON so.order_id=o.id WHERE so.id=?", UUID.class, sellerOrderId);
                support.notify(customer, "MARKETPLACE_SHIPMENT_UPDATE", "Order delivered",
                        "The seller says your order was delivered. Please confirm once you have received it.",
                        "SHOP_ORDER", parentOrderId(sellerOrderId), "delivered:" + shipmentId);
            }
        }
        return orders.shipments(List.of(sellerOrderId)).getOrDefault(sellerOrderId, List.of()).stream()
                .filter(s -> s.id().equals(shipmentId)).findFirst().orElseThrow();
    }

    // ------------------------------------------------------------------ tracking webhook

    /**
     * Applies a verified provider tracking update. Events are deduplicated on
     * (provider_key, provider_event_id); shipment state is derived from the newest status.
     */
    @Transactional
    public void applyTrackingUpdate(TrackingUpdate update) {
        UUID shipmentId = jdbc.query("SELECT id FROM shipments WHERE provider_key='SHIPPO' AND tracking_number=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, update.trackingNumber());
        if (shipmentId == null) {
            return; // tracking number not ours — ignore, do not error the webhook
        }
        for (ShippingProvider.TrackingEvent e : update.events()) {
            jdbc.update("INSERT INTO shipping_tracking_events(shipment_id,provider_key,provider_event_id,event_code,"
                    + "description,location,occurred_at) VALUES(?,'SHIPPO',?,?,?,?,?) "
                    + "ON CONFLICT(provider_key,provider_event_id) DO NOTHING", shipmentId, e.providerEventId(),
                    e.status(), e.description(), e.location(),
                    e.occurredAt() == null ? java.sql.Timestamp.from(java.time.Instant.now())
                            : java.sql.Timestamp.from(e.occurredAt()));
        }
        String mapped = switch (update.status() == null ? "" : update.status().toUpperCase()) {
            case "TRANSIT" -> "IN_TRANSIT";
            case "DELIVERED" -> "DELIVERED";
            case "OUT_FOR_DELIVERY" -> "OUT_FOR_DELIVERY";
            // Shippo FAILURE: not delivered (lost, damaged, undeliverable); RETURNED: on its way back.
            // Neither counts as delivered, and their items can be reshipped.
            case "FAILURE" -> "FAILED";
            case "RETURNED", "RETURNED_TO_SENDER" -> "RETURNED_TO_SENDER";
            case "UNKNOWN" -> null;
            default -> null;
        };
        // Carrier events arrive out of order; a late one must never move a shipment backwards.
        if (mapped != null && jdbc.update("UPDATE shipments SET status=?,delivered_at=CASE WHEN ?='DELIVERED' "
                + "THEN COALESCE(delivered_at,now()) ELSE delivered_at END,updated_at=now() WHERE id=?" + FORWARD_ONLY,
                mapped, mapped, shipmentId, mapped, mapped) == 1) {
            UUID sellerOrderId = jdbc.queryForObject("SELECT seller_order_id FROM shipments WHERE id=?", UUID.class,
                    shipmentId);
            fulfilment.refreshDispatchState(sellerOrderId);
            if (LOST_PARCEL.contains(mapped)) {
                fulfilment.extendShipBy(sellerOrderId);
            }
            lifecycle.refreshParentStatus(jdbc.queryForObject("SELECT order_id FROM seller_orders WHERE id=?",
                    UUID.class, sellerOrderId));
            if ("DELIVERED".equals(mapped)) {
                UUID customer = jdbc.queryForObject("SELECT o.customer_user_id FROM orders o JOIN seller_orders so "
                        + "ON so.order_id=o.id WHERE so.id=?", UUID.class, sellerOrderId);
                support.notify(customer, "MARKETPLACE_SHIPMENT_UPDATE", "Order delivered",
                        "Your order was delivered.", "SHOP_ORDER", parentOrderId(sellerOrderId),
                        "delivered:" + shipmentId);
            }
        }
    }

    // ------------------------------------------------------------------ returns & reviews

    @Transactional
    public ReturnRequestView decideReturn(UUID actor, UUID shopId, UUID returnId, boolean approve, String decisionReason) {
        policy.requireShop(actor, shopId, ORDERS);
        Object[] r = jdbc.query("SELECT rr.seller_order_id,rr.status FROM return_requests rr JOIN seller_orders so "
                + "ON so.id=rr.seller_order_id WHERE rr.id=? AND so.shop_id=? FOR UPDATE",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getString(2)} : null, returnId, shopId);
        if (r == null) {
            throw notFound("RETURN_NOT_FOUND");
        }
        if (!Set.of("REQUESTED", "UNDER_REVIEW").contains(r[1])) {
            throw conflict("RETURN_ALREADY_DECIDED");
        }
        if (!approve && trim(decisionReason) == null) {
            throw badRequest("DECISION_REASON_REQUIRED");
        }
        String next = approve ? "AWAITING_RETURN" : "REJECTED";
        jdbc.update("UPDATE return_requests SET status=?,decision_reason=?,decided_at=now(),updated_at=now() WHERE id=?",
                next, trim(decisionReason), returnId);
        jdbc.update("INSERT INTO return_status_history(return_request_id,from_status,to_status,actor_user_id) "
                + "VALUES(?,?,?,?)", returnId, r[1], next, actor);
        UUID sellerOrderId = (UUID) r[0];
        if (approve) {
            jdbc.update("UPDATE seller_orders SET status='PARTIALLY_RETURNED',updated_at=now() WHERE id=? "
                    + "AND status IN ('DELIVERED','RETURN_REQUESTED')", sellerOrderId);
        } else {
            boolean open = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM return_requests WHERE seller_order_id=? "
                    + "AND status IN ('REQUESTED','UNDER_REVIEW','AWAITING_RETURN','RETURN_IN_TRANSIT'))",
                    Boolean.class, sellerOrderId);
            if (!open) {
                restoreAfterRejectedReturn(actor, sellerOrderId);
            }
        }
        UUID customer = jdbc.queryForObject("SELECT customer_user_id FROM return_requests WHERE id=?", UUID.class, returnId);
        support.notify(customer, "MARKETPLACE_RETURN_UPDATE", approve ? "Return approved" : "Return rejected",
                approve ? "Your return was approved." : "Your return was rejected.",
                "SHOP_ORDER", parentOrderId(sellerOrderId), "return-decision:" + returnId);
        return returnsOf(sellerOrderId).stream().filter(v -> v.id().equals(returnId)).findFirst().orElseThrow();
    }

    /**
     * Puts a RETURN_REQUESTED seller order back where it was before the (now rejected) request: the
     * status recorded when the request was made, DELIVERED or PARTIALLY_RETURNED. An order that was
     * never delivered (the API used to accept returns on DISPATCHED orders) goes back to DISPATCHED,
     * so carrier tracking, the buyer's confirmation or the auto-confirm job can still deliver it and
     * the case window and payout hold count from a real delivery time.
     */
    private void restoreAfterRejectedReturn(UUID actor, UUID sellerOrderId) {
        Boolean delivered = jdbc.query("SELECT delivered_at IS NOT NULL FROM seller_orders WHERE id=? "
                + "AND status='RETURN_REQUESTED' FOR UPDATE", rs -> rs.next() ? rs.getBoolean(1) : null, sellerOrderId);
        if (delivered == null) {
            return;
        }
        String previous = "DISPATCHED";
        if (delivered) {
            String recorded = jdbc.query("SELECT from_status FROM seller_order_status_history WHERE seller_order_id=? "
                    + "AND to_status='RETURN_REQUESTED' ORDER BY created_at DESC,id DESC LIMIT 1",
                    rs -> rs.next() ? rs.getString(1) : null, sellerOrderId);
            previous = "PARTIALLY_RETURNED".equals(recorded) ? recorded : "DELIVERED";
        }
        jdbc.update("UPDATE seller_orders SET status=?,updated_at=now() WHERE id=?", previous, sellerOrderId);
        jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status,reason,actor_user_id) "
                + "VALUES(?,'RETURN_REQUESTED',?,'Return rejected',?)", sellerOrderId, previous, actor);
        if ("DISPATCHED".equals(previous)) {
            fulfilment.refreshDispatchState(sellerOrderId); // a carrier delivery that arrived meanwhile
        }
        lifecycle.refreshParentStatus(parentOrderId(sellerOrderId));
    }

    /** Confirms receipt and issues the refund for returned items (REFUND resolution only). */
    @Transactional
    public ReturnRequestView receiveReturn(UUID actor, UUID shopId, UUID returnId, Long refundAmountMinor) {
        policy.requireShop(actor, shopId, ORDERS);
        if (refundAmountMinor != null && refundAmountMinor < 0) {
            throw badRequest("INVALID_REFUND_AMOUNT");
        }
        Object[] r = jdbc.query("SELECT rr.seller_order_id,rr.status FROM return_requests rr JOIN seller_orders so "
                + "ON so.id=rr.seller_order_id WHERE rr.id=? AND so.shop_id=? FOR UPDATE",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getString(2)} : null, returnId, shopId);
        if (r == null) {
            throw notFound("RETURN_NOT_FOUND");
        }
        if (!Set.of("AWAITING_RETURN", "RETURN_IN_TRANSIT", "RECEIVED", "INSPECTED").contains(r[1])) {
            throw conflict("RETURN_NOT_RECEIVABLE");
        }
        UUID sellerOrderId = (UUID) r[0];
        long refund = refundAmountMinor != null ? refundAmountMinor
                : jdbc.queryForObject("SELECT COALESCE(sum(oi.line_total_minor*ri.quantity/oi.quantity),0) FROM "
                        + "return_request_items ri JOIN order_items oi ON oi.id=ri.order_item_id "
                        + "WHERE ri.return_request_id=? AND ri.requested_resolution='REFUND'", Long.class, returnId);
        jdbc.update("UPDATE return_requests SET status='REFUND_PENDING',resolved_at=now(),updated_at=now() WHERE id=?",
                returnId);
        jdbc.update("INSERT INTO return_status_history(return_request_id,from_status,to_status,actor_user_id) "
                + "VALUES(?,?,'REFUND_PENDING',?)", returnId, r[1], actor);
        if (refund > 0) {
            lifecycle.refundSellerOrder(sellerOrderId, refund, "RETURN:" + returnId, actor, "return:" + returnId);
        }
        String outcome = refund > 0 ? "REFUNDED" : "CLOSED";
        jdbc.update("UPDATE return_requests SET status=?,resolved_at=now(),updated_at=now() WHERE id=?", outcome, returnId);
        jdbc.update("INSERT INTO return_status_history(return_request_id,from_status,to_status,actor_user_id) "
                + "VALUES(?,'REFUND_PENDING',?,?)", returnId, outcome, actor);
        boolean open = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM return_requests WHERE seller_order_id=? "
                + "AND status NOT IN ('REFUNDED','REJECTED','CLOSED'))", Boolean.class, sellerOrderId);
        if (!open) {
            boolean allReturned = jdbc.queryForObject("SELECT NOT EXISTS(SELECT 1 FROM order_items oi WHERE "
                    + "oi.seller_order_id=? AND oi.quantity-oi.cancelled_quantity>(SELECT COALESCE(sum(ri.quantity),0) FROM "
                    + "return_request_items ri JOIN return_requests rr ON rr.id=ri.return_request_id "
                    + "WHERE ri.order_item_id=oi.id AND rr.status NOT IN ('REJECTED','CLOSED')))", Boolean.class,
                    sellerOrderId);
            jdbc.update("UPDATE seller_orders SET status=?,updated_at=now() WHERE id=? AND status IN "
                    + "('PARTIALLY_RETURNED','RETURN_REQUESTED','DELIVERED')", allReturned ? "RETURNED"
                    : "PARTIALLY_RETURNED", sellerOrderId);
        }
        lifecycle.refreshParentStatus(jdbc.queryForObject("SELECT order_id FROM seller_orders WHERE id=?",
                UUID.class, sellerOrderId));
        UUID customer = jdbc.queryForObject("SELECT customer_user_id FROM return_requests WHERE id=?", UUID.class, returnId);
        support.notify(customer, "MARKETPLACE_RETURN_UPDATE", refund > 0 ? "Return refunded" : "Return received",
                refund > 0 ? "Your return was received and refunded." : "The seller has received your return.",
                "SHOP_ORDER", parentOrderId(sellerOrderId),
                "return-refunded:" + returnId);
        return returnsOf(sellerOrderId).stream().filter(v -> v.id().equals(returnId)).findFirst().orElseThrow();
    }

    /** Seller response to a published shop review. */
    @Transactional
    public void respondToReview(UUID actor, UUID shopId, UUID reviewId, String response) {
        policy.requireShop(actor, shopId, ORDERS);
        if (trim(response) == null || response.length() > 5000) {
            throw badRequest("INVALID_REVIEW_RESPONSE");
        }
        if (jdbc.update("UPDATE shop_reviews SET seller_response=?,responded_at=now(),updated_at=now() WHERE id=? "
                + "AND shop_id=? AND status='PUBLISHED'", response.trim(), reviewId, shopId) == 0) {
            throw notFound("REVIEW_NOT_FOUND");
        }
    }

    /** Every review of the seller's shop, including ones still in moderation, newest first. */
    public Page<Review> shopReviews(UUID actor, UUID shopId, String cursor, Integer size) {
        return shopReviews(actor, shopId, false, cursor, size);
    }

    /** {@code unanswered}: only published ones without a reply. */
    public Page<Review> shopReviews(UUID actor, UUID shopId, boolean unanswered, String cursor, Integer size) {
        policy.requireShop(actor, shopId, null);
        return unanswered ? catalog.unansweredShopReviews(shopId, cursor, size) : catalog.shopReviews(shopId, true, cursor, size);
    }

    /** What buyers say about the shop's products, newest first. */
    public Page<Review> productReviews(UUID actor, UUID shopId, String cursor, Integer size) {
        policy.requireShop(actor, shopId, null);
        return catalog.reviewsOfProducts(shopId, cursor, size);
    }

    /**
     * Buyer-facing notifications point at the parent order (what the buyer's order screen
     * opens); seller-facing ones use the {@code SELLER_ORDER} target with the seller order id.
     */
    private UUID parentOrderId(UUID sellerOrderId) {
        return jdbc.queryForObject("SELECT order_id FROM seller_orders WHERE id=?", UUID.class, sellerOrderId);
    }
}
