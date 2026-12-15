package com.diasporum.backend.events.internal.application.ticketing;

import static com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.bad;
import static com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.conflict;
import static com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.notFound;

import com.diasporum.backend.events.internal.application.ticketing.TicketFeeCalculator.Discount;
import com.diasporum.backend.events.internal.application.ticketing.TicketFeeCalculator.OrderTotals;
import com.diasporum.backend.events.internal.application.ticketing.TicketFeeCalculator.UnitPricing;
import com.diasporum.backend.events.internal.application.ticketing.TicketFulfilmentService.PricingSnapshot;
import com.diasporum.backend.events.internal.application.ticketing.TicketOrderStore.Cursor;
import com.diasporum.backend.events.internal.application.ticketing.TicketOrderStore.OrderRow;
import com.diasporum.backend.events.internal.application.ticketing.TicketOrderStore.ReservationRow;
import com.diasporum.backend.events.internal.application.ticketing.TicketPaymentGateway.Intent;
import com.diasporum.backend.events.internal.application.ticketing.TicketingAccess.TicketedEvent;
import com.diasporum.backend.identity.IdentityApi;
import java.math.BigDecimal;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Reservation → order. Free orders are paid and fulfilled in the creating
 * transaction. Paid orders commit RESERVED first, then create the platform
 * PaymentIntent OUTSIDE any transaction (keyed {@code ticket-order:{id}}, so a
 * retry reuses the same intent), then move to PAYMENT_PENDING. The buyer's
 * idempotency key is stored namespaced ({@code buyerId:key}) because the column
 * is globally unique.
 */
@Service
public class TicketOrderService {
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(TicketOrderService.class);

    private static final String INSERT_ORDER = "INSERT INTO ticket_orders(event_id,buyer_user_id,"
            + "order_number,currency_code,subtotal_amount,platform_fee_amount,discount_amount,"
            + "total_amount,fee_paid_by,promo_code_id,status,idempotency_key,reservation_id,"
            + "expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,'RESERVED',?,?,now()+(?*interval '1 second'))"
            + " RETURNING id";
    private static final String CREATED_HISTORY = "INSERT INTO ticket_order_status_history("
            + "order_id,previous_status,new_status,changed_by_user_id,change_source,metadata)"
            + " VALUES(?,NULL,'RESERVED',?,'BUYER',?::jsonb)";
    private static final String PROMO = "SELECT id,discount_type,discount_value,currency_code,"
            + "max_uses,used_count,max_uses_per_user,applicable_ticket_type_ids,valid_from,"
            + "valid_until,is_active FROM event_ticket_promo_codes WHERE event_id=? AND code=?";
    private static final String TICKET_VIEW_COLS = "t.id,t.event_id,e.title AS event_title,"
            + "e.starts_at,t.ticket_type_id,tt.name AS type_name,t.ticket_code,t.qr_payload,t.status,"
            + "t.checked_in_at,t.holder_name,i.order_id";

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final TicketingAccess access;
    private final TicketOrderStore store;
    private final TicketFeeConfigs feeConfigs;
    private final TicketFulfilmentService fulfilment;
    private final TicketPaymentGateways gateways;
    private final TicketingProperties properties;
    private final IdentityApi identity;

    public TicketOrderService(JdbcTemplate jdbc, org.springframework.transaction.PlatformTransactionManager txManager, TicketingAccess access,
            TicketOrderStore store, TicketFeeConfigs feeConfigs, TicketFulfilmentService fulfilment,
            TicketPaymentGateways gateways, TicketingProperties properties, IdentityApi identity) {
        this.identity = identity;
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txManager);
        this.access = access;
        this.store = store;
        this.feeConfigs = feeConfigs;
        this.fulfilment = fulfilment;
        this.gateways = gateways;
        this.properties = properties;
    }

    public record OrderView(UUID id, UUID eventId, String orderNumber, String status,
            String currencyCode, BigDecimal subtotalAmount, BigDecimal discountAmount,
            BigDecimal platformFeeAmount, BigDecimal totalAmount, String feePaidBy,
            Integer quantity, UUID ticketTypeId, String paymentProvider, Instant createdAt,
            Instant paidAt, Instant expiresAt, String clientSecret, List<TicketView> tickets,
            String paymentUrl, String paymentReturnUrlPrefix, String nextAction, String buyerName,
            String refundPolicy, Instant refundableUntil, Boolean refundRequestable) {
    }

    public record OrderPage(List<OrderView> items, String nextCursor) {
    }

    public record TicketView(UUID id, UUID eventId, String eventTitle, Instant eventStartsAt,
            UUID ticketTypeId, String ticketTypeName, String ticketCode, String qrPayload,
            String status, Instant checkedInAt, String holderName, UUID orderId) {
    }

    // =================== quote ===================

    /**
     * What an order would cost. {@code discountAmount}/{@code promoCode} are set when a valid promo
     * code was passed; the refund terms and {@code available} let the checkout screen show what the
     * buyer is agreeing to before any hold is taken.
     */
    public record QuoteView(String currencyCode, int quantity, BigDecimal subtotalAmount,
            BigDecimal platformFeeAmount, BigDecimal totalAmount, String feePaidBy,
            BigDecimal discountAmount, String promoCode, String refundPolicy,
            Instant refundableUntil, int available) {
    }

    /** Prices a selection with the same fee rules as {@link #create}, holding
     * nothing. The caller must have passed the event visibility check. */
    @Transactional(readOnly = true)
    public QuoteView quote(UUID eventId, UUID ticketTypeId, int quantity) {
        return quote(null, eventId, ticketTypeId, quantity, null);
    }

    /**
     * As {@link #quote(UUID, UUID, int)} with an optional promo code, validated exactly as at order
     * time (limits, window, ticket type, per-buyer use) but never consumed, so a wrong code is
     * reported before anything is held. A per-buyer limit is only checked when the buyer is known.
     */
    @Transactional(readOnly = true)
    public QuoteView quote(UUID buyer, UUID eventId, UUID ticketTypeId, int quantity,
            String promoCode) {
        TicketedEvent e = access.requireEvent(eventId);
        TicketReservationService.requireOnSale(e);
        var type = jdbc.query("SELECT price_amount,max_per_order,quantity_total-quantity_sold"
                        + "-quantity_reserved FROM event_ticket_types"
                        + " WHERE id=? AND event_id=? AND is_active",
                rs -> rs.next() ? new Object[]{rs.getBigDecimal(1), rs.getInt(2), rs.getInt(3)} : null,
                ticketTypeId, eventId);
        if (type == null) {
            throw notFound("TICKET_TYPE_NOT_FOUND");
        }
        if (quantity < 1) {
            throw bad("TICKET_QUANTITY_INVALID");
        }
        if (quantity > (Integer) type[1]) {
            throw bad("MAX_PER_ORDER_EXCEEDED");
        }
        Discount discount = null;
        String applied = null;
        if (promoCode != null && !promoCode.isBlank()) {
            applied = promoCode.trim().toUpperCase();
            Object[] promo = validatePromo(previewPromoRow(e, applied), buyer, e, ticketTypeId);
            discount = (Discount) promo[1];
        }
        var config = feeConfigs.forEvent(e);
        UnitPricing unit = TicketFeeCalculator.unit((BigDecimal) type[0], e.currencyCode(), discount,
                config, e.feeModel());
        OrderTotals totals = TicketFeeCalculator.totals(unit, quantity);
        requireChargeable(unit, totals, config, e.currencyCode());
        return new QuoteView(e.currencyCode(), quantity, totals.subtotal(), totals.platformFee(),
                totals.total(), unit.feePaidBy(), totals.discount(), applied, e.refundPolicy(),
                TicketRefundService.refundDeadline(e), Math.max(0, (Integer) type[2]));
    }

    private void requireChargeable(UnitPricing unit, OrderTotals totals,
            TicketFeeCalculator.FeeConfig config, String currency) {
        if (totals.total().signum() > 0 && !properties.currencyAllowed(currency)) {
            // The currency was not enabled for paid sales (or was removed from the list since the
            // organiser chose it). Free tickets never reach a payment provider, so they still work.
            throw conflict("TICKET_CURRENCY_NOT_SUPPORTED");
        }
        if ("SPLIT".equals(unit.feePaidBy()) && config.organiserSplitBps() == null) {
            throw conflict("TICKET_FEE_SPLIT_UNCONFIGURED");
        }
        if (totals.total().signum() > 0 && !config.configured()) {
            // Fail closed (PAY-P2-9): without a fee row every paid sale would cost the platform
            // the provider's processing fee. Free tickets still work.
            throw conflict("TICKET_FEES_NOT_CONFIGURED");
        }
    }

    // =================== create ===================

    public OrderView create(UUID buyer, UUID reservationId, String promoCode, String idempotencyKey) {
        if (idempotencyKey == null || idempotencyKey.isBlank() || idempotencyKey.length() > 120) {
            throw bad("IDEMPOTENCY_KEY_REQUIRED");
        }
        String storedKey = buyer + ":" + idempotencyKey.trim();
        OrderRow existing = store.byIdempotencyKey(storedKey);
        if (existing == null) {
            try {
                existing = tx.execute(s -> insertOrder(buyer, reservationId, promoCode, storedKey));
            } catch (DuplicateKeyException race) {
                existing = store.byIdempotencyKey(storedKey);
                if (existing == null) {
                    throw conflict("RESERVATION_IN_CHECKOUT");
                }
            }
        }
        if (!reservationId.equals(existing.reservationId())) {
            throw conflict("IDEMPOTENCY_KEY_REUSED");
        }
        return resumePayment(existing);
    }

    private OrderRow insertOrder(UUID buyer, UUID reservationId, String promoCode, String storedKey) {
        ReservationRow r = store.lockReservation(reservationId);
        if (r == null || !r.buyerUserId().equals(buyer)) {
            throw notFound("RESERVATION_NOT_FOUND");
        }
        if (!"ACTIVE".equals(r.status()) || !r.expiresAt().isAfter(Instant.now())) {
            throw conflict("RESERVATION_EXPIRED");
        }
        Integer live = jdbc.queryForObject("SELECT count(*) FROM ticket_orders WHERE reservation_id=?",
                Integer.class, reservationId);
        if (live != null && live > 0) {
            throw conflict("RESERVATION_IN_CHECKOUT");
        }
        var type = jdbc.query("SELECT event_id,price_amount FROM event_ticket_types WHERE id=?",
                rs -> rs.next() ? new Object[]{rs.getObject(1, UUID.class), rs.getBigDecimal(2)}
                        : null, r.ticketTypeId());
        if (type == null) {
            throw notFound("TICKET_TYPE_NOT_FOUND"); // deleted while the hold was open
        }
        UUID eventId = (UUID) type[0];
        TicketedEvent e = access.requireEvent(eventId);
        TicketReservationService.requireOnSale(e);

        UUID promoId = null;
        Discount discount = null;
        if (promoCode != null && !promoCode.isBlank()) {
            Object[] promo = applyPromo(buyer, e, r.ticketTypeId(), promoCode.trim().toUpperCase());
            promoId = (UUID) promo[0];
            discount = (Discount) promo[1];
        }
        var config = feeConfigs.forEvent(e);
        UnitPricing unit = TicketFeeCalculator.unit((BigDecimal) type[1], e.currencyCode(), discount,
                config, e.feeModel());
        OrderTotals totals = TicketFeeCalculator.totals(unit, r.quantity());
        requireChargeable(unit, totals, config, e.currencyCode());
        TicketPaymentGateway gateway = totals.total().signum() > 0 ? gateways.route(e) : null;
        if (totals.total().signum() > 0 && gateway == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        long ttl = Math.max(properties.paymentTtl().toSeconds(), 60);
        UUID orderId = jdbc.queryForObject(INSERT_ORDER, UUID.class, eventId, buyer,
                TicketCodes.orderNumber(), e.currencyCode(), totals.subtotal(), totals.platformFee(),
                totals.discount(), totals.total(), unit.feePaidBy(), promoId, storedKey,
                reservationId, ttl);
        if (gateway != null) {
            // Routed now; every later payment operation on this order uses this provider.
            jdbc.update("UPDATE ticket_orders SET payment_provider=? WHERE id=?", gateway.key(), orderId);
        }
        jdbc.update(CREATED_HISTORY, orderId, buyer, TicketFulfilmentService.pricingJson(
                new PricingSnapshot(r.quantity(), unit.unitPrice(), unit.unitDiscount(),
                        unit.unitFee(), unit.buyerFee(), unit.organiserFee(), r.ticketTypeId())));
        // The hold now lives as long as the checkout window.
        jdbc.update("UPDATE ticket_reservations SET expires_at=(SELECT expires_at FROM ticket_orders"
                + " WHERE id=?),updated_at=now() WHERE id=?", orderId, reservationId);
        if (totals.total().signum() == 0) {
            fulfilment.confirmPaid(orderId, "SYSTEM", buyer);
        }
        return store.order(orderId);
    }

    /** Locks + validates the promo code and consumes one use. Returns [promoId, Discount]. */
    private Object[] applyPromo(UUID buyer, TicketedEvent e, UUID ticketTypeId, String code) {
        Object[] p = jdbc.query(PROMO + " FOR UPDATE", rs -> rs.next() ? promoRow(rs) : null, e.id(), code);
        Object[] checked = validatePromo(p, buyer, e, ticketTypeId);
        jdbc.update("UPDATE event_ticket_promo_codes SET used_count=used_count+1,updated_at=now()"
                + " WHERE id=?", checked[0]);
        return checked;
    }

    private Object[] previewPromoRow(TicketedEvent e, String code) {
        return jdbc.query(PROMO, rs -> rs.next() ? promoRow(rs) : null, e.id(), code);
    }

    /** Whether the code can be used for this ticket type by this buyer now: [promoId, Discount]. */
    private Object[] validatePromo(Object[] p, UUID buyer, TicketedEvent e, UUID ticketTypeId) {
        if (p == null || !(Boolean) p[10]) {
            throw bad("PROMO_CODE_INVALID");
        }
        Instant now = Instant.now();
        Instant from = (Instant) p[8];
        Instant until = (Instant) p[9];
        if (now.isBefore(from) || until != null && !now.isBefore(until)) {
            throw bad("PROMO_CODE_INVALID");
        }
        @SuppressWarnings("unchecked")
        List<UUID> types = (List<UUID>) p[7];
        if (types != null && !types.contains(ticketTypeId)) {
            throw bad("PROMO_CODE_NOT_APPLICABLE");
        }
        if ("FIXED_AMOUNT".equals(p[1]) && !e.currencyCode().equals(p[3])) {
            throw bad("PROMO_CODE_INVALID");
        }
        Integer maxUses = (Integer) p[4];
        if (maxUses != null && (Integer) p[5] >= maxUses) {
            throw conflict("PROMO_CODE_EXHAUSTED");
        }
        Integer perUser = (Integer) p[6];
        UUID promoId = (UUID) p[0];
        if (perUser != null && buyer != null) {
            Integer used = jdbc.queryForObject("SELECT count(*) FROM ticket_orders WHERE"
                    + " promo_code_id=? AND buyer_user_id=? AND status NOT IN ('EXPIRED','CANCELLED')",
                    Integer.class, promoId, buyer);
            if (used != null && used >= perUser) {
                throw conflict("PROMO_USER_LIMIT_REACHED");
            }
        }
        return new Object[]{promoId, new Discount((String) p[1], (BigDecimal) p[2])};
    }

    private static Object[] promoRow(ResultSet rs) throws SQLException {
        int max = rs.getInt("max_uses");
        Integer maxUses = rs.wasNull() ? null : max;
        int per = rs.getInt("max_uses_per_user");
        Integer perUser = rs.wasNull() ? null : per;
        Array arr = rs.getArray("applicable_ticket_type_ids");
        List<UUID> types = arr == null ? null
                : Arrays.stream((Object[]) arr.getArray()).map(o -> (UUID) o).toList();
        String currency = rs.getString("currency_code");
        var until = rs.getTimestamp("valid_until");
        return new Object[]{rs.getObject("id", UUID.class), rs.getString("discount_type"),
            rs.getBigDecimal("discount_value"), currency == null ? null : currency.trim(), maxUses,
            rs.getInt("used_count"), perUser, types, rs.getTimestamp("valid_from").toInstant(),
            until == null ? null : until.toInstant(), rs.getBoolean("is_active")};
    }

    /**
     * Ensures a paid RESERVED order has its PaymentIntent and returns the view
     * with the client secret; terminal or free orders are returned as-is.
     */
    private OrderView resumePayment(OrderRow order) {
        if ("RESERVED".equals(order.status()) && order.totalAmount().signum() > 0) {
            TicketPaymentGateway gateway = gateways.forOrder(order);
            Map<String, String> metadata = new java.util.LinkedHashMap<>();
            metadata.put("ticket_order_id", order.id().toString());
            metadata.put("event_id", order.eventId().toString());
            metadata.put("order_number", order.orderNumber());
            if (order.expiresAt() != null) {
                // Hosted pages (ArifPay) expire with the order; they cannot be cancelled later.
                metadata.put("expires_at", order.expiresAt().toString());
            }
            Intent intent = gateway.createPaymentIntent("ticket-order:" + order.id(),
                    TicketMoney.toMinor(order.totalAmount(), order.currencyCode()),
                    order.currencyCode(), metadata);
            Boolean attached = tx.execute(s -> {
                int n = jdbc.update("UPDATE ticket_orders SET payment_provider=?,"
                        + "payment_provider_id=?,payment_redirect_url=? WHERE id=? AND status='RESERVED'",
                        gateway.key(), intent.id(), intent.redirectUrl(), order.id());
                return n == 1 && store.transition(order.id(), List.of("RESERVED"),
                        "PAYMENT_PENDING", order.buyerUserId(), "BUYER", null);
            });
            if (!Boolean.TRUE.equals(attached)) {
                // Closed meanwhile (expired/cancelled): do not leave a payable intent behind.
                gateway.cancel(intent.id());
                return view(store.order(order.id()), null, false);
            }
            return view(store.order(order.id()), intent.clientSecret(), false);
        }
        if ("PAYMENT_PENDING".equals(order.status()) && order.paymentProviderId() != null) {
            Intent intent = gateways.forOrder(order).retrieve(order.paymentProviderId());
            OrderView settled = settleFromProvider(order, intent);
            return settled != null ? settled : view(order, intent.clientSecret(), false);
        }
        return view(order, null, true);
    }

    /**
     * Applies a final provider state found while re-opening an order: the buyer is back from a
     * hosted page (ArifPay has no signed webhook) or a webhook was missed. Returns null while the
     * payment is still open.
     */
    private OrderView settleFromProvider(OrderRow order, Intent intent) {
        if (intent.succeeded()) {
            if (!TicketFulfilmentService.amountMatches(order, intent)) {
                log.error("Ticket order {} amount mismatch on resume: provider {} {}", order.id(),
                        intent.amountMinor(), intent.currency());
                throw conflict("PAYMENT_AMOUNT_MISMATCH");
            }
            fulfilment.confirmPaid(order.id(), "SYSTEM", null);
            return view(store.order(order.id()), null, true);
        }
        if (intent.canceled() && !gateways.forOrder(order).cancelsAtProvider()) {
            // A failed or cancelled hosted session cannot be paid again: free the tickets now.
            tx.executeWithoutResult(s -> closeUnpaid(order.id(), "EXPIRED", null, "SYSTEM",
                    "Payment page closed at the provider"));
            return view(store.order(order.id()), null, true);
        }
        return null;
    }

    /**
     * An unsigned provider callback (ArifPay notifyUrl): it only names a session; the order is
     * settled from what the provider's API says. Unknown references are ignored.
     */
    public void onProviderCallback(String providerKey, String sessionId, String nonce) {
        OrderRow order = sessionId == null ? null : store.byPaymentIntent(providerKey, sessionId);
        if (order == null && nonce != null && nonce.length() >= 36) {
            try {
                OrderRow candidate = store.order(UUID.fromString(nonce.substring(0, 36)));
                if (candidate != null && providerKey.equals(candidate.paymentProvider())) {
                    order = candidate;
                }
            } catch (IllegalArgumentException ignored) {
                // not one of our nonces
            }
        }
        if (order == null || order.paymentProviderId() == null) {
            return;
        }
        Intent intent = gateways.forOrder(order).retrieve(order.paymentProviderId());
        if (TicketFulfilmentService.UNPAID.contains(order.status())) {
            settleFromProvider(order, intent);
        } else if (intent.succeeded()) {
            fulfilment.confirmPaid(order.id(), "PAYMENT_WEBHOOK", null); // late payment: refund queued
        }
    }

    /**
     * Buyer re-opens an unfinished checkout (e.g. after leaving the screen):
     * RESERVED orders get their intent attached here, PAYMENT_PENDING orders
     * a fresh client secret; terminal orders come back as they are.
     */
    public OrderView resume(UUID buyer, UUID orderId) {
        OrderRow order = store.requireOrder(orderId);
        if (!buyer.equals(order.buyerUserId())) {
            throw notFound("ORDER_NOT_FOUND");
        }
        return resumePayment(order);
    }

    // =================== cancel ===================

    /** Buyer abandons an unpaid order: the intent is cancelled first so it can no longer be paid. */
    public OrderView cancel(UUID buyer, UUID orderId) {
        OrderRow order = store.requireOrder(orderId);
        if (!buyer.equals(order.buyerUserId())) {
            throw notFound("ORDER_NOT_FOUND");
        }
        if (!TicketFulfilmentService.UNPAID.contains(order.status())) {
            throw conflict("ORDER_NOT_CANCELLABLE");
        }
        if (order.paymentProviderId() != null) {
            Intent intent = gateways.forOrder(order).cancel(order.paymentProviderId());
            if (intent.succeeded()) {
                if (!TicketFulfilmentService.amountMatches(order, intent)) {
                    throw conflict("PAYMENT_AMOUNT_MISMATCH");
                }
                fulfilment.confirmPaid(orderId, "SYSTEM", null);
                throw conflict("ORDER_ALREADY_PAID");
            }
            if (intent.processing()) {
                throw conflict("PAYMENT_IN_PROGRESS");
            }
        }
        tx.executeWithoutResult(s -> closeUnpaid(orderId, "CANCELLED", buyer, "BUYER",
                "Cancelled by buyer"));
        return view(store.order(orderId), null, true);
    }

    /** RESERVED/PAYMENT_PENDING → CANCELLED|EXPIRED, hold released, promo use returned. */
    boolean closeUnpaid(UUID orderId, String target, UUID actor, String source, String reason) {
        OrderRow order = store.lockOrder(orderId);
        if (order == null || !store.transition(orderId, TicketFulfilmentService.UNPAID, target,
                actor, source, reason)) {
            return false;
        }
        store.releaseReservation(order.reservationId());
        store.restorePromoUse(order.promoCodeId());
        return true;
    }

    // =================== buyer views ===================

    @Transactional(readOnly = true)
    public OrderView order(UUID buyer, UUID orderId) {
        OrderRow order = store.requireOrder(orderId);
        if (!buyer.equals(order.buyerUserId())) {
            throw notFound("ORDER_NOT_FOUND");
        }
        return view(order, null, true);
    }

    @Transactional(readOnly = true)
    public OrderPage myOrders(UUID buyer, String cursor, Integer limit) {
        return page("o.buyer_user_id=?", buyer, cursor, limit, false);
    }

    /** Organiser dashboard: all orders of an event. */
    @Transactional(readOnly = true)
    public OrderPage eventOrders(UUID actor, UUID eventId, String cursor, Integer limit) {
        access.requireManager(actor, eventId);
        return page("o.event_id=?", eventId, cursor, limit, true);
    }

    private OrderPage page(String filter, UUID key, String rawCursor, Integer limit,
            boolean withBuyerNames) {
        int size = limit == null ? 20 : Math.min(Math.max(limit, 1), 50);
        Cursor c = Cursor.decode(rawCursor);
        List<Object> args = new ArrayList<>(List.of(key));
        String sql = "SELECT " + TicketOrderStore.ORDER_COLS + " FROM ticket_orders o WHERE " + filter;
        if (c != null) {
            sql += " AND (o.created_at,o.id) < (?,?)";
            args.add(java.sql.Timestamp.from(c.createdAt()));
            args.add(c.id());
        }
        sql += " ORDER BY o.created_at DESC,o.id DESC LIMIT " + (size + 1);
        List<OrderRow> rows = jdbc.query(sql, (rs, i) -> TicketOrderStore.mapOrder(rs), args.toArray());
        String next = null;
        if (rows.size() > size) {
            rows = rows.subList(0, size);
            OrderRow last = rows.get(size - 1);
            next = new Cursor(last.createdAt(), last.id()).encode();
        }
        // The organiser sees who bought (display name only), never a contact detail.
        Map<UUID, String> names = new java.util.HashMap<>();
        if (withBuyerNames && !rows.isEmpty()) {
            identity.profileSummaries(rows.stream().map(OrderRow::buyerUserId)
                    .filter(java.util.Objects::nonNull).distinct().toList())
                    .forEach(p -> names.put(p.id(), p.displayName() != null ? p.displayName()
                            : p.username()));
        }
        return new OrderPage(rows.stream().map(o -> withBuyerName(view(o, null, false),
                names.get(o.buyerUserId()))).toList(), next);
    }

    @Transactional(readOnly = true)
    public List<TicketView> myTickets(UUID holder, UUID eventId, String status) {
        List<Object> args = new ArrayList<>(List.of(holder));
        String sql = "SELECT " + TICKET_VIEW_COLS + " FROM issued_tickets t"
                + " JOIN events e ON e.id=t.event_id JOIN event_ticket_types tt ON tt.id=t.ticket_type_id"
                + " JOIN ticket_order_items i ON i.id=t.order_item_id WHERE t.holder_user_id=?";
        if (eventId != null) {
            sql += " AND t.event_id=?";
            args.add(eventId);
        }
        if (status != null && !status.isBlank()) {
            sql += " AND t.status=?";
            args.add(status.trim().toUpperCase());
        }
        sql += " ORDER BY e.starts_at,t.created_at LIMIT 500";
        return jdbc.query(sql, (rs, i) -> mapTicket(rs), args.toArray());
    }

    private OrderView view(OrderRow o, String clientSecret, boolean withTickets) {
        var item = jdbc.query("SELECT ticket_type_id,quantity FROM ticket_order_items WHERE order_id=?"
                + " LIMIT 1", rs -> rs.next() ? new Object[]{rs.getObject(1, UUID.class), rs.getInt(2)}
                : null, o.id());
        UUID typeId = null;
        Integer quantity = null;
        if (item != null) {
            typeId = (UUID) item[0];
            quantity = (Integer) item[1];
        } else if (o.reservationId() != null) {
            ReservationRow r = store.reservation(o.reservationId());
            if (r != null) {
                typeId = r.ticketTypeId();
                quantity = r.quantity();
            }
        }
        List<TicketView> tickets = withTickets ? jdbc.query("SELECT " + TICKET_VIEW_COLS
                + " FROM issued_tickets t JOIN events e ON e.id=t.event_id"
                + " JOIN event_ticket_types tt ON tt.id=t.ticket_type_id"
                + " JOIN ticket_order_items i ON i.id=t.order_item_id WHERE i.order_id=?"
                + " ORDER BY t.created_at", (rs, i) -> mapTicket(rs), o.id()) : null;
        String paymentUrl = null;
        String returnPrefix = null;
        if ("PAYMENT_PENDING".equals(o.status()) && o.paymentProvider() != null) {
            paymentUrl = jdbc.query("SELECT payment_redirect_url FROM ticket_orders WHERE id=?",
                    rs -> rs.next() ? rs.getString(1) : null, o.id());
            if (paymentUrl != null) {
                returnPrefix = gateways.require(o.paymentProvider()).returnUrlPrefix();
            }
        }
        String refundPolicy = null;
        Instant refundableUntil = null;
        Boolean refundRequestable = null;
        if (withTickets) {
            // Only on the single-order view: it needs the event row and a ticket count.
            TicketedEvent e = access.requireEvent(o.eventId());
            refundPolicy = e.refundPolicy();
            refundableUntil = TicketRefundService.refundDeadline(e);
            Integer refundable = jdbc.queryForObject("SELECT count(*) FROM issued_tickets t"
                    + " JOIN ticket_order_items i ON i.id=t.order_item_id WHERE i.order_id=?"
                    + " AND t.status='VALID' AND NOT EXISTS (SELECT 1 FROM ticket_refunds r"
                    + " WHERE r.issued_ticket_id=t.id AND r.status IN ('PENDING','APPROVED','PROCESSING'))",
                    Integer.class, o.id());
            refundRequestable = TicketFulfilmentService.PAID_OR_LATER.contains(o.status())
                    && refundable != null && refundable > 0
                    && TicketRefundService.refundOpen(e, o.totalAmount().signum() == 0);
        }
        return new OrderView(o.id(), o.eventId(), o.orderNumber(), o.status(), o.currencyCode(),
                o.subtotalAmount(), o.discountAmount(), o.platformFeeAmount(), o.totalAmount(),
                o.feePaidBy(), quantity, typeId, o.paymentProvider(), o.createdAt(), o.paidAt(),
                o.expiresAt(), clientSecret, tickets, paymentUrl, returnPrefix, nextAction(o), null,
                refundPolicy, refundableUntil, refundRequestable);
    }

    /**
     * What the buyer should do with this order, so the app does not have to infer it from the
     * status: PAY (finish the payment before it lapses), VIEW_TICKETS, AWAIT_REFUND, or NONE.
     */
    static String nextAction(OrderRow o) {
        return switch (o.status()) {
            case "RESERVED", "PAYMENT_PENDING" -> o.expiresAt() != null && !o.expiresAt().isAfter(Instant.now())
                    ? "NONE" : "PAY";
            case "PAID", "PARTIALLY_REFUNDED" -> "VIEW_TICKETS";
            case "REFUND_REQUESTED" -> "AWAIT_REFUND";
            default -> "NONE";
        };
    }

    private static OrderView withBuyerName(OrderView v, String buyerName) {
        return new OrderView(v.id(), v.eventId(), v.orderNumber(), v.status(), v.currencyCode(),
                v.subtotalAmount(), v.discountAmount(), v.platformFeeAmount(), v.totalAmount(),
                v.feePaidBy(), v.quantity(), v.ticketTypeId(), v.paymentProvider(), v.createdAt(),
                v.paidAt(), v.expiresAt(), v.clientSecret(), v.tickets(), v.paymentUrl(),
                v.paymentReturnUrlPrefix(), v.nextAction(), buyerName, v.refundPolicy(),
                v.refundableUntil(), v.refundRequestable());
    }

    private static TicketView mapTicket(ResultSet rs) throws SQLException {
        var checked = rs.getTimestamp("checked_in_at");
        return new TicketView(rs.getObject("id", UUID.class), rs.getObject("event_id", UUID.class),
                rs.getString("event_title"), rs.getTimestamp("starts_at").toInstant(),
                rs.getObject("ticket_type_id", UUID.class), rs.getString("type_name"),
                rs.getString("ticket_code"), rs.getString("qr_payload"), rs.getString("status"),
                checked == null ? null : checked.toInstant(), rs.getString("holder_name"),
                rs.getObject("order_id", UUID.class));
    }
}
