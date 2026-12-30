package com.diasporum.backend.notifications;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.notifications.internal.application.NotificationInboxService;
import com.diasporum.backend.notifications.internal.application.DeviceTokenService;
import com.diasporum.backend.notifications.internal.application.NotificationRetentionJob;
import com.diasporum.backend.notifications.internal.application.PushDispatcher;
import com.diasporum.backend.notifications.internal.application.PushReceiptChecker;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Notification inbox on real migrated PostgreSQL: ownership, paging, unread
 * state, block/inactive-actor hiding, deduplication and retention. */
@SpringBootTest
@Testcontainers
class NotificationInboxIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @Autowired NotificationsApi notifications;
    @Autowired NotificationInboxService inbox;
    @Autowired NotificationRetentionJob retention;
    @Autowired DeviceTokenService devices;
    @Autowired PushDispatcher push;
    @Autowired PushReceiptChecker receipts;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;

    private UUID me, other, actor;

    @BeforeEach
    void clean() {
        for (String t : new String[]{"notification_deliveries", "device_tokens",
                "notifications", "outbox_events", "user_blocks",
                "external_identities", "profiles"}) {
            jdbc.update("DELETE FROM " + t);
        }
        me = IdentityTestSupport.provision(ctx, ISSUER, "n-me");
        other = IdentityTestSupport.provision(ctx, ISSUER, "n-other");
        actor = IdentityTestSupport.provision(ctx, ISSUER, "n-actor");
    }

    private void system(UUID to, String key) {
        notifications.notify(to, "SYSTEM", "Title " + key, "Body", "COMMUNITY", UUID.randomUUID(), key);
    }

    @Test
    void inboxIsOwnNewestFirstAndCursorPagesAreStable() {
        for (int i = 0; i < 5; i++) {
            system(me, "k" + i);
        }
        system(other, "theirs");
        // Equal timestamps must not break the (created_at, id) keyset.
        jdbc.update("UPDATE notifications SET created_at=now() - interval '1 hour'"
                + " WHERE recipient_user_id=? AND dedupe_key IN ('k0','k1','k2')", me);

        var seen = new ArrayList<UUID>();
        String cursor = null;
        int pages = 0;
        do {
            var page = inbox.inbox(me, cursor, 2, false);
            page.items().forEach(i -> seen.add(i.id()));
            cursor = page.nextCursor();
            pages++;
        } while (cursor != null && pages < 10);
        assertEquals(3, pages);
        assertEquals(5, seen.size());
        assertEquals(5, new HashSet<>(seen).size());
        assertEquals(0, inbox.inbox(other, null, 50, false).items().stream()
                .filter(i -> seen.contains(i.id())).count());
        var all = inbox.inbox(me, null, 50, false).items();
        for (int i = 1; i < all.size(); i++) {
            assertFalse(all.get(i).createdAt().isAfter(all.get(i - 1).createdAt()));
        }
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> inbox.inbox(me, "not-a-cursor", 10, false)).getStatusCode());
    }

    @Test
    void unreadCountMarkReadAndMarkAllAreScopedToTheRecipient() {
        system(me, "a");
        system(me, "b");
        system(other, "c");
        assertEquals(2, inbox.unreadCount(me).unread());
        var first = inbox.inbox(me, null, 10, false).items().get(0);

        inbox.markRead(me, first.id());
        inbox.markRead(me, first.id());   // idempotent
        assertEquals(1, inbox.unreadCount(me).unread());
        assertEquals(1, inbox.inbox(me, null, 10, true).items().size());

        var theirs = inbox.inbox(other, null, 10, false).items().get(0);
        var ex = assertThrows(ResponseStatusException.class, () -> inbox.markRead(me, theirs.id()));
        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
        assertEquals(1, inbox.unreadCount(other).unread());   // untouched

        assertEquals(1, inbox.markAllRead(me));
        assertEquals(0, inbox.unreadCount(me).unread());
        assertEquals(1, inbox.unreadCount(other).unread());
        assertEquals(0, inbox.markAllRead(me));
    }

    @Test
    void dedupeKeyAndSelfNotificationsNeverDuplicate() {
        system(me, "same");
        system(me, "same");
        assertEquals(1, inbox.inbox(me, null, 10, false).items().size());
        notifications.notifyFrom(me, me, "FOLLOW", "New follower", "x", "USER", me, "self");
        assertEquals(1, inbox.inbox(me, null, 10, false).items().size());
    }

    @Test
    void blockedAndInactiveActorsAreHiddenFromListAndCount() {
        notifications.notifyFrom(actor, me, "FOLLOW", "New follower", "x", "USER", actor, "f1");
        system(me, "sys");
        assertEquals(2, inbox.unreadCount(me).unread());

        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?)", me, actor);
        assertEquals(1, inbox.unreadCount(me).unread());
        assertEquals(1, inbox.inbox(me, null, 10, false).items().size());
        jdbc.update("DELETE FROM user_blocks");
        assertEquals(2, inbox.unreadCount(me).unread());

        jdbc.update("UPDATE users SET account_status='SUSPENDED' WHERE id=?", actor);
        assertEquals(1, inbox.unreadCount(me).unread());
        assertEquals("SYSTEM", inbox.inbox(me, null, 10, false).items().get(0).type());
        jdbc.update("UPDATE users SET account_status='ACTIVE' WHERE id=?", actor);
        assertEquals(2, inbox.unreadCount(me).unread());
    }

    @Test
    void retentionDropsOldReadRowsAndVeryOldUnreadOnly() {
        system(me, "fresh");
        system(me, "old-read");
        system(me, "old-unread");
        system(me, "ancient-unread");
        jdbc.update("UPDATE notifications SET is_read=true, created_at=now() - interval '120 days'"
                + " WHERE dedupe_key='old-read'");
        jdbc.update("UPDATE notifications SET created_at=now() - interval '120 days'"
                + " WHERE dedupe_key='old-unread'");
        jdbc.update("UPDATE notifications SET created_at=now() - interval '400 days'"
                + " WHERE dedupe_key='ancient-unread'");

        assertEquals(2, retention.purgeExpired());
        var keys = jdbc.queryForList("SELECT dedupe_key FROM notifications ORDER BY dedupe_key",
                String.class);
        assertEquals(java.util.List.of("fresh", "old-unread"), keys);
        assertNull(jdbc.queryForObject("SELECT max(dedupe_key) FILTER (WHERE dedupe_key='x')"
                + " FROM notifications", String.class));
        assertTrue(retention.purgeExpired() == 0);
    }

    @Test
    void pushDisabledByDefaultStillRegistersTokensButCreatesNoDeliveries() {
        devices.register(me, null, "ExponentPushToken[disabledModeToken01]", "IOS", null, null);
        system(me, "quiet");
        assertEquals(0, push.fanOut());
        assertEquals(0, push.send());
        assertEquals(0, receipts.checkReceipts());
        push.dispatch();
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM device_tokens WHERE is_active",
                Integer.class));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM notification_deliveries",
                Integer.class));
        // The trigger-enqueued PUSH work just waits (bounded by retention).
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM outbox_events"
                + " WHERE destination='PUSH' AND published_at IS NULL", Integer.class));
        assertFalse(ctx.containsBean("pushScheduler"));
    }
}
