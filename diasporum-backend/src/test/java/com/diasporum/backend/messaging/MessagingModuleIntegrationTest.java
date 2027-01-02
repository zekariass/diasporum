package com.diasporum.backend.messaging;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.feed.internal.application.FeedService;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.messaging.internal.application.MessagingService;
import com.diasporum.backend.messaging.internal.application.MessagingService.ConversationView;
import com.diasporum.backend.messaging.internal.application.MessagingService.CreateConversationCommand;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import com.diasporum.backend.social.internal.application.SocialService;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Messaging module on real migrated PostgreSQL — v10.12 direct messaging. */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class MessagingModuleIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @Autowired MessagingService service;
    @Autowired MessagingApi api;
    @Autowired SocialService social;
    @Autowired CommunityService communityService;
    @Autowired FeedService feedService;
    @Autowired BusinessAccountsApi businesses;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID u1, u2, u3;
    private UUID community, category;

    private UUID user(String sub) {
        return IdentityTestSupport.provision(ctx, ISSUER, sub);
    }

    private static UsernamePasswordAuthenticationToken auth(UUID userId) {
        return new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(userId, UUID.randomUUID(),
                        userId + "@test.com", List.of()), null, List.of());
    }

    private static CreateConversationCommand general(UUID recipient,
            String initialMessage) {
        return new CreateConversationCommand("GENERAL", null, recipient, null,
                null, initialMessage, null);
    }

    @BeforeEach
    void clean() {
        jdbc.update("DELETE FROM business_listings WHERE slug='msg-test-kitchen'");
        // Help-metadata for published posts can't be hard-deleted; a
        // soft-deleted parent post unblocks the cascade from feed_posts.
        jdbc.update("UPDATE feed_posts SET deleted_at=now()"
                + " WHERE deleted_at IS NULL");
        for (String t : new String[]{"direct_messages", "message_requests",
                "direct_conversations", "outbox_events", "user_follows",
                "user_blocks", "user_mutes", "user_privacy_settings",
                "matchmaking_matches", "matchmaking_swipes",
                "matchmaking_profile_photos", "matchmaking_preferences",
                "matchmaking_profiles",
                "community_help_posts", "feed_posts", "community_memberships",
                "communities", "country_category_modules", "country_categories",
                "shops", "marketplace_sellers", "marketplace_country_settings",
                "external_identities", "profiles"}) {
            jdbc.update("DELETE FROM " + t);
        }
        // Business accounts can't be hard-deleted once memberships exist
        // (the member-audit trigger inserts a row referencing the account
        // mid-cascade) — close them so stale memberships go inactive.
        jdbc.update("UPDATE business_accounts SET status='CLOSED'"
                + " WHERE status<>'CLOSED'");
        jdbc.update("INSERT INTO countries(name,iso2,iso3) SELECT"
                + " 'Ethiopia','ET','ETH' WHERE NOT EXISTS"
                + " (SELECT 1 FROM countries WHERE iso2='ET')");
        jdbc.update("INSERT INTO countries(name,iso2,iso3) SELECT"
                + " 'Germany','DE','DEU' WHERE NOT EXISTS"
                + " (SELECT 1 FROM countries WHERE iso2='DE')");
        var origin = jdbc.queryForObject(
                "SELECT id FROM countries WHERE iso2='ET'", UUID.class);
        var dest = jdbc.queryForObject(
                "SELECT id FROM countries WHERE iso2='DE'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,"
                + "destination_country_id) VALUES('ET in DE','et-in-de',?,?)",
                origin, dest);
        community = jdbc.queryForObject("SELECT id FROM communities",
                UUID.class);
        jdbc.update("INSERT INTO country_categories(id,country_id,name,slug)"
                + " VALUES(gen_random_uuid(),?,'General','general')", dest);
        category = jdbc.queryForObject("SELECT id FROM country_categories",
                UUID.class);
        jdbc.update("INSERT INTO country_category_modules(category_id,"
                + "module_key) VALUES(?,'FEED'),(?,'COMMUNITY_HELP')",
                category, category);
        u1 = user("m1");
        u2 = user("m2");
        u3 = user("m3");
        for (UUID u : new UUID[]{u1, u2, u3}) {
            jdbc.update("UPDATE profiles SET origin_country_id=?,"
                    + " current_country_id=? WHERE id=?", origin, dest, u);
            communityService.join(u, community);
        }
        // default privacy rows (trigger-created in prod; created here as the
        // fixture wiped the table).
        jdbc.update("INSERT INTO user_privacy_settings(user_id)"
                + " SELECT id FROM profiles ON CONFLICT DO NOTHING");
    }

    private void setDmPermission(UUID user, String permission,
            boolean allowRequests) {
        jdbc.update("UPDATE user_privacy_settings SET dm_permission=?,"
                + " allow_message_requests=? WHERE user_id=?",
                permission, allowRequests, user);
    }

    // =================== GENERAL request/accept lifecycle ===================

    @Test
    void requestAcceptSendFlow() {
        // u2 default INTERACTED_USERS; u1 is a stranger → REQUESTED + request.
        var v = service.createConversation(u1, general(u2, "hi there"));
        assertEquals("REQUESTED", v.status());
        assertEquals("OUTGOING", v.pendingRequestDirection());
        assertNotEquals(null, v.pendingRequestId());
        assertEquals(1, v.lastMessageSeq());            // one initial message

        // Exactly one initial message while REQUESTED.
        assertThrows(ResponseStatusException.class,
                () -> service.sendMessage(u1, v.id(), "second", null, null));
        // Recipient cannot reply until accepted.
        assertThrows(ResponseStatusException.class,
                () -> service.sendMessage(u2, v.id(), "reply", null, null));

        // Recipient sees the incoming request; sender does not.
        var requests = service.incomingRequests(u2);
        assertEquals(1, requests.size());
        assertEquals("hi there", requests.get(0).initialMessage());
        assertEquals(0, service.incomingRequests(u1).size());

        service.respondToRequest(u2, requests.get(0).id(), true);
        var c = service.conversations(u1, null, 10, false).items().get(0);
        assertEquals("ACCEPTED", c.status());

        var m2 = service.sendMessage(u2, v.id(), "hello back", null, null);
        var m3 = service.sendMessage(u1, v.id(), "great", null, null);
        assertEquals(2, m2.sequenceNo());
        assertEquals(3, m3.sequenceNo());

        // u1 has one unread (u2's message; own message excluded).
        var unread = service.unreadCount(u1);
        assertEquals(1, unread.messages());
        service.markRead(u1, v.id(), null);
        assertEquals(0, service.unreadCount(u1).messages());

        // History newest-first with cursor pagination.
        var page = service.messages(u1, v.id(), null, 2);
        assertEquals(2, page.items().size());
        assertEquals(3, page.items().get(0).sequenceNo());
        var older = service.messages(u1, v.id(),
                Long.parseLong(page.nextCursor()), 2);
        assertEquals(1, older.items().size());
        assertNull(older.nextCursor());
    }

    @Test
    void declineBlocksConversation() {
        var v = service.createConversation(u1, general(u2, "please"));
        var req = service.incomingRequests(u2).get(0);
        service.respondToRequest(u2, req.id(), false);
        var c = service.conversations(u1, null, 10, false);
        assertEquals(0, c.items().size());              // DECLINED hidden
        assertThrows(ResponseStatusException.class,
                () -> service.sendMessage(u1, v.id(), "more", null, null));
        assertThrows(ResponseStatusException.class,
                () -> service.sendMessage(u2, v.id(), "more", null, null));
    }

    // =================== uniqueness / reuse ===================

    @Test
    void conversationReusedForSamePairAndContext() {
        var first = service.createConversation(u1, general(u2, "one"));
        var second = service.createConversation(u2, general(u1, null));
        assertEquals(first.id(), second.id());
        assertEquals(1, countConversations());
    }

    private int countConversations() {
        Integer n = jdbc.queryForObject(
                "SELECT count(*) FROM direct_conversations", Integer.class);
        return n == null ? 0 : n;
    }

    // =================== privacy policy ===================

    @Test
    void everyonePermissionStartsAccepted() {
        setDmPermission(u2, "EVERYONE", true);
        var v = service.createConversation(u1, general(u2, null));
        assertEquals("ACCEPTED", v.status());
        assertNull(v.pendingRequestId());
        var m = service.sendMessage(u1, v.id(), "direct", null, null);
        assertEquals(1, m.sequenceNo());
    }

    @Test
    void mutualFollowersDirectVsStrangerRequest() {
        setDmPermission(u3, "MUTUAL_FOLLOWERS", true);
        // one-way follow is not enough
        social.follow(u1, u3);
        var req = service.createConversation(u1, general(u3, "knock"));
        assertEquals("REQUESTED", req.status());
        // mutual follow → direct ACCEPTED (fresh pair so no REQUESTED reuse)
        social.follow(u2, u3);
        social.follow(u3, u2);
        var v = service.createConversation(u2, general(u3, "hi"));
        assertEquals("ACCEPTED", v.status());
    }

    @Test
    void communityMembersPermission() {
        setDmPermission(u2, "COMMUNITY_MEMBERS", true);
        var v = service.createConversation(u1, general(u2, "hi"));
        assertEquals("ACCEPTED", v.status());           // same community
    }

    @Test
    void aCommunitySharingNoCountryOpensNoDirectLine() {
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('Fiji','FJ','FJI'),"
                + "('Samoa','WS','WSM') ON CONFLICT(iso2) DO NOTHING");
        UUID stranger = user("m4");
        jdbc.update("UPDATE profiles SET origin_country_id=(SELECT id FROM countries WHERE iso2='FJ'),"
                + "current_country_id=(SELECT id FROM countries WHERE iso2='WS') WHERE id=?", stranger);
        jdbc.update("INSERT INTO user_privacy_settings(user_id) VALUES(?) ON CONFLICT DO NOTHING",
                stranger);
        communityService.join(stranger, community);     // anyone can join
        setDmPermission(u2, "COMMUNITY_MEMBERS", true);
        setDmPermission(stranger, "COMMUNITY_MEMBERS", true);

        assertEquals("REQUESTED",
                service.createConversation(stranger, general(u2, "hello")).status());
        assertEquals("REQUESTED",                       // and in the other direction
                service.createConversation(u1, general(stranger, "hello")).status());

        // Moving to the community's country is enough to count.
        jdbc.update("UPDATE profiles SET current_country_id=(SELECT id FROM countries WHERE iso2='DE')"
                + " WHERE id=?", stranger);
        setDmPermission(u3, "COMMUNITY_MEMBERS", true);
        assertEquals("ACCEPTED",
                service.createConversation(stranger, general(u3, "hello")).status());
    }

    @Test
    void nonePermissionRejects() {
        setDmPermission(u2, "NONE", true);
        assertThrows(ResponseStatusException.class,
                () -> service.createConversation(u1, general(u2, null)));
    }

    @Test
    void requestsDisabledRejectsRequest() {
        setDmPermission(u2, "INTERACTED_USERS", false);
        assertThrows(ResponseStatusException.class,
                () -> service.createConversation(u1, general(u2, null)));
    }

    // =================== blocks ===================

    @Test
    void blockPreventsCreationAndSending() {
        social.block(u2, u1);
        assertThrows(ResponseStatusException.class,
                () -> service.createConversation(u1, general(u2, null)));
        social.unblock(u2, u1);

        setDmPermission(u2, "EVERYONE", true);
        var v = service.createConversation(u1, general(u2, null));
        social.block(u1, u2);
        assertThrows(ResponseStatusException.class,
                () -> service.sendMessage(u1, v.id(), "x", null, null));
    }

    // =================== participant authorization ===================

    @Test
    void nonParticipantCannotAccess() {
        setDmPermission(u2, "EVERYONE", true);
        var v = service.createConversation(u1, general(u2, null));
        assertThrows(ResponseStatusException.class,
                () -> service.conversationDetail(u3, v.id()));
        assertThrows(ResponseStatusException.class,
                () -> service.messages(u3, v.id(), null, 10));
        assertThrows(ResponseStatusException.class,
                () -> service.sendMessage(u3, v.id(), "sneak", null, null));
        assertThrows(ResponseStatusException.class,
                () -> service.markRead(u3, v.id(), null));
        assertFalse(api.canAccess(u3, v.id()));
        assertTrue(api.canAccess(u1, v.id()));
    }

    @Test
    void strangerCannotRespondToRequest() {
        var v = service.createConversation(u1, general(u2, "hey"));
        var req = service.incomingRequests(u2).get(0);
        assertThrows(ResponseStatusException.class,
                () -> service.respondToRequest(u3, req.id(), true));
    }

    // =================== read cursor / unread ===================

    @Test
    void readCursorMonotonicAndClamped() {
        setDmPermission(u2, "EVERYONE", true);
        var v = service.createConversation(u1, general(u2, null));
        service.sendMessage(u1, v.id(), "a", null, null);
        service.sendMessage(u1, v.id(), "b", null, null);
        // beyond last seq → clamped to last_message_seq
        var r = service.markRead(u2, v.id(), 99L);
        assertEquals(2L, r.get("lastReadSeq"));
        // backwards → rejected by trigger → 400
        assertThrows(ResponseStatusException.class,
                () -> service.markRead(u2, v.id(), 1L));
        assertEquals(0, service.unreadCount(u2).messages());
    }

    // =================== idempotency / delete ===================

    @Test
    void clientMessageIdIsIdempotent() {
        setDmPermission(u2, "EVERYONE", true);
        var v = service.createConversation(u1, general(u2, null));
        var m1 = service.sendMessage(u1, v.id(), "hi", "cm-1", null);
        var m2 = service.sendMessage(u1, v.id(), "hi", "cm-1", null);
        assertEquals(m1.id(), m2.id());
        Integer n = jdbc.queryForObject(
                "SELECT count(*) FROM direct_messages WHERE conversation_id=?",
                Integer.class, v.id());
        assertEquals(1, n);
    }

    @Test
    void deleteOwnMessageUpdatesPreview() {
        setDmPermission(u2, "EVERYONE", true);
        var v = service.createConversation(u1, general(u2, null));
        var m = service.sendMessage(u1, v.id(), "secret", null, null);
        assertThrows(ResponseStatusException.class,
                () -> service.deleteMessage(u2, v.id(), m.id()));
        service.deleteMessage(u1, v.id(), m.id());
        var c = service.conversations(u1, null, 10, false).items().get(0);
        assertEquals("[Message removed]", c.lastMessagePreview());
        assertEquals(0, service.messages(u1, v.id(), null, 10).items().size());
    }

    // =================== module API (matchmaking path) ===================

    @Test
    void ensureAcceptedGeneralConversationBypassesRequest() {
        UUID id = api.ensureAcceptedGeneralConversation(u1, u2);
        assertEquals(id, api.ensureAcceptedGeneralConversation(u2, u1)); // reuse
        var c = service.conversations(u1, null, 10, false).items().get(0);
        assertEquals("ACCEPTED", c.status());
        var m = service.sendMessage(u2, id, "match!", null, null);
        assertEquals(1, m.sequenceNo());
    }

    // =================== context conversations ===================

    @Test
    void communityHelpPostContext() {
        var h = feedService.createHelpPost(u2, community, category,
                "REQUEST", "Need boxes", "moving next week", null);
        var postRow = (FeedService.PostRow) h.get("post");
        var cmd = new CreateConversationCommand("COMMUNITY_HELP_POST",
                postRow.id(), null, null, null, "I can help", null);
        var v = service.createConversation(u1, cmd);
        assertEquals("ACCEPTED", v.status());           // context → direct
        assertEquals(u2, v.other().userId());           // author resolved
        var m = service.messages(u2, v.id(), null, 5);
        assertEquals("I can help", m.items().get(0).body());
        // Author cannot start a conversation with themselves on their own post
        assertThrows(ResponseStatusException.class,
                () -> service.createConversation(u2, cmd));
        // Close the post → new conversations rejected, existing still sendable
        feedService.setHelpStatus(u2, postRow.id(), "CLOSED");
        assertThrows(ResponseStatusException.class,
                () -> service.createConversation(u3,
                        new CreateConversationCommand("COMMUNITY_HELP_POST",
                                postRow.id(), null, null, null, null, null)));
        service.sendMessage(u2, v.id(), "thanks", null, null);
    }

    @Test
    void unsupportedContextResourceRejected() {
        // PROPERTY_LISTING has no listings yet — the schema trigger validates
        // the resource; nonexistent target surfaces as a clean rejection.
        assertThrows(ResponseStatusException.class,
                () -> service.createConversation(u1,
                        new CreateConversationCommand("PROPERTY_LISTING",
                                UUID.randomUUID(), u2, null, null, null,
                                null)));
    }

    // =================== mailbox filter ===================

    /** Reciprocal LIKEs + eligible dating profiles → a MATCHED row whose
     * own dating thread is opened through the module API. */
    private UUID matchedPair(UUID a, UUID b, String genderA, String genderB) {
        for (var e : java.util.Map.of(a, genderA, b, genderB).entrySet()) {
            jdbc.update("UPDATE profiles SET date_of_birth='1990-01-01',"
                    + "age_eligibility_confirmed_at=now() WHERE id=?", e.getKey());
            jdbc.update("UPDATE user_privacy_settings"
                    + " SET allow_matchmaking_discovery=true WHERE user_id=?",
                    e.getKey());
            jdbc.update("INSERT INTO matchmaking_profiles(user_id,gender_key,status)"
                    + " VALUES(?,?,'DRAFT')", e.getKey(), e.getValue());
            // Preferences must exist before the profile may go ACTIVE.
            jdbc.update("INSERT INTO matchmaking_preferences(user_id) VALUES(?)",
                    e.getKey());
            UUID media = UUID.randomUUID();
            jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,"
                    + "object_key,purpose,mime_type,status,uploaded_at)"
                    + " VALUES(?,?,'test',?,'MATCHMAKING_PROFILE_PHOTO',"
                    + "'image/png','READY',now())",
                    media, e.getKey(), "mm-photo/" + media);
            jdbc.update("INSERT INTO matchmaking_profile_photos(user_id,media_id,"
                    + "is_primary) VALUES(?,?,true)", e.getKey(), media);
            jdbc.update("UPDATE matchmaking_profiles SET status='ACTIVE'"
                    + " WHERE user_id=?", e.getKey());
        }
        jdbc.update("INSERT INTO matchmaking_swipes(swiper_user_id,target_user_id,action)"
                + " VALUES(?,?,'LIKE'),(?,?,'LIKE')", a, b, b, a);
        UUID matchId = jdbc.queryForObject(
                "INSERT INTO matchmaking_matches(user_a_id,user_b_id)"
                + " VALUES(least(?::uuid,?::uuid),greatest(?::uuid,?::uuid)) RETURNING id",
                UUID.class, a, b, a, b);
        api.ensureMatchConversation(a, b, matchId);
        return matchId;
    }

    @Test
    void mailboxFilterSeparatesDatingAndContextFromDirect() {
        // DIRECT — ordinary GENERAL thread between u1 and u2
        service.createConversation(u1, general(u2, "hey"));
        service.createConversation(u2,
                general(u1, null));             // reuse → canonical pair
        // COMMUNITY — help-post context thread between u3 and author u2
        var h = feedService.createHelpPost(u2, community, category,
                "REQUEST", "Need boxes", "moving next week", null);
        var postRow = (FeedService.PostRow) h.get("post");
        var communityConv = service.createConversation(u3,
                new CreateConversationCommand("COMMUNITY_HELP_POST",
                        postRow.id(), null, null, null, "I can help", null));
        // DATING — the match of u1 and u3 has its own thread
        matchedPair(u1, u3, "FEMALE", "MALE");

        // u1's full inbox: the direct thread + the match thread.
        assertEquals(2, service.conversations(u1, null, 10, false)
                .items().size());

        var dating = service.conversations(u1, null, 10, false, null,
                MessagingService.MailboxFilter.of("DATING", null));
        assertEquals(1, dating.items().size());
        // The other side of a dating thread is a pseudonym, never the member.
        var match = dating.items().get(0).other();
        assertNotEquals(u3, match.userId());
        assertEquals("MATCHMAKING_MATCH", match.publicProfileType());
        assertNotNull(match.avatarKey());

        // Main inbox excludes dating — the direct thread remains.
        var main = service.conversations(u1, null, 10, false, null,
                MessagingService.MailboxFilter.of(null, "DATING"));
        assertEquals(1, main.items().size());
        assertEquals(u2, main.items().get(0).other().userId());

        // u3's context thread is reachable through its own mailbox.
        var communityOnly = service.conversations(u3, null, 10, false, null,
                MessagingService.MailboxFilter.of("COMMUNITY", null));
        assertEquals(1, communityOnly.items().size());
        assertEquals(communityConv.id(), communityOnly.items().get(0).id());

        // Unread counts scope the same way — both u3 messages land in the
        // COMMUNITY mailbox and nowhere else.
        service.sendMessage(u3, communityConv.id(), "still need boxes?",
                null, null);
        assertEquals(2, service.unreadCount(u2,
                MessagingService.MailboxFilter.of("COMMUNITY", null)).messages());
        assertEquals(0, service.unreadCount(u2,
                MessagingService.MailboxFilter.of("DATING", null)).messages());
    }

    @Test
    void mailboxParamsReachTheServiceAndRejectUnknownNames() throws Exception {
        service.createConversation(u1, general(u2, "hey"));
        service.createConversation(u2, general(u1, null));
        matchedPair(u1, u3, "FEMALE", "MALE");
        var asU1 = authentication(auth(u1));

        mvc.perform(get("/api/v1/conversations").with(asU1)
                        .param("mailbox", "dating"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/v1/conversations").with(asU1)
                        .param("excludeMailbox", "DATING"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/v1/conversations").with(asU1)
                        .param("mailbox", "NOPE"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_MAILBOX"));
        mvc.perform(get("/api/v1/conversations/unread-count").with(asU1)
                        .param("excludeMailbox", "DATING"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(0));
    }

    // =================== inbox sections (Social / Marketplace) ===================

    private UUID businessProfileConversation(UUID customer, UUID owner) {
        UUID country = jdbc.queryForObject(
                "SELECT id FROM countries WHERE iso2='DE'", UUID.class);
        UUID listing = jdbc.queryForObject("INSERT INTO business_listings("
                + "country_id,owner_user_id,name,slug,description,status)"
                + " VALUES(?,?,'Habesha Kitchen','msg-test-kitchen','Home cooking',"
                + "'PUBLISHED') RETURNING id", UUID.class, country, owner);
        return service.createConversation(customer,
                new CreateConversationCommand("BUSINESS_PROFILE", listing, owner,
                        null, null, "Do you cater?", null)).id();
    }

    @Test
    void sectionsSplitSocialFromMarketplaceWithLabelsAndCounts() {
        setDmPermission(u2, "EVERYONE", true);
        // SOCIAL: direct chat, dating chat, community help chat.
        var direct = service.createConversation(u1, general(u2, "hey"));
        UUID matchId = matchedPair(u1, u3, "FEMALE", "MALE");
        UUID datingConv = jdbc.queryForObject("SELECT id FROM direct_conversations"
                + " WHERE matchmaking_match_id=?", UUID.class, matchId);
        service.sendMessage(u3, datingConv, "hi match", null, null);
        var help = feedService.createHelpPost(u2, community, category,
                "REQUEST", "Need boxes", "moving next week", null);
        var postRow = (FeedService.PostRow) help.get("post");
        var helpConv = service.createConversation(u1,
                new CreateConversationCommand("COMMUNITY_HELP_POST", postRow.id(),
                        null, null, null, "I can help", null));
        // MARKETPLACE: u1 enquires about u2's business listing.
        UUID bizConv = businessProfileConversation(u1, u2);
        service.sendMessage(u2, bizConv, "yes we cater", null, null);
        service.sendMessage(u2, bizConv, "any date works", null, null);

        var social = service.conversations(u1, null, 20, false, null,
                MessagingService.MailboxFilter.of(null, null, "SOCIAL")).items();
        var market = service.conversations(u1, null, 20, false, null,
                MessagingService.MailboxFilter.of(null, null, "marketplace")).items();
        assertEquals(java.util.Set.of(direct.id(), datingConv, helpConv.id()),
                social.stream().map(ConversationView::id)
                        .collect(java.util.stream.Collectors.toSet()));
        assertTrue(social.stream().allMatch(c -> "SOCIAL".equals(c.section())
                && c.marketplaceKind() == null));
        assertEquals(1, market.size());
        var row = market.get(0);
        assertEquals(bizConv, row.id());
        assertEquals("MARKETPLACE", row.section());
        assertEquals("BUSINESS", row.marketplaceKind());
        assertEquals("Habesha Kitchen", row.contextTitle());
        assertEquals(2, row.unreadCount());

        // Per-section unread: dating message counts for SOCIAL, business for MARKETPLACE.
        assertEquals(0, service.unreadCount(u1,
                MessagingService.MailboxFilter.of(null, "DATING", "SOCIAL")).total());
        assertEquals(2, service.unreadCount(u1,
                MessagingService.MailboxFilter.of(null, null, "MARKETPLACE")).messages());
        assertEquals(1, service.unreadCount(u1,
                MessagingService.MailboxFilter.of(null, null, "SOCIAL")).messages());
        // Tab-bar total (everything but dating) = social-without-dating + marketplace.
        var all = service.unreadCount(u1,
                MessagingService.MailboxFilter.of(null, "DATING", null)).total();
        var tabs = service.unreadCount(u1,
                MessagingService.MailboxFilter.of(null, "DATING", "SOCIAL")).total()
                + service.unreadCount(u1,
                MessagingService.MailboxFilter.of(null, "DATING", "MARKETPLACE")).total();
        assertEquals(all, tabs);
    }

    @Test
    void sectionParamReachesRestAndRejectsUnknownValues() throws Exception {
        setDmPermission(u2, "EVERYONE", true);
        service.createConversation(u1, general(u2, "hey"));
        businessProfileConversation(u1, u2);
        var asU1 = authentication(auth(u1));

        mvc.perform(get("/api/v1/conversations").with(asU1).param("section", "SOCIAL"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].section").value("SOCIAL"))
                .andExpect(jsonPath("$.items[0].marketplaceKind").doesNotExist());
        mvc.perform(get("/api/v1/conversations").with(asU1).param("section", "marketplace"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].section").value("MARKETPLACE"))
                .andExpect(jsonPath("$.items[0].marketplaceKind").value("BUSINESS"))
                .andExpect(jsonPath("$.items[0].contextTitle").value("Habesha Kitchen"));
        // Without the param the list is unchanged (older app builds).
        mvc.perform(get("/api/v1/conversations").with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2));
        mvc.perform(get("/api/v1/conversations").with(asU1).param("section", "NOPE"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_SECTION"));
        mvc.perform(get("/api/v1/conversations/unread-count").with(asU1)
                        .param("section", "MARKETPLACE"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/message-requests").with(asU1)
                        .param("section", "MARKETPLACE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void incomingRequestsBelongToTheSocialSection() {
        var req = service.createConversation(u1, general(u2, "hi there"));
        assertEquals("REQUESTED", req.status());
        assertEquals("SOCIAL", req.section());
        assertEquals(1, service.incomingRequests(u2, null,
                MessagingService.MailboxFilter.of(null, null, "SOCIAL")).size());
        assertEquals(0, service.incomingRequests(u2, null,
                MessagingService.MailboxFilter.of(null, null, "MARKETPLACE")).size());
        assertEquals(1, service.unreadCount(u2,
                MessagingService.MailboxFilter.of(null, null, "SOCIAL")).pendingRequests());
        assertEquals(0, service.unreadCount(u2,
                MessagingService.MailboxFilter.of(null, null, "MARKETPLACE")).pendingRequests());
    }

    @Test
    void archivedConversationsDoNotInflateTheUnreadBadge() {
        setDmPermission(u2, "EVERYONE", true);
        var v = service.createConversation(u1, general(u2, "hey"));
        assertEquals(1, service.unreadCount(u2).messages());
        service.setArchived(u2, v.id(), true);
        // Archived threads are hidden from the list, so they must not light the badge.
        assertEquals(0, service.unreadCount(u2).messages());
        service.setArchived(u2, v.id(), false);
        assertEquals(1, service.unreadCount(u2).messages());
    }

    @Test
    void contextCardsResolveInOneBatchForEveryContextType() {
        var resolver = ctx.getBean(
                com.diasporum.backend.messaging.internal.application.ConversationIdentityResolver.class);
        // Random ids: every per-type query must be valid SQL and report "gone".
        for (String type : new String[]{"PROPERTY_LISTING", "VEHICLE_LISTING",
                "BUSINESS_PROFILE", "EVENT", "JOB_LISTING", "SERVICE_REQUEST",
                "COMMUNITY_HELP_POST", "SHOP", "SHOP_PRODUCT", "SHOP_ORDER"}) {
            var card = resolver.contextSummary(type, UUID.randomUUID());
            assertFalse(card.available(), type);
        }
        assertNull(resolver.contextSummary("GENERAL", null));
        assertNull(resolver.contextSummary("SPARE_BAG_CONTACT", UUID.randomUUID()));
    }

    // =================== business participants ===================

    private UUID makeBusiness(UUID creator, String name) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO business_accounts(id,account_name,"
                + "created_by_user_id,updated_by_user_id) VALUES(?,?,?,?)",
                id, name, creator, creator);
        return id;
    }

    @Test
    void userToBusinessConversation() {
        UUID biz = makeBusiness(u1, "Test Shop");
        assertTrue(businesses.isActiveMember(u1, biz));

        // u2 (stranger) contacts the business → ACCEPTED (businesses have no
        // personal dm_permission).
        var v = service.createConversation(u2,
                new CreateConversationCommand("GENERAL", null, null, biz,
                        null, "do you deliver?", null));
        assertEquals("ACCEPTED", v.status());
        assertTrue(v.other().business());
        assertEquals(biz, v.other().businessAccountId());
        assertEquals("Test Shop", v.other().displayName());

        // Owner u1 sees it in the business inbox and replies AS the business.
        var inbox = service.conversations(u1, null, 10, false);
        assertEquals(1, inbox.items().size());
        assertEquals("do you deliver?", inbox.items().get(0).lastMessagePreview());
        var reply = service.sendMessage(u1, v.id(), "yes we do", null, null);
        assertEquals(biz, reply.senderBusinessAccountId());
        assertEquals(u1, reply.senderId());

        // u2 sees one unread (the business reply).
        assertEquals(1, service.unreadCount(u2).messages());
    }

    @Test
    void businessActingSideAndRevokedMember() {
        // u3 owns the business; u1 is an accepted EDITOR (any active member
        // may act — revoking an EDITOR keeps the OWNER invariant intact).
        UUID biz = makeBusiness(u3, "Biz Co");
        jdbc.update("INSERT INTO business_account_members(business_account_id,"
                + "user_id,role_key,accepted_at) VALUES(?,?,'EDITOR',now())",
                biz, u1);
        setDmPermission(u2, "EVERYONE", true);

        // u1 acts as the business and messages u2 directly.
        var v = service.createConversation(u1,
                new CreateConversationCommand("GENERAL", null, u2, null, biz,
                        null, null));
        assertEquals("ACCEPTED", v.status());
        var m = service.sendMessage(u1, v.id(), "biz says hi", null, null);
        assertEquals(biz, m.senderBusinessAccountId());

        // A non-member cannot act as the business.
        UUID outsider = user("m4");
        assertThrows(ResponseStatusException.class,
                () -> service.createConversation(outsider,
                        new CreateConversationCommand("GENERAL", null, u2, null,
                                biz, null, null)));

        // Revoke u1's membership → loses access, history retained for u2.
        jdbc.update("UPDATE business_account_members SET revoked_at=now()"
                + " WHERE business_account_id=? AND user_id=?", biz, u1);
        assertThrows(ResponseStatusException.class,
                () -> service.sendMessage(u1, v.id(), "still here?", null,
                        null));
        assertFalse(api.canAccess(u1, v.id()));
        assertTrue(api.canAccess(u2, v.id()));
    }

    @Test
    void businessReplyShowsBusinessIdentityNotStaff() {
        // u1 owns the business; u2 is the customer. The reply must appear to
        // u2 as sent BY the business - never the owner personally.
        UUID biz = makeBusiness(u1, "Habesha Fashion");
        var v = service.createConversation(u2,
                new CreateConversationCommand("GENERAL", null, null, biz,
                        null, "is size M available?", null));
        var reply = service.sendMessage(u1, v.id(), "yes it is", null, null);
        // senderId is the side's canonical representative, not a raw actor;
        // the send-response itself discloses the actor to the sender.
        assertEquals(u1, reply.senderId());          // u1 is also the rep
        assertEquals(u1, reply.actorUserId());
        assertEquals("Habesha Fashion", reply.senderDisplayName());
        assertEquals("OWNER", reply.actorRole());

        var page = service.messages(u2, v.id(), null, 10);
        var m = page.items().get(0);
        assertEquals("Habesha Fashion", m.senderDisplayName());
        assertEquals(biz, m.senderBusinessAccountId());
        assertEquals(u1, m.senderId());              // canonical rep, not staff
        assertNull(m.actorUserId());                 // hidden from customer
        assertNull(m.actorDisplayName());
        assertNull(m.actorRole());

        // The rep-masking matters once a NON-owner member replies.
        jdbc.update("INSERT INTO business_account_members(business_account_id,"
                + "user_id,role_key,accepted_at) VALUES(?,?,'EDITOR',now())",
                biz, u3);
        var staffReply = service.sendMessage(u3, v.id(), "staff reply",
                null, null);
        assertEquals(u1, staffReply.senderId());      // rep stays the owner
        assertEquals(u3, staffReply.actorUserId());   // sender knows self
        assertEquals("EDITOR", staffReply.actorRole());
        var forCustomer = service.messages(u2, v.id(), null, 10)
                .items().get(0);
        assertEquals(u1, forCustomer.senderId());     // customer sees rep only
        assertNull(forCustomer.actorUserId());
        assertNull(forCustomer.actorDisplayName());

        // A fellow member DOES see which colleague wrote it.
        var forOwner = service.messages(u1, v.id(), null, 10)
                .items().get(0);
        assertEquals(u3, forOwner.actorUserId());
        assertEquals("EDITOR", forOwner.actorRole());
        assertNotEquals(null, forOwner.actorDisplayName());
    }

    @Test
    void staffAttributionVisibleToCustomerOnlyWhenEnabled() {
        UUID biz = makeBusiness(u1, "Attributed Biz");
        var v = service.createConversation(u2,
                new CreateConversationCommand("GENERAL", null, null, biz,
                        null, "hello", null));
        service.sendMessage(u1, v.id(), "reply", null, null);
        var hidden = service.messages(u2, v.id(), null, 10).items().get(0);
        assertNull(hidden.actorDisplayName());        // default: disabled

        jdbc.update("UPDATE business_accounts SET show_staff_identity=true"
                + " WHERE id=?", biz);
        var shown = service.messages(u2, v.id(), null, 10).items().get(0);
        assertEquals("OWNER", shown.actorRole());
        assertNotEquals(null, shown.actorDisplayName());
        assertNull(shown.actorUserId());              // id stays internal
        assertEquals("Attributed Biz", shown.senderDisplayName());
    }

    @Test
    void businessRoleWithoutMessagingCannotStaffInbox() {
        // BILLING_MANAGER is a member but has no messaging capability: they
        // cannot send as the business, see its inbox, or read its threads.
        UUID biz = makeBusiness(u1, "Billing Corp");
        jdbc.update("INSERT INTO business_account_members(business_account_id,"
                + "user_id,role_key,accepted_at)"
                + " VALUES(?,?,'BILLING_MANAGER',now())", biz, u3);
        setDmPermission(u2, "EVERYONE", true);
        var v = service.createConversation(u2,
                new CreateConversationCommand("GENERAL", null, null, biz,
                        null, "hi", null));

        assertFalse(businesses.canMessageAs(u3, biz));
        assertTrue(businesses.canMessageAs(u1, biz));
        assertThrows(ResponseStatusException.class,
                () -> service.createConversation(u3,
                        new CreateConversationCommand("GENERAL", null, u2,
                                null, biz, null, null)));
        assertThrows(ResponseStatusException.class,
                () -> service.sendMessage(u3, v.id(), "books?", null, null));
        assertThrows(ResponseStatusException.class,
                () -> service.messages(u3, v.id(), null, 10));
        assertThrows(ResponseStatusException.class,
                () -> service.conversations(u3, null, 10, false, biz));
        assertFalse(api.canAccess(u3, v.id()));
        assertEquals(0, service.conversations(u3, null, 10, false)
                .items().size());
    }

    @Test
    void businessInboxFilterScopesToOneAccount() {
        UUID biz = makeBusiness(u1, "Inbox Biz");
        UUID other = makeBusiness(u1, "Other Biz");
        service.createConversation(u2,
                new CreateConversationCommand("GENERAL", null, null, biz,
                        null, "one", null));
        service.createConversation(u3,
                new CreateConversationCommand("GENERAL", null, null, other,
                        null, "two", null));

        var filtered = service.conversations(u1, null, 10, false, biz);
        assertEquals(1, filtered.items().size());
        assertEquals(biz, filtered.items().get(0).self().businessAccountId());
        assertEquals("Inbox Biz", filtered.items().get(0).self().displayName());
        // The customer's personal identity is what the business sees.
        assertEquals(u2, filtered.items().get(0).other().userId());
        assertFalse(filtered.items().get(0).other().business());

        // Unfiltered inbox shows both business conversations.
        assertEquals(2, service.conversations(u1, null, 10, false)
                .items().size());
    }

    @Test
    void businessToBusinessShowsBothIdentities() {
        UUID buyer = makeBusiness(u1, "Buyer Ltd");
        UUID seller = makeBusiness(u3, "Seller GmbH");
        var v = service.createConversation(u1,
                new CreateConversationCommand("GENERAL", null, null, seller,
                        buyer, "wholesale?", null));
        assertEquals("Buyer Ltd", v.self().displayName());
        assertEquals("Seller GmbH", v.other().displayName());
        var m = service.sendMessage(u1, v.id(), "bulk order?", null, null);
        assertEquals(buyer, m.senderBusinessAccountId());

        var sellerView = service.conversations(u3, null, 10, false, seller)
                .items().get(0);
        assertEquals("Buyer Ltd", sellerView.other().displayName());
        // u3's messages() view sees u1 as actor (member side) — buyer's side.
        var msg = service.messages(u3, v.id(), null, 10).items().get(0);
        assertEquals("Buyer Ltd", msg.senderDisplayName());
        assertNull(msg.actorUserId());                // buyer's staff hidden
        assertNull(msg.actorDisplayName());
        // But the buyer's own staff DO see the actor internally.
        var own = service.messages(u1, v.id(), null, 10).items().get(0);
        assertEquals(u1, own.actorUserId());
        assertEquals("OWNER", own.actorRole());
    }

    // =================== archive / mute ===================

    @Test
    void archiveAndMute() {
        setDmPermission(u2, "EVERYONE", true);
        var v = service.createConversation(u1, general(u2, null));
        service.setArchived(u1, v.id(), true);
        assertEquals(0, service.conversations(u1, null, 10, false)
                .items().size());
        assertEquals(1, service.conversations(u1, null, 10, true)
                .items().size());
        service.setArchived(u1, v.id(), false);
        assertEquals(1, service.conversations(u1, null, 10, false)
                .items().size());
        service.setMuted(u1, v.id(), 60);
        var c = service.conversations(u1, null, 10, false).items().get(0);
        assertNotEquals(null, c.mutedUntil());
        service.setMuted(u1, v.id(), null);
        c = service.conversations(u1, null, 10, false).items().get(0);
        assertNull(c.mutedUntil());

        // It also counts for someone who has no state in the conversation yet, and the
        // conversation itself says so, to them only.
        jdbc.update("DELETE FROM direct_conversation_participants WHERE conversation_id=?", v.id());
        service.setArchived(u2, v.id(), true);
        service.setMuted(u2, v.id(), 60);
        assertEquals(0, service.conversations(u2, null, 10, false).items().size());
        var opened = (ConversationView) service.conversationDetail(u2, v.id()).get("conversation");
        assertNotEquals(null, opened.archivedAt());
        assertNotEquals(null, opened.mutedUntil());
        var theirs = (ConversationView) service.conversationDetail(u1, v.id()).get("conversation");
        assertNull(theirs.archivedAt());
        assertNull(theirs.mutedUntil());
    }

    // =================== HTTP surface ===================

    @Test
    void httpEndpoints() throws Exception {
        setDmPermission(u2, "EVERYONE", true);
        var asU1 = authentication(auth(u1));
        var asU2 = authentication(auth(u2));

        var body = mvc.perform(post("/api/v1/conversations").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"recipientUserId\":\"" + u2 + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACCEPTED"))
                .andReturn().getResponse().getContentAsString();
        String id = com.jayway.jsonpath.JsonPath.read(body, "$.id");

        mvc.perform(post("/api/v1/conversations/" + id + "/messages")
                        .with(asU1).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"hello\",\"clientMessageId\":\"c1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sequenceNo").value(1));
        // idempotent replay
        mvc.perform(post("/api/v1/conversations/" + id + "/messages")
                        .with(asU1).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"hello\",\"clientMessageId\":\"c1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sequenceNo").value(1));

        mvc.perform(get("/api/v1/conversations/" + id + "/messages")
                        .with(asU2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].body").value("hello"));
        mvc.perform(get("/api/v1/conversations/unread-count").with(asU2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1));
        mvc.perform(post("/api/v1/conversations/" + id + "/read")
                        .with(asU2))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/conversations/unread-count").with(asU2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(0));

        // unauthenticated → 401
        mvc.perform(get("/api/v1/conversations"))
                .andExpect(status().isUnauthorized());
        // non-participant → 404
        mvc.perform(get("/api/v1/conversations/" + id)
                        .with(authentication(auth(u3))))
                .andExpect(status().isNotFound());
    }

    @Test
    void pendingRequestDirectionAndUnreadCount() {
        var v = service.createConversation(u1, general(u2, "req msg"));
        // recipient inbox badge counts the pending request
        assertEquals(1, service.unreadCount(u2).pendingRequests());
        assertEquals(0, service.unreadCount(u1).pendingRequests());
        var c2 = service.conversations(u2, null, 10, false).items().get(0);
        assertEquals("INCOMING", c2.pendingRequestDirection());
        var c1 = service.conversations(u1, null, 10, false).items().get(0);
        assertEquals("OUTGOING", c1.pendingRequestDirection());
    }

    // ============ shop context: individual seller identity ============

    /**
     * An INDIVIDUAL marketplace seller's conversation side is a personal
     * endpoint (owner_user_id, no business account). The public surface must
     * still be the shop — never the owner's profile name.
     */
    @Test
    void individualSellerShowsAsShopName() {
        UUID market = jdbc.queryForObject(
                "SELECT id FROM countries WHERE iso2='DE'", UUID.class);
        jdbc.update("INSERT INTO marketplace_country_settings(country_id,"
                + "market_status,buyer_checkout_enabled,"
                + "seller_onboarding_enabled,shipping_enabled,tax_enabled,"
                + "default_currency,supported_currencies)"
                + " VALUES(?,'ACTIVE',true,true,true,true,'USD',ARRAY['USD'])",
                market);
        UUID sellerId = UUID.randomUUID();
        jdbc.update("INSERT INTO marketplace_sellers(id,seller_type,"
                + "owner_user_id,legal_country_id,legal_name,display_name,"
                + "status,verification_status) VALUES(?,'INDIVIDUAL',?,?,"
                + "'Adwa Trading','Adwa Crafts','ACTIVE','VERIFIED')",
                sellerId, u3, market);
        UUID shopId = UUID.randomUUID();
        jdbc.update("INSERT INTO shops(id,seller_id,primary_market_country_id,"
                + "name,slug,status) VALUES(?,?,?,'Adwa Crafts',?,'ACTIVE')",
                shopId, sellerId, market,
                "adwa-" + shopId.toString().substring(0, 8));

        // The buyer sees the shop surface, not the owner's personal name.
        var conv = service.createConversation(u1,
                new CreateConversationCommand("SHOP", shopId, null, null, null,
                        "do you ship?", null));
        assertEquals("ACCEPTED", conv.status());
        assertEquals("Adwa Crafts", conv.other().displayName());
        assertTrue(conv.other().business());
        assertEquals("SHOP", conv.other().publicProfileType());
        assertEquals(shopId, conv.other().publicProfileId());

        // The owner's replies are attributed to the shop, not their profile.
        service.sendMessage(u3, conv.id(), "yes, every friday", null, null);
        var page = service.messages(u1, conv.id(), null, 10);
        var ownerMsg = page.items().stream()
                .filter(m -> "yes, every friday".equals(m.body()))
                .findFirst().orElseThrow();
        assertEquals("Adwa Crafts", ownerMsg.senderDisplayName());
        var buyerMsg = page.items().stream()
                .filter(m -> "do you ship?".equals(m.body()))
                .findFirst().orElseThrow();
        assertNotEquals("Adwa Crafts", buyerMsg.senderDisplayName());

        // On the seller's own view, self renders as the shop while the
        // customer keeps their personal name.
        var detail = service.conversationDetail(u3, conv.id());
        var sellerView = (ConversationView) detail.get("conversation");
        assertEquals("Adwa Crafts", sellerView.self().displayName());
        assertTrue(sellerView.self().business());
        assertNotEquals("Adwa Crafts", sellerView.other().displayName());
        assertFalse(sellerView.other().business());
    }

    /** The dashboard's inbox: what people write about your own things, never what you write to other sellers. */
    @Test
    void theSellerSideInboxLeavesOutChatsWhereThePersonIsTheCustomer() throws Exception {
        setDmPermission(u2, "EVERYONE", true);
        UUID enquiry = businessProfileConversation(u1, u2); // u1 asks about u2's directory profile
        service.createConversation(u1, general(u2, "hey")); // and chats with them as a person
        service.sendMessage(u2, enquiry, "yes we cater", null, null);
        service.sendMessage(u1, enquiry, "great", null, null);

        mvc.perform(get("/api/v1/conversations?sellerSide=true").with(authentication(auth(u2))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(enquiry.toString()))
                .andExpect(jsonPath("$.items[0].unreadCount").value(2));
        mvc.perform(get("/api/v1/conversations?sellerSide=true").with(authentication(auth(u1))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(get("/api/v1/conversations/unread-count?sellerSide=true").with(authentication(auth(u2))))
                .andExpect(jsonPath("$.messages").value(2));
        mvc.perform(get("/api/v1/conversations/unread-count?sellerSide=true").with(authentication(auth(u1))))
                .andExpect(jsonPath("$.messages").value(0));

        mvc.perform(get("/api/v1/conversations/reports/daily?days=7").with(authentication(auth(u2))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.conversations.total").value(1))
                .andExpect(jsonPath("$.conversations.byDay.length()").value(7))
                .andExpect(jsonPath("$.mailboxes.length()").value(1))
                .andExpect(jsonPath("$.mailboxes[0].mailbox").value("BUSINESS"));
        mvc.perform(get("/api/v1/conversations/reports/daily?days=7").with(authentication(auth(u1))))
                .andExpect(jsonPath("$.conversations.total").value(0));

        // Archived ones have a list of their own.
        service.setArchived(u2, enquiry, true);
        mvc.perform(get("/api/v1/conversations?sellerSide=true").with(authentication(auth(u2))))
                .andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(get("/api/v1/conversations?sellerSide=true&archivedOnly=true").with(authentication(auth(u2))))
                .andExpect(jsonPath("$.items.length()").value(1));
    }

    @Test
    void unreadCountsAndReportsCanBeScopedToOneBusiness() throws Exception {
        UUID biz = makeBusiness(u1, "Scoped Biz");
        UUID other = makeBusiness(u1, "Another Biz");
        service.createConversation(u2, new CreateConversationCommand("GENERAL", null, null, biz, null, "one", null));
        service.createConversation(u3, new CreateConversationCommand("GENERAL", null, null, other, null, "two", null));
        service.createConversation(u3, new CreateConversationCommand("GENERAL", null, null, biz, null, null, null));

        mvc.perform(get("/api/v1/conversations/unread-count?businessAccountId=" + biz).with(authentication(auth(u1))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(1));
        // The one nothing was written in isn't counted.
        mvc.perform(get("/api/v1/conversations/reports/daily?businessAccountId=" + biz).with(authentication(auth(u1))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.conversations.total").value(1))
                .andExpect(jsonPath("$.mailboxes[0].mailbox").value("DIRECT"));
        for (String path : List.of("unread-count", "reports/daily")) {
            mvc.perform(get("/api/v1/conversations/" + path + "?businessAccountId=" + biz)
                    .with(authentication(auth(u2)))).andExpect(status().isNotFound());
        }
    }
}
