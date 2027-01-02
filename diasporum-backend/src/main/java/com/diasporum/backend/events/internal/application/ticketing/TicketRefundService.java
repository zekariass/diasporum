package com.diasporum.backend.events.internal.application.ticketing;

import static com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.bad;
import static com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.conflict;
import static com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.forbidden;
import static com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.notFound;

import com.diasporum.backend.events.internal.application.ticketing.TicketFulfilmentService.PricingSnapshot;
import com.diasporum.backend.events.internal.application.ticketing.TicketLedger.Source;
import com.diasporum.backend.events.internal.application.ticketing.TicketOrderStore.OrderRow;
import com.diasporum.backend.events.internal.application.ticketing.TicketPaymentGateway.Refund;
import com.diasporum.backend.events.internal.application.ticketing.TicketingAccess.TicketedEvent;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Whole-ticket refunds. Lifecycle: PENDING (buyer request) → APPROVED →
 * PROCESSING → PROCESSED | FAILED, or PENDING → REJECTED. Organiser-initiated,
 * event-cancelled and admin-override refunds are created already APPROVED.
 *
 * <p>The provider refund is issued outside any DB transaction with key
 * {@code ticket-refund:{id}} (safe to repeat). Finalization is one idempotent
 * transaction guarded by {@code status='PROCESSING'}: ticket → REFUNDED,
 * quantity_sold − 1, ledger REFUND_DEDUCTION debit (the organiser's gross for
 * that ticket) and FEE_REFUND credit (the organiser-borne fee share given
 * back), order status recomputed. Ledger rows are only ever appended.
 */
@Service
public class TicketRefundService {
    private static final Logger log = LoggerFactory.getLogger(TicketRefundService.class);

    private static final Set<String> FEE_RETURNING = Set.of("EVENT_CANCELLED", "ADMIN_OVERRIDE");
    private static final List<String> OPEN = List.of("PENDING", "APPROVED", "PROCESSING");
    private static final String REFUND_COLS = "id,order_id,issued_ticket_id,refund_amount,"
            + "platform_fee_refund,currency_code,refund_type,status,reason,provider_refund_id,"
            + "requested_by,approved_by,created_at,approved_at,processed_at,provider_failed_at,"
            + "provider_failure_code";
    private static final String INSERT = "INSERT INTO ticket_refunds(order_id,issued_ticket_id,"
            + "refund_amount,platform_fee_refund,currency_code,refund_type,status,reason,"
            + "idempotency_key,requested_by,approved_by,approved_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,"
            + "CASE WHEN ?='APPROVED' THEN now() END) RETURNING id";

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final TicketingAccess access;
    private final TicketOrderStore store;
    private final TicketFulfilmentService fulfilment;
    private final TicketLedger ledger;
    private final TicketPaymentGateways gateways;
    private final TicketNotifications notifications;
    private final IdentityApi identity;

    public TicketRefundService(JdbcTemplate jdbc, org.springframework.transaction.PlatformTransactionManager txManager, TicketingAccess access,
            TicketOrderStore store, TicketFulfilmentService fulfilment, TicketLedger ledger,
            TicketPaymentGateways gateways, TicketNotifications notifications,
            IdentityApi identity) {
        this.identity = identity;
        this.notifications = notifications;
        this.jdbc = jdbc;
        this.tx = new TransactionTemplate(txManager);
        this.access = access;
        this.store = store;
        this.fulfilment = fulfilment;
        this.ledger = ledger;
        this.gateways = gateways;
    }

    public record RefundView(UUID id, UUID orderId, UUID issuedTicketId, BigDecimal refundAmount,
            BigDecimal platformFeeRefund, String currencyCode, String refundType, String status,
            String reason, String providerRefundId, UUID requestedBy, UUID approvedBy,
            Instant createdAt, Instant approvedAt, Instant processedAt,
            Instant providerFailedAt, String providerFailureCode) {

        /**
         * The provider reported this refund as paid and later as failed: the money came back to the
         * platform, the books and the ticket already follow the refund, and an admin still has to
         * pay the buyer another way.
         */
        boolean failedAfterSuccess() {
            return providerFailedAt != null && "PROCESSING".equals(status);
        }
    }

    // =================== create ===================

    /** Buyer asks for refunds of their tickets (all VALID tickets of the order when none named). */
    public List<RefundView> requestByBuyer(UUID buyer, UUID orderId, List<UUID> ticketIds,
            String reason) {
        OrderRow order = store.requireOrder(orderId);
        if (!buyer.equals(order.buyerUserId())) {
            throw notFound("ORDER_NOT_FOUND");
        }
        TicketedEvent e = access.requireEvent(order.eventId());
        if (e.cancelled()) {
            // The event will not happen: the buyer is owed the full amount, fee included,
            // without waiting for the organiser to approve.
            String why = reason == null || reason.isBlank() ? "Event cancelled" : reason;
            return create(order, ticketIds, "EVENT_CANCELLED", why, buyer).stream()
                    .map(r -> process(r.id())).toList();
        }
        if (order.totalAmount().signum() > 0) {
            requirePolicyAllows(e);
        } else if (!Instant.now().isBefore(e.startsAt())) {
            // A free ticket has no money to protect: the buyer can hand it back any time before
            // the event, whatever the refund policy says, and the seat goes back on sale.
            throw conflict("REFUND_WINDOW_CLOSED");
        }
        return create(order, ticketIds, "BUYER_REQUESTED", reason, buyer);
    }

    /**
     * Refunds every still-valid ticket of one order on a cancelled event (system initiated,
     * fee included). Safe to repeat: tickets already refunded or with a refund under way are
     * skipped. What the buyer asked for before the cancellation no longer waits for an answer
     * and becomes the full amount too. Returns the refunds sent.
     */
    public List<RefundView> refundCancelledOrder(UUID orderId) {
        OrderRow order = store.requireOrder(orderId);
        TicketedEvent e = access.requireEvent(order.eventId());
        if (!e.cancelled()) {
            throw conflict("EVENT_NOT_CANCELLED");
        }
        List<UUID> asked = tx.execute(s -> {
            List<UUID> pending = jdbc.queryForList("SELECT id FROM ticket_refunds WHERE order_id=?"
                    + " AND status='PENDING' AND issued_ticket_id IS NOT NULL ORDER BY id FOR UPDATE", UUID.class, orderId);
            pending.forEach(id -> approveInFull(order, id, null));
            return pending;
        });
        List<RefundView> sent = new ArrayList<>();
        asked.forEach(id -> sent.add(process(id)));
        List<UUID> refundable = jdbc.queryForList("SELECT t.id FROM issued_tickets t"
                + " JOIN ticket_order_items i ON i.id=t.order_item_id WHERE i.order_id=? AND t.status='VALID'"
                + " AND NOT EXISTS (SELECT 1 FROM ticket_refunds r WHERE r.issued_ticket_id=t.id"
                + " AND r.status IN ('PENDING','APPROVED','PROCESSING'))", UUID.class, orderId);
        if (!refundable.isEmpty()) {
            create(order, refundable, "EVENT_CANCELLED", "Event cancelled by the organiser", null)
                    .forEach(r -> sent.add(process(r.id())));
        }
        return sent;
    }

    /** A pending request on a cancelled event: the buyer is owed the booking fee as well. */
    private void approveInFull(OrderRow order, UUID refundId, UUID actor) {
        BigDecimal fee = buyerFee(order);
        jdbc.update("UPDATE ticket_refunds SET status='APPROVED',approved_by=?,approved_at=now(),"
                + "refund_type='EVENT_CANCELLED',refund_amount=refund_amount-platform_fee_refund+?,platform_fee_refund=?"
                + " WHERE id=? AND status='PENDING'", actor, fee, fee, refundId);
    }

    /** What the buyer paid on top of each ticket. */
    private BigDecimal buyerFee(OrderRow order) {
        return order.platformFeeAmount().divide(BigDecimal.valueOf(fulfilment.pricing(order.id()).quantity()), 2,
                RoundingMode.UNNECESSARY);
    }

    /** Organiser-initiated or event-cancelled refunds; auto-approved and sent immediately. */
    public List<RefundView> createByOrganiser(UUID actor, UUID eventId, UUID orderId,
            List<UUID> ticketIds, String type, String reason) {
        if (!"ORGANISER_INITIATED".equals(type) && !"EVENT_CANCELLED".equals(type)) {
            throw bad("REFUND_TYPE_INVALID");
        }
        TicketedEvent e = access.requireEvent(eventId);
        if (!access.canManageFinances(actor, e) && !access.isPlatformAdmin(actor)) {
            throw forbidden("NOT_EVENT_FINANCE_MANAGER");
        }
        if ("EVENT_CANCELLED".equals(type) && !e.cancelled()) {
            throw conflict("EVENT_NOT_CANCELLED");
        }
        OrderRow order = store.requireOrder(orderId);
        if (!order.eventId().equals(eventId)) {
            throw notFound("ORDER_NOT_FOUND");
        }
        // Once the event is cancelled the fee is owed too, whatever the refund was meant as.
        List<RefundView> created = create(order, ticketIds, e.cancelled() ? "EVENT_CANCELLED" : type, reason, actor);
        return created.stream().map(r -> process(r.id())).toList();
    }

    public List<RefundView> createByAdmin(UUID actor, UUID orderId, List<UUID> ticketIds,
            String reason) {
        access.requirePlatformAdmin(actor);
        List<RefundView> created = create(store.requireOrder(orderId), ticketIds, "ADMIN_OVERRIDE",
                reason, actor);
        return created.stream().map(r -> process(r.id())).toList();
    }

    private List<RefundView> create(OrderRow orderRef, List<UUID> ticketIds, String type,
            String reason, UUID actor) {
        String why = reason == null ? "" : reason.trim();
        if (why.isEmpty() || why.length() > 2000) {
            throw bad("REFUND_REASON_REQUIRED");
        }
        List<UUID> ids = tx.execute(s -> {
            OrderRow order = store.lockOrder(orderRef.id());
            if (!TicketFulfilmentService.PAID_OR_LATER.contains(order.status())) {
                throw conflict("ORDER_NOT_REFUNDABLE");
            }
            boolean admin = "ADMIN_OVERRIDE".equals(type);
            List<Map<String, Object>> tickets = jdbc.queryForList("SELECT t.id,t.status,"
                    + "i.unit_price,i.discount_per_unit FROM issued_tickets t JOIN ticket_order_items i"
                    + " ON i.id=t.order_item_id WHERE i.order_id=? ORDER BY t.created_at"
                    // Row locks serialise this with a door scan of the same ticket (PAY-P2-2): a
                    // scan that wins leaves it CHECKED_IN (not refundable here), one that loses
                    // sees the open refund and is turned away.
                    + " FOR UPDATE OF t", order.id());
            List<Map<String, Object>> selected = new ArrayList<>();
            for (Map<String, Object> t : tickets) {
                UUID id = (UUID) t.get("id");
                if (ticketIds != null && !ticketIds.isEmpty() && !ticketIds.contains(id)) {
                    continue;
                }
                String status = (String) t.get("status");
                boolean eligible = "VALID".equals(status) || admin && "CHECKED_IN".equals(status);
                if (!eligible) {
                    if (ticketIds != null && !ticketIds.isEmpty()) {
                        throw conflict("TICKET_NOT_REFUNDABLE");
                    }
                    continue;
                }
                Integer open = jdbc.queryForObject("SELECT count(*) FROM ticket_refunds"
                        + " WHERE issued_ticket_id=? AND status IN ('PENDING','APPROVED','PROCESSING')",
                        Integer.class, id);
                if (open != null && open > 0) {
                    throw conflict("REFUND_ALREADY_REQUESTED");
                }
                selected.add(t);
            }
            if (ticketIds != null && !ticketIds.isEmpty() && selected.size() != ticketIds.size()) {
                throw notFound("TICKET_NOT_FOUND");
            }
            if (selected.isEmpty()) {
                throw conflict("NO_REFUNDABLE_TICKETS");
            }
            BigDecimal buyerFee = buyerFee(order);
            String status = "BUYER_REQUESTED".equals(type) ? "PENDING" : "APPROVED";
            List<UUID> out = new ArrayList<>();
            for (Map<String, Object> t : selected) {
                UUID ticketId = (UUID) t.get("id");
                BigDecimal net = ((BigDecimal) t.get("unit_price"))
                        .subtract((BigDecimal) t.get("discount_per_unit"));
                BigDecimal feeBack = FEE_RETURNING.contains(type) ? buyerFee : TicketMoney.zero();
                BigDecimal amount = net.add(feeBack);
                if (amount.signum() == 0) {
                    cancelFreeTicket(order, ticketId, actor, why);
                    continue;
                }
                Integer attempts = jdbc.queryForObject("SELECT count(*) FROM ticket_refunds"
                        + " WHERE issued_ticket_id=?", Integer.class, ticketId);
                out.add(jdbc.queryForObject(INSERT, UUID.class, order.id(), ticketId, amount, feeBack,
                        order.currencyCode(), type, status, why,
                        "refund:" + ticketId + ":" + (attempts == null ? 0 : attempts), actor,
                        "APPROVED".equals(status) ? actor : null, status));
            }
            recomputeOrder(order.id(), actor, actor == null ? "SYSTEM" : sourceFor(type), why);
            return out;
        });
        return ids.stream().map(this::view).toList();
    }

    /** Free tickets have no money to return (refund_amount must be > 0): cancel directly. */
    private void cancelFreeTicket(OrderRow order, UUID ticketId, UUID actor, String reason) {
        UUID typeId = jdbc.query("UPDATE issued_tickets SET status='CANCELLED',updated_at=now()"
                + " WHERE id=? AND status IN ('VALID','CHECKED_IN') AND checked_in_at IS NULL"
                + " RETURNING ticket_type_id", rs -> rs.next() ? rs.getObject(1, UUID.class) : null,
                ticketId);
        if (typeId != null) {
            jdbc.update("UPDATE event_ticket_types SET quantity_sold=quantity_sold-1,updated_at=now()"
                    + " WHERE id=? AND quantity_sold>0", typeId);
        }
    }

    // =================== approve / reject ===================

    public RefundView approve(UUID actor, UUID refundId) {
        tx.executeWithoutResult(s -> {
            RefundView r = lockRefund(refundId);
            requireDecider(actor, r);
            if (!"PENDING".equals(r.status())) {
                throw conflict("REFUND_NOT_PENDING");
            }
            OrderRow order = store.requireOrder(r.orderId());
            if (access.requireEvent(order.eventId()).cancelled()) {
                approveInFull(order, refundId, actor);
                return;
            }
            jdbc.update("UPDATE ticket_refunds SET status='APPROVED',approved_by=?,approved_at=now()"
                    + " WHERE id=? AND status='PENDING'", actor, refundId);
        });
        return process(refundId);
    }

    @Transactional
    public RefundView reject(UUID actor, UUID refundId, String note) {
        RefundView r = lockRefund(refundId);
        requireDecider(actor, r);
        if (!"PENDING".equals(r.status())) {
            throw conflict("REFUND_NOT_PENDING");
        }
        jdbc.update("UPDATE ticket_refunds SET status='REJECTED',approved_by=? WHERE id=?"
                + " AND status='PENDING'", actor, refundId);
        recomputeOrder(r.orderId(), actor, access.isPlatformAdmin(actor) ? "ADMIN" : "ORGANISER",
                note == null ? "Refund rejected" : note);
        OrderRow order = store.requireOrder(r.orderId());
        notifications.refundRejected(order.buyerUserId(), order.eventId(),
                access.requireEvent(order.eventId()).title(), refundId);
        return view(refundId);
    }

    private void requireDecider(UUID actor, RefundView r) {
        OrderRow order = store.requireOrder(r.orderId());
        TicketedEvent e = access.requireEvent(order.eventId());
        if (!access.canManageFinances(actor, e) && !access.isPlatformAdmin(actor)) {
            throw forbidden("NOT_EVENT_FINANCE_MANAGER");
        }
    }

    // =================== provider ===================

    /** APPROVED → PROCESSING → provider refund (outside tx) → PROCESSED/FAILED or stays PROCESSING. */
    public RefundView process(UUID refundId) {
        String[] target = tx.execute(s -> {
            RefundView r = lockRefund(refundId);
            boolean resend = "PROCESSING".equals(r.status()) && r.providerRefundId() == null;
            if (!"APPROVED".equals(r.status()) && !resend) {
                return null;
            }
            jdbc.update("UPDATE ticket_refunds SET status='PROCESSING' WHERE id=?", refundId);
            OrderRow order = store.requireOrder(r.orderId());
            return new String[]{order.paymentProviderId(), r.currencyCode(),
                r.refundAmount().toPlainString(), order.paymentProvider()};
        });
        if (target == null) {
            return view(refundId);
        }
        if (target[0] == null) {
            // Nothing was charged through the provider (should not happen for amount > 0).
            fail(refundId, "NO_PROVIDER_PAYMENT");
            return view(refundId);
        }
        Refund result = gateways.require(target[3]).refund("ticket-refund:" + refundId, target[0],
                TicketMoney.toMinor(new BigDecimal(target[2]), target[1]), target[1],
                Map.of("ticket_refund_id", refundId.toString()));
        applyProviderResult(refundId, result);
        return view(refundId);
    }

    /** The provider that collected the refunded order. */
    private TicketPaymentGateway gatewayOf(UUID refundId) {
        return gateways.require(jdbc.queryForObject("SELECT o.payment_provider FROM ticket_refunds r"
                + " JOIN ticket_orders o ON o.id=r.order_id WHERE r.id=?", String.class, refundId));
    }

    /** Webhook / reconciliation entry point keyed by the provider refund id. */
    public UUID finalizeFromProvider(String providerRefundId) {
        UUID refundId = jdbc.query("SELECT id FROM ticket_refunds WHERE provider_refund_id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, providerRefundId);
        if (refundId == null) {
            // A refund made in the provider's dashboard (or one not yet linked to ours): the books
            // do not follow it. Visible in the logs for finance to handle with an admin refund.
            log.warn("Provider refund {} matches no ticket refund; if it was issued in the provider's"
                    + " dashboard the ledger does not know about it", providerRefundId);
            return null;
        }
        applyProviderResult(refundId, gatewayOf(refundId).retrieveRefund(providerRefundId));
        return refundId;
    }

    private void applyProviderResult(UUID refundId, Refund result) {
        if (result.id() != null) {
            jdbc.update("UPDATE ticket_refunds SET provider_refund_id=? WHERE id=?"
                    + " AND provider_refund_id IS NULL", result.id(), refundId);
        }
        switch (result.status()) {
            case "SUCCEEDED" -> tx.executeWithoutResult(s -> finalizeProcessed(refundId));
            case "FAILED" -> fail(refundId, result.failureCode());
            default -> log.info("Ticket refund {} pending at provider", refundId);
        }
    }

    private void fail(UUID refundId, String code) {
        tx.executeWithoutResult(s -> {
            RefundView r = lockRefund(refundId);
            if (jdbc.update("UPDATE ticket_refunds SET status='FAILED' WHERE id=?"
                    + " AND status='PROCESSING' AND provider_failed_at IS NULL", refundId) == 1) {
                log.warn("Ticket refund {} failed at provider: {}", refundId, code);
                recomputeOrder(r.orderId(), null, "SYSTEM", "Refund failed: " + code);
            } else if ("PROCESSED".equals(r.status())) {
                reopenAfterLateFailure(r, code);
            }
        });
    }

    /**
     * The provider took back a refund it had reported as paid (the buyer's bank returned it). The
     * buyer is still owed the money, and it is the platform that holds it: the organiser was already
     * debited and the ticket voided, so neither changes. The refund is reopened for an admin to pay
     * by hand ({@link #completeManually}); it is never sent to the provider again.
     */
    private void reopenAfterLateFailure(RefundView r, String code) {
        jdbc.update("UPDATE ticket_refunds SET status='PROCESSING',provider_failed_at=now(),"
                + "provider_failure_code=? WHERE id=? AND status='PROCESSED'", code, r.id());
        log.error("Ticket refund {} failed at the provider after it was reported as paid ({}); the buyer"
                + " must be paid by hand", r.id(), code);
        OrderRow order = store.requireOrder(r.orderId());
        notifications.refundReturned(order.buyerUserId(), order.eventId(),
                access.requireEvent(order.eventId()).title(), r.id(), r.refundAmount(), r.currencyCode());
        recomputeOrder(r.orderId(), null, "SYSTEM", "Refund returned by the bank: " + code);
    }

    /**
     * One idempotent transaction; a replay finds the row no longer PROCESSING and does nothing. For
     * a refund reopened after a late failure the ledger keys and ticket status make the bookkeeping
     * below a no-op, so only the refund and the order change.
     */
    void finalizeProcessed(UUID refundId) {
        RefundView r = lockRefund(refundId);
        // Lock order everywhere: refund, order, ticket (create() takes order, then tickets).
        OrderRow order = store.lockOrder(r.orderId());
        if (jdbc.update("UPDATE ticket_refunds SET status='PROCESSED',"
                + "processed_at=coalesce(processed_at,now()) WHERE id=? AND status='PROCESSING'", refundId) == 0) {
            return;
        }
        notifications.refundProcessed(order.buyerUserId(), order.eventId(),
                access.requireEvent(order.eventId()).title(), refundId, r.refundAmount(),
                r.currencyCode());
        if (r.issuedTicketId() == null) {
            // Late-payment refund: nothing was sold, nothing is journalled.
            return;
        }
        if (!"ADMIN_OVERRIDE".equals(r.refundType()) && Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT status='CHECKED_IN' FROM issued_tickets WHERE id=?", Boolean.class,
                r.issuedTicketId()))) {
            // Cannot happen while create() and check-in lock the ticket; if it ever does, the money
            // is already back with the buyer, so the books follow it, but someone should look.
            log.warn("Refund {} finalised for ticket {} that was already checked in", refundId,
                    r.issuedTicketId());
        }
        UUID typeId = jdbc.query("UPDATE issued_tickets SET status='REFUNDED',checked_in_at=NULL,"
                + "updated_at=now() WHERE id=? AND status IN ('VALID','CHECKED_IN')"
                + " RETURNING ticket_type_id", rs -> rs.next() ? rs.getObject(1, UUID.class) : null,
                r.issuedTicketId());
        if (typeId != null) {
            jdbc.update("UPDATE event_ticket_types SET quantity_sold=quantity_sold-1,updated_at=now()"
                    + " WHERE id=? AND quantity_sold>0", typeId);
        }
        TicketedEvent e = access.requireEvent(order.eventId());
        PricingSnapshot pricing = fulfilment.pricing(order.id());
        BigDecimal ticketNet = r.refundAmount().subtract(r.platformFeeRefund());
        ledger.debit(e, "REFUND_DEDUCTION", Source.refund(refundId), ticketNet,
                "Refund " + order.orderNumber(), "refund:" + refundId + ":deduction");
        ledger.credit(e, "FEE_REFUND", Source.refund(refundId), pricing.organiserFee(),
                "Platform fee returned " + order.orderNumber(), "refund:" + refundId + ":fee");
        recomputeOrder(order.id(), null, "SYSTEM", "Refund processed");
    }

    /** Order status from its tickets and open refunds (only for orders that were paid). */
    void recomputeOrder(UUID orderId, UUID actor, String source, String reason) {
        OrderRow order = store.lockOrder(orderId);
        if (order == null || !TicketFulfilmentService.PAID_OR_LATER.contains(order.status())) {
            return;
        }
        Map<String, Object> c = jdbc.queryForMap("SELECT count(*) AS total,"
                + " count(*) FILTER (WHERE t.status IN ('REFUNDED','CANCELLED')) AS gone"
                + " FROM issued_tickets t JOIN ticket_order_items i ON i.id=t.order_item_id"
                + " WHERE i.order_id=?", orderId);
        Integer open = jdbc.queryForObject("SELECT count(*) FROM ticket_refunds WHERE order_id=?"
                + " AND status IN ('PENDING','APPROVED','PROCESSING')", Integer.class, orderId);
        long total = ((Number) c.get("total")).longValue();
        long gone = ((Number) c.get("gone")).longValue();
        String next = open != null && open > 0 ? "REFUND_REQUESTED"
                : total > 0 && gone == total ? "REFUNDED"
                : gone > 0 ? "PARTIALLY_REFUNDED" : "PAID";
        if (!next.equals(order.status())) {
            store.transition(orderId, TicketFulfilmentService.PAID_OR_LATER, next, actor, source,
                    reason);
        }
    }

    // =================== refund policy ===================

    static void requirePolicyAllows(TicketedEvent e) {
        String denial = policyDenial(e);
        if (denial != null) {
            throw conflict(denial);
        }
    }

    /** The error code a buyer's refund request meets under the event's policy now, or null. */
    private static String policyDenial(TicketedEvent e) {
        Instant now = Instant.now();
        switch (e.refundPolicy()) {
            case "NO_REFUNDS" -> {
                return "REFUND_NOT_ALLOWED";
            }
            case "REFUND_UNTIL_EVENT" -> {
                if (!now.isBefore(e.startsAt())) {
                    return "REFUND_WINDOW_CLOSED";
                }
            }
            case "REFUND_UNTIL_CUTOFF" -> {
                Instant cutoff = e.startsAt().minus(Duration.ofHours(e.refundCutoffHours()));
                if (!now.isBefore(cutoff)) {
                    return "REFUND_WINDOW_CLOSED";
                }
            }
            default -> { /* ORGANISER_DISCRETION: request accepted, organiser decides */ }
        }
        return null;
    }

    /**
     * Whether a buyer may ask for a refund on this event right now: a cancelled event always
     * refunds; a free ticket can be handed back until the event starts; otherwise the policy decides.
     */
    static boolean refundOpen(TicketedEvent e, boolean freeOrder) {
        if (e.cancelled()) {
            return true;
        }
        if (freeOrder) {
            return Instant.now().isBefore(e.startsAt());
        }
        return policyDenial(e) == null;
    }

    /** Last moment a buyer can ask under a time-limited policy; null for the other policies. */
    static Instant refundDeadline(TicketedEvent e) {
        return switch (e.refundPolicy()) {
            case "REFUND_UNTIL_EVENT" -> e.startsAt();
            case "REFUND_UNTIL_CUTOFF" -> e.startsAt().minus(Duration.ofHours(e.refundCutoffHours()));
            default -> null;
        };
    }

    // =================== views ===================

    @Transactional(readOnly = true)
    public List<RefundView> eventRefunds(UUID actor, UUID eventId, String status) {
        access.requireManager(actor, eventId);
        String sql = "SELECT " + prefixed() + " FROM ticket_refunds r JOIN ticket_orders o"
                + " ON o.id=r.order_id WHERE o.event_id=?";
        List<Object> args = new ArrayList<>(List.of(eventId));
        if (status != null && !status.isBlank()) {
            sql += " AND r.status=?";
            args.add(status.trim().toUpperCase());
        }
        return jdbc.query(sql + " ORDER BY r.created_at DESC LIMIT 500", (rs, i) -> map(rs),
                args.toArray());
    }

    /** Refunds waiting for the provider (worker retry/reconciliation). */
    List<UUID> stuck(int limit) {
        return jdbc.queryForList("SELECT id FROM ticket_refunds WHERE (status='APPROVED'"
                + " AND coalesce(approved_at,created_at) < now()-interval '1 minute')"
                + " OR (status='PROCESSING' AND provider_failed_at IS NULL"
                + " AND coalesce(approved_at,created_at) < now()-interval '5 minutes'"
                // An unsent refund (no provider id) is only resent while the provider still honours
                // its idempotency key (~24 h); after that a resend could refund twice, so it waits
                // for a person (it stays PROCESSING and visible). The key is first used when the refund
                // is approved, which can be days after the buyer asked.
                + " AND (provider_refund_id IS NOT NULL"
                + " OR coalesce(approved_at,created_at) > now()-interval '20 hours'))"
                + " ORDER BY created_at LIMIT ?", UUID.class, limit);
    }

    /** Worker: resend APPROVED/unsent refunds, poll ones pending at the provider. */
    void reconcile(UUID refundId) {
        RefundView r = view(refundId);
        if (r.failedAfterSuccess()) {
            return; // waits for an admin to pay it out by hand (completeManually)
        }
        if ("PROCESSING".equals(r.status()) && r.providerRefundId() == null && !gatewayOf(refundId).refundsAtProvider()) {
            return; // waits for an admin to pay it out by hand (completeManually)
        }
        if ("PROCESSING".equals(r.status()) && r.providerRefundId() != null) {
            applyProviderResult(refundId, gatewayOf(refundId).retrieveRefund(r.providerRefundId()));
        } else {
            process(refundId);
        }
    }

    /**
     * Refunds an admin still has to pay out by hand: on providers without a refund API, and those a
     * provider returned after reporting them as paid.
     */
    public List<RefundView> awaitingManualPayout(UUID actor) {
        access.requirePlatformAdmin(actor);
        List<String> providers = gateways.withManualRefunds();
        return jdbc.query("SELECT " + REFUND_COLS + " FROM ticket_refunds r WHERE r.status='PROCESSING'"
                + " AND (r.provider_failed_at IS NOT NULL OR r.provider_refund_id IS NULL"
                + " AND EXISTS (SELECT 1 FROM ticket_orders o WHERE o.id=r.order_id"
                + " AND o.payment_provider = ANY(?::text[]))) ORDER BY r.created_at LIMIT 500", (rs, i) -> map(rs),
                "{" + String.join(",", providers) + "}");
    }

    /**
     * A refund to pay by hand with what an admin needs to do it: who the buyer is, how to reach them
     * for their bank details, and which order it belongs to. Platform admins only.
     */
    public record ManualRefundView(UUID id, UUID orderId, String orderNumber, UUID eventId,
            String eventTitle, BigDecimal refundAmount, String currencyCode, String status,
            String reason, String buyerName, String buyerEmail, String paymentProvider,
            Instant providerFailedAt, String providerFailureCode, Instant createdAt) {
    }

    /** {@link #awaitingManualPayout} with the buyer and event of each refund. */
    public List<ManualRefundView> manualPayoutQueue(UUID actor) {
        return awaitingManualPayout(actor).stream().map(r -> {
            OrderRow order = store.requireOrder(r.orderId());
            UUID buyer = order.buyerUserId();
            return new ManualRefundView(r.id(), order.id(), order.orderNumber(), order.eventId(),
                    access.requireEvent(order.eventId()).title(), r.refundAmount(), r.currencyCode(),
                    r.status(), r.reason(),
                    buyer == null ? null : identity.profileSummary(buyer)
                            .map(ProfileSummary::displayName).orElse(null),
                    buyer == null ? null : identity.verifiedEmail(buyer).orElse(null),
                    order.paymentProvider(), r.providerFailedAt(), r.providerFailureCode(), r.createdAt());
        }).toList();
    }

    /**
     * An admin paid the buyer back outside the provider (bank transfer, telebirr), for a provider
     * without a refund API or after the provider returned the refund: records the transfer reference and completes the refund (tickets
     * voided, organiser ledger adjusted, exactly as a provider refund would).
     */
    public RefundView completeManually(UUID actor, UUID refundId, String reference) {
        access.requirePlatformAdmin(actor);
        String ref = reference == null ? "" : reference.trim();
        if (ref.isEmpty() || ref.length() > 200) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_REQUEST, "MANUAL_REFUND_REFERENCE_REQUIRED");
        }
        RefundView r = view(refundId);
        boolean returned = r.failedAfterSuccess();
        if (!"PROCESSING".equals(r.status()) || r.providerRefundId() != null && !returned) {
            throw conflict("REFUND_NOT_AWAITING_MANUAL_PAYOUT");
        }
        if (!returned && gatewayOf(refundId).refundsAtProvider()) {
            throw conflict("REFUND_HANDLED_BY_PROVIDER");
        }
        tx.executeWithoutResult(s -> {
            if (jdbc.update("UPDATE ticket_refunds SET provider_refund_id=? WHERE id=? AND status='PROCESSING'"
                    + " AND (provider_refund_id IS NULL OR provider_failed_at IS NOT NULL)", "manual:" + ref,
                    refundId) == 1) {
                finalizeProcessed(refundId);
                if (returned) {
                    OrderRow order = store.requireOrder(r.orderId());
                    notifications.refundPaidByHand(order.buyerUserId(), order.eventId(),
                            access.requireEvent(order.eventId()).title(), refundId, r.refundAmount(),
                            r.currencyCode());
                }
                jdbc.update("INSERT INTO audit_logs(actor_user_id,actor_type,action_key,target_type,target_id,"
                        + "metadata) VALUES(?,'ADMIN','TICKET_REFUND_PAID_MANUALLY','TICKET_REFUND',?,"
                        + "jsonb_strip_nulls(jsonb_build_object('reference',?::text,'returnedProviderRefundId',"
                        + "?::text)))", actor, refundId, ref, returned ? r.providerRefundId() : null);
            }
        });
        return view(refundId);
    }

    public RefundView view(UUID refundId) {
        RefundView r = jdbc.query("SELECT " + REFUND_COLS + " FROM ticket_refunds WHERE id=?",
                rs -> rs.next() ? map(rs) : null, refundId);
        if (r == null) {
            throw notFound("REFUND_NOT_FOUND");
        }
        return r;
    }

    private RefundView lockRefund(UUID refundId) {
        RefundView r = jdbc.query("SELECT " + REFUND_COLS + " FROM ticket_refunds WHERE id=?"
                + " FOR UPDATE", rs -> rs.next() ? map(rs) : null, refundId);
        if (r == null) {
            throw notFound("REFUND_NOT_FOUND");
        }
        return r;
    }

    private static String sourceFor(String type) {
        return switch (type) {
            case "BUYER_REQUESTED" -> "BUYER";
            case "ADMIN_OVERRIDE" -> "ADMIN";
            default -> "ORGANISER";
        };
    }

    private static String prefixed() {
        return "r." + REFUND_COLS.replace(",", ",r.");
    }

    private static RefundView map(ResultSet rs) throws SQLException {
        var approved = rs.getTimestamp("approved_at");
        var processed = rs.getTimestamp("processed_at");
        var providerFailed = rs.getTimestamp("provider_failed_at");
        return new RefundView(rs.getObject("id", UUID.class), rs.getObject("order_id", UUID.class),
                rs.getObject("issued_ticket_id", UUID.class), rs.getBigDecimal("refund_amount"),
                rs.getBigDecimal("platform_fee_refund"), rs.getString("currency_code").trim(),
                rs.getString("refund_type"), rs.getString("status"), rs.getString("reason"),
                rs.getString("provider_refund_id"), rs.getObject("requested_by", UUID.class),
                rs.getObject("approved_by", UUID.class), rs.getTimestamp("created_at").toInstant(),
                approved == null ? null : approved.toInstant(),
                processed == null ? null : processed.toInstant(),
                providerFailed == null ? null : providerFailed.toInstant(),
                rs.getString("provider_failure_code"));
    }
}
