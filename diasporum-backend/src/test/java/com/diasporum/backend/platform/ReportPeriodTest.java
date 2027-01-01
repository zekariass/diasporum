package com.diasporum.backend.platform;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class ReportPeriodTest {

    private static final LocalDate MONDAY = LocalDate.of(2026, 3, 30);

    @Test
    void fillsEmptyDaysAndTotalsThePeriodBefore() {
        var period = new ReportPeriod(7, ZoneId.of("UTC"), MONDAY.minusDays(6), MONDAY);
        var series = period.series(Map.of(MONDAY, 3L, MONDAY.minusDays(6), 2L, MONDAY.minusDays(7), 9L,
                MONDAY.minusDays(13), 1L, MONDAY.minusDays(14), 50L));
        assertEquals(7, series.byDay().size());
        assertEquals(MONDAY.minusDays(6), series.byDay().getFirst().date());
        assertEquals(0, series.byDay().get(1).value());
        assertEquals(5, series.total());
        assertEquals(10, series.previousTotal());
    }

    @Test
    void daysStartAtMidnightOfTheZoneAcrossClockChanges() {
        // London moved to summer time on 29 March 2026.
        var period = new ReportPeriod(7, ZoneId.of("Europe/London"), MONDAY.minusDays(6), MONDAY);
        assertEquals(Instant.parse("2026-03-24T00:00:00Z"), period.start().toInstant());
        assertEquals(Instant.parse("2026-03-30T23:00:00Z"), period.end().toInstant());
    }

    @Test
    void rejectsOtherLengthsAndUnknownZones() {
        assertEquals(30, ReportPeriod.of(null, null).days());
        assertEquals("INVALID_REPORT_PERIOD", reason(() -> ReportPeriod.of(365, null)));
        assertEquals("INVALID_TIMEZONE", reason(() -> ReportPeriod.of(7, "UTC+3")));
        assertEquals("INVALID_TIMEZONE", reason(() -> ReportPeriod.of(7, "Mars/Olympus")));
    }

    private static String reason(Runnable call) {
        return assertThrows(ResponseStatusException.class, call::run).getReason();
    }
}
