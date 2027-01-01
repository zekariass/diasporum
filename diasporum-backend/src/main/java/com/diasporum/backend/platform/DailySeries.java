package com.diasporum.backend.platform;

import java.time.LocalDate;
import java.util.List;

/** One figure per calendar day, oldest first, with the total of the equally long period before it. */
public record DailySeries(long total, long previousTotal, List<DayValue> byDay) {

    public record DayValue(LocalDate date, long value) {
    }
}
