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

/** Enquiries and saves across all directory profiles of one owner (a member or a business account). */
@Service
public class DirectoryReportService extends DirectorySupport {

    private final BusinessAccountsApi businesses;
    private final MessagingApi messaging;

    public DirectoryReportService(JdbcTemplate jdbc, BusinessAccountsApi businesses, MessagingApi messaging) {
        super(jdbc);
        this.businesses = businesses;
        this.messaging = messaging;
    }

    public record DirectoryDailyReport(int days, LocalDate from, LocalDate to, String timezone,
            long profileCount, long unansweredReviews, DailySeries enquiries, DailySeries saves) {
    }

    /** {@code businessAccountId} null: the caller's own profiles. An enquiry is a chat started from a profile. */
    @Transactional(readOnly = true)
    public DirectoryDailyReport daily(UUID actor, UUID businessAccountId, Integer days, String timezone) {
        if (businessAccountId != null && !DirectoryAuthorization.isActiveManager(
                businesses.membership(actor, businessAccountId).orElse(null))) {
            throw forbidden("BUSINESS_ROLE_REQUIRED");
        }
        ReportPeriod period = ReportPeriod.of(days, timezone);
        String profiles = "SELECT b.id FROM business_listings b WHERE b.deleted_at IS NULL AND b.status<>'DELETED' AND "
                + (businessAccountId == null ? "b.owner_user_id=?" : "b.business_account_id=?");
        UUID owner = businessAccountId == null ? actor : businessAccountId;
        List<UUID> ids = jdbc.queryForList(profiles, UUID.class, owner);
        Map<LocalDate, Long> saves = new HashMap<>();
        jdbc.query("SELECT (s.created_at AT TIME ZONE ?)::date,count(*) FROM business_saves s WHERE s.business_id IN ("
                + profiles + ") AND s.created_at>=? AND s.created_at<? GROUP BY 1", rs -> {
                    saves.put(rs.getObject(1, LocalDate.class), rs.getLong(2));
                }, period.zone().getId(), owner, period.previousStart(), period.end());
        Long unanswered = jdbc.queryForObject("SELECT count(*) FROM business_reviews r WHERE r.business_id IN ("
                + profiles + ") AND r.status='PUBLISHED' AND r.owner_response IS NULL", Long.class, owner);
        Map<LocalDate, Long> enquiries = messaging.countContextConversationsByDay("BUSINESS_PROFILE", ids,
                period.previousStart().toInstant(), period.end().toInstant(), period.zone());
        return new DirectoryDailyReport(period.days(), period.from(), period.to(), period.zone().getId(),
                ids.size(), unanswered == null ? 0 : unanswered, period.series(enquiries), period.series(saves));
    }
}
