package com.diasporum.backend.events.internal.application.ticketing;

import com.diasporum.backend.events.internal.application.ticketing.OrganiserPayoutService.Eligibility;
import com.diasporum.backend.events.internal.application.ticketing.OrganiserPayoutService.PayoutView;
import com.diasporum.backend.platform.DailySeries;
import com.diasporum.backend.platform.ReportPeriod;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Ticket money of everything one owner organises (a member or a business account), for the web
 * dashboard. All figures come from the organiser ledger. Only for those who may move that money.
 */
@Service
public class EventMoneyService {

    private static final String BUSINESS = "e.business_account_id=?";
    private static final String PERSONAL = "e.business_account_id IS NULL AND e.owner_user_id=?";

    private final JdbcTemplate jdbc;
    private final TicketingAccess access;
    private final OrganiserPayoutService payouts;

    public EventMoneyService(JdbcTemplate jdbc, TicketingAccess access, OrganiserPayoutService payouts) {
        this.jdbc = jdbc;
        this.access = access;
        this.payouts = payouts;
    }

    /** {@code payouts} newest first. */
    public record EventMoney(UUID eventId, String title, Instant startsAt, String currencyCode, Eligibility payout,
            List<PayoutView> payouts) {
    }

    public record EventMoneyPage(List<EventMoney> items, long total, int page, int size) {
    }

    /** In minor units. {@code earned}: ticket sales less fees, refunds and disputes. */
    public record CurrencyMoney(String currencyCode, int exponent, DailySeries earned, DailySeries paidOut) {
    }

    /** {@code currencies}: every currency tickets were sold in, the one with the most earned first. */
    public record EventMoneyReport(int days, LocalDate from, LocalDate to, String timezone, List<CurrencyMoney> currencies) {
    }

    /** Events that ever had ticket money, the latest first. {@code businessAccountId} null: the caller's own. */
    @Transactional(readOnly = true)
    public EventMoneyPage events(UUID actor, UUID businessAccountId, int page, int size) {
        String scope = scope(actor, businessAccountId);
        UUID owner = businessAccountId == null ? actor : businessAccountId;
        int limit = Math.clamp(size, 1, 20);
        int at = Math.clamp(page, 0, 10_000);
        String from = " FROM events e WHERE " + scope
                + " AND EXISTS (SELECT 1 FROM ticket_organiser_ledger l WHERE l.event_id=e.id)";
        Long total = jdbc.queryForObject("SELECT count(*)" + from, Long.class, owner);
        List<UUID> ids = jdbc.queryForList("SELECT e.id" + from + " ORDER BY e.starts_at DESC,e.id LIMIT ? OFFSET ?",
                UUID.class, owner, limit, (long) at * limit);
        List<EventMoney> items = ids.stream().map(access::requireEvent).map(e -> new EventMoney(e.id(), e.title(),
                e.startsAt(), e.currencyCode(), payouts.eligibility(e), payouts.eventPayouts(actor, e.id()))).toList();
        return new EventMoneyPage(items, total == null ? 0 : total, at, limit);
    }

    @Transactional(readOnly = true)
    public EventMoneyReport report(UUID actor, UUID businessAccountId, Integer days, String timezone) {
        String scope = scope(actor, businessAccountId);
        UUID owner = businessAccountId == null ? actor : businessAccountId;
        ReportPeriod period = ReportPeriod.of(days, timezone);
        Map<String, Map<LocalDate, Long>> earned = new TreeMap<>();
        Map<String, Map<LocalDate, Long>> paidOut = new HashMap<>();
        // A currency stays in the report while nothing happened in it lately, so a quiet month shows as one.
        jdbc.query("SELECT DISTINCT l.currency_code FROM ticket_organiser_ledger l JOIN events e ON e.id=l.event_id WHERE "
                + scope, rs -> {
                    earned.put(rs.getString(1).trim(), new HashMap<>());
                }, owner);
        jdbc.query("SELECT (l.created_at AT TIME ZONE ?)::date,l.currency_code,"
                + "coalesce(sum(l.credit_amount-l.debit_amount) FILTER (WHERE l.entry_type<>'PAYOUT'),0),"
                + "coalesce(sum(l.debit_amount-l.credit_amount) FILTER (WHERE l.entry_type='PAYOUT'),0)"
                + " FROM ticket_organiser_ledger l JOIN events e ON e.id=l.event_id WHERE " + scope
                + " AND l.created_at>=? AND l.created_at<? GROUP BY 1,2", rs -> {
                    LocalDate day = rs.getObject(1, LocalDate.class);
                    String currency = rs.getString(2).trim();
                    earned.get(currency).put(day, TicketMoney.toMinor(rs.getBigDecimal(3), currency));
                    paidOut.computeIfAbsent(currency, k -> new HashMap<>())
                            .put(day, TicketMoney.toMinor(rs.getBigDecimal(4), currency));
                }, period.zone().getId(), owner, period.previousStart(), period.end());
        List<CurrencyMoney> currencies = new ArrayList<>();
        earned.forEach((currency, byDay) -> currencies.add(new CurrencyMoney(currency, TicketMoney.digits(currency),
                period.series(byDay), period.series(paidOut.getOrDefault(currency, Map.of())))));
        currencies.sort(Comparator.comparingLong((CurrencyMoney c) -> c.earned().total()).reversed());
        return new EventMoneyReport(period.days(), period.from(), period.to(), period.zone().getId(), currencies);
    }

    private String scope(UUID actor, UUID businessAccountId) {
        if (businessAccountId == null) {
            return PERSONAL;
        }
        if (!access.canManageBusinessFinances(actor, businessAccountId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "NOT_EVENT_FINANCE_MANAGER");
        }
        return BUSINESS;
    }
}
