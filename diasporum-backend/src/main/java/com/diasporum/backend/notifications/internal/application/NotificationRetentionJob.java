package com.diasporum.backend.notifications.internal.application;

import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Bounds the notifications table. Without it every follow, reaction and order
 * update is kept forever although the inbox only ever shows the newest pages.
 *
 * <p>Read notifications are dropped after {@code read-retention} (default 90
 * days) and anything, read or not, after {@code max-retention} (default 365
 * days). Deletion is batched so a large backlog never holds a long lock, and
 * is idempotent, so overlapping runs are safe. Delivery rows cascade.
 */
@Component
public class NotificationRetentionJob {

    private static final Logger log = LoggerFactory.getLogger(NotificationRetentionJob.class);
    static final int BATCH = 1000;
    private static final int MAX_BATCHES_PER_RUN = 50;

    private final JdbcTemplate jdbc;
    private final Duration readRetention;
    private final Duration maxRetention;

    public NotificationRetentionJob(JdbcTemplate jdbc,
            @Value("${diasporum.notifications.read-retention:P90D}") Duration readRetention,
            @Value("${diasporum.notifications.max-retention:P365D}") Duration maxRetention) {
        this.jdbc = jdbc;
        this.readRetention = readRetention;
        this.maxRetention = maxRetention;
    }

    @Scheduled(fixedDelayString = "${diasporum.notifications.cleanup-interval:PT6H}",
            initialDelayString = "${diasporum.notifications.cleanup-initial-delay:PT10M}")
    public int purgeExpired() {
        int total = 0;
        for (int i = 0; i < MAX_BATCHES_PER_RUN; i++) {
            int deleted = jdbc.update("DELETE FROM notifications WHERE id IN ("
                    + "SELECT id FROM notifications WHERE"
                    + " (is_read AND created_at < now() - ?::interval)"
                    + " OR created_at < now() - ?::interval LIMIT ?)",
                    interval(readRetention), interval(maxRetention), BATCH);
            total += deleted;
            if (deleted < BATCH) {
                break;
            }
        }
        if (total > 0) {
            log.info("notifications: purged {} expired rows", total);
        }
        return total;
    }

    private static String interval(Duration d) {
        return d.getSeconds() + " seconds";
    }
}
