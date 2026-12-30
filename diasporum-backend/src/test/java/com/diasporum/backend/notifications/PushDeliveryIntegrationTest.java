package com.diasporum.backend.notifications;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.notifications.StubExpoServer.Reply;
import com.diasporum.backend.notifications.internal.application.NotificationRetentionJob;
import com.diasporum.backend.notifications.internal.application.PushDispatcher;
import com.diasporum.backend.notifications.internal.application.PushReceiptChecker;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Expo push end to end on real migrated PostgreSQL with a local Expo stub:
 * device registration endpoints, outbox fan-out (preferences, blocks, self),
 * sending, DeviceNotRegistered, retry/backoff, max age, receipts, retention
 * and sign-out everywhere.
 */
@SpringBootTest(properties = {
        "diasporum.push.expo.enabled=true",
        "diasporum.push.expo.scheduling-enabled=false",
        "diasporum.push.expo.access-token=test-expo-token"})
@AutoConfigureMockMvc
@Testcontainers
class PushDeliveryIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";
    private static final StubExpoServer EXPO = startStub();

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @DynamicPropertySource
    static void expo(DynamicPropertyRegistry registry) {
        registry.add("diasporum.push.expo.base-url", EXPO::base);
    }

    @AfterAll
    static void stopStub() {
        EXPO.close();
    }

    private static StubExpoServer startStub() {
        try {
            return new StubExpoServer();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Autowired NotificationsApi notifications;
    @Autowired PushDispatcher dispatcher;
    @Autowired PushReceiptChecker receipts;
    @Autowired NotificationRetentionJob retention;
    @Autowired MockMvc mvc;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;

    private UUID me, other, actor;

    @BeforeEach
    void clean() {
        for (String t : new String[]{"notification_deliveries", "device_tokens",
                "notification_preferences", "notifications", "outbox_events", "user_blocks",
                "external_identities", "profiles"}) {
            jdbc.update("DELETE FROM " + t);
        }
        EXPO.reset();
        me = IdentityTestSupport.provision(ctx, ISSUER, "push-me");
        other = IdentityTestSupport.provision(ctx, ISSUER, "push-other");
        actor = IdentityTestSupport.provision(ctx, ISSUER, "push-actor");
    }

    // ---- helpers ----

    private static String token() {
        return "ExponentPushToken[" + UUID.randomUUID().toString().replace("-", "").substring(0, 22) + "]";
    }

    private static RequestPostProcessor as(UUID userId) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(userId, UUID.randomUUID(), "t@test.com", List.of()),
                null, List.of()));
    }

    private void register(UUID user, String token, String platform) throws Exception {
        mvc.perform(put("/api/v1/notifications/devices").with(as(user))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + token + "\",\"platform\":\"" + platform
                                + "\",\"deviceId\":null,\"appVersion\":\"1.2.3\"}"))
                .andExpect(status().isNoContent());
    }

    private void unregister(UUID user, String token) throws Exception {
        mvc.perform(post("/api/v1/notifications/devices/unregister").with(as(user))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + token + "\"}"))
                .andExpect(status().isNoContent());
    }

    private UUID tokenId(String token) {
        return jdbc.queryForObject("SELECT id FROM device_tokens WHERE token=?", UUID.class, token);
    }

    private Map<String, Object> tokenRow(String token) {
        return jdbc.queryForMap("SELECT * FROM device_tokens WHERE token=?", token);
    }

    private UUID system(UUID to, String key) {
        notifications.notify(to, "SYSTEM", "Title " + key, "Body " + key, "COMMUNITY",
                UUID.randomUUID(), key);
        return jdbc.queryForObject("SELECT id FROM notifications WHERE recipient_user_id=?"
                + " AND dedupe_key=?", UUID.class, to, key);
    }

    private List<Map<String, Object>> deliveries() {
        return jdbc.queryForList("SELECT * FROM notification_deliveries ORDER BY created_at,id");
    }

    private Map<String, Object> delivery(UUID notificationId) {
        return jdbc.queryForMap("SELECT *, next_attempt_at='infinity' AS parked"
                + " FROM notification_deliveries WHERE notification_id=?", notificationId);
    }

    /** Expo replies "ok" to every message, with receipt ids r-0, r-1, ... */
    private static Reply allOk(StubExpoServer.Request r) {
        var tickets = new ArrayList<Map<String, Object>>();
        for (int i = 0; i < ((List<?>) r.json()).size(); i++) {
            tickets.add(Map.of("status", "ok", "id", "r-" + i));
        }
        return new Reply(200, Map.of("data", tickets));
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> sentMessages(StubExpoServer.Request r) {
        return (List<Map<String, Object>>) r.json();
    }

    // ---- device endpoints ----

    @Test
    void registerUpsertsByTokenAndReactivates() throws Exception {
        String t = token();
        register(me, t, "IOS");
        var row = tokenRow(t);
        assertEquals(me, row.get("user_id"));
        assertEquals("EXPO", row.get("provider"));
        assertEquals("IOS", row.get("platform"));
        assertEquals("1.2.3", row.get("app_version"));
        assertEquals(true, row.get("is_active"));
        assertNotNull(row.get("last_used_at"));

        jdbc.update("UPDATE device_tokens SET is_active=false, invalidated_at=now(),"
                + " invalidation_reason='DEVICE_NOT_REGISTERED' WHERE token=?", t);
        register(me, t, "android");
        row = tokenRow(t);
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM device_tokens", Integer.class));
        assertEquals("ANDROID", row.get("platform"));
        assertEquals(true, row.get("is_active"));
        assertNull(row.get("invalidated_at"));
        assertNull(row.get("invalidation_reason"));

        // The legacy "ExpoPushToken[...]" prefix is accepted too.
        register(me, "ExpoPushToken[abcdefghijklmnop]", "IOS");
    }

    @Test
    void registeringAnotherUsersTokenMovesItAndCancelsTheirQueuedPushes() throws Exception {
        String t = token();
        register(me, t, "IOS");
        UUID mine = system(me, "queued");
        dispatcher.fanOut();
        assertEquals("PENDING", delivery(mine).get("status"));

        register(other, t, "IOS");
        assertEquals(other, tokenRow(t).get("user_id"));
        var d = delivery(mine);
        assertEquals("CANCELLED", d.get("status"));
        assertEquals("TOKEN_REASSIGNED", d.get("last_error_code"));
        dispatcher.send();
        assertTrue(EXPO.sends().isEmpty());
    }

    @Test
    void unregisterDeactivatesOnlyTheCallersTokenAndIsIdempotent() throws Exception {
        String t = token();
        register(me, t, "IOS");

        unregister(other, t);   // not theirs: no-op, still 204
        assertEquals(true, tokenRow(t).get("is_active"));
        unregister(me, token());   // unknown token: 204
        unregister(me, "not-a-token");   // never registrable: 204

        unregister(me, t);
        var row = tokenRow(t);
        assertEquals(false, row.get("is_active"));
        assertEquals("SIGNED_OUT", row.get("invalidation_reason"));
        assertNotNull(row.get("invalidated_at"));
        unregister(me, t);   // again
        assertEquals("SIGNED_OUT", tokenRow(t).get("invalidation_reason"));
    }

    @Test
    void invalidRegistrationsAreRejected() throws Exception {
        mvc.perform(put("/api/v1/notifications/devices").with(as(me))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"apns-raw-token\",\"platform\":\"IOS\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_PUSH_TOKEN"));
        mvc.perform(put("/api/v1/notifications/devices").with(as(me))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + token() + "\",\"platform\":\"WEB\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_PLATFORM"));
        mvc.perform(put("/api/v1/notifications/devices").with(as(me))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"platform\":\"IOS\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        mvc.perform(post("/api/v1/notifications/devices/unregister").with(as(me))
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        mvc.perform(put("/api/v1/notifications/devices")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + token() + "\",\"platform\":\"IOS\"}"))
                .andExpect(status().isUnauthorized());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM device_tokens", Integer.class));
    }

    @Test
    void activeTokensPerUserAreCappedLeastRecentlyUsedFirst() throws Exception {
        String first = token();
        register(me, first, "IOS");
        jdbc.update("UPDATE device_tokens SET last_used_at=now() - interval '1 day' WHERE token=?", first);
        for (int i = 0; i < 11; i++) {
            register(me, token(), "ANDROID");
        }
        assertEquals(10, jdbc.queryForObject("SELECT count(*) FROM device_tokens"
                + " WHERE user_id=? AND is_active", Integer.class, me));
        assertEquals("TOKEN_LIMIT", tokenRow(first).get("invalidation_reason"));
    }

    @Test
    void sameInstallRegisteringANewTokenRetiresTheOldOne() throws Exception {
        String old = token();
        String fresh = token();
        for (String t : List.of(old, fresh)) {
            mvc.perform(put("/api/v1/notifications/devices").with(as(me))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"token\":\"" + t + "\",\"platform\":\"IOS\","
                                    + "\"deviceId\":\"install-1\"}"))
                    .andExpect(status().isNoContent());
        }
        assertEquals("REPLACED", tokenRow(old).get("invalidation_reason"));
        assertEquals(true, tokenRow(fresh).get("is_active"));
    }

    @Test
    void logoutAllDeactivatesEveryDevice() throws Exception {
        String a = token();
        String b = token();
        String theirs = token();
        register(me, a, "IOS");
        register(me, b, "ANDROID");
        register(other, theirs, "IOS");

        mvc.perform(post("/api/v1/auth/logout-all").with(as(me)))
                .andExpect(status().is2xxSuccessful());
        assertEquals("SIGNED_OUT_ALL", tokenRow(a).get("invalidation_reason"));
        assertEquals("SIGNED_OUT_ALL", tokenRow(b).get("invalidation_reason"));
        assertEquals(true, tokenRow(theirs).get("is_active"));
    }

    @Test
    void aRevokedOrExpiredSessionStopsPushesUntilTheAppRegistersAgain() throws Exception {
        String phone = token();
        UUID first = session(me);
        registerIn(me, first, phone);
        system(me, "queued");
        assertEquals(1, dispatcher.fanOut());

        // Signed out on the server only: the phone never unregistered.
        jdbc.update("UPDATE user_sessions SET revoked_at=now() WHERE id=?", first);
        assertEquals(1, dispatcher.send());
        assertEquals("CANCELLED", deliveries().get(0).get("status"));
        system(me, "after-revoke");
        dispatcher.fanOut();
        assertEquals(1, deliveries().size());

        UUID second = session(me);
        registerIn(me, second, phone);
        system(me, "signed-in-again");
        dispatcher.fanOut();
        assertEquals(2, deliveries().size());

        jdbc.update("UPDATE user_sessions SET created_at=now()-interval '2 days',"
                + "absolute_expires_at=now()-interval '1 day' WHERE id=?", second);
        system(me, "after-expiry");
        dispatcher.fanOut();
        assertEquals(2, deliveries().size());
    }

    private UUID session(UUID user) {
        return jdbc.queryForObject("INSERT INTO user_sessions(user_id,client_type,"
                + "authentication_method,absolute_expires_at)"
                + " VALUES(?,'IOS','PASSWORD',now()+interval '1 day') RETURNING id", UUID.class, user);
    }

    private void registerIn(UUID user, UUID session, String token) throws Exception {
        mvc.perform(put("/api/v1/notifications/devices")
                        .with(authentication(new UsernamePasswordAuthenticationToken(
                                new DiasporumUserPrincipal(user, session, "t@test.com", List.of()),
                                null, List.of())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + token + "\",\"platform\":\"IOS\"}"))
                .andExpect(status().isNoContent());
    }

    // ---- fan-out ----

    @Test
    void fanOutCreatesOneIdempotentDeliveryPerActiveTokenOfTheRecipient() throws Exception {
        String active = token();
        String inactive = token();
        register(me, active, "IOS");
        register(me, inactive, "ANDROID");
        unregister(me, inactive);
        register(other, token(), "IOS");

        UUID n = system(me, "hello");
        assertEquals(1, dispatcher.fanOut());
        assertEquals(0, dispatcher.fanOut());
        var rows = deliveries();
        assertEquals(1, rows.size());
        var d = rows.get(0);
        assertEquals(n, d.get("notification_id"));
        assertEquals(tokenId(active), d.get("device_token_id"));
        assertEquals("EXPO", d.get("provider"));
        assertEquals("PENDING", d.get("status"));
        assertEquals(n + ":" + tokenId(active), d.get("idempotency_key"));
        assertNotNull(jdbc.queryForObject("SELECT published_at FROM outbox_events"
                + " WHERE destination='PUSH' AND aggregate_id=?", Object.class, n));

        // Re-driving the same outbox row never duplicates deliveries.
        jdbc.update("UPDATE outbox_events SET published_at=NULL WHERE destination='PUSH'");
        dispatcher.fanOut();
        assertEquals(1, deliveries().size());
    }

    @Test
    void pushOptOutBlocksAndSelfNotificationsCreateNoDeliveries() throws Exception {
        register(me, token(), "IOS");
        jdbc.update("INSERT INTO notification_preferences(user_id,category_key,push_enabled)"
                + " VALUES(?,'FOLLOW',false)", me);

        notifications.notifyFrom(other, me, "FOLLOW", "New follower", "x", "USER", other, "f1");
        notifications.notifyFrom(me, me, "COMMENT", "Self", "x", "POST", UUID.randomUUID(), "self");
        UUID reaction = jdbc.queryForObject("SELECT gen_random_uuid()", UUID.class);
        notifications.notifyFrom(actor, me, "REACTION", "Reaction", "x", "POST", reaction, "r1");
        // Block lands after the notification was written but before fan-out.
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?)", me, actor);
        UUID sys = system(me, "sys");

        // The FOLLOW still exists in the inbox — only its push is off.
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM notifications"
                + " WHERE recipient_user_id=? AND type='FOLLOW'", Integer.class, me));
        dispatcher.fanOut();
        var rows = deliveries();
        assertEquals(1, rows.size());
        assertEquals(sys, rows.get(0).get("notification_id"));
    }

    @Test
    void blockAfterFanOutCancelsTheQueuedPush() throws Exception {
        register(me, token(), "IOS");
        notifications.notifyFrom(actor, me, "FOLLOW", "New follower", "x", "USER", actor, "f1");
        dispatcher.fanOut();
        UUID n = jdbc.queryForObject("SELECT id FROM notifications", UUID.class);
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?)", actor, me);
        EXPO.onSend(PushDeliveryIntegrationTest::allOk);
        dispatcher.send();
        assertEquals("CANCELLED", delivery(n).get("status"));
        assertTrue(EXPO.sends().isEmpty());
    }

    // ---- sending ----

    @Test
    @SuppressWarnings("unchecked")
    void sendPostsTheContractMessageAndRecordsTickets() throws Exception {
        String t = token();
        register(me, t, "IOS");
        UUID older = system(me, "older");
        jdbc.update("UPDATE notifications SET created_at=now() - interval '1 minute' WHERE id=?", older);
        dispatcher.fanOut();
        UUID n = system(me, "hello");
        EXPO.onSend(PushDeliveryIntegrationTest::allOk);

        dispatcher.dispatch();

        assertEquals(1, EXPO.sends().size());
        var request = EXPO.sends().get(0);
        assertEquals("Bearer test-expo-token", request.authorization());
        var messages = sentMessages(request);
        assertEquals(2, messages.size());
        var msg = messages.stream().filter(m -> ((Map<String, Object>) m.get("data"))
                .get("notificationId").equals(n.toString())).findFirst().orElseThrow();
        assertEquals(t, msg.get("to"));
        assertEquals("Title hello", msg.get("title"));
        assertEquals("Body hello", msg.get("body"));
        assertEquals("default", msg.get("sound"));
        assertEquals("default", msg.get("channelId"));
        assertEquals("high", msg.get("priority"));
        assertEquals(2, ((Number) msg.get("badge")).intValue());
        var data = (Map<String, Object>) msg.get("data");
        var target = jdbc.queryForObject("SELECT target_id::text FROM notifications WHERE id=?",
                String.class, n);
        var expected = new LinkedHashMap<String, Object>();
        expected.put("notificationId", n.toString());
        expected.put("type", "SYSTEM");
        expected.put("targetType", "COMMUNITY");
        expected.put("targetId", target);
        assertEquals(expected, data);

        for (UUID id : List.of(older, n)) {
            var d = delivery(id);
            assertEquals("SENT", d.get("status"));
            assertEquals(1, d.get("attempt_count"));
            assertNotNull(d.get("sent_at"));
            assertTrue(String.valueOf(d.get("provider_receipt_id")).startsWith("r-"));
        }
        dispatcher.send();
        assertEquals(1, EXPO.sends().size());   // nothing left to send
    }

    @Test
    void nullTargetsAreSentAsNulls() throws Exception {
        register(me, token(), "IOS");
        notifications.notify(me, "SYSTEM", "Hi", null, null, null, "no-target");
        EXPO.onSend(PushDeliveryIntegrationTest::allOk);
        dispatcher.dispatch();
        @SuppressWarnings("unchecked")
        var data = (Map<String, Object>) sentMessages(EXPO.sends().get(0)).get(0).get("data");
        assertEquals(4, data.size());
        assertTrue(data.containsKey("targetType") && data.get("targetType") == null);
        assertTrue(data.containsKey("targetId") && data.get("targetId") == null);
        assertFalse(sentMessages(EXPO.sends().get(0)).get(0).containsKey("body"));
    }

    @Test
    void deviceNotRegisteredTicketDeactivatesTheTokenForGood() throws Exception {
        String t = token();
        register(me, t, "IOS");
        UUID n = system(me, "gone");
        EXPO.onSend(r -> new Reply(200, Map.of("data", List.of(Map.of("status", "error",
                "message", "not a valid push token", "details",
                Map.of("error", "DeviceNotRegistered"))))));

        dispatcher.dispatch();

        var d = delivery(n);
        assertEquals("FAILED", d.get("status"));
        assertEquals("DeviceNotRegistered", d.get("last_error_code"));
        assertEquals(true, d.get("parked"));
        var row = tokenRow(t);
        assertEquals(false, row.get("is_active"));
        assertEquals("DEVICE_NOT_REGISTERED", row.get("invalidation_reason"));

        // Later notifications create no work for the dead token.
        system(me, "after");
        dispatcher.dispatch();
        assertEquals(1, EXPO.sends().size());
        assertEquals(1, deliveries().size());
    }

    @Test
    void failuresBackOffExponentiallyAndGiveUpAfterFiveAttempts() throws Exception {
        register(me, token(), "IOS");
        UUID n = system(me, "flaky");
        EXPO.onSend(r -> new Reply(503, Map.of("errors", List.of())));

        dispatcher.dispatch();
        var d = delivery(n);
        assertEquals("FAILED", d.get("status"));
        assertEquals("HTTP_503", d.get("last_error_code"));
        assertEquals(1, d.get("attempt_count"));
        Instant next = ((java.sql.Timestamp) d.get("next_attempt_at")).toInstant();
        long delay = Duration.between(Instant.now(), next).getSeconds();
        assertTrue(delay > 20 && delay <= 30, "first retry after ~30s, was " + delay);

        dispatcher.send();   // not due yet
        assertEquals(1, EXPO.sends().size());

        jdbc.update("UPDATE notification_deliveries SET next_attempt_at=now()");
        dispatcher.send();
        d = delivery(n);
        assertEquals(2, d.get("attempt_count"));
        delay = Duration.between(Instant.now(),
                ((java.sql.Timestamp) d.get("next_attempt_at")).toInstant()).getSeconds();
        assertTrue(delay > 50 && delay <= 60, "second retry after ~60s, was " + delay);

        // A per-message rate-limit error is retried the same way.
        EXPO.onSend(r -> new Reply(200, Map.of("data", List.of(Map.of("status", "error",
                "details", Map.of("error", "MessageRateExceeded"))))));
        for (int attempt = 3; attempt <= 5; attempt++) {
            jdbc.update("UPDATE notification_deliveries SET next_attempt_at=now()"
                    + " WHERE next_attempt_at<>'infinity'");
            dispatcher.send();
            assertEquals(attempt, delivery(n).get("attempt_count"));
        }
        d = delivery(n);
        assertEquals("FAILED", d.get("status"));
        assertEquals("MessageRateExceeded", d.get("last_error_code"));
        assertEquals(true, d.get("parked"));
        assertEquals(5, EXPO.sends().size());
        dispatcher.send();
        assertEquals(5, EXPO.sends().size());
    }

    @Test
    void staleReadAndAbandonedDeliveriesAreNotSent() throws Exception {
        register(me, token(), "IOS");
        UUID old = system(me, "old");
        UUID read = system(me, "read");
        dispatcher.fanOut();
        jdbc.update("UPDATE notifications SET created_at=now() - interval '25 hours' WHERE id=?", old);
        jdbc.update("UPDATE notifications SET is_read=true WHERE id=?", read);
        EXPO.onSend(PushDeliveryIntegrationTest::allOk);

        dispatcher.send();
        assertEquals("CANCELLED", delivery(old).get("status"));
        assertEquals("CANCELLED", delivery(read).get("status"));
        assertTrue(EXPO.sends().isEmpty());

        // A worker that died mid-send: reclaimed after the lock timeout ...
        UUID stuck = system(me, "stuck");
        dispatcher.fanOut();
        jdbc.update("UPDATE notification_deliveries SET status='SENDING', attempt_count=1,"
                + " last_attempt_at=now() - interval '10 minutes' WHERE notification_id=?", stuck);
        dispatcher.send();
        assertEquals("SENT", delivery(stuck).get("status"));
        assertEquals(2, delivery(stuck).get("attempt_count"));
        // ... unless that was its last attempt.
        UUID last = system(me, "last");
        dispatcher.fanOut();
        jdbc.update("UPDATE notification_deliveries SET status='SENDING', attempt_count=5,"
                + " last_attempt_at=now() - interval '10 minutes' WHERE notification_id=?", last);
        dispatcher.send();
        assertEquals("FAILED", delivery(last).get("status"));
        assertEquals("SEND_ABANDONED", delivery(last).get("last_error_code"));
    }

    // ---- receipts ----

    @Test
    @SuppressWarnings("unchecked")
    void receiptsSettleDeliveriesAfterTheDelay() throws Exception {
        String good = token();
        String dead = token();
        register(me, good, "IOS");
        register(other, dead, "ANDROID");
        UUID n1 = system(me, "one");
        UUID n2 = system(other, "two");
        UUID n3 = system(me, "three");
        dispatcher.fanOut();
        jdbc.update("UPDATE notification_deliveries SET status='SENT', sent_at=now() - interval"
                + " '20 minutes', provider_receipt_id='rc-'||notification_id::text"
                + " WHERE notification_id IN (?,?)", n1, n2);
        jdbc.update("UPDATE notification_deliveries SET status='SENT', sent_at=now(),"
                + " provider_receipt_id='rc-fresh' WHERE notification_id=?", n3);
        EXPO.onReceipts(r -> new Reply(200, Map.of("data", Map.of(
                "rc-" + n1, Map.of("status", "ok"),
                "rc-" + n2, Map.of("status", "error", "message", "gone",
                        "details", Map.of("error", "DeviceNotRegistered"))))));

        assertEquals(2, receipts.checkReceipts());

        var asked = (List<String>) ((Map<String, Object>) EXPO.requests.get(0).json()).get("ids");
        assertEquals(2, asked.size());
        assertFalse(asked.contains("rc-fresh"));
        var d1 = delivery(n1);
        assertEquals("DELIVERED", d1.get("status"));
        assertNotNull(d1.get("receipt_checked_at"));
        var d2 = delivery(n2);
        assertEquals("FAILED", d2.get("status"));
        assertEquals("DeviceNotRegistered", d2.get("last_error_code"));
        assertNotNull(d2.get("receipt_checked_at"));
        assertEquals("DEVICE_NOT_REGISTERED", tokenRow(dead).get("invalidation_reason"));
        assertEquals(true, tokenRow(good).get("is_active"));
        assertEquals("SENT", delivery(n3).get("status"));

        assertEquals(0, receipts.checkReceipts());   // nothing left in the window
    }

    // ---- retention ----

    @Test
    void retentionBoundsTheDeliveryLedgerPushOutboxAndDeadTokens() throws Exception {
        String t = token();
        String dead = token();
        register(me, t, "IOS");
        register(me, dead, "IOS");
        unregister(me, dead);
        UUID n = system(me, "old");
        system(me, "new");
        dispatcher.fanOut();
        jdbc.update("UPDATE notification_deliveries SET created_at=now() - interval '31 days'"
                + " WHERE notification_id=?", n);
        jdbc.update("UPDATE outbox_events SET created_at=now() - interval '3 days'"
                + " WHERE destination='PUSH' AND aggregate_id=?", n);
        jdbc.update("UPDATE device_tokens SET invalidated_at=now() - interval '91 days'"
                + " WHERE token=?", dead);

        assertEquals(3, retention.purgePushLedger());
        assertEquals(1, deliveries().size());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM outbox_events"
                + " WHERE destination='PUSH'", Integer.class));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM device_tokens", Integer.class));
        assertEquals(0, retention.purgePushLedger());
    }
}
