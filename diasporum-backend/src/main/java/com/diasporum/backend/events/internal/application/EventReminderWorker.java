package com.diasporum.backend.events.internal.application;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Sends a one-shot reminder to GOING/INTERESTED participants ahead of each
 * published event's start.
 *
 * <p>Each event is handled in its own transaction: the transaction first
 * claims the event by recording the start instant the reminders are for
 * ({@code events.reminder_sent_for}), then notifies. A failure rolls back that
 * one event (it is retried on the next run) without blocking the others, and
 * an event that was already reminded is not even selected, so a run costs one
 * query for the due events, one for their recipients and nothing else once
 * everything is sent. A rescheduled event has a new start instant and is
 * reminded again; a cancelled one leaves the window. The notification dedupe
 * key still guards against a second sender (another instance).
 */
@Component
public class EventReminderWorker {

    private static final Logger log = LoggerFactory.getLogger(
            EventReminderWorker.class);
    private static final int BATCH = 100;
    private static final int MAX_BATCHES_PER_RUN = 5;

    private final JdbcTemplate jdbc;
    private final EventNotifications notifications;
    private final TransactionTemplate tx;
    private final Duration reminderWindow;

    public EventReminderWorker(JdbcTemplate jdbc, EventNotifications notifications,
            PlatformTransactionManager transactionManager,
            @Value("${diasporum.events.reminder-window:PT24H}")
            Duration reminderWindow) {
        this.jdbc = jdbc;
        this.notifications = notifications;
        this.tx = new TransactionTemplate(transactionManager);
        this.reminderWindow = reminderWindow;
    }

    private record Due(UUID id, String title, Instant startsAt) {
    }

    @Scheduled(fixedDelayString = "${diasporum.events.reminder-interval:PT5M}")
    public void sendReminders() {
        for (int batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
            List<Due> due = dueEvents();
            if (due.isEmpty()) {
                return;
            }
            Map<UUID, List<UUID>> recipients = recipients(due);
            int claimed = 0;
            for (Due d : due) {
                try {
                    if (Boolean.TRUE.equals(tx.execute(status ->
                            remind(d, recipients.getOrDefault(d.id(),
                                    List.of()))))) {
                        claimed++;
                    }
                } catch (RuntimeException e) {
                    log.warn("Event reminder failed for event {}; will retry",
                            d.id(), e);
                }
            }
            if (claimed == 0 || due.size() < BATCH) {
                return;                          // nothing more can progress
            }
        }
    }

    /** Published, upcoming events inside the window not yet reminded for
     * their current start. */
    private List<Due> dueEvents() {
        Instant now = Instant.now();
        return jdbc.query("SELECT id,title,starts_at FROM events"
                        + " WHERE status='PUBLISHED' AND cancelled_at IS NULL"
                        + " AND starts_at > ? AND starts_at <= ?"
                        + " AND reminder_sent_for IS DISTINCT FROM starts_at"
                        + " ORDER BY starts_at LIMIT ?",
                (rs, i) -> new Due(rs.getObject("id", UUID.class),
                        rs.getString("title"),
                        rs.getTimestamp("starts_at").toInstant()),
                Timestamp.from(now), Timestamp.from(now.plus(reminderWindow)),
                BATCH);
    }

    private Map<UUID, List<UUID>> recipients(List<Due> due) {
        String ph = String.join(",", java.util.Collections.nCopies(due.size(),
                "?"));
        var out = new HashMap<UUID, List<UUID>>();
        jdbc.query("SELECT event_id,user_id FROM event_rsvps"
                        + " WHERE event_id IN (" + ph + ")"
                        + " AND status IN ('GOING','INTERESTED')"
                        + " ORDER BY event_id,user_id",
                rs -> {
                    out.computeIfAbsent(rs.getObject("event_id", UUID.class),
                            k -> new ArrayList<>())
                            .add(rs.getObject("user_id", UUID.class));
                }, due.stream().map(Due::id).toArray());
        return out;
    }

    /** Claims the event and notifies; false when it changed or was already
     * claimed since the scan. */
    private boolean remind(Due d, List<UUID> userIds) {
        int claimed = jdbc.update("UPDATE events SET reminder_sent_for=starts_at"
                        + " WHERE id=? AND starts_at=? AND status='PUBLISHED'"
                        + " AND cancelled_at IS NULL"
                        + " AND reminder_sent_for IS DISTINCT FROM starts_at",
                d.id(), Timestamp.from(d.startsAt()));
        if (claimed == 0) {
            return false;
        }
        for (UUID userId : userIds) {
            notifications.reminder(userId, d.id(), "Reminder: " + d.title(),
                    "This event is coming up soon — check the details.",
                    d.startsAt().toEpochMilli());
        }
        return true;
    }
}
