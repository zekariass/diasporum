package com.diasporum.backend.events.internal.application.ticketing;

import com.diasporum.backend.events.internal.application.ticketing.TicketingAccess.TicketedEvent;
import com.diasporum.backend.platform.DailySeries;
import com.diasporum.backend.platform.ReportPeriod;
import java.math.BigDecimal;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The paid ticket orders of one event and what buyers want back, for the web dashboard. Reading needs
 * the right to manage the event; {@link TicketRefundService} decides who may move the money. Organisers
 * see names only, never contact details or ticket codes.
 */
@Service
public class TicketOrderDeskService {

    /** A buyer is called by the name they gave for their tickets. */
    private static final String BUYER = "(SELECT max(t.holder_name) FROM issued_tickets t"
            + " JOIN ticket_order_items i ON i.id=t.order_item_id WHERE i.order_id=o.id)";

    private final JdbcTemplate jdbc;
    private final TicketingAccess access;

    public TicketOrderDeskService(JdbcTemplate jdbc, TicketingAccess access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    /**
     * {@code amount}: what the organiser gives back for this ticket, its price less discount; the booking
     * fee stays with the platform. {@code refundStatus}: of its latest refund, null without one.
     */
    public record DeskTicket(UUID id, String ticketTypeName, String status, BigDecimal amount, String refundStatus) {
    }

    public record DeskOrder(UUID id, String orderNumber, String buyerName, String currencyCode, BigDecimal totalAmount,
            Instant boughtAt, List<DeskTicket> tickets) {
    }

    public record DeskOrderPage(List<DeskOrder> items, long total, int page, int size) {
    }

    /** The tickets of one order a buyer asked to hand back, still to be decided. */
    public record RefundRequest(UUID orderId, String orderNumber, String buyerName, String reason, Instant requestedAt,
            String currencyCode, BigDecimal amount, List<UUID> refundIds, List<String> ticketTypeNames) {
    }

    /** Refunds by the day the money went back. {@code amount} is in minor units; the currency is null before tickets were set up. */
    public record TicketRefundReport(int days, LocalDate from, LocalDate to, String timezone, String currencyCode,
            int exponent, DailySeries amount, DailySeries tickets) {
    }

    /** Paid orders, newest first. {@code q} looks in names and order numbers. */
    @Transactional(readOnly = true)
    public DeskOrderPage orders(UUID actor, UUID eventId, String q, int page, int size) {
        access.requireManager(actor, eventId);
        int limit = Math.clamp(size, 1, 50);
        int at = Math.clamp(page, 0, 10_000);
        String from = " FROM ticket_orders o WHERE o.event_id=? AND o.status IN ('PAID','REFUND_REQUESTED',"
                + "'PARTIALLY_REFUNDED','REFUNDED')";
        List<Object> args = new ArrayList<>(List.of(eventId));
        if (q != null && !q.isBlank()) {
            String like = "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            from += " AND (o.order_number ILIKE ? OR EXISTS (SELECT 1 FROM issued_tickets t JOIN ticket_order_items i"
                    + " ON i.id=t.order_item_id WHERE i.order_id=o.id AND t.holder_name ILIKE ?))";
            args.add(like);
            args.add(like);
        }
        Long total = jdbc.queryForObject("SELECT count(*)" + from, Long.class, args.toArray());
        args.add(limit);
        args.add((long) at * limit);
        Map<UUID, DeskOrder> found = new LinkedHashMap<>();
        jdbc.query("SELECT o.id,o.order_number," + BUYER + ",o.currency_code,o.total_amount,coalesce(o.paid_at,o.created_at)"
                + from + " ORDER BY coalesce(o.paid_at,o.created_at) DESC,o.id DESC LIMIT ? OFFSET ?", rs -> {
                    UUID id = rs.getObject(1, UUID.class);
                    found.put(id, new DeskOrder(id, rs.getString(2), rs.getString(3), rs.getString(4).trim(),
                            rs.getBigDecimal(5), TicketingAccess.instant(rs.getTimestamp(6)), new ArrayList<>()));
                }, args.toArray());
        if (!found.isEmpty()) {
            jdbc.query(con -> {
                var ps = con.prepareStatement("SELECT i.order_id,t.id,i.ticket_type_name_snapshot,t.status,"
                        + "i.unit_price-i.discount_per_unit,(SELECT r.status FROM ticket_refunds r WHERE r.issued_ticket_id=t.id"
                        + " ORDER BY r.created_at DESC,r.id LIMIT 1) FROM issued_tickets t JOIN ticket_order_items i"
                        + " ON i.id=t.order_item_id WHERE i.order_id=ANY(?) ORDER BY i.created_at,t.created_at,t.id");
                ps.setArray(1, con.createArrayOf("uuid", found.keySet().toArray()));
                return ps;
            }, rs -> {
                found.get(rs.getObject(1, UUID.class)).tickets().add(new DeskTicket(rs.getObject(2, UUID.class),
                        rs.getString(3), rs.getString(4), rs.getBigDecimal(5), rs.getString(6)));
            });
        }
        return new DeskOrderPage(List.copyOf(found.values()), total == null ? 0 : total, at, limit);
    }

    /** What buyers asked for and nobody decided yet, oldest first. */
    @Transactional(readOnly = true)
    public List<RefundRequest> requests(UUID actor, UUID eventId) {
        access.requireManager(actor, eventId);
        return jdbc.query("SELECT o.id,o.order_number," + BUYER + ",max(r.reason),min(r.created_at),o.currency_code,"
                + "sum(r.refund_amount),array_agg(r.id ORDER BY r.created_at,r.id),"
                + "array_agg(i.ticket_type_name_snapshot::text ORDER BY r.created_at,r.id)"
                + " FROM ticket_refunds r JOIN ticket_orders o ON o.id=r.order_id JOIN issued_tickets k ON k.id=r.issued_ticket_id"
                + " JOIN ticket_order_items i ON i.id=k.order_item_id WHERE o.event_id=? AND r.status='PENDING'"
                // What was asked for in one go shares its time and words; later requests are decided apart.
                + " GROUP BY o.id,r.created_at ORDER BY r.created_at,o.id LIMIT 200",
                (rs, n) -> new RefundRequest(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getString(4), TicketingAccess.instant(rs.getTimestamp(5)), rs.getString(6).trim(),
                        rs.getBigDecimal(7), list(rs, 8, UUID.class), list(rs, 9, String.class)), eventId);
    }

    @Transactional(readOnly = true)
    public TicketRefundReport report(UUID actor, UUID eventId, Integer days, String timezone) {
        TicketedEvent event = access.requireManager(actor, eventId);
        ReportPeriod period = ReportPeriod.of(days, timezone);
        String currency = event.currencyCode();
        Map<LocalDate, Long> amount = new HashMap<>();
        Map<LocalDate, Long> tickets = new HashMap<>();
        if (currency != null) {
            // The currency can't change once tickets are sold, so one series says it all. A payment that came
            // after its order had closed was never the organiser's: it goes back without a ticket, and isn't counted.
            jdbc.query("SELECT (r.processed_at AT TIME ZONE ?)::date,sum(r.refund_amount),count(r.issued_ticket_id)"
                    + " FROM ticket_refunds r JOIN ticket_orders o ON o.id=r.order_id WHERE o.event_id=?"
                    + " AND r.status='PROCESSED' AND r.issued_ticket_id IS NOT NULL AND r.processed_at>=? AND r.processed_at<? GROUP BY 1", rs -> {
                        LocalDate day = rs.getObject(1, LocalDate.class);
                        amount.put(day, TicketMoney.toMinor(rs.getBigDecimal(2), currency));
                        tickets.put(day, rs.getLong(3));
                    }, period.zone().getId(), eventId, period.previousStart(), period.end());
        }
        return new TicketRefundReport(period.days(), period.from(), period.to(), period.zone().getId(), currency,
                currency == null ? 2 : TicketMoney.digits(currency), period.series(amount), period.series(tickets));
    }

    private static <T> List<T> list(ResultSet rs, int column, Class<T> type) throws SQLException {
        Array array = rs.getArray(column);
        List<T> out = new ArrayList<>();
        for (Object o : (Object[]) array.getArray()) {
            out.add(type.cast(o));
        }
        return out;
    }
}
