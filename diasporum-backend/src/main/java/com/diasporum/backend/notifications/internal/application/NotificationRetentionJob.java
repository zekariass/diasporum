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
 *
 * <p>The push ledger is bounded separately ({@link #purgePushLedger()}):
 * delivery rows after {@code delivery-retention} (default 30 days), the PUSH
 * outbox work the notification trigger enqueues after
 * {@code push-outbox-retention} (default 2 days, consumed or not — work older
 * than the push max-age is never sent anyway, and this keeps it bounded while
 * push is disabled), and device tokens invalidated longer than
 * {@code device-token-retention} ago (default 90 days).
 */
@Component
public class NotificationRetentionJob {

    private static final Logger log = LoggerFactory.getLogger(NotificationRetentionJob.class);
    static final int BATCH = 1000;
    private static final int MAX_BATCHES_PER_RUN = 50;

    private final JdbcTemplate jdbc;
    private final Duration readRetention;
    private final Duration maxRetention;
    private final Duration deliveryRetention;
    private final Duration pushOutboxRetention;
    private final Duration deviceTokenRetention;

    public NotificationRetentionJob(JdbcTemplate jdbc,
            @Value("${diasporum.notifications.read-retention:P90D}") Duration readRetention,
            @Value("${diasporum.notifications.max-retention:P365D}") Duration maxRetention,
            @Value("${diasporum.notifications.delivery-retention:P30D}") Duration deliveryRetention,
            @Value("${diasporum.notifications.push-outbox-retention:P2D}") Duration pushOutboxRetention,
            @Value("${diasporum.notifications.device-token-retention:P90D}") Duration deviceTokenRetention) {
        this.jdbc = jdbc;
        this.readRetention = readRetention;
        this.maxRetention = maxRetention;
        this.deliveryRetention = deliveryRetention;
        this.pushOutboxRetention = pushOutboxRetention;
        this.deviceTokenRetention = deviceTokenRetention;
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

    @Scheduled(fixedDelayString = "${diasporum.notifications.cleanup-interval:PT6H}",
            initialDelayString = "${diasporum.notifications.push-cleanup-initial-delay:PT15M}")
    public int purgePushLedger() {
        int total = batched("DELETE FROM notification_deliveries WHERE id IN ("
                + "SELECT id FROM notification_deliveries WHERE created_at < now() - ?::interval"
                + " LIMIT ?)", interval(deliveryRetention));
        total += batched("DELETE FROM outbox_events WHERE id IN (SELECT id FROM outbox_events"
                + " WHERE destination='PUSH' AND created_at < now() - ?::interval LIMIT ?)",
                interval(pushOutboxRetention));
        total += batched("DELETE FROM device_tokens WHERE id IN (SELECT id FROM device_tokens"
                + " WHERE NOT is_active AND invalidated_at < now() - ?::interval LIMIT ?)",
                interval(deviceTokenRetention));
        if (total > 0) {
            log.info("notifications: purged {} expired push ledger rows", total);
        }
        return total;
    }

    private int batched(String sql, String age) {
        int total = 0;
        for (int i = 0; i < MAX_BATCHES_PER_RUN; i++) {
            int deleted = jdbc.update(sql, age, BATCH);
            total += deleted;
            if (deleted < BATCH) {
                break;
            }
        }
        return total;
    }

    private static String interval(Duration d) {
        return d.getSeconds() + " seconds";
    }
}
