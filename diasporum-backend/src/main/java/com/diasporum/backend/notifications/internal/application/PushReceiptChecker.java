package com.diasporum.backend.notifications.internal.application;

import com.diasporum.backend.notifications.internal.infrastructure.config.PushProperties;
import com.diasporum.backend.notifications.internal.infrastructure.integration.ExpoPushClient;
import com.diasporum.backend.notifications.internal.infrastructure.integration.ExpoPushClient.ExpoPushException;
import com.diasporum.backend.notifications.internal.infrastructure.integration.ExpoPushClient.Receipt;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Reads Expo push receipts for sent tickets once {@code receipt-delay} has
 * passed (Expo recommends ~15 minutes) and settles each delivery: ok →
 * DELIVERED; error → FAILED for good, and DeviceNotRegistered also
 * deactivates the token. Expo keeps receipts for about a day, so a ticket
 * still without one after 24 hours is closed as checked (status stays SENT).
 * Updates are idempotent, so overlapping runs on several instances are safe.
 */
@Component
public class PushReceiptChecker {

    private static final Logger log = LoggerFactory.getLogger(PushReceiptChecker.class);
    private static final int MAX_BATCHES_PER_RUN = 10;

    private static final String DUE = "SELECT id,provider_receipt_id,device_token_id,sent_at,"
            + "sent_at < now() - interval '24 hours' AS expired FROM notification_deliveries"
            + " WHERE status='SENT' AND receipt_checked_at IS NULL AND provider='EXPO'"
            + " AND provider_receipt_id IS NOT NULL AND sent_at <= now() - ?::interval"
            + " AND (sent_at,id) > (?,?) ORDER BY sent_at,id LIMIT ?";

    private final JdbcTemplate jdbc;
    private final ExpoPushClient expo;
    private final PushProperties props;

    public PushReceiptChecker(JdbcTemplate jdbc, ExpoPushClient expo, PushProperties props) {
        this.jdbc = jdbc;
        this.expo = expo;
        this.props = props;
    }

    record Due(UUID id, String receiptId, UUID deviceTokenId, Instant sentAt, boolean expired) {
    }

    /** Returns the number of deliveries settled (delivered, failed or closed). */
    public int checkReceipts() {
        if (!props.enabled()) {
            return 0;
        }
        int settled = 0;
        Instant afterSent = Instant.EPOCH;
        UUID afterId = new UUID(0, 0);
        for (int b = 0; b < MAX_BATCHES_PER_RUN; b++) {
            List<Due> due = jdbc.query(DUE, (rs, i) -> new Due(rs.getObject("id", UUID.class),
                    rs.getString("provider_receipt_id"), rs.getObject("device_token_id", UUID.class),
                    rs.getTimestamp("sent_at").toInstant(), rs.getBoolean("expired")),
                    PushDispatcher.interval(props.receiptDelay()), Timestamp.from(afterSent),
                    afterId, PushProperties.RECEIPT_BATCH);
            if (due.isEmpty()) {
                break;
            }
            var ids = new ArrayList<String>(due.size());
            due.forEach(d -> ids.add(d.receiptId()));
            java.util.Map<String, Receipt> receipts;
            try {
                receipts = expo.receipts(ids);
            } catch (ExpoPushException e) {
                log.warn("push: Expo receipts request failed ({})", e.code());
                break;
            }
            for (Due d : due) {
                settled += settle(d, receipts.get(d.receiptId()));
            }
            Due last = due.get(due.size() - 1);
            afterSent = last.sentAt();
            afterId = last.id();
            if (due.size() < PushProperties.RECEIPT_BATCH) {
                break;
            }
        }
        return settled;
    }

    private int settle(Due d, Receipt r) {
        if (r == null) {
            return d.expired() ? jdbc.update("UPDATE notification_deliveries"
                    + " SET receipt_checked_at=now(),updated_at=now()"
                    + " WHERE id=? AND status='SENT'", d.id()) : 0;
        }
        if (r.ok()) {
            return jdbc.update("UPDATE notification_deliveries SET status='DELIVERED',"
                    + "receipt_checked_at=now(),updated_at=now() WHERE id=? AND status='SENT'",
                    d.id());
        }
        int n = jdbc.update("UPDATE notification_deliveries SET status='FAILED',"
                + "next_attempt_at='infinity',receipt_checked_at=now(),last_error_code=?,"
                + "last_error_message=?,updated_at=now() WHERE id=? AND status='SENT'",
                r.error(), PushDispatcher.truncate(r.message()), d.id());
        if (PushDispatcher.DEVICE_NOT_REGISTERED.equals(r.error())) {
            jdbc.update(PushDispatcher.DEACTIVATE_TOKEN, d.deviceTokenId());
        }
        return n;
    }
}
