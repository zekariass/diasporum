package com.diasporum.backend.ads.internal.application;

import com.diasporum.backend.platform.DailySeries;
import com.diasporum.backend.platform.ReportPeriod;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Views and clicks across all campaigns of one advertiser (a member or a business account). */
@Service
public class AdReportService {

    private final JdbcTemplate jdbc;
    private final AdAccess access;

    public AdReportService(JdbcTemplate jdbc, AdAccess access) {
        this.jdbc = jdbc;
        this.access = access;
    }

    public record AdDailyReport(int days, LocalDate from, LocalDate to, long campaignCount, long waitingForFunds,
            DailySeries views, DailySeries clicks) {
    }

    /**
     * {@code businessAccountId} null: the caller's own campaigns. {@code timezone} only decides which day
     * is today: each campaign's figures are kept by the days of its own timezone.
     */
    @Transactional(readOnly = true)
    public AdDailyReport daily(UUID actor, UUID businessAccountId, Integer days, String timezone) {
        if (businessAccountId != null && !access.canManageBusiness(actor, businessAccountId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "BUSINESS_ROLE_REQUIRED");
        }
        ReportPeriod period = ReportPeriod.of(days, timezone);
        String scope = businessAccountId == null ? "c.individual_user_id=?" : "c.business_account_id=?";
        UUID owner = businessAccountId == null ? actor : businessAccountId;
        long[] counts = jdbc.queryForObject("SELECT count(*),count(*) FILTER (WHERE c.status='PENDING_PAYMENT')"
                + " FROM ad_campaigns c WHERE " + scope,
                (rs, i) -> new long[] {rs.getLong(1), rs.getLong(2)}, owner);
        Map<LocalDate, Long> views = new HashMap<>();
        Map<LocalDate, Long> clicks = new HashMap<>();
        jdbc.query("SELECT m.metric_date,sum(m.impressions_count),sum(m.clicks_count) FROM ad_campaign_metrics m"
                + " JOIN ad_campaigns c ON c.id=m.campaign_id WHERE " + scope
                + " AND m.metric_date BETWEEN ? AND ? GROUP BY 1", rs -> {
                    LocalDate day = rs.getObject(1, LocalDate.class);
                    views.put(day, rs.getLong(2));
                    clicks.put(day, rs.getLong(3));
                }, owner, period.previousFrom(), period.to());
        return new AdDailyReport(period.days(), period.from(), period.to(), counts[0], counts[1],
                period.series(views), period.series(clicks));
    }
}
