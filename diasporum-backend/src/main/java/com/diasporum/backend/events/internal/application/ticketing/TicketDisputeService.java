package com.diasporum.backend.events.internal.application.ticketing;

import com.diasporum.backend.events.internal.application.ticketing.TicketLedger.Source;
import com.diasporum.backend.events.internal.application.ticketing.TicketOrderStore.OrderRow;
import com.diasporum.backend.events.internal.application.ticketing.TicketingAccess.TicketedEvent;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Chargebacks on ticket payments (PAY-P1-5). A dispute cancels the order's still-valid
 * tickets, debits the organiser what the order credited them, and holds the event's
 * payouts while open. A won dispute restores those tickets and credits the organiser back;
 * a lost one leaves the debit in place. Every step is idempotent per provider dispute id.
 */
@Service
public class TicketDisputeService {

    private final JdbcTemplate jdbc;
    private final TicketOrderStore store;
    private final TicketingAccess access;
    private final TicketLedger ledger;

    public TicketDisputeService(JdbcTemplate jdbc, TicketOrderStore store, TicketingAccess access,
            TicketLedger ledger) {
        this.jdbc = jdbc;
        this.store = store;
        this.access = access;
        this.ledger = ledger;
    }

    public record Outcome(String status, UUID orderId, String detail) {
    }

    @Transactional
    public Outcome opened(Map<String, Object> dispute) {
        String disputeId = str(dispute.get("id"));
        OrderRow order = orderFor(dispute);
        if (disputeId == null || order == null) {
            return new Outcome("IGNORED", null, "no ticket order for dispute");
        }
        BigDecimal amount = order.totalAmount();
        UUID rowId = jdbc.query("INSERT INTO ticket_disputes(order_id,provider_key,provider_dispute_id,"
                        + "amount,currency_code,reason) VALUES(?,?,?,?,?,?)"
                        + " ON CONFLICT (provider_key,provider_dispute_id) DO NOTHING RETURNING id",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, order.id(),
                TicketPaymentWebhookService.PROVIDER, disputeId, amount, order.currencyCode(),
                str(dispute.get("reason")));
        if (rowId == null) {
            return new Outcome("IGNORED", order.id(), "dispute already recorded");
        }
        // The disputed tickets must not get anyone in.
        List<UUID> cancelled = jdbc.queryForList("UPDATE issued_tickets t SET status='CANCELLED'"
                + " FROM ticket_order_items i WHERE i.id=t.order_item_id AND i.order_id=?"
                + " AND t.status='VALID' RETURNING t.id", UUID.class, order.id());
        // Refunds not yet sent are moot: the buyer already took the money back through the bank.
        // (One already with the provider finishes as it is; its ledger rows count below.)
        int dropped = jdbc.update("UPDATE ticket_refunds SET status='REJECTED' WHERE order_id=?"
                + " AND status IN ('PENDING','APPROVED')", order.id());
        if (dropped > 0) {
            store.transition(order.id(), List.of("REFUND_REQUESTED"),
                    Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM issued_tickets t"
                            + " JOIN ticket_order_items i ON i.id=t.order_item_id WHERE i.order_id=?"
                            + " AND t.status='REFUNDED')", Boolean.class, order.id()))
                            ? "PARTIALLY_REFUNDED" : "PAID",
                    null, "SYSTEM", "Refund requests closed by a chargeback");
        }
        // Take back from the organiser what the order still holds for them: the sale and fee
        // entries net of refunds already paid out of it (and of an earlier dispute on the same
        // order), so a refunded ticket is never taken back twice.
        BigDecimal credited = jdbc.queryForObject("SELECT coalesce(sum(credit_amount-debit_amount),0)"
                + " FROM ticket_organiser_ledger WHERE order_id=? OR refund_id IN"
                + " (SELECT id FROM ticket_refunds WHERE order_id=?)", BigDecimal.class, order.id(),
                order.id());
        BigDecimal debit = credited.signum() > 0 ? credited : BigDecimal.ZERO;
        if (debit.signum() > 0) {
            TicketedEvent e = access.requireEvent(order.eventId());
            ledger.debit(e, "DISPUTE", Source.order(order.id()), debit,
                    "Chargeback " + disputeId, "dispute:" + disputeId);
        }
        jdbc.update("UPDATE ticket_disputes SET organiser_debit=?,cancelled_ticket_ids=? WHERE id=?",
                debit, cancelled.toArray(new UUID[0]), rowId);
        return new Outcome("PROCESSED", order.id(), "dispute opened");
    }

    @Transactional
    public Outcome closed(Map<String, Object> dispute) {
        String disputeId = str(dispute.get("id"));
        Map<String, Object> row = disputeId == null ? null : jdbc.query("SELECT id,order_id,status,"
                        + "organiser_debit,cancelled_ticket_ids FROM ticket_disputes"
                        + " WHERE provider_key=? AND provider_dispute_id=? FOR UPDATE",
                rs -> rs.next() ? Map.<String, Object>of("id", rs.getObject(1, UUID.class),
                        "orderId", rs.getObject(2, UUID.class), "status", rs.getString(3),
                        "debit", rs.getBigDecimal(4), "tickets", rs.getArray(5).getArray()) : null,
                TicketPaymentWebhookService.PROVIDER, disputeId);
        if (row == null) {
            return new Outcome("IGNORED", null, "unknown dispute");
        }
        UUID orderId = (UUID) row.get("orderId");
        if (!"OPEN".equals(row.get("status"))) {
            return new Outcome("IGNORED", orderId, "dispute already closed");
        }
        boolean won = "won".equals(str(dispute.get("status")));
        jdbc.update("UPDATE ticket_disputes SET status=?,closed_at=now() WHERE id=?",
                won ? "WON" : "LOST", row.get("id"));
        if (won) {
            BigDecimal debit = (BigDecimal) row.get("debit");
            OrderRow order = store.requireOrder(orderId);
            if (debit.signum() > 0) {
                ledger.credit(access.requireEvent(order.eventId()), "DISPUTE_REVERSAL", Source.order(orderId),
                        debit, "Chargeback won " + disputeId, "dispute-won:" + disputeId);
            }
            UUID[] tickets = (UUID[]) row.get("tickets");
            if (tickets.length > 0) {
                jdbc.update("UPDATE issued_tickets SET status='VALID' WHERE id = ANY(?) AND status='CANCELLED'",
                        (Object) tickets);
            }
        }
        return new Outcome("PROCESSED", orderId, won ? "dispute won" : "dispute lost");
    }

    private OrderRow orderFor(Map<String, Object> dispute) {
        String intent = str(dispute.get("payment_intent"));
        return intent == null ? null : store.byPaymentIntent(TicketPaymentWebhookService.PROVIDER, intent);
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }
}
