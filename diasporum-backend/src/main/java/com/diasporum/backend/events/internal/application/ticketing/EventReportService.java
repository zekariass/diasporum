package com.diasporum.backend.events.internal.application.ticketing;

import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import com.diasporum.backend.events.internal.application.EventAuthorization;
import com.diasporum.backend.events.internal.application.EventService;
import com.diasporum.backend.platform.DailySeries;
import com.diasporum.backend.platform.ReportPeriod;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** The events of one owner (a member or a business account) and how they are doing, for the web dashboard. */
@Service
public class EventReportService {

    private static final String BUSINESS = "e.business_account_id=?";
    private static final String PERSONAL = "e.business_account_id IS NULL AND COALESCE(e.owner_user_id,e.organizer_id)=?";

    private final JdbcTemplate jdbc;
    private final BusinessAccountsApi businesses;
    private final TicketingAccess access;

    public EventReportService(JdbcTemplate jdbc, BusinessAccountsApi businesses, TicketingAccess access) {
        this.jdbc = jdbc;
        this.businesses = businesses;
        this.access = access;
    }

    public record NextEvent(UUID id, String title, Instant startsAt, Instant endsAt, String timezone,
            String locationName, boolean ticketed, long ticketsSold, long ticketsTotal) {
    }

    /**
     * {@code refundRequests}: orders whose buyer waits for a yes or no; {@code refundEventId} is the event
     * with the one waiting longest. 0 and null for members who don't decide about the money.
     */
    public record EventDailyReport(int days, LocalDate from, LocalDate to, String timezone, long eventCount,
            DailySeries tickets, NextEvent nextEvent, long refundRequests, UUID refundEventId) {
    }

    /**
     * {@code attending}: every valid ticket, plus people who said they are going and hold none.
     * {@code onSale}: at least one ticket can be bought right now.
     */
    public record ManagedEvent(UUID id, String title, Instant startsAt, Instant endsAt, String timezone,
            String locationName, String status, Instant cancelledAt, boolean ticketed, long ticketTypes,
            long ticketsSold, long ticketsTotal, long attending, boolean onSale) {
    }

    public record ManagedEventPage(List<ManagedEvent> items, long total, long upcoming, int page, int size) {
    }

    /** {@code going}: people who said they are going, on the day they first answered. */
    public record SingleEventReport(int days, LocalDate from, LocalDate to, String timezone,
            DailySeries tickets, DailySeries going) {
    }

    /** {@code orders}: in the period. {@code sold} (after the discount, before the booking fee) and {@code moneyOff}: since the code was made. */
    public record PromoCodeUse(UUID id, String code, long orders, long sold, long moneyOff) {
    }

    /**
     * Amounts are in minor units; the currency is null before tickets were set up. {@code codes}: those
     * with at least one paid order so far, most used in the period first.
     */
    public record PromoCodeReport(int days, LocalDate from, LocalDate to, String timezone, String currencyCode,
            int exponent, DailySeries tickets, DailySeries moneyOff, List<PromoCodeUse> codes) {
    }

    private void requireEventRole(UUID actor, UUID businessAccountId) {
        if (businessAccountId != null && !businesses.membership(actor, businessAccountId)
                .filter(m -> "ACTIVE".equals(m.status()))
                .map(m -> EventAuthorization.canManageEvents(m.role())).orElse(false)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "BUSINESS_ROLE_REQUIRED");
        }
    }

    /**
     * One owner's events: what is ahead first, soonest first, then what is over, most recent first.
     * {@code businessAccountId} null: the caller's own events.
     */
    @Transactional(readOnly = true)
    public ManagedEventPage managed(UUID actor, UUID businessAccountId, int page, int size) {
        requireEventRole(actor, businessAccountId);
        String scope = (businessAccountId == null ? PERSONAL : BUSINESS) + " AND e.status<>'DELETED'";
        UUID owner = businessAccountId == null ? actor : businessAccountId;
        int limit = Math.clamp(size, 1, 50);
        int at = Math.clamp(page, 0, 10_000);
        long[] counts = jdbc.queryForObject("SELECT count(*),count(*) FILTER (WHERE e.status='PUBLISHED'"
                + " AND e.cancelled_at IS NULL AND COALESCE(e.ends_at,e.starts_at)>=now()) FROM events e WHERE "
                + scope, (rs, i) -> new long[] {rs.getLong(1), rs.getLong(2)}, owner);
        List<ManagedEvent> items = jdbc.query("SELECT e.id,e.title,e.starts_at,e.ends_at,coalesce(e.timezone,'UTC'),"
                + "e.location_name,e.status::text,e.cancelled_at,e.is_ticketed,t.types,t.sold,t.total,"
                + EventService.ATTENDING + ",e.is_ticketed AND e.status='PUBLISHED' AND e.cancelled_at IS NULL AND t.open>0"
                + " FROM events e CROSS JOIN LATERAL (SELECT count(*) AS types,"
                + "coalesce(sum(tt.quantity_sold),0) AS sold,coalesce(sum(tt.quantity_total),0) AS total,"
                + "count(*) FILTER (WHERE tt.is_active AND " + EventService.PURCHASABLE + ") AS open"
                + " FROM event_ticket_types tt WHERE tt.event_id=e.id) t WHERE " + scope
                + " ORDER BY (COALESCE(e.ends_at,e.starts_at)<now()),CASE WHEN COALESCE(e.ends_at,e.starts_at)>=now()"
                + " THEN e.starts_at END,e.starts_at DESC,e.id LIMIT ? OFFSET ?",
                (rs, i) -> new ManagedEvent(rs.getObject(1, UUID.class), rs.getString(2),
                        TicketingAccess.instant(rs.getTimestamp(3)), TicketingAccess.instant(rs.getTimestamp(4)),
                        rs.getString(5), rs.getString(6), rs.getString(7),
                        TicketingAccess.instant(rs.getTimestamp(8)), rs.getBoolean(9), rs.getLong(10),
                        rs.getLong(11), rs.getLong(12), rs.getLong(13), rs.getBoolean(14)), owner, limit, (long) at * limit);
        return new ManagedEventPage(items, counts[0], counts[1], at, limit);
    }

    /** One event's figures. Ticket days are the ones they were paid on, as in {@link #daily}. */
    @Transactional(readOnly = true)
    public SingleEventReport event(UUID actor, UUID eventId, Integer days, String timezone) {
        access.requireManager(actor, eventId);
        ReportPeriod period = ReportPeriod.of(days, timezone);
        return new SingleEventReport(period.days(), period.from(), period.to(), period.zone().getId(),
                perDay("SELECT (o.paid_at AT TIME ZONE ?)::date,sum(i.quantity) FROM ticket_orders o"
                        + " JOIN ticket_order_items i ON i.order_id=o.id WHERE o.event_id=?"
                        + " AND o.paid_at>=? AND o.paid_at<? GROUP BY 1", period, eventId),
                perDay("SELECT (r.created_at AT TIME ZONE ?)::date,count(*) FROM event_rsvps r WHERE r.event_id=?"
                        + " AND r.status='GOING' AND r.created_at>=? AND r.created_at<? GROUP BY 1", period, eventId));
    }

    /** How one event's promo codes are used. Days are the ones tickets were paid on, as in {@link #event}. */
    @Transactional(readOnly = true)
    public PromoCodeReport promoCodes(UUID actor, UUID eventId, Integer days, String timezone) {
        String currency = access.requireManager(actor, eventId).currencyCode();
        ReportPeriod period = ReportPeriod.of(days, timezone);
        Map<LocalDate, Long> moneyOff = new HashMap<>();
        List<PromoCodeUse> codes = List.of();
        if (currency != null) {
            // The currency can't change once there are tickets, so one series says it all.
            jdbc.query("SELECT (o.paid_at AT TIME ZONE ?)::date,sum(o.discount_amount) FROM ticket_orders o WHERE o.event_id=?"
                    + " AND o.promo_code_id IS NOT NULL AND o.paid_at>=? AND o.paid_at<? GROUP BY 1", rs -> {
                        moneyOff.put(rs.getObject(1, LocalDate.class), TicketMoney.toMinor(rs.getBigDecimal(2), currency));
                    }, period.zone().getId(), eventId, period.previousStart(), period.end());
            codes = jdbc.query("SELECT c.id,c.code,count(*) FILTER (WHERE o.paid_at>=? AND o.paid_at<?),"
                    + "sum(o.subtotal_amount-o.discount_amount),sum(o.discount_amount) FROM event_ticket_promo_codes c"
                    + " JOIN ticket_orders o ON o.promo_code_id=c.id WHERE c.event_id=? AND o.paid_at IS NOT NULL"
                    + " GROUP BY c.id,c.code ORDER BY 3 DESC,c.code",
                    (rs, i) -> new PromoCodeUse(rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3),
                            TicketMoney.toMinor(rs.getBigDecimal(4), currency), TicketMoney.toMinor(rs.getBigDecimal(5), currency)),
                    period.start(), period.end(), eventId);
        }
        return new PromoCodeReport(period.days(), period.from(), period.to(), period.zone().getId(), currency,
                currency == null ? 2 : TicketMoney.digits(currency),
                perDay("SELECT (o.paid_at AT TIME ZONE ?)::date,sum(i.quantity) FROM ticket_orders o"
                        + " JOIN ticket_order_items i ON i.order_id=o.id WHERE o.event_id=? AND o.promo_code_id IS NOT NULL"
                        + " AND o.paid_at>=? AND o.paid_at<? GROUP BY 1", period, eventId),
                period.series(moneyOff), codes);
    }

    /** {@code sql} takes the timezone, the owner or event, and the start and end of the time it covers. */
    private DailySeries perDay(String sql, ReportPeriod period, UUID subject) {
        Map<LocalDate, Long> values = new HashMap<>();
        jdbc.query(sql, rs -> {
            values.put(rs.getObject(1, LocalDate.class), rs.getLong(2));
        }, period.zone().getId(), subject, period.previousStart(), period.end());
        return period.series(values);
    }

    /** {@code businessAccountId} null: the caller's own events. Days are the ones tickets were paid on. */
    @Transactional(readOnly = true)
    public EventDailyReport daily(UUID actor, UUID businessAccountId, Integer days, String timezone) {
        requireEventRole(actor, businessAccountId);
        ReportPeriod period = ReportPeriod.of(days, timezone);
        String scope = businessAccountId == null ? PERSONAL : BUSINESS;
        UUID owner = businessAccountId == null ? actor : businessAccountId;
        Long count = jdbc.queryForObject("SELECT count(*) FROM events e WHERE " + scope
                + " AND e.status<>'DELETED'", Long.class, owner);
        DailySeries tickets = perDay("SELECT (o.paid_at AT TIME ZONE ?)::date,sum(i.quantity) FROM ticket_orders o"
                + " JOIN ticket_order_items i ON i.order_id=o.id JOIN events e ON e.id=o.event_id WHERE " + scope
                + " AND o.paid_at>=? AND o.paid_at<? GROUP BY 1", period, owner);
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
        long waiting = 0;
        UUID waitingEvent = null;
        if (businessAccountId == null || access.canManageBusinessFinances(actor, businessAccountId)) {
            List<Object[]> requests = jdbc.query("SELECT o.event_id,count(DISTINCT o.id) FROM ticket_refunds r"
                    + " JOIN ticket_orders o ON o.id=r.order_id JOIN events e ON e.id=o.event_id WHERE " + scope
                    + " AND r.status='PENDING' GROUP BY 1 ORDER BY min(r.created_at)",
                    (rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getLong(2)}, owner);
            waiting = requests.stream().mapToLong(r -> (long) r[1]).sum();
            waitingEvent = requests.isEmpty() ? null : (UUID) requests.get(0)[0];
        }
        return new EventDailyReport(period.days(), period.from(), period.to(), period.zone().getId(),
                count == null ? 0 : count, tickets, next, waiting, waitingEvent);
    }
}
