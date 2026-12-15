package com.diasporum.backend.events.internal.application.ticketing;

import com.diasporum.backend.events.internal.application.ticketing.TicketingAccess.TicketedEvent;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Organiser read model for the sales dashboard: how each ticket type is doing, and how sales
 * moved day by day. Pure reads over tables the checkout and refund flows already maintain; the
 * money columns are gross ticket revenue before platform fees and refunds (the ledger summary
 * carries the net position).
 */
@Service
public class TicketSalesReportService {

    private static final String BY_TYPE = "SELECT tt.id,tt.name,tt.price_amount,tt.is_active,"
            + "tt.quantity_total,tt.quantity_sold,tt.quantity_reserved,"
            + "(SELECT count(*) FROM issued_tickets t WHERE t.ticket_type_id=tt.id"
            + " AND t.status='CHECKED_IN') AS checked_in,"
            + "(SELECT count(*) FROM issued_tickets t WHERE t.ticket_type_id=tt.id"
            + " AND t.status='REFUNDED') AS refunded,"
            + "coalesce((SELECT sum(i.line_total) FROM ticket_order_items i JOIN ticket_orders o"
            + " ON o.id=i.order_id WHERE i.ticket_type_id=tt.id AND o.paid_at IS NOT NULL),0) AS gross,"
            + "coalesce((SELECT sum(i.discount_per_unit*i.quantity) FROM ticket_order_items i JOIN"
            + " ticket_orders o ON o.id=i.order_id WHERE i.ticket_type_id=tt.id"
            + " AND o.paid_at IS NOT NULL),0) AS discounts"
            + " FROM event_ticket_types tt WHERE tt.event_id=? ORDER BY tt.sort_order,tt.created_at";
    // Days are the event's own calendar days (its timezone), newest last, capped at a year.
    private static final String BY_DAY = "SELECT (o.paid_at AT TIME ZONE ?)::date AS day,"
            + "count(DISTINCT o.id) AS orders,coalesce(sum(i.quantity),0) AS tickets,"
            + "coalesce(sum(i.line_total),0) AS gross FROM ticket_orders o JOIN ticket_order_items i"
            + " ON i.order_id=o.id WHERE o.event_id=? AND o.paid_at IS NOT NULL GROUP BY 1"
            + " ORDER BY 1 DESC LIMIT 366";

    private final JdbcTemplate jdbc;
    private final TicketingAccess access;

    public TicketSalesReportService(JdbcTemplate jdbc, TicketingAccess access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    public record TypeSales(UUID ticketTypeId, String name, BigDecimal priceAmount, boolean active,
            int quantityTotal, int quantitySold, int quantityReserved, int quantityAvailable,
            long checkedIn, long refunded, BigDecimal grossRevenue, BigDecimal discountsGiven) {
    }

    public record DaySales(LocalDate date, long orders, long tickets, BigDecimal grossRevenue) {
    }

    public record SalesBreakdown(UUID eventId, String currencyCode, String timezone,
            List<TypeSales> byType, List<DaySales> byDay) {
    }

    @Transactional(readOnly = true)
    public SalesBreakdown breakdown(UUID actor, UUID eventId) {
        TicketedEvent e = access.requireManager(actor, eventId);
        String tz = jdbc.queryForObject("SELECT coalesce(timezone,'UTC') FROM events WHERE id=?",
                String.class, eventId);
        List<TypeSales> types = jdbc.query(BY_TYPE, (rs, i) -> {
            int total = rs.getInt("quantity_total");
            int sold = rs.getInt("quantity_sold");
            int reserved = rs.getInt("quantity_reserved");
            return new TypeSales(rs.getObject("id", UUID.class), rs.getString("name"),
                    rs.getBigDecimal("price_amount"), rs.getBoolean("is_active"), total, sold,
                    reserved, Math.max(0, total - sold - reserved), rs.getLong("checked_in"),
                    rs.getLong("refunded"), rs.getBigDecimal("gross"), rs.getBigDecimal("discounts"));
        }, eventId);
        List<DaySales> days = jdbc.query(BY_DAY, (rs, i) -> new DaySales(
                rs.getDate("day").toLocalDate(), rs.getLong("orders"), rs.getLong("tickets"),
                rs.getBigDecimal("gross")), validZone(tz), eventId);
        return new SalesBreakdown(eventId, e.currencyCode(), tz, types, days.reversed());
    }

    private static String validZone(String tz) {
        try {
            java.time.ZoneId.of(tz);
            return tz;
        } catch (java.time.DateTimeException ex) {
            return "UTC";
        }
    }
}
