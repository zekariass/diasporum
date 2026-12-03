package com.diasporum.backend.social;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import java.util.List;
import java.util.UUID;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.social.internal.application.SocialService;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Social module on real migrated PostgreSQL: follows and durable friendships
 * remain independent, including during block and matchmaking workflows. */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class SocialModuleIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @Autowired SocialApi api;
    @Autowired com.diasporum.backend.notifications.NotificationsApi notifications;
    @Autowired SocialService social;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID u1, u2, u3;

    private UUID user(String sub) {
        return IdentityTestSupport.provision(ctx, ISSUER, sub);
    }

    @BeforeEach
    void clean() {
        for (String t : new String[]{"notifications", "outbox_events", "friendships",
                "user_follows", "user_blocks",
                "user_mutes", "user_privacy_settings",
                "external_identities", "profiles"}) {
            jdbc.update("DELETE FROM " + t);
        }
        u1 = user("s1");
        u2 = user("s2");
        u3 = user("s3");
    }

    @Test
    void followLifecycleAndDuplicateAndSelf() {
        social.follow(u1, u2);
        assertTrue(api.isFollowing(u1, u2));
        assertFalse(api.isFollowing(u2, u1));
        social.follow(u1, u2);                    // duplicate → idempotent
        assertEquals(1, social.followers(u2, 0, 10).size());
        assertThrows(ResponseStatusException.class, () -> social.follow(u1, u1));
        social.unfollow(u1, u2);
        assertFalse(api.isFollowing(u1, u2));
    }

    @Test
    void mutualFollowAndRelationshipView() {
        social.follow(u1, u2);
        social.follow(u2, u1);
        var r = api.relationship(u1, u2);
        assertTrue(r.following() && r.followedBy() && r.mutual());
        assertFalse(r.friends());                   // mutual follow is not friendship
    }

    @Test
    void followRespectsBlockAndPrivacy() {
        social.follow(u1, u2);
        social.block(u2, u1);                     // block severs follow edges
        assertFalse(api.isFollowing(u1, u2));
        assertThrows(ResponseStatusException.class, () -> social.follow(u1, u2));
        assertFalse(api.canInteract(u1, u2));
        social.unblock(u2, u1);
        jdbc.update("UPDATE user_privacy_settings SET allow_followers=false"
                + " WHERE user_id=?", u3);
        assertThrows(ResponseStatusException.class, () -> social.follow(u1, u3));
    }

    @Test
    void missingPrivacyRowFallsBackToSchemaDefault() {
        jdbc.update("DELETE FROM user_privacy_settings WHERE user_id=?", u2);
        social.follow(u1, u2);                    // allow_followers DEFAULT true
        assertTrue(api.isFollowing(u1, u2));
    }

    @Test
    void friendshipDirectAndMatchmaking() {
        social.follow(u1, u2);
        social.follow(u2, u1);
        assertFalse(api.isFriend(u1, u2));         // reciprocal follows stay separate
        api.establishMatchmakingFriendship(u1, u3);
        api.establishMatchmakingFriendship(u1, u3);   // idempotent
        assertTrue(api.isFriend(u1, u3));
        assertTrue(api.isFriend(u3, u1));         // unordered
        assertTrue(api.friendIds(u1).contains(u3));
        Integer edges = jdbc.queryForObject(
                "SELECT count(*) FROM user_follows WHERE (follower_user_id=?::uuid"
                        + " AND followed_user_id=?::uuid) OR (follower_user_id=?::uuid"
                        + " AND followed_user_id=?::uuid)",
                Integer.class, u1, u3, u3, u1);
        assertEquals(0, edges);                   // no follow side effects
        Integer friendships = jdbc.queryForObject(
                "SELECT count(*) FROM friendships WHERE user_a_id=least(?::uuid,?::uuid)"
                        + " AND user_b_id=greatest(?::uuid,?::uuid)",
                Integer.class, u1, u3, u1, u3);
        assertEquals(1, friendships);
    }

    @Test
    void blockRestrictionsHistoryAndBlockerNotRevealed() {
        social.follow(u1, u2);
        social.follow(u2, u1);                     // mutual connection
        api.establishMatchmakingFriendship(u1, u2);
        social.block(u1, u2);                      // severs follows and friendship
        assertTrue(api.isBlockedByMe(u1, u2));
        assertFalse(api.isBlockedByMe(u2, u1));   // blocked user cannot learn of the block
        assertFalse(api.relationship(u2, u1).blockedByMe());
        assertFalse(api.canInteract(u2, u1));     // but enforcement still applies
        assertTrue(social.blocked(u1, 0, 10).contains(u2));
        assertFalse(api.isFriend(u1, u2));         // mutual connection dissolved
        social.unblock(u1, u2);
        assertFalse(api.isBlockedByMe(u1, u2));
        assertTrue(api.canInteract(u1, u2));
    }

    @Test
    void paginationAndNonexistentTarget() {
        for (int i = 0; i < 3; i++) {
            social.follow(u1, user("page" + i));
        }
        assertEquals(2, social.following(u1, 0, 2).size());
        assertEquals(1, social.following(u1, 1, 2).size());
        assertThrows(ResponseStatusException.class,
                () -> social.follow(u1, UUID.randomUUID()));
    }

    @Test
    void httpEndpointsResolveActorFromJwt() throws Exception {
        var asU1 = authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(u1, UUID.randomUUID(), "s1@test.com", List.of()), null, List.of()));
        mvc.perform(post("/api/v1/social/follows/" + u2).with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.following").value(true));
        assertTrue(api.isFollowing(u1, u2));
        mvc.perform(get("/api/v1/social/relationship/" + u2).with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.following").value(true));
        mvc.perform(post("/api/v1/social/follows/" + u1).with(asU1))
                .andExpect(status().isBadRequest());          // self-follow
        mvc.perform(post("/api/v1/social/follows/" + UUID.randomUUID()).with(asU1))
                .andExpect(status().isNotFound());
        mvc.perform(delete("/api/v1/social/follows/" + u2).with(asU1))
                .andExpect(status().isOk());
        assertFalse(api.isFollowing(u1, u2));
        mvc.perform(post("/api/v1/social/follows/" + u2))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void countsAndFollowerListSummaries() throws Exception {
        social.follow(u1, u2);
        social.follow(u3, u2);
        assertEquals(2, api.followerCount(u2));
        assertEquals(1, api.followingCount(u1));
        social.follow(u1, u3);
        social.follow(u3, u1);                     // reciprocal → mutual connection only
        assertEquals(0, api.friendCount(u1));
        api.establishMatchmakingFriendship(u1, u3);
        assertEquals(1, api.friendCount(u1));
        var asU2 = authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(u2, UUID.randomUUID(), "s2@test.com", List.of()), null, List.of()));
        mvc.perform(get("/api/v1/social/followers").with(asU2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.items[0].id").exists())
                .andExpect(jsonPath("$.items[0].accountStatus").value("ACTIVE"));
    }

    @Test
    void concurrentMatchmakingFriendshipConvergesToOneConnection() throws Exception {
        var pool = java.util.concurrent.Executors.newFixedThreadPool(4);
        var latch = new java.util.concurrent.CountDownLatch(1);
        var futures = java.util.stream.IntStream.range(0, 4)
                .mapToObj(i -> pool.submit(() -> {
                    latch.await();
                    api.establishMatchmakingFriendship(u1, u2);
                    return null;
                })).toList();
        latch.countDown();
        for (var f : futures) {
            f.get();
        }
        pool.shutdown();
        Integer n = jdbc.queryForObject(
                "SELECT count(*) FROM friendships WHERE user_a_id=least(?::uuid,?::uuid)"
                        + " AND user_b_id=greatest(?::uuid,?::uuid)",
                Integer.class, u1, u2, u1, u2);
        assertEquals(1, n);                       // race-safe: exactly one connection
        assertTrue(api.isFriend(u1, u2));
    }

    @Test
    void newFollowNotifiesTargetOnceThroughNotificationsApi() {
        social.follow(u1, u2);
        social.follow(u1, u2);                    // duplicate: no second notification
        social.unfollow(u1, u2);
        social.follow(u1, u2);                    // refollow: deduped per pair
        assertEquals(java.util.List.of("FOLLOW"), jdbc.queryForList("SELECT type::text"
                + " FROM notifications WHERE recipient_user_id=?", String.class, u2));
        assertEquals(u1, jdbc.queryForObject("SELECT target_id FROM notifications"
                + " WHERE recipient_user_id=?", UUID.class, u2));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM notifications"
                + " WHERE recipient_user_id=?", Integer.class, u1));
    }

    private static org.springframework.test.web.servlet.request.RequestPostProcessor as(UUID u) {
        return authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(
                u, UUID.randomUUID(), u + "@test.com", List.of()), null, List.of()));
    }

    @Test
    void batchedRelationshipsMatchSingleLookupsAndDropViewer() throws Exception {
        social.follow(u1, u2);
        social.follow(u2, u1);
        social.follow(u3, u1);
        social.block(u1, u3);                     // severs u3 -> u1
        var map = api.relationships(u1, List.of(u2, u3, u1, u2));
        assertEquals(2, map.size());              // viewer and duplicate dropped
        assertEquals(api.relationship(u1, u2), map.get(u2));
        assertTrue(map.get(u2).mutual());
        assertTrue(map.get(u3).blockedByMe());
        assertFalse(map.get(u3).followedBy());
        // Blocked-BY is never disclosed: u3 sees plain no-edges for u1.
        assertEquals(new SocialApi.RelationshipView(false, false, false, false, false),
                api.relationships(u3, List.of(u1)).get(u1));
        mvc.perform(get("/api/v1/social/relationships").param("ids", u2 + "," + u3).with(as(u1)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items['" + u2 + "'].mutual").value(true))
                .andExpect(jsonPath("$.items['" + u3 + "'].blockedByMe").value(true));
        var tooMany = String.join(",", java.util.stream.Stream.generate(UUID::randomUUID)
                .limit(101).map(UUID::toString).toList());
        mvc.perform(get("/api/v1/social/relationships").param("ids", tooMany).with(as(u1)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("TOO_MANY_IDS"));
    }

    @Test
    void profileViewHidesTargetsThatBlockedTheViewer() throws Exception {
        social.follow(u2, u1);
        mvc.perform(get("/api/v1/social/profiles/" + u1).with(as(u2)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.id").value(u1.toString()))
                .andExpect(jsonPath("$.followerCount").value(1))
                .andExpect(jsonPath("$.relationship.following").value(true));
        social.block(u1, u2);
        mvc.perform(get("/api/v1/social/profiles/" + u1).with(as(u2)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("USER_NOT_FOUND"));
        // The blocker still sees the card so they can unblock.
        mvc.perform(get("/api/v1/social/profiles/" + u2).with(as(u1)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.relationship.blockedByMe").value(true));
        mvc.perform(get("/api/v1/social/profiles/" + UUID.randomUUID()).with(as(u1)))
                .andExpect(status().isNotFound());
    }

    @Test
    void suggestionsRankFollowersThenFriendsOfFollowsAndSkipBlocks() throws Exception {
        UUID u4 = user("s4");
        UUID u5 = user("s5");
        social.follow(u1, u2);                    // u1 follows u2
        social.follow(u2, u3);                    // u2 follows u3 -> suggest u3 (1 mutual)
        social.follow(u4, u1);                    // u4 follows u1, not followed back
        social.follow(u2, u5);
        social.block(u5, u1);                     // blocked by u5: never suggested
        var items = social.suggestions(u1, 10);
        assertEquals(List.of(u4, u3), items.stream().map(i -> i.profile().id()).toList());
        assertTrue(items.get(0).followsYou());
        assertEquals(1, items.get(1).mutualCount());
        mvc.perform(get("/api/v1/social/suggestions").with(as(u1)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].profile.id").value(u4.toString()))
                .andExpect(jsonPath("$.items[0].followsYou").value(true));
    }

    @Test
    void notificationInboxListsReadsAndHidesBlockedActors() throws Exception {
        social.follow(u1, u2);
        social.follow(u3, u2);
        mvc.perform(get("/api/v1/notifications/unread-count").with(as(u2)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.unread").value(2));
        // Realtime badge ping enqueued for the recipient only.
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM outbox_events WHERE"
                + " event_type='NOTIFICATION_CREATED' AND aggregate_id=?", Integer.class, u2));
        var first = mvc.perform(get("/api/v1/notifications").param("size", "1").with(as(u2)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].type").value("FOLLOW"))
                .andExpect(jsonPath("$.items[0].read").value(false))
                .andExpect(jsonPath("$.nextCursor").isNotEmpty())
                .andReturn().getResponse().getContentAsString();
        String cursor = first.replaceAll(".*\"nextCursor\":\"([^\"]+)\".*", "$1");
        String id = first.replaceAll(".*\"id\":\"([^\"]+)\".*", "$1");
        mvc.perform(get("/api/v1/notifications").param("cursor", cursor).with(as(u2)))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.nextCursor").doesNotExist());
        mvc.perform(post("/api/v1/notifications/" + id + "/read").with(as(u1)))
                .andExpect(status().isNotFound());   // not the recipient
        mvc.perform(post("/api/v1/notifications/" + id + "/read").with(as(u2)))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/notifications/unread-count").with(as(u2)))
                .andExpect(jsonPath("$.unread").value(1));
        social.block(u2, u1);                     // hides u1's (still unread) follow
        mvc.perform(get("/api/v1/notifications").with(as(u2)))
                .andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/v1/notifications/unread-count").with(as(u2)))
                .andExpect(jsonPath("$.unread").value(0));
        social.unblock(u2, u1);
        mvc.perform(post("/api/v1/notifications/read-all").with(as(u2)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.updated").value(1));
        mvc.perform(get("/api/v1/notifications").param("cursor", "garbage").with(as(u2)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_CURSOR"));
        // A blocked pair never produces a new notification at all.
        social.block(u1, u3);
        notifications.notifyFrom(u3, u1, "FOLLOW", "t", "b", "USER", u3, "blocked-pair");
        notifications.notifyFrom(u1, u1, "FOLLOW", "t", "b", "USER", u1, "self");
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM notifications"
                + " WHERE recipient_user_id=?", Integer.class, u1));
    }
}
