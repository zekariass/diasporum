package com.diasporum.backend.platform;

import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * The days a performance report covers: whole calendar days in {@code zone}, ending today. Shared by
 * every module that reports figures, so that their graphs line up day for day.
 */
public record ReportPeriod(int days, ZoneId zone, LocalDate from, LocalDate to) {

    private static final Set<Integer> LENGTHS = Set.of(7, 30, 84);

    /** Missing values mean 30 days and UTC. */
    public static ReportPeriod of(Integer days, String timezone) {
        int length = days == null ? 30 : days;
        if (!LENGTHS.contains(length)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_REPORT_PERIOD");
        }
        String id = timezone == null || timezone.isBlank() ? "UTC" : timezone.trim();
        // Named zones only: PostgreSQL reads an offset such as UTC+3 with the opposite sign.
        if (id.startsWith("SystemV/") || !ZoneId.getAvailableZoneIds().contains(id)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_TIMEZONE");
        }
        ZoneId zone = ZoneId.of(id);
        LocalDate today = LocalDate.now(zone);
        return new ReportPeriod(length, zone, today.minusDays(length - 1L), today);
    }

    public LocalDate previousFrom() {
        return from.minusDays(days);
    }

    public Timestamp start() {
        return at(from);
    }

    public Timestamp previousStart() {
        return at(previousFrom());
    }

    /** Exclusive. */
    public Timestamp end() {
        return at(to.plusDays(1));
    }

    private Timestamp at(LocalDate day) {
        return Timestamp.from(day.atStartOfDay(zone).toInstant());
    }

    /** {@code values} may cover this period and the one before it; days without a value count as 0. */
    public DailySeries series(Map<LocalDate, Long> values) {
        List<DailySeries.DayValue> byDay = from.datesUntil(to.plusDays(1))
                .map(day -> new DailySeries.DayValue(day, values.getOrDefault(day, 0L))).toList();
        long previous = previousFrom().datesUntil(from).mapToLong(day -> values.getOrDefault(day, 0L)).sum();
        return new DailySeries(byDay.stream().mapToLong(DailySeries.DayValue::value).sum(), previous, byDay);
    }
}
