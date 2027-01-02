package com.diasporum.backend.businessdirectory.internal.application;

import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import com.diasporum.backend.messaging.MessagingApi;
import com.diasporum.backend.platform.DailySeries;
import com.diasporum.backend.platform.ReportPeriod;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Enquiries and saves of one directory profile, or of all profiles of one owner (a member or a business account). */
@Service
public class DirectoryReportService extends DirectorySupport {

    private final BusinessAccountsApi businesses;
    private final MessagingApi messaging;
    private final BusinessDirectoryService directory;

    public DirectoryReportService(JdbcTemplate jdbc, BusinessAccountsApi businesses, MessagingApi messaging,
            BusinessDirectoryService directory) {
        super(jdbc);
        this.directory = directory;
        this.businesses = businesses;
        this.messaging = messaging;
    }

    /** {@code unansweredProfileId}: the profile whose review has waited longest for a reply; null when none does. */
    public record DirectoryDailyReport(int days, LocalDate from, LocalDate to, String timezone, long profileCount,
            long unansweredReviews, UUID unansweredProfileId, DailySeries enquiries, DailySeries saves) {
    }

    private record Unanswered(long reviews, UUID first) {
    }

    /** {@code businessAccountId} null: the caller's own profiles. An enquiry is a chat started from a profile. */
    @Transactional(readOnly = true)
    public DirectoryDailyReport daily(UUID actor, UUID businessAccountId, Integer days, String timezone) {
        if (businessAccountId != null && !DirectoryAuthorization.isActiveManager(
                businesses.membership(actor, businessAccountId).orElse(null))) {
            throw forbidden("BUSINESS_ROLE_REQUIRED");
        }
        ReportPeriod period = ReportPeriod.of(days, timezone);
        return report(period, jdbc.queryForList("SELECT b.id FROM business_listings b"
                + " WHERE b.deleted_at IS NULL AND b.status<>'DELETED' AND "
                + (businessAccountId == null ? "b.owner_user_id=?" : "b.business_account_id=?"), UUID.class,
                businessAccountId == null ? actor : businessAccountId));
    }

    /** The same figures for one profile, for those who manage it. */
    @Transactional(readOnly = true)
    public DirectoryDailyReport dailyOf(UUID actor, UUID businessId, Integer days, String timezone) {
        directory.requireManaged(actor, businessId);
        return report(ReportPeriod.of(days, timezone), List.of(businessId));
    }

    private DirectoryDailyReport report(ReportPeriod period, List<UUID> ids) {
        UUID[] profiles = ids.toArray(UUID[]::new);
        Map<LocalDate, Long> saves = new HashMap<>();
        jdbc.query("SELECT (created_at AT TIME ZONE ?)::date,count(*) FROM business_saves"
                + " WHERE business_id=ANY(?) AND created_at>=? AND created_at<? GROUP BY 1", rs -> {
                    saves.put(rs.getObject(1, LocalDate.class), rs.getLong(2));
                }, period.zone().getId(), profiles, period.previousStart(), period.end());
        Unanswered unanswered = jdbc.queryForObject("SELECT count(*),(array_agg(business_id ORDER BY created_at,id))[1]"
                + " FROM business_reviews WHERE business_id=ANY(?) AND status='PUBLISHED' AND owner_response IS NULL",
                (rs, i) -> new Unanswered(rs.getLong(1), rs.getObject(2, UUID.class)), (Object) profiles);
        Map<LocalDate, Long> enquiries = messaging.countContextConversationsByDay("BUSINESS_PROFILE", ids,
                period.previousStart().toInstant(), period.end().toInstant(), period.zone());
        return new DirectoryDailyReport(period.days(), period.from(), period.to(), period.zone().getId(), ids.size(),
                unanswered.reviews(), unanswered.first(), period.series(enquiries), period.series(saves));
    }
}
