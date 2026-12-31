package com.diasporum.backend.messaging;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.messaging.internal.application.MessagingService;
import com.diasporum.backend.messaging.internal.application.PresenceService;
import com.diasporum.backend.messaging.internal.application.TypingService;
import com.diasporum.backend.messaging.internal.application.MessagingService.CreateConversationCommand;
import com.diasporum.backend.messaging.RecordingRealtimeGateway.Delivery;
import com.diasporum.backend.messaging.internal.realtime.OutboxDispatcher;
import com.diasporum.backend.messaging.internal.realtime.RealtimeGateway;
import com.diasporum.backend.messaging.internal.realtime.RealtimePublishException;
import com.diasporum.backend.messaging.internal.realtime.RealtimeTokenService;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.crypto.MACVerifier;
import com.nimbusds.jwt.SignedJWT;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.ObjectMapper;

/**
 * M3 realtime tests — transactional outbox durability, realtime delivery,
 * retry, dedupe, concurrent claiming, connection-token authorization,
 * read/conversation events and business fan-out. The gateway is a
 * {@link RecordingRealtimeGateway} ({@link TestBean}) — no Centrifugo
 * server; it records publish and broadcast calls as one delivery per
 * channel. Poll interval is pinned to 1 h so the scheduler never races the
 * tests; each test invokes {@link OutboxDispatcher#dispatch()} directly.
 */
@SpringBootTest
@Testcontainers
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "diasporum.realtime.enabled=true",
        "diasporum.realtime.api-key=test-api-key",
        "diasporum.realtime.client-url=" + MessagingRealtimeIntegrationTest.CLIENT_URL,
        "diasporum.realtime.token-hmac-secret=" + MessagingRealtimeIntegrationTest.SECRET,
        "diasporum.messaging.outbox.poll-interval=PT1H"})
class MessagingRealtimeIntegrationTest {

    private static final String ISSUER =
            "http://localhost:8081/realms/diasporum";
    static final String CLIENT_URL = "wss://rt.test/connection/websocket";
    static final String SECRET = "integration-test-hmac-secret-0123456789abcdef";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @Autowired MessagingService service;
    @Autowired MessagingApi messagingApi;
    @Autowired MatchIdentityProvider matchIdentities;
    @Autowired TypingService typing;
    @Autowired OutboxDispatcher dispatcher;
    @Autowired PresenceService presence;
    @Autowired RealtimeTokenService tokens;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    @TestBean RealtimeGateway realtime;

    static RealtimeGateway realtime() {
        return new RecordingRealtimeGateway();
    }

    private RecordingRealtimeGateway rt;
    private UUID u1, u2, u3;

    private static String channel(UUID user) {
        return RealtimeGateway.userChannel(user);
    }

    /** Exactly one delivery of {@code type} reached {@code user} (as Mockito's verify did). */
    private void assertDelivered(UUID user, String type) {
        assertDelivered(user, type, d -> true);
    }

    private void assertDelivered(UUID user, String type, Predicate<Map<String, Object>> data) {
        assertEquals(1, rt.count(channel(user), type, data),
                () -> type + " to " + user + " in " + rt.deliveries());
    }

    /** Nothing of {@code type} (any type when null) reached {@code user} (anyone when null). */
    private void assertNotDelivered(UUID user, String type) {
        assertEquals(0, rt.count(user == null ? null : channel(user), type),
                () -> type + " to " + user + " in " + rt.deliveries());
    }

    private List<Delivery> deliveriesOf(String type) {
        return rt.deliveries().stream().filter(d -> d.eventType().equals(type)).toList();
    }

    private UUID user(String sub) {
        return IdentityTestSupport.provision(ctx, ISSUER, sub);
    }

    private static CreateConversationCommand general(UUID recipient) {
        return new CreateConversationCommand("GENERAL", null, recipient, null,
                null, null, null);
    }

    private UUID matchedPair() {
        var genders = new java.util.HashMap<UUID, String>();
        genders.put(u1, "FEMALE");
        genders.put(u2, "MALE");
        for (UUID user : List.of(u1, u2)) {
            jdbc.update("UPDATE users SET deleted_at=NULL WHERE id=?", user);
            jdbc.update("UPDATE profiles SET date_of_birth='1990-01-01',"
                    + "age_eligibility_confirmed_at=now() WHERE id=?", user);
            jdbc.update("UPDATE user_privacy_settings SET allow_matchmaking_discovery=true"
                    + " WHERE user_id=?", user);
            jdbc.update("INSERT INTO matchmaking_profiles(user_id,gender_key,status)"
                    + " VALUES(?,?,'DRAFT')", user, genders.get(user));
            jdbc.update("INSERT INTO matchmaking_preferences(user_id) VALUES(?)", user);
            UUID media = UUID.randomUUID();
            jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,"
                    + "purpose,mime_type,status,uploaded_at) VALUES(?,?,'test',?,"
                    + "'MATCHMAKING_PROFILE_PHOTO','image/png','READY',now())",
                    media, user, "rt-photo/" + media);
            jdbc.update("INSERT INTO matchmaking_profile_photos(user_id,media_id,is_primary)"
                    + " VALUES(?,?,true)", user, media);
            jdbc.update("UPDATE matchmaking_profiles SET status='ACTIVE' WHERE user_id=?",
                    user);
        }
        jdbc.update("INSERT INTO matchmaking_swipes(swiper_user_id,target_user_id,action)"
                + " VALUES(?,?,'LIKE'),(?,?,'LIKE')", u1, u2, u2, u1);
        return jdbc.queryForObject("INSERT INTO matchmaking_matches(user_a_id,user_b_id)"
                + " VALUES(least(?::uuid,?::uuid),greatest(?::uuid,?::uuid)) RETURNING id",
                UUID.class, u1, u2, u1, u2);
    }

    private void matchEvent(UUID recipient, String type, UUID matchId) {
        jdbc.update("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,"
                + "destination,payload,event_dedupe_key) VALUES('USER',?,?,'REALTIME',"
                + "jsonb_build_object('matchId',?::uuid),?)", recipient, type, matchId,
                type.toLowerCase() + ":" + matchId + ":" + recipient);
    }

    private void closeMatch(UUID matchId) {
        jdbc.update("UPDATE matchmaking_matches SET status='UNMATCHED',closed_at=now(),"
                + "closed_by=?,close_reason='Test closure' WHERE id=? AND status='MATCHED'",
                u1, matchId);
    }

    private void allowAll(UUID user) {
        jdbc.update("UPDATE user_privacy_settings SET dm_permission='EVERYONE'"
                + " WHERE user_id=?", user);
    }

    private UsernamePasswordAuthenticationToken auth(UUID id) {
        return new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(id, UUID.randomUUID(),
                        "t@t.com", List.of()), null, List.of());
    }

    @BeforeEach
    void clean() {
        rt = (RecordingRealtimeGateway) realtime;
        rt.reset();
        for (String t : new String[]{"notifications", "direct_messages", "message_requests",
                "direct_conversations", "outbox_events", "matchmaking_matches",
                "matchmaking_profiles", "user_follows", "user_blocks", "user_mutes",
                "user_privacy_settings", "external_identities", "profiles"}) {
            jdbc.update("DELETE FROM " + t);
        }
        jdbc.update("UPDATE business_accounts SET status='CLOSED'"
                + " WHERE status<>'CLOSED'");
        // users rows are reused across tests — reset any SUSPENDED status.
        jdbc.update("UPDATE users SET account_status='ACTIVE'");
        u1 = user("r1");
        u2 = user("r2");
        u3 = user("r3");
        jdbc.update("INSERT INTO user_privacy_settings(user_id)"
                + " SELECT id FROM profiles ON CONFLICT DO NOTHING");
    }

    // =================== outbox durability ===================

    @Test
    void messageCreatedEnqueuesDurableOutboxEvent() {
        allowAll(u2);
        var c = service.createConversation(u1, general(u2));
        var msg = service.sendMessage(u1, c.id(), "hello", null, null);
        var row = jdbc.queryForMap("SELECT event_type,destination,"
                        + "published_at,attempt_count,"
                        + "payload->>'messageId' AS message_id,"
                        + "payload->>'senderId' AS sender_id,"
                        + "payload->>'sequenceNo' AS seq,"
                        + "payload->>'createdAt' AS created_at"
                        + " FROM outbox_events WHERE aggregate_id=?",
                c.id());
        assertEquals("MESSAGE_CREATED", row.get("event_type"));
        assertEquals("REALTIME", row.get("destination"));
        assertNull(row.get("published_at"));
        assertEquals(0, row.get("attempt_count"));
        assertEquals(msg.id().toString(), row.get("message_id"));
        assertEquals(u1.toString(), row.get("sender_id"));
        assertEquals(String.valueOf(msg.sequenceNo()), row.get("seq"));
        assertNotNull(row.get("created_at"));
    }

    @Test
    void dispatcherPublishesToBothParticipantChannels() {
        rt.setUsable(true);
        allowAll(u2);
        var c = service.createConversation(u1, general(u2));
        service.sendMessage(u1, c.id(), "hi", null, null);
        dispatcher.dispatch();
        assertDelivered(u1, "MESSAGE_CREATED");
        assertDelivered(u2, "MESSAGE_CREATED");
        // One broadcast reaches both channels; the data names its event.
        var created = deliveriesOf("MESSAGE_CREATED");
        assertTrue(created.stream().allMatch(Delivery::broadcast));
        assertEquals(1, created.stream().map(Delivery::call).distinct().count());
        assertTrue(created.stream().allMatch(d -> "MESSAGE_CREATED".equals(d.data().get("type"))
                && d.data().get("eventId") != null
                && c.id().toString().equals(d.data().get("conversationId"))));
        assertEquals(0, rt.publishCalls());
        assertNotNull(jdbc.queryForObject(
                "SELECT published_at FROM outbox_events"
                        + " WHERE aggregate_id=?", java.sql.Timestamp.class,
                c.id()));
    }

    @Test
    void failedPublishNeverLosesTheMessage() {
        rt.setUsable(true);
        rt.failWith(new RealtimePublishException("down"));
        allowAll(u2);
        var c = service.createConversation(u1, general(u2));
        var msg = service.sendMessage(u1, c.id(), "safe", null, null);
        dispatcher.dispatch();
        // The durable message exists regardless of the realtime server.
        assertEquals(1, jdbc.queryForObject(
                "SELECT count(*) FROM direct_messages WHERE id=?",
                Integer.class, msg.id()));
        var row = jdbc.queryForMap("SELECT published_at,attempt_count,"
                        + "last_error,available_at > now() AS future"
                        + " FROM outbox_events WHERE aggregate_id=?", c.id());
        assertNull(row.get("published_at"));
        assertEquals(1, row.get("attempt_count"));
        assertTrue(String.valueOf(row.get("last_error")).contains("down"));
        assertEquals(Boolean.TRUE, row.get("future"));
    }

    @Test
    void failedEventRetriesThenPublishes() {
        rt.setUsable(true);
        rt.failWith(new RealtimePublishException("down"));
        allowAll(u2);
        var c = service.createConversation(u1, general(u2));
        service.sendMessage(u1, c.id(), "retry", null, null);
        dispatcher.dispatch();
        assertEquals(1, jdbc.queryForObject(
                "SELECT attempt_count FROM outbox_events"
                        + " WHERE aggregate_id=?", Integer.class, c.id()));
        // Retry succeeds once the window is due again.
        rt.reset();
        rt.setUsable(true);
        jdbc.update("UPDATE outbox_events SET available_at=now()");
        dispatcher.dispatch();
        assertNotNull(jdbc.queryForObject(
                "SELECT published_at FROM outbox_events"
                        + " WHERE aggregate_id=?", java.sql.Timestamp.class,
                c.id()));
        assertDelivered(u2, "MESSAGE_CREATED");
    }

    @Test
    void dedupeKeyPreventsDuplicateEvents() {
        allowAll(u2);
        var c = service.createConversation(u1, general(u2));
        // Same read cursor twice → one MESSAGE_READ row.
        service.markRead(u2, c.id(), null);
        service.markRead(u2, c.id(), 0L);
        int reads = jdbc.queryForObject("SELECT count(*) FROM outbox_events"
                        + " WHERE event_type='MESSAGE_READ'"
                        + " AND aggregate_id=?", Integer.class, c.id());
        assertEquals(1, reads);
    }

    @Test
    void concurrentWorkersClaimDisjointBatches() throws Exception {
        rt.setUsable(true);
        for (int i = 0; i < 6; i++) {
            UUID r = user("cw" + i);
            allowAll(r);
            var c = service.createConversation(u1, general(r));
            service.sendMessage(u1, c.id(), "m" + i, null, null);
        }
        // Each send also queues the recipient's notification ping; this test is
        // about claim disjointness over the message events only.
        jdbc.update("DELETE FROM outbox_events WHERE event_type='NOTIFICATION_CREATED'");
        Set<UUID> first = new HashSet<>();
        Set<UUID> second = new HashSet<>();
        var gate = new CountDownLatch(1);
        var pool = Executors.newFixedThreadPool(2);
        try {
            var f1 = pool.submit(() -> {
                try {
                    gate.await();
                } catch (InterruptedException ignored) {
                }
                dispatcher.claimBatch().forEach(e -> first.add(e.id()));
            });
            var f2 = pool.submit(() -> {
                try {
                    gate.await();
                } catch (InterruptedException ignored) {
                }
                dispatcher.claimBatch().forEach(e -> second.add(e.id()));
            });
            gate.countDown();
            f1.get(30, TimeUnit.SECONDS);
            f2.get(30, TimeUnit.SECONDS);
        } finally {
            pool.shutdownNow();
        }
        // SKIP LOCKED — no row is claimed by both workers.
        assertTrue(first.stream().noneMatch(second::contains));
        assertEquals(6, first.size() + second.size());
    }

    // =================== event types ===================

    @Test
    void markReadEnqueuesAndPublishesReadEvent() {
        rt.setUsable(true);
        allowAll(u2);
        var c = service.createConversation(u1, general(u2));
        service.sendMessage(u1, c.id(), "seen?", null, null);
        service.markRead(u2, c.id(), null);
        dispatcher.dispatch();
        assertDelivered(u1, "MESSAGE_READ", d ->
                u2.toString().equals(d.get("readerId"))
                        && "1".equals(String.valueOf(d.get("lastReadSeq"))));
    }

    @Test
    void requestAndAcceptEnqueueConversationUpdated() {
        rt.setUsable(true);
        // u2 requires requests (MUTUAL_FOLLOWERS, not followed by u1).
        jdbc.update("UPDATE user_privacy_settings"
                + " SET dm_permission='MUTUAL_FOLLOWERS' WHERE user_id=?", u2);
        var c = service.createConversation(u1, general(u2));
        var reqId = jdbc.queryForObject(
                "SELECT id FROM message_requests WHERE conversation_id=?",
                UUID.class, c.id());
        var types = jdbc.queryForList(
                "SELECT payload::text FROM outbox_events"
                        + " WHERE event_type='CONVERSATION_UPDATED'"
                        + " AND aggregate_id=?", String.class, c.id());
        assertTrue(types.stream().anyMatch(p -> p.contains("REQUESTED")));
        service.respondToRequest(u2, reqId, true);
        types = jdbc.queryForList(
                "SELECT payload::text FROM outbox_events"
                        + " WHERE event_type='CONVERSATION_UPDATED'"
                        + " AND aggregate_id=?", String.class, c.id());
        assertTrue(types.stream().anyMatch(p -> p.contains("ACCEPTED")));
    }

    @Test
    void businessConversationFansOutToAllActiveMembers() {
        rt.setUsable(true);
        allowAll(u1);
        UUID biz = UUID.randomUUID();
        // u3 owns the business; u1 is a member (not owner — see M1 notes on
        // the owner-invariant for member deletion).
        jdbc.update("INSERT INTO business_accounts(id,account_name,"
                        + "created_by_user_id,updated_by_user_id)"
                        + " VALUES(?,?,?,?)", biz, "BizCo", u3, u3);
        jdbc.update("INSERT INTO business_account_members"
                        + "(business_account_id,user_id,role_key,accepted_at)"
                        + " VALUES(?,?,'EDITOR',now())", biz, u1);
        var c = service.createConversation(u2,
                new CreateConversationCommand("GENERAL", null, null, biz,
                        null, null, null));
        service.sendMessage(u2, c.id(), "biz hello", null, null);
        dispatcher.dispatch();
        // Both owner and member receive the event on their own channels.
        assertDelivered(u3, "MESSAGE_CREATED");
        assertDelivered(u1, "MESSAGE_CREATED");
        assertDelivered(u2, "MESSAGE_CREATED");
        // ...in a single broadcast to all three channels.
        assertEquals(1, deliveriesOf("MESSAGE_CREATED").stream()
                .map(Delivery::call).distinct().count());
    }

    // =================== matchmaking delivery-time authorization ===================

    @Test
    void currentMatchEventsReachOnlyCurrentParticipants() {
        rt.setUsable(true);
        UUID matchId = matchedPair();
        matchEvent(u1, "MATCHMAKING_MATCHED", matchId);
        matchEvent(u2, "MATCHMAKING_MATCHED", matchId);
        matchEvent(u3, "MATCHMAKING_MATCHED", matchId);
        dispatcher.dispatch();
        assertDelivered(u1, "MATCHMAKING_MATCHED");
        assertDelivered(u2, "MATCHMAKING_MATCHED");
        assertNotDelivered(u3, null);
    }

    @Test
    void staleMatchEventsAreConsumedAndUnmatchInvalidationStillArrives() {
        rt.setUsable(true);
        UUID matchId = matchedPair();
        matchEvent(u1, "MATCHMAKING_MATCHED", matchId);
        matchEvent(u2, "MATCHMAKING_MATCHED", matchId);
        closeMatch(matchId);
        matchEvent(u1, "MATCHMAKING_UNMATCHED", matchId);
        matchEvent(u2, "MATCHMAKING_UNMATCHED", matchId);
        dispatcher.dispatch();
        assertNotDelivered(null, "MATCHMAKING_MATCHED");
        assertDelivered(u1, "MATCHMAKING_UNMATCHED");
        assertDelivered(u2, "MATCHMAKING_UNMATCHED");
        assertEquals(4, jdbc.queryForObject("SELECT count(*) FROM outbox_events"
                + " WHERE published_at IS NOT NULL", Integer.class));
    }

    @Test
    void blockedPairReceivesNeitherStaleMatchNorQueuedMessageEvents() {
        rt.setUsable(true);
        UUID matchId = matchedPair();
        UUID conversation = messagingApi.ensureMatchConversation(u1, u2, matchId);
        service.sendMessage(u1, conversation, "queued before block", null, null);
        matchEvent(u1, "MATCHMAKING_MATCHED", matchId);
        matchEvent(u2, "MATCHMAKING_MATCHED", matchId);
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?)",
                u1, u2);
        closeMatch(matchId);
        dispatcher.dispatch();
        // Includes the DM notification's badge ping: consumed, never published.
        assertNotDelivered(null, null);
        // PUSH rows belong to the push worker, not the realtime dispatcher.
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM outbox_events"
                + " WHERE published_at IS NULL AND destination IN ('REALTIME','ABLY')",
                Integer.class));
    }

    @Test
    void datingThreadNamesMembersOnlyByHandleInRealtime() {
        rt.setUsable(true);
        UUID conversation = messagingApi.ensureMatchConversation(u1, u2, matchedPair());
        UUID u1AsSeenByU2 = matchIdentities.handle(u2, u1);

        service.sendMessage(u1, conversation, "hello", null, null);
        service.markRead(u2, conversation, 1L);
        dispatcher.dispatch();
        assertDelivered(u2, "MESSAGE_CREATED",
                m -> u1AsSeenByU2.toString().equals(m.get("senderId")));
        assertDelivered(u1, "MESSAGE_CREATED",
                m -> u1.toString().equals(m.get("senderId")));
        assertDelivered(u1, "MESSAGE_READ",
                m -> matchIdentities.handle(u1, u2).toString().equals(m.get("readerId")));
        // Pseudonymised per recipient, so never one shared broadcast.
        assertTrue(deliveriesOf("MESSAGE_CREATED").stream().noneMatch(Delivery::broadcast));

        typing.publishTyping(u1, conversation, true);
        assertDelivered(u2, "TYPING_STARTED",
                m -> u1AsSeenByU2.toString().equals(m.get("userId")));

        presence.heartbeat(u1);
        assertEquals(java.util.Set.of(u2, u1AsSeenByU2).stream().map(UUID::toString)
                        .collect(java.util.stream.Collectors.toSet()),
                presence.conversationPresence(u2, conversation).keySet());
        assertEquals(Boolean.TRUE, presence.conversationPresence(u2, conversation)
                .get(u1AsSeenByU2.toString()));
        assertDelivered(u2, "PRESENCE_ONLINE",
                m -> u1AsSeenByU2.toString().equals(m.get("userId")));
        presence.goOffline(u1);

        // Nothing u2 received names u1 by their account.
        assertEquals(0, rt.count(channel(u2), null,
                m -> m.toString().contains(u1.toString())), () -> String.valueOf(rt.deliveries()));
    }

    @Test
    void closedMatchConsumesStaleMessagesButPublishesClosureInvalidation() {
        rt.setUsable(true);
        UUID matchId = matchedPair();
        UUID conversation = messagingApi.ensureMatchConversation(u1, u2, matchId);
        service.sendMessage(u1, conversation, "queued before unmatch", null, null);
        closeMatch(matchId);
        jdbc.update("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,"
                + "destination,payload,event_dedupe_key) VALUES('DIRECT_CONVERSATION',?,"
                + "'CONVERSATION_UPDATED','REALTIME',jsonb_build_object('conversationId',?::uuid,"
                + "'status','CLOSED'),?)", conversation, conversation,
                "test-closed:" + conversation);
        dispatcher.dispatch();
        assertNotDelivered(null, "MESSAGE_CREATED");
        assertDelivered(u1, "CONVERSATION_UPDATED");
        assertDelivered(u2, "CONVERSATION_UPDATED");
    }

    @Test
    void outboxDefaultsToRealtimeAndLegacyAblyRowsStillGoOut() {
        rt.setUsable(true);
        // A row written without a destination gets the new default.
        jdbc.update("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,"
                + "payload,event_dedupe_key) VALUES('USER',?,'NOTIFICATION_CREATED',"
                + "jsonb_build_object('notificationId','n-new'),?)", u1, "test-default:" + u1);
        assertEquals("REALTIME", jdbc.queryForObject("SELECT destination::text FROM outbox_events"
                + " WHERE event_dedupe_key=?", String.class, "test-default:" + u1));
        // A row an older instance queued under the legacy label during a rolling deploy.
        jdbc.update("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,"
                + "destination,payload,event_dedupe_key) VALUES('USER',?,'NOTIFICATION_CREATED',"
                + "'ABLY',jsonb_build_object('notificationId','n-legacy'),?)", u2,
                "test-legacy:" + u2);
        dispatcher.dispatch();
        assertDelivered(u1, "NOTIFICATION_CREATED", m -> "n-new".equals(m.get("notificationId")));
        assertDelivered(u2, "NOTIFICATION_CREATED", m -> "n-legacy".equals(m.get("notificationId")));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM outbox_events"
                + " WHERE published_at IS NULL", Integer.class));
    }

    // =================== token auth ===================

    /** Verifies the signature with the shared secret and returns the claims. */
    private static com.nimbusds.jwt.JWTClaimsSet verifiedClaims(String token) throws Exception {
        SignedJWT jwt = SignedJWT.parse(token);
        assertEquals(JWSAlgorithm.HS256, jwt.getHeader().getAlgorithm());
        assertTrue(jwt.verify(new MACVerifier(SECRET.getBytes(StandardCharsets.UTF_8))));
        return jwt.getJWTClaimsSet();
    }

    @Test
    void connectionTokenSubscribesCallerToOwnChannelOnly() throws Exception {
        rt.setUsable(true);
        Instant before = Instant.now();
        var t = tokens.connectionToken(u1);
        var claims = verifiedClaims(t.token());
        assertEquals(u1.toString(), claims.getSubject());
        // A server-side subscription to the caller's channel — nothing else,
        // no other user, no wildcard.
        assertEquals(List.of("user:" + u1), claims.getStringListClaim("channels"));
        assertEquals(Set.of("sub", "iat", "exp", "channels"), claims.getClaims().keySet());
        assertEquals(CLIENT_URL, t.url());
        assertEquals(claims.getExpirationTime().toInstant(), t.expiresAt());
        long ttl = Duration.between(before, t.expiresAt()).toSeconds();
        assertTrue(ttl >= 3598 && ttl <= 3600, "ttl " + ttl);
    }

    @Test
    void tokenEndpointReturnsServiceUnavailableWhenRealtimeNotConfigured() throws Exception {
        rt.setUsable(false);
        var e = assertThrows(ResponseStatusException.class,
                () -> tokens.connectionToken(u1));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, e.getStatusCode());
        assertEquals("REALTIME_UNAVAILABLE", e.getReason());
        mvc.perform(post("/api/v1/realtime/token").with(authentication(auth(u1))))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("REALTIME_UNAVAILABLE"));
    }

    @Test
    void tokenEndpointRequiresAuthentication() throws Exception {
        mvc.perform(post("/api/v1/realtime/token"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void tokenEndpointIssuesScopedTokenForActiveUser() throws Exception {
        rt.setUsable(true);
        String body = mvc.perform(post("/api/v1/realtime/token").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.url").value(CLIENT_URL))
                .andReturn().getResponse().getContentAsString();
        @SuppressWarnings("unchecked")
        Map<String, Object> json = new ObjectMapper().readValue(body, Map.class);
        assertEquals(Set.of("token", "url", "expiresAt"), json.keySet());
        var claims = verifiedClaims(String.valueOf(json.get("token")));
        assertEquals(u1.toString(), claims.getSubject());
        assertEquals(List.of("user:" + u1), claims.getStringListClaim("channels"));
        assertEquals(claims.getExpirationTime().toInstant(),
                Instant.parse(String.valueOf(json.get("expiresAt"))));
    }

    @Test
    void suspendedUserCannotObtainToken() {
        rt.setUsable(true);
        jdbc.update("UPDATE users SET account_status='SUSPENDED'"
                + " WHERE id=?", u1);
        var e = assertThrows(ResponseStatusException.class,
                () -> tokens.connectionToken(u1));
        assertEquals(HttpStatus.FORBIDDEN, e.getStatusCode());
        assertEquals("ACCOUNT_NOT_ACTIVE", e.getReason());
    }

    // =================== social notifications ===================

    private List<Map<String, Object>> notificationsOf(UUID recipient) {
        return jdbc.queryForList("SELECT type::text AS type,title,body,target_id,"
                + "actor_user_id,is_read FROM notifications WHERE recipient_user_id=?"
                + " ORDER BY created_at", recipient);
    }

    @Test
    void dmNotificationsCoalescePerUnreadEpisodeClearOnReadAndRespectMute() {
        allowAll(u2);
        var c = service.createConversation(u1, general(u2));
        service.sendMessage(u1, c.id(), "first", null, null);
        service.sendMessage(u1, c.id(), "second", null, null);   // same unread episode
        var rows = notificationsOf(u2);
        assertEquals(1, rows.size());
        assertEquals("DM_MESSAGE", rows.get(0).get("type"));
        assertEquals("first", rows.get(0).get("body"));
        assertEquals(c.id(), rows.get(0).get("target_id"));
        assertEquals(u1, rows.get(0).get("actor_user_id"));
        assertTrue(notificationsOf(u1).isEmpty());                 // never the sender

        service.markRead(u2, c.id(), null);                        // clears the episode
        assertEquals(Boolean.TRUE, notificationsOf(u2).get(0).get("is_read"));
        service.sendMessage(u1, c.id(), "third", null, null);      // new episode
        assertEquals(2, notificationsOf(u2).size());

        service.markRead(u2, c.id(), null);
        service.setMuted(u2, c.id(), 60);
        service.sendMessage(u1, c.id(), "muted", null, null);
        assertEquals(2, notificationsOf(u2).size());               // muted: no notification
    }

    @Test
    void messageRequestNotifiesRecipientOnceAndResponseClearsIt() {
        // Default privacy (INTERACTED_USERS) turns a stranger's DM into a request.
        var c = service.createConversation(u1, new CreateConversationCommand(
                "GENERAL", null, u2, null, null, "hello there", null));
        assertEquals("REQUESTED", c.status());
        var rows = notificationsOf(u2);
        assertEquals(1, rows.size());
        assertEquals("DM_REQUEST", rows.get(0).get("type"));
        assertEquals("hello there", rows.get(0).get("body"));
        // The schema allows exactly one opening message per pending request.
        assertThrows(ResponseStatusException.class,
                () -> service.sendMessage(u1, c.id(), "follow-up", null, null));
        assertEquals(1, notificationsOf(u2).size());
        UUID requestId = jdbc.queryForObject("SELECT id FROM message_requests"
                + " WHERE conversation_id=?", UUID.class, c.id());
        service.respondToRequest(u2, requestId, true);
        assertEquals(Boolean.TRUE, notificationsOf(u2).get(0).get("is_read"));
    }

    @Test
    void notificationPingReachesOnlyTheRecipientWithoutTheActorId() {
        rt.setUsable(true);
        allowAll(u2);
        var c = service.createConversation(u1, general(u2));
        service.sendMessage(u1, c.id(), "ping", null, null);
        dispatcher.dispatch();
        assertDelivered(u2, "NOTIFICATION_CREATED", m -> "DM_MESSAGE".equals(
                m.get("notificationType")) && m.get("notificationId") != null
                && !m.containsKey("actorUserId"));
        assertNotDelivered(u1, "NOTIFICATION_CREATED");
    }

    @Test
    void blockHidesPresenceInBothDirections() {
        allowAll(u2);
        var c = service.createConversation(u1, general(u2));
        presence.heartbeat(u1);
        presence.heartbeat(u2);
        assertEquals(Boolean.TRUE, presence.conversationPresence(u1, c.id()).get(u2.toString()));
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?)",
                u2, u1);
        assertEquals(Boolean.FALSE, presence.conversationPresence(u1, c.id()).get(u2.toString()));
        assertEquals(Boolean.FALSE, presence.conversationPresence(u2, c.id()).get(u1.toString()));
        assertTrue(service.acceptedConversationPartnerIds(u1).isEmpty());
        assertThrows(ResponseStatusException.class,
                () -> presence.conversationPresence(u3, c.id()));
        presence.goOffline(u1);
        presence.goOffline(u2);
    }

    @Test
    void rejectedMessagesNeverLeakDatabaseDetail() {
        allowAll(u2);
        var c = service.createConversation(u1, general(u2));
        var e = assertThrows(ResponseStatusException.class, () -> service.sendMessage(
                u1, c.id(), null, null, null, List.of(UUID.randomUUID())));
        assertEquals("ATTACHMENT_NOT_FOUND", e.getReason());
    }
}
