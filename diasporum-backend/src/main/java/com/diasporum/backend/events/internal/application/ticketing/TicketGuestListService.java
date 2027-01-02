package com.diasporum.backend.events.internal.application.ticketing;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Who holds a ticket that is still valid. Names only: organisers see no contact details or ticket codes. */
@Service
public class TicketGuestListService {

    private static final String FROM = " FROM issued_tickets t JOIN ticket_order_items i ON i.id=t.order_item_id"
            + " JOIN ticket_orders o ON o.id=i.order_id JOIN event_ticket_types tt ON tt.id=t.ticket_type_id"
            + " WHERE t.event_id=? AND t.status IN ('VALID','CHECKED_IN')";
    private static final String GROUP = " GROUP BY o.id,tt.id,t.holder_name";

    private final JdbcTemplate jdbc;
    private final TicketingAccess access;

    public TicketGuestListService(JdbcTemplate jdbc, TicketingAccess access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    /** One line per order and ticket type. {@code name} is the one given when the ticket was bought. */
    public record Guest(UUID orderId, String orderNumber, String name, String ticketTypeName, long tickets,
            long checkedIn, Instant boughtAt) {
    }

    /** {@code total}, {@code tickets} and {@code checkedIn} cover every line that matches, not just this page. */
    public record GuestPage(List<Guest> items, long total, long tickets, long checkedIn, int page, int size) {
    }

    /** {@code q} looks in names and order numbers. */
    @Transactional(readOnly = true)
    public GuestPage guests(UUID actor, UUID eventId, String q, int page, int size) {
        access.requireManager(actor, eventId);
        int limit = Math.clamp(size, 1, 100);
        int at = Math.clamp(page, 0, 10_000);
        String from = FROM;
        List<Object> args = new ArrayList<>(List.of(eventId));
        if (q != null && !q.isBlank()) {
            String like = "%" + q.trim().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            from += " AND (t.holder_name ILIKE ? OR o.order_number ILIKE ?)";
            args.add(like);
            args.add(like);
        }
        long[] all = jdbc.queryForObject("SELECT count(*),coalesce(sum(n),0),coalesce(sum(c),0) FROM (SELECT count(*) AS n,"
                + "count(*) FILTER (WHERE t.status='CHECKED_IN') AS c" + from + GROUP + ") g",
                (rs, i) -> new long[] {rs.getLong(1), rs.getLong(2), rs.getLong(3)}, args.toArray());
        args.add(limit);
        args.add((long) at * limit);
        List<Guest> items = jdbc.query("SELECT o.id,o.order_number,t.holder_name,tt.name,count(*),"
                + "count(*) FILTER (WHERE t.status='CHECKED_IN'),coalesce(o.paid_at,o.created_at)" + from + GROUP
                + " ORDER BY lower(t.holder_name) NULLS LAST,o.order_number,tt.sort_order,tt.id LIMIT ? OFFSET ?",
                (rs, i) -> new Guest(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getLong(5), rs.getLong(6), TicketingAccess.instant(rs.getTimestamp(7))), args.toArray());
        return new GuestPage(items, all[0], all[1], all[2], at, limit);
    }
}
