package com.diasporum.backend.events.internal.application.ticketing;

import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import com.diasporum.backend.events.internal.application.EventAuthorization;
import com.diasporum.backend.platform.DailySeries;
import com.diasporum.backend.platform.ReportPeriod;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Ticket sales across all events of one owner (a member or a business account), and the next event. */
@Service
public class EventReportService {

    private static final String BUSINESS = "e.business_account_id=?";
    private static final String PERSONAL = "e.business_account_id IS NULL AND COALESCE(e.owner_user_id,e.organizer_id)=?";

    private final JdbcTemplate jdbc;
    private final BusinessAccountsApi businesses;

    public EventReportService(JdbcTemplate jdbc, BusinessAccountsApi businesses) {
        this.jdbc = jdbc;
        this.businesses = businesses;
    }

    public record NextEvent(UUID id, String title, Instant startsAt, Instant endsAt, String timezone,
            String locationName, boolean ticketed, long ticketsSold, long ticketsTotal) {
    }

    public record EventDailyReport(int days, LocalDate from, LocalDate to, String timezone, long eventCount,
            DailySeries tickets, NextEvent nextEvent) {
    }

    /** {@code businessAccountId} null: the caller's own events. Days are the ones tickets were paid on. */
    @Transactional(readOnly = true)
    public EventDailyReport daily(UUID actor, UUID businessAccountId, Integer days, String timezone) {
        if (businessAccountId != null && !businesses.membership(actor, businessAccountId)
                .filter(m -> "ACTIVE".equals(m.status()))
                .map(m -> EventAuthorization.canManageEvents(m.role())).orElse(false)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "BUSINESS_ROLE_REQUIRED");
        }
        ReportPeriod period = ReportPeriod.of(days, timezone);
        String scope = businessAccountId == null ? PERSONAL : BUSINESS;
        UUID owner = businessAccountId == null ? actor : businessAccountId;
        Long count = jdbc.queryForObject("SELECT count(*) FROM events e WHERE " + scope
                + " AND e.status<>'DELETED'", Long.class, owner);
        Map<LocalDate, Long> tickets = new HashMap<>();
        jdbc.query("SELECT (o.paid_at AT TIME ZONE ?)::date,sum(i.quantity) FROM ticket_orders o"
                + " JOIN ticket_order_items i ON i.order_id=o.id JOIN events e ON e.id=o.event_id WHERE " + scope
                + " AND o.paid_at>=? AND o.paid_at<? GROUP BY 1", rs -> {
                    tickets.put(rs.getObject(1, LocalDate.class), rs.getLong(2));
                }, period.zone().getId(), owner, period.previousStart(), period.end());
        NextEvent next = jdbc.query("SELECT e.id,e.title,e.starts_at,e.ends_at,coalesce(e.timezone,'UTC'),"
                + "e.location_name,e.is_ticketed,"
                + "(SELECT coalesce(sum(tt.quantity_sold),0) FROM event_ticket_types tt WHERE tt.event_id=e.id),"
                + "(SELECT coalesce(sum(tt.quantity_total),0) FROM event_ticket_types tt WHERE tt.event_id=e.id)"
                + " FROM events e WHERE " + scope + " AND e.status='PUBLISHED' AND e.cancelled_at IS NULL"
                + " AND COALESCE(e.ends_at,e.starts_at)>=now() ORDER BY e.starts_at,e.id LIMIT 1",
                (rs, i) -> new NextEvent(rs.getObject(1, UUID.class), rs.getString(2),
                        TicketingAccess.instant(rs.getTimestamp(3)), TicketingAccess.instant(rs.getTimestamp(4)),
                        rs.getString(5), rs.getString(6), rs.getBoolean(7), rs.getLong(8), rs.getLong(9)), owner)
                .stream().findFirst().orElse(null);
        return new EventDailyReport(period.days(), period.from(), period.to(), period.zone().getId(),
                count == null ? 0 : count, period.series(tickets), next);
    }
}
