package com.diasporum.backend.feed;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import com.diasporum.backend.moderation.internal.application.ModerationQueueService;
import com.diasporum.backend.moderation.internal.application.ModerationQueueService.ActionCommand;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.feed.internal.application.FeedService;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.media.internal.infrastructure.integration.storage.StorageClient;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Feed module on real migrated PostgreSQL. */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class FeedModuleIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @TestConfiguration
    static class FakeStorage {
        @Bean
        @Primary
        StorageClient storageClient() {
            var objects = new ConcurrentHashMap<String, StorageClient.ObjectMeta>();
            var bytes = new ConcurrentHashMap<String, byte[]>();
            return new StorageClient() {
                public String presignPut(String k, String ct, java.time.Duration t) {
                    objects.put(k, new StorageClient.ObjectMeta(1024, ct));
                    return "https://r2.test/put/" + k;
                }
                public String presignGet(String k, java.time.Duration t) {
                    return "https://r2.test/get/" + k;
                }
                public java.util.Optional<StorageClient.ObjectMeta> head(String k) {
                    return java.util.Optional.ofNullable(objects.get(k));
                }
                public java.util.Optional<byte[]> get(String k) {
                    return java.util.Optional.ofNullable(bytes.get(k));
                }
                public void put(String k, byte[] data, String contentType) {
                    bytes.put(k, data);
                    objects.put(k, new StorageClient.ObjectMeta(data.length, contentType));
                }
                public void delete(String k) {
                    objects.remove(k);
                    bytes.remove(k);
                }
            };
        }
    }

    @Autowired ModerationQueueService queue;
    @Autowired FeedService service;
    @Autowired FeedApi api;
    @Autowired CommunityService communityService;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID user(String sub) {
        return IdentityTestSupport.provision(ctx, ISSUER, sub);
    }

    private UUID origin, community, category;
    private UUID u1, u2;

    @BeforeEach
    void setup() {
        // feed_posts first — polls/options/votes/comments/reactions/help/
        // media/saves/shares all cascade from it (vote-withdrawal trigger
        // would otherwise block direct vote deletes).
        for (String t : new String[]{"idempotency_keys", "user_follows", "user_blocks",
                "feed_posts", "feed_tags", "media_objects", "user_content_views",
                "moderation_actions", "reports", "user_mutes", "billing_usage_records", "billing_subscriptions", "community_memberships", "external_identities",
                "profiles", "communities", "country_categories", "airports", "countries"}) {
            jdbc.update("DELETE FROM " + t);
        }
        // Reset the targeting entitlements this test class toggles on the FREE
        // plan — these rows are global catalog data, not covered by the
        // per-test DELETEs above, so leaving one test's enable() in place
        // would leak into later tests regardless of execution order.
        jdbc.update("UPDATE billing_plan_entitlements SET enabled=false"
                + " WHERE feature_id IN (SELECT id FROM billing_features"
                + " WHERE feature_key IN ('TARGET_ALL_SAME_ORIGIN_COMMUNITIES',"
                + "'TARGET_ALL_SAME_CURRENT_COUNTRY_COMMUNITIES',"
                + "'POST_IN_SAME_ORIGIN_COMMUNITY','POST_IN_DIFF_ORIGIN_COMMUNITY'))");
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES"
                + "('Ethiopia','ET','ETH'),('Germany','DE','DEU')");
        origin = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='ET'",
                UUID.class);
        var dest = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='DE'",
                UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,"
                + "destination_country_id) VALUES('ET in DE','et-in-de',?,?)",
                origin, dest);
        community = jdbc.queryForObject("SELECT id FROM communities", UUID.class);
        jdbc.update("INSERT INTO country_categories(id,country_id,name,slug)"
                + " VALUES(gen_random_uuid(),?,'General','general')", dest);
        category = jdbc.queryForObject("SELECT id FROM country_categories",
                UUID.class);
        jdbc.update("INSERT INTO country_category_modules(category_id,module_key)"
                + " VALUES(?,'FEED'),(?,'COMMUNITY_HELP'),(?,'EVENT')",
                category, category, category);
        u1 = user("f1");
        u2 = user("f2");
        for (UUID u : new UUID[]{u1, u2}) {
            jdbc.update("UPDATE profiles SET origin_country_id=?,"
                    + " current_country_id=? WHERE id=?", origin, dest, u);
            communityService.join(u, community);
        }
    }

    private UUID makePost(UUID author, String type) {
        return service.createPost(author, community, type, "t", "body", null,
                "COMMUNITY", category, null).id();
    }

    @Test
    void createAndReadPost() {
        UUID id = makePost(u1, "GENERAL");
        var p = service.getPost(u1, id);
        assertEquals("GENERAL", p.postType());
        assertEquals(u1, p.authorId());
        assertEquals("PUBLISHED", p.status());
        assertTrue(api.post(id).isPresent());
    }

    @Test
    void postWithoutCategoryIsAllowed() {
        var p = service.createPost(u1, community, "GENERAL", "t", "body", null,
                "COMMUNITY", null, null);
        assertNull(p.categoryId());
        assertEquals("PUBLISHED", p.status());
    }

    @Test
    void generalPostAcceptsDocumentMedia() {
        UUID mediaId = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,"
                        + "object_key,purpose,status,mime_type)"
                        + " VALUES(?,?,?,?,'DOCUMENT','READY','application/pdf')",
                mediaId, u1, "test", "documents/" + mediaId);

        UUID postId = service.createPost(u1, community, "GENERAL", "Document",
                "See the attached document", null, "COMMUNITY", category,
                List.of(mediaId)).id();

        assertEquals(List.of(mediaId), service.mediaIds(postId));
    }

    @Test
    void announcementRequiresModerator() {
        assertThrows(ResponseStatusException.class,
                () -> makePost(u1, "ANNOUNCEMENT"));         // u1 is MEMBER
        jdbc.update("UPDATE community_memberships SET role='MODERATOR'"
                + " WHERE user_id=?", u1);
        assertEquals("ANNOUNCEMENT",
                service.getPost(u1, makePost(u1, "ANNOUNCEMENT")).postType());
    }

    @Test
    void editDeleteAuthorOnly() {
        UUID id = makePost(u1, "GENERAL");
        service.updatePost(u1, id, "new title", "new body", null);
        assertEquals("new title", service.getPost(u1, id).title());
        assertThrows(ResponseStatusException.class,
                () -> service.updatePost(u2, id, "x", "y", null));
        assertThrows(ResponseStatusException.class,
                () -> service.deletePost(u2, id));
        service.deletePost(u1, id);
        assertThrows(ResponseStatusException.class, () -> service.getPost(u1, id));
    }

    @Test
    void reactionsAndSaves() {
        UUID id = makePost(u1, "GENERAL");
        service.react(u2, id, "LIKE");
        service.react(u2, id, "LOVE");                   // change, not dup
        assertEquals(1, api.reactionCount(id));
        service.unreact(u2, id);
        assertEquals(0, api.reactionCount(id));
        assertThrows(ResponseStatusException.class,
                () -> service.react(u2, id, "NOPE"));
        service.save(u2, id);
        service.save(u2, id);                            // idempotent
        service.unsave(u2, id);
    }

    @Test
    void commentsWithCountsAndPermissions() {
        UUID id = makePost(u1, "GENERAL");
        var c = service.comment(u2, id, null, "first!");
        service.comment(u1, id, c.id(), "reply");
        assertEquals(2, api.commentCount(id));
        service.updateComment(u2, c.id(), "edited");
        assertThrows(ResponseStatusException.class,        // not comment author
                () -> service.deleteComment(u1, c.id()));
        var page = service.comments(u1, id, null, 20);
        assertEquals(2, page.items().size());
        service.deleteComment(u2, c.id());
        assertEquals(1, api.commentCount(id));
    }

    @Test
    void communityHelpLifecycle() {
        var h = service.createHelpPost(u1, community, category, "REQUEST",
                "Need help", "moving boxes", null, null,
                List.of("VisaAdvice"));
        var post = (FeedService.PostRow) h.get("post");
        assertEquals("COMMUNITY_HELP", post.postType());
        assertEquals("OPEN", h.get("helpStatus"));
        assertEquals(List.of("VisaAdvice"),
                service.postDetail(u1, post.id()).tags());
        service.setHelpStatus(u1, post.id(), "RESOLVED");
        assertEquals("RESOLVED", service.helpStatus(post.id()).get("helpStatus"));
        assertThrows(ResponseStatusException.class,        // terminal
                () -> service.setHelpStatus(u1, post.id(), "OPEN"));
        assertThrows(ResponseStatusException.class,        // not author
                () -> service.setHelpStatus(u2, post.id(), "CLOSED"));
    }

    @Test
    void pollsCreateVoteResults() {
        var created = service.createPoll(u1, community, category, "Q?",
                List.of("Yes", "No"), null);
        assertEquals("POLL", service.getPost(u1, created.postId()).postType());
        var poll = service.poll(created.postId(), u2);
        assertEquals(2, poll.options().size());
        UUID optId = poll.options().get(0).id();
        service.vote(u2, optId, false);
        assertEquals(1, service.poll(created.postId(), u2).myVotes().size());
        var switched = service.vote(u2, poll.options().get(1).id(), false);
        assertEquals(List.of(poll.options().get(1).id()), switched.myVotes());
        assertEquals(1L, switched.totalVotes());
    }

    @Test
    void communityFeedRanksUnviewedFirst() {
        UUID a = makePost(u1, "GENERAL");
        UUID b = makePost(u1, "GENERAL");
        service.recordView(u2, "FEED_POST", a);           // a viewed
        var page = service.communityFeed(u2, community, null, null, null, 10);
        assertEquals(2, page.items().size());
        assertEquals("FEED_POST:" + b, page.items().get(0).itemId());  // unviewed 1st
        assertEquals("FEED_POST:" + a, page.items().get(1).itemId());
        assertFalse(page.items().get(0).viewed());
        assertTrue(page.items().get(1).viewed());
    }

    private void publishedHoursAgo(UUID post, int hours) {
        // A trigger keeps the original publish time on update.
        jdbc.execute("ALTER TABLE feed_posts DISABLE TRIGGER USER");
        jdbc.update("UPDATE feed_posts SET published_at=now()"
                + " - make_interval(hours => ?) WHERE id=?", hours, post);
        jdbc.execute("ALTER TABLE feed_posts ENABLE TRIGGER USER");
    }

    private List<String> forYouIds(int pageSize) {
        var ids = new ArrayList<String>();
        String cursor = null;
        do {
            var page = service.communityFeed(u2, community, "FOR_YOU", null,
                    cursor, pageSize);
            page.items().forEach(i -> ids.add(i.itemId()));
            cursor = page.nextCursor();
        } while (cursor != null && ids.size() < 50);
        return ids;
    }

    @Test
    void forYouRanksFollowedThenDiscussedThenNewest() {
        UUID u3 = user("feed-ranked-author");
        jdbc.update("UPDATE profiles SET origin_country_id=?,"
                + " current_country_id=(SELECT current_country_id FROM profiles"
                + " WHERE id=?) WHERE id=?", origin, u1, u3);
        communityService.join(u3, community);
        UUID quiet = makePost(u1, "GENERAL");
        UUID liked = makePost(u1, "GENERAL");
        UUID followed = makePost(u3, "GENERAL");
        UUID followedOld = makePost(u3, "GENERAL");
        UUID own = makePost(u2, "GENERAL");
        publishedHoursAgo(own, 1);
        publishedHoursAgo(quiet, 2);
        publishedHoursAgo(liked, 5);
        publishedHoursAgo(followed, 10);
        publishedHoursAgo(followedOld, 24 * 30);
        socialFollow(u2, u3);
        service.react(u2, liked, "LIKE");

        var expected = List.of("FEED_POST:" + own, "FEED_POST:" + followed,
                "FEED_POST:" + liked, "FEED_POST:" + quiet,
                "FEED_POST:" + followedOld);
        assertEquals(expected, forYouIds(20));
        assertEquals(expected, forYouIds(1), "paging keeps the ranked order");
        assertEquals(List.of("FEED_POST:" + own, "FEED_POST:" + quiet,
                        "FEED_POST:" + liked, "FEED_POST:" + followed,
                        "FEED_POST:" + followedOld),
                service.communityFeed(u2, community, "LATEST", null, null, 20)
                        .items().stream().map(FeedService.FeedItem::itemId)
                        .toList(), "Latest stays newest first");
    }

    @Test
    void followingFeedFiltersAndBlocks() {
        socialFollow(u2, u1);
        makePost(u1, "GENERAL");
        var page = service.followingFeed(u2, null, 10);
        assertEquals(1, page.items().size());
        blockUser(u2, u1);
        assertEquals(0, service.followingFeed(u2, null, 10).items().size());
    }

    @Test
    void authorFeedPagesOneAuthorAndHonoursBlocks() throws Exception {
        UUID first = makePost(u1, "GENERAL");
        UUID second = makePost(u1, "GENERAL");
        makePost(u2, "GENERAL");                  // another author: never included
        var page = service.authorFeed(u2, u1, null, 1);
        assertEquals(List.of("FEED_POST:" + second),
                page.items().stream().map(i -> i.itemId()).toList());
        assertNotNull(page.nextCursor());
        var rest = service.authorFeed(u2, u1, page.nextCursor(), 1);
        assertEquals("FEED_POST:" + first, rest.items().get(0).itemId());
        var asU2 = authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(u2, UUID.randomUUID(), "f2@test.com", List.of()),
                null, List.of()));
        mvc.perform(get("/api/v1/feed/authors/" + u1 + "/posts").with(asU2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2));
        blockUser(u1, u2);                        // either direction hides everything
        assertEquals(0, service.authorFeed(u2, u1, null, 10).items().size());
        assertEquals(2, service.authorFeed(u1, u1, null, 10).items().size());
    }

    @Test
    void firstReactionNotifiesTheAuthorOncePerActor() {
        jdbc.update("DELETE FROM notifications WHERE recipient_user_id IN (?,?)", u1, u2);
        UUID post = makePost(u1, "GENERAL");
        service.react(u2, post, "LIKE");
        service.react(u2, post, "LOVE");          // switching reaction: no new notification
        service.unreact(u2, post);
        service.react(u2, post, "LIKE");          // re-react: deduped per (post, actor)
        service.react(u1, post, "LIKE");          // own post: never notifies
        var rows = jdbc.queryForList("SELECT type::text AS type,title,actor_user_id,target_id"
                + " FROM notifications WHERE recipient_user_id=?", u1);
        assertEquals(1, rows.size());
        assertEquals("REACTION", rows.get(0).get("type"));
        assertTrue(String.valueOf(rows.get(0).get("title")).endsWith(" liked your post"));
        assertEquals(u2, rows.get(0).get("actor_user_id"));
        assertEquals(post, rows.get(0).get("target_id"));
    }

    @Test
    void communityFeedFiltersHelpAndPollPosts() throws Exception {
        UUID general = makePost(u1, "GENERAL");
        UUID poll = service.createPoll(u1, community, category, "Q?",
                List.of("Yes", "No"), null).postId();
        UUID help = ((FeedService.PostRow) service.createHelpPost(u1, community,
                category, "REQUEST", "Need help", "moving boxes", null, null,
                List.of()).get("post")).id();
        java.util.function.Function<String, List<String>> ids = type ->
                service.communityFeed(u2, community, "LATEST", null, null, type,
                        null, 20).items().stream().map(i -> i.itemId()).toList();
        assertEquals(List.of("FEED_POST:" + poll), ids.apply("POLL"));
        assertEquals(List.of("FEED_POST:" + help), ids.apply("community_help"));
        assertTrue(ids.apply(null).containsAll(List.of("FEED_POST:" + general,
                "FEED_POST:" + poll, "FEED_POST:" + help)));
        assertEquals("INVALID_POST_TYPE", reason(() -> service.communityFeed(u2,
                community, "LATEST", null, null, "REEL", null, 20)));
        var asU2 = authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(u2, UUID.randomUUID(), "f2@test.com", List.of()),
                null, List.of()));
        mvc.perform(get("/api/v1/feed/community?communityId=" + community
                        + "&postType=POLL").with(asU2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].contentType").value("POLL"));
    }

    @Test
    void allCommunitiesFeedMergesMembershipsAndNamesEachSource() throws Exception {
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('France','FR','FRA')");
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " SELECT 'ET in FR','et-in-fr',?,id FROM countries WHERE iso2='FR'", origin);
        UUID french = jdbc.queryForObject("SELECT id FROM communities WHERE slug='et-in-fr'",
                UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " SELECT 'FR in FR','fr-in-fr',id,id FROM countries WHERE iso2='FR'");
        UUID notJoined = jdbc.queryForObject("SELECT id FROM communities WHERE slug='fr-in-fr'",
                UUID.class);
        communityService.join(u1, french);
        communityService.join(u2, french);
        UUID home = makePost(u1, "GENERAL");
        UUID abroad = makePost(u1, "GENERAL");
        move(abroad, french);
        UUID elsewhere = makePost(u1, "GENERAL");
        move(elsewhere, notJoined);

        var page = service.allCommunitiesFeed(u2, "LATEST", null, 20);

        assertEquals(List.of("FEED_POST:" + abroad, "FEED_POST:" + home),
                page.items().stream().map(i -> i.itemId()).toList());
        assertEquals(java.util.Map.of("id", french, "name", "ET in FR"),
                page.items().get(0).payload().get("viaCommunity"));
        // A single community's feed carries no source label.
        assertNull(service.communityFeed(u2, community, "LATEST", null, null, 20)
                .items().get(0).payload().get("viaCommunity"));
        // Keyset paging crosses community boundaries.
        var first = service.allCommunitiesFeed(u2, "LATEST", null, 1);
        assertEquals("FEED_POST:" + home, service.allCommunitiesFeed(u2, "LATEST",
                first.nextCursor(), 1).items().get(0).itemId());
        // Leaving takes that community's posts out.
        communityService.leave(u2, french);
        assertEquals(1, service.allCommunitiesFeed(u2, "LATEST", null, 20).items().size());
        assertTrue(service.allCommunitiesFeed(user("f9"), null, null, 20).items().isEmpty());

        var asU2 = authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(u2, UUID.randomUUID(), "f2@test.com", List.of()),
                null, List.of()));
        mvc.perform(get("/api/v1/feed/all-communities").with(asU2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].payload.viaCommunity.name").value("ET in DE"));
    }

    /** Re-homes a post, as if it had been written in that community. */
    private void move(UUID postId, UUID communityId) {
        jdbc.update("UPDATE feed_posts p SET community_id=c.id, category_id=NULL,"
                + " country_id=c.destination_country_id FROM communities c"
                + " WHERE c.id=? AND p.id=?", communityId, postId);
    }

    @Test
    void communityFeedRequiresMembership() {
        UUID outsider = user("f3");
        assertThrows(ResponseStatusException.class,
                () -> service.communityFeed(outsider, community, null, null,
                        null, 10));
    }

    @Test
    void httpPublicationReplayReturnsOriginalResponseAndRollbackLeavesNoSuccessRecord()
            throws Exception {
        var asU1 = authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(u1, UUID.randomUUID(), "f1@test.com", List.of()),
                null, List.of()));
        String postRequest = "{\"communityId\":\"" + community
                + "\",\"postType\":\"GENERAL\",\"categoryId\":\"" + category
                + "\",\"body\":\"retry me\",\"idempotencyKey\":\"feed-retry-post\"}";
        var first = mvc.perform(post("/api/v1/feed/posts").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON).content(postRequest))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").exists()).andReturn();
        String firstId = com.jayway.jsonpath.JsonPath.read(
                first.getResponse().getContentAsString(), "$.id");
        var replay = mvc.perform(post("/api/v1/feed/posts").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON).content(postRequest))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(firstId))
                .andReturn();
        assertEquals(first.getResponse().getContentAsString(),
                replay.getResponse().getContentAsString());
        // Post detail names the category, as the feed card does.
        String categoryName = jdbc.queryForObject(
                "SELECT name FROM country_categories WHERE id=?", String.class, category);
        mvc.perform(get("/api/v1/feed/posts/" + firstId).with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.categoryName").value(categoryName));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM feed_posts", Integer.class));

        mvc.perform(post("/api/v1/feed/posts").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(postRequest.replace("retry me", "changed")))
                .andExpect(status().isConflict());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM feed_posts", Integer.class));

        String helpRequest = "{\"communityId\":\"" + community
                + "\",\"categoryId\":\"" + category
                + "\",\"helpKind\":\"REQUEST\",\"title\":\"Need a hand\","
                + "\"body\":\"Moving boxes\",\"idempotencyKey\":\"feed-retry-help\"}";
        var help = mvc.perform(post("/api/v1/feed/community-help").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON).content(helpRequest))
                .andExpect(status().isOk()).andReturn();
        String helpId = com.jayway.jsonpath.JsonPath.read(
                help.getResponse().getContentAsString(), "$.post.id");
        mvc.perform(post("/api/v1/feed/community-help").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON).content(helpRequest))
                .andExpect(status().isOk()).andExpect(jsonPath("$.post.id").value(helpId))
                .andExpect(jsonPath("$.helpKind").value("REQUEST"))
                .andExpect(jsonPath("$.helpStatus").value("OPEN"));
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM feed_posts", Integer.class));
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM idempotency_keys",
                Integer.class));

        String failedRequest = "{\"communityId\":\"" + community
                + "\",\"postType\":\"REEL\",\"body\":\"no video\","
                + "\"idempotencyKey\":\"feed-retry-failed\"}";
        mvc.perform(post("/api/v1/feed/posts").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON).content(failedRequest))
                .andExpect(status().isBadRequest());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM idempotency_keys"
                + " WHERE operation_key='feed-post-create:feed-retry-failed'", Integer.class));
        mvc.perform(post("/api/v1/feed/posts").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(failedRequest.replace("REEL", "GENERAL")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.postType").value("GENERAL"));
        assertEquals(3, jdbc.queryForObject("SELECT count(*) FROM feed_posts", Integer.class));
    }

    @Test
    void httpCreateAndFeed() throws Exception {
        var asU1 = authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(u1, UUID.randomUUID(), "f1@test.com", List.of()), null, List.of()));
        mvc.perform(post("/api/v1/feed/posts").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"communityId\":\"" + community
                                + "\",\"postType\":\"GENERAL\",\"body\":\"hi\","
                                + "\"categoryId\":\"" + category + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.postType").value("GENERAL"));
        mvc.perform(get("/api/v1/feed/community")
                        .param("communityId", community.toString()).with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].contentType").value("GENERAL"));
        mvc.perform(get("/api/v1/feed/community")
                        .param("communityId", community.toString()))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void directLookupCannotBypassVisibility() {
        UUID id = makePost(u1, "GENERAL");
        service.getPost(u2, id);                             // member OK
        UUID outsider = user("f3");
        assertThrows(ResponseStatusException.class,          // not a member
                () -> service.getPost(outsider, id));
        blockUser(u2, u1);
        assertThrows(ResponseStatusException.class,          // blocked
                () -> service.getPost(u2, id));
    }

    @Test
    void draftsHiddenFromOthers() {
        var created = service.createPoll(u1, community, category, "Q?",
                List.of("Yes", "No"), null);
        // DRAFT->published internally; simulate draft for the check:
        jdbc.update("UPDATE feed_posts SET status='DRAFT' WHERE id=?", created.postId());
        assertThrows(ResponseStatusException.class,
                () -> service.getPost(u2, created.postId()));  // author-only
        service.getPost(u1, created.postId());                 // author OK
    }

    @Test
    void cursorPaginationIsStable() {
        makePost(u1, "GENERAL");
        makePost(u1, "GENERAL");
        makePost(u1, "GENERAL");
        var p1 = service.communityFeed(u2, community, null, null, null, 2);
        assertEquals(2, p1.items().size());
        var p2 = service.communityFeed(u2, community, null, null,
                p1.nextCursor(), 2);
        assertEquals(1, p2.items().size());                  // no dupes/no skip
        var ids = new java.util.HashSet<String>();
        p1.items().forEach(i -> ids.add(i.itemId()));
        p2.items().forEach(i -> ids.add(i.itemId()));
        assertEquals(3, ids.size());
    }

    @Test
    void concurrentVoteIsIdempotent() throws Exception {
        var created = service.createPoll(u1, community, category, "Q?",
                List.of("Yes", "No"), null);
        UUID optId = service.poll(created.postId(), u2).options().get(0).id();
        var pool = java.util.concurrent.Executors.newFixedThreadPool(4);
        var latch = new java.util.concurrent.CountDownLatch(1);
        var outcomes = new java.util.concurrent.atomic.AtomicInteger();
        var futures = java.util.stream.IntStream.range(0, 4)
                .mapToObj(i -> pool.submit(() -> {
                    latch.await();
                    service.vote(u2, optId, false);
                    outcomes.incrementAndGet();
                    return null;
                })).toList();
        latch.countDown();
        for (var f : futures) {
            f.get();
        }
        pool.shutdown();
        assertEquals(4, outcomes.get());
        assertEquals(1, service.poll(created.postId(), u2).myVotes().size());
    }

    @Test
    void myPostsScopesToAuthorAndCountsTotal() {
        makePost(u1, "GENERAL");
        makePost(u1, "GENERAL");
        makePost(u2, "GENERAL");                             // other author
        var mine = service.myPosts(u1, null, false, null, 20);
        assertEquals(2, mine.total());
        assertEquals(2, mine.items().size());
        assertTrue(mine.items().stream()
                .allMatch(i -> i.itemId().startsWith("FEED_POST:")));
        assertEquals(1, service.myPosts(u2, null, false, null, 20).total());
    }

    @Test
    void myRepliesListOnlyMineNewestFirstWithTheReadablePost() {
        UUID post = makePost(u1, "GENERAL");
        service.comment(u2, post, null, "first");
        service.comment(u1, post, null, "someone else");
        service.comment(u2, post, null, "second");

        var page = service.myReplies(u2, null, 1);
        assertEquals("second", page.items().getFirst().body());
        assertEquals("t", page.items().getFirst().post().excerpt());
        var rest = service.myReplies(u2, page.nextCursor(), 20);
        assertEquals(List.of("first"), rest.items().stream().map(r -> r.body()).toList());
        assertNull(rest.nextCursor());
    }

    @Test
    void myRepliesRevealNothingOfAPostThatCanNoLongerBeRead() {
        UUID post = makePost(u1, "GENERAL");
        service.comment(u2, post, null, "still mine");
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?)",
                u1, u2);

        var reply = service.myReplies(u2, null, 20).items().getFirst();
        assertEquals("still mine", reply.body());
        assertNull(reply.post());
    }

    @Test
    void myPostsFiltersByPostType() {
        makePost(u1, "GENERAL");
        service.createPoll(u1, community, category, "Q?",
                List.of("Yes", "No"), null);
        var polls = service.myPosts(u1, "POLL", false, null, 20);
        assertEquals(1, polls.total());
        assertEquals("POLL", polls.items().get(0).contentType());
        assertTrue(polls.items().get(0).payload().containsKey("poll"));
        assertEquals(2, service.myPosts(u1, null, false, null, 20).total());
        assertThrows(ResponseStatusException.class,
                () -> service.myPosts(u1, "NOPE", false, null, 20));
    }

    @Test
    void myPostsFiltersByMediaPresence() {
        UUID mediaId = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,"
                        + "object_key,purpose,status,mime_type)"
                        + " VALUES(?,?,?,?,'FEED_IMAGE','READY','image/jpeg')",
                mediaId, u1, "test", "images/" + mediaId);
        service.createPost(u1, community, "GENERAL", "with photo", "b", null,
                "COMMUNITY", category, List.of(mediaId));
        makePost(u1, "GENERAL");                             // no media
        var withMedia = service.myPosts(u1, null, true, null, 20);
        assertEquals(1, withMedia.total());
        assertEquals(List.of(mediaId),
                withMedia.items().get(0).mediaIds());
    }

    @Test
    void myPostsCursorPaginationIsStable() {
        makePost(u1, "GENERAL");
        makePost(u1, "GENERAL");
        makePost(u1, "GENERAL");
        var p1 = service.myPosts(u1, null, false, null, 2);
        var p2 = service.myPosts(u1, null, false, p1.nextCursor(), 2);
        assertEquals(2, p1.items().size());
        assertEquals(1, p2.items().size());
        assertEquals(3, p1.total());                         // counted on the first page
        assertEquals(-1, p2.total());                        // cursored pages skip the count scan
        var ids = new java.util.HashSet<String>();
        p1.items().forEach(i -> ids.add(i.itemId()));
        p2.items().forEach(i -> ids.add(i.itemId()));
        assertEquals(3, ids.size());                         // no dupes/no skip
    }

    @Test
    void httpMineReturnsOwnPosts() throws Exception {
        var asU1 = authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(u1, UUID.randomUUID(), "f1@test.com", List.of()), null, List.of()));
        var asU2 = authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(u2, UUID.randomUUID(), "f2@test.com", List.of()), null, List.of()));
        makePost(u1, "GENERAL");
        mvc.perform(get("/api/v1/feed/mine").with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].contentType").value("GENERAL"));
        mvc.perform(get("/api/v1/feed/mine").with(asU2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(0));
        mvc.perform(get("/api/v1/feed/mine"))
                .andExpect(status().isUnauthorized());
    }

    // ---- hashtags ----

    @Test
    void tagsNormalizeDedupeAndExtract() {
        var p = service.createPost(u1, community, "GENERAL", "t",
                "hello #VisaAdvice world", null, "COMMUNITY", category, null,
                List.of("#Leeds", "leeds", " ETHIOPIA "));
        var detail = service.postDetail(u2, p.id());
        // explicit tags first (deduped, display case preserved), then body tokens
        assertEquals(List.of("Leeds", "ETHIOPIA", "VisaAdvice"), detail.tags());
        assertEquals(3, jdbc.queryForObject(
                "SELECT count(*) FROM feed_tags", Integer.class));
        assertEquals(1, jdbc.queryForObject(
                "SELECT post_count FROM feed_tags WHERE tag_key='leeds'",
                Integer.class));
        var feed = service.communityFeed(u2, community, "LATEST", null, null, 10);
        assertEquals(List.of("Leeds", "ETHIOPIA", "VisaAdvice"),
                feed.items().get(0).tags());
    }

    @Test
    void tagValidationAndCaps() {
        assertThrows(ResponseStatusException.class,                 // bad chars
                () -> service.createPost(u1, community, "GENERAL", "t", "b",
                        null, "COMMUNITY", category, null, List.of("bad tag!")));
        assertThrows(ResponseStatusException.class,                 // too short
                () -> service.createPost(u1, community, "GENERAL", "t", "b",
                        null, "COMMUNITY", category, null, List.of("x")));
        var eleven = java.util.stream.IntStream.range(0, 11)
                .mapToObj(i -> "tag" + i).toList();
        assertThrows(ResponseStatusException.class,                 // cap = 10
                () -> service.createPost(u1, community, "GENERAL", "t", "b",
                        null, "COMMUNITY", category, null, eleven));
    }

    @Test
    void tagSuggestionsRankByUsage() {
        service.createPost(u1, community, "GENERAL", "a", "b", null,
                "COMMUNITY", category, null, List.of("leeds"));
        service.createPost(u1, community, "GENERAL", "b", "b", null,
                "COMMUNITY", category, null, List.of("leeds", "leicester"));
        var s = service.suggestTags("le", 10);
        assertEquals("leeds", s.get(0).tagKey());                  // 2 uses > 1
        assertTrue(s.stream().anyMatch(t -> t.tagKey().equals("leicester")));
        assertTrue(service.suggestTags("zzz", 10).isEmpty());
    }

    @Test
    void tagFeedIsCommunityScopedAndRespectsVisibility() {
        var tagged = service.createPost(u1, community, "GENERAL", "t", "b",
                null, "COMMUNITY", category, null, List.of("leeds")).id();
        makePost(u1, "GENERAL");                                  // untagged
        var page = service.tagFeed(u2, community, "Leeds", null, 10);
        assertEquals(1, page.items().size());
        assertEquals("FEED_POST:" + tagged, page.items().get(0).itemId());
        assertEquals(List.of("leeds"), page.items().get(0).tags());
        UUID outsider = user("f3");
        assertThrows(ResponseStatusException.class,               // membership
                () -> service.tagFeed(outsider, community, "leeds", null, 10));
        blockUser(u2, u1);
        assertEquals(0, service.tagFeed(u2, community, "leeds", null, 10)
                .items().size());                                 // blocked hidden
        jdbc.update("DELETE FROM user_blocks");
        service.deletePost(u1, tagged);
        assertEquals(0, service.tagFeed(u2, community, "leeds", null, 10)
                .items().size());                                 // deleted hidden
        assertEquals(0, jdbc.queryForObject(
                "SELECT post_count FROM feed_tags WHERE tag_key='leeds'",
                Integer.class));
        assertThrows(ResponseStatusException.class,
                () -> service.tagFeed(u2, community, "bad tag!", null, 10));
    }

    @Test
    void communityFeedCombinesCategoryAndTag() {
        var p = service.createPost(u1, community, "GENERAL", "t", "b", null,
                "COMMUNITY", category, null, List.of("leeds")).id();
        makePost(u1, "GENERAL");
        var page = service.communityFeed(u2, community, "LATEST", category,
                "leeds", null, 10);
        assertEquals(1, page.items().size());
        assertEquals("FEED_POST:" + p, page.items().get(0).itemId());
        assertEquals(0, service.communityFeed(u2, community, "LATEST", category,
                "nope", null, 10).items().size());
    }

    @Test
    void updatePostResyncsTagsAndValidatesCategory() {
        var id = service.createPost(u1, community, "GENERAL", "t", "b", null,
                "COMMUNITY", category, null, List.of("alpha")).id();
        service.updatePost(u1, id, null, "new body #Beta", null);
        var tags = service.postDetail(u1, id).tags();
        assertTrue(tags.containsAll(List.of("alpha", "Beta")));   // union on edit
        service.updatePost(u1, id, null, null, null, null, List.of("gamma"));
        tags = service.postDetail(u1, id).tags();
        assertTrue(tags.contains("gamma") && tags.contains("Beta")
                && !tags.contains("alpha"));                      // explicit replace
        UUID other = UUID.randomUUID();                           // wrong country
        assertThrows(ResponseStatusException.class,
                () -> service.updatePost(u1, id, null, null, null, other, null));
    }

    // ---- audio + media attachments ----

    private UUID readyMedia(UUID owner, String purpose, String mime,
            Long durationMs) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,"
                        + "object_key,purpose,status,mime_type,duration_ms)"
                        + " VALUES(?,?,?,?,?,'READY',?,?)",
                id, owner, "test", "obj/" + id, purpose, mime, durationMs);
        return id;
    }

    @Test
    void audioAttachLifecycleAndMetadata() {
        UUID audio = readyMedia(u1, "FEED_AUDIO", "audio/mpeg", 12_000L);
        var p = service.createPost(u1, community, "GENERAL", "voice note", "b",
                null, "COMMUNITY", category, List.of(audio));
        assertEquals(List.of(audio), service.mediaIds(p.id()));
        var detail = service.postDetail(u2, p.id());
        assertEquals(1, detail.media().size());
        assertEquals("FEED_AUDIO", detail.media().get(0).purpose());
        assertEquals(12_000L, detail.media().get(0).durationMs());
        var feed = service.communityFeed(u2, community, "LATEST", null, null, 10);
        assertEquals("FEED_AUDIO", feed.items().get(0).media().get(0).purpose());
    }

    @Test
    void audioAttachValidation() {
        UUID foreign = readyMedia(u2, "FEED_AUDIO", "audio/mpeg", 1000L);
        assertThrows(ResponseStatusException.class,               // not owner
                () -> service.createPost(u1, community, "GENERAL", "t", "b",
                        null, "COMMUNITY", category, List.of(foreign)));
        UUID audio = readyMedia(u1, "FEED_AUDIO", "audio/mpeg", 1000L);
        // Reels publish draft-first, so the service-level attach check rejects
        // a non-FEED_VIDEO asset with a 4xx before the DB trigger sees it.
        assertThrows(ResponseStatusException.class,
                () -> service.createPost(u1, community, "REEL", "t", "b",
                        null, "COMMUNITY", category, List.of(audio)));
        UUID pending = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,"
                        + "object_key,purpose,status,mime_type)"
                        + " VALUES(?,?,?,?,'FEED_AUDIO','PENDING_UPLOAD','audio/mpeg')",
                pending, u1, "test", "obj/" + pending);
        assertThrows(ResponseStatusException.class,               // not READY
                () -> service.createPost(u1, community, "GENERAL", "t", "b",
                        null, "COMMUNITY", category, List.of(pending)));
        var many = java.util.stream.IntStream.range(0, 11)
                .mapToObj(i -> readyMedia(u1, "FEED_IMAGE", "image/jpeg", null))
                .toList();
        assertThrows(ResponseStatusException.class,               // cap = 10
                () -> service.createPost(u1, community, "GENERAL", "t", "b",
                        null, "COMMUNITY", category, many));
    }

    @Test
    void reelPublishesAfterVideoAttaches() {
        assertThrows(ResponseStatusException.class,               // video required
                () -> service.createPost(u1, community, "REEL", null, "cap",
                        null, "COMMUNITY", category, null));
        UUID video = readyMedia(u1, "FEED_VIDEO", "video/mp4", 30_000L);
        var p = service.createPost(u1, community, "REEL", null, "cap", null,
                "COMMUNITY", null, List.of(video));               // no category
        assertEquals("PUBLISHED", p.status());
        assertNotNull(p.publishedAt());
        assertEquals(List.of(video), service.mediaIds(p.id()));
    }

    @Test
    void reusedReelVideoUsesAnyViewableParent() {
        UUID video = readyMedia(u1, "FEED_VIDEO", "video/mp4", 10_000L);
        var deleted = service.createPost(u1, community, "REEL", null, "old", null,
                "COMMUNITY", null, List.of(video));
        var visible = service.createPost(u1, community, "REEL", null, "new", null,
                "COMMUNITY", null, List.of(video));
        service.deletePost(u1, deleted.id());
        assertTrue(service.mediaDownloadUrl(u2, video).startsWith("https://r2.test/get/"));
        service.deletePost(u1, visible.id());
        assertThrows(ResponseStatusException.class, () -> service.mediaDownloadUrl(u2, video));
    }

    @Test
    void reelEngagementPersistsInSharedFeedContracts() {
        UUID video = readyMedia(u1, "FEED_VIDEO", "video/mp4", 10_000L);
        var reel = service.createPost(u1, community, "REEL", null, "caption", null,
                "COMMUNITY", null, List.of(video));
        service.react(u2, reel.id(), "LIKE");
        service.save(u2, reel.id());
        var comment = service.comment(u2, reel.id(), null, "Great video");
        var detail = service.postDetail(u2, reel.id());
        assertTrue(detail.saved());
        assertEquals("LIKE", detail.viewerReaction());
        assertEquals(1, detail.post().reactionCount());
        assertEquals(1, detail.post().commentCount());
        service.unreact(u2, reel.id());
        service.unsave(u2, reel.id());
        service.deleteComment(u2, comment.id());
        detail = service.postDetail(u2, reel.id());
        assertFalse(detail.saved());
        assertNull(detail.viewerReaction());
        assertEquals(0, detail.post().reactionCount());
        assertEquals(0, detail.post().commentCount());
    }

    @Test
    void feedMediaUrlIsParentAuthorized() {
        UUID audio = readyMedia(u1, "FEED_AUDIO", "audio/mpeg", 1000L);
        service.createPost(u1, community, "GENERAL", "t", "b", null,
                "COMMUNITY", category, List.of(audio));
        var url = service.mediaDownloadUrl(u2, audio);            // member OK
        assertTrue(url.startsWith("https://r2.test/get/"));
        UUID outsider = user("f3");
        assertThrows(ResponseStatusException.class,               // not a member
                () -> service.mediaDownloadUrl(outsider, audio));
        blockUser(u2, u1);
        assertThrows(ResponseStatusException.class,               // blocked
                () -> service.mediaDownloadUrl(u2, audio));
        jdbc.update("DELETE FROM user_blocks");
        UUID orphan = readyMedia(u1, "FEED_AUDIO", "audio/mpeg", 1000L);
        assertThrows(ResponseStatusException.class,               // unattached
                () -> service.mediaDownloadUrl(u2, orphan));
    }

    @Test
    void httpTagEndpoints() throws Exception {
        var asU2 = authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(u2, UUID.randomUUID(), "f2@test.com", List.of()), null, List.of()));
        service.createPost(u1, community, "GENERAL", "t", "b #Leeds", null,
                "COMMUNITY", category, null, null);
        mvc.perform(get("/api/v1/feed/tags/suggest")
                        .param("q", "lee").with(asU2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].tagKey").value("leeds"));
        mvc.perform(get("/api/v1/feed/tags/leeds/posts")
                        .param("communityId", community.toString()).with(asU2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].tags[0]").value("Leeds"));
        mvc.perform(get("/api/v1/feed/tags/leeds/posts")
                        .param("communityId", community.toString()))
                .andExpect(status().isUnauthorized());
    }

    private void socialFollow(UUID a, UUID b) {
        jdbc.update("INSERT INTO user_follows(follower_user_id,followed_user_id)"
                + " VALUES(?,?)", a, b);
    }

    private void blockUser(UUID a, UUID b) {
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id)"
                + " VALUES(?,?)", a, b);
    }

    // ---- search ----

    private UUID textPost(UUID author, String title, String body) {
        return service.createPost(author, community, "GENERAL", title, body, null,
                "COMMUNITY", category, null).id();
    }

    private List<UUID> found(UUID viewer, String q) {
        return service.searchPosts(viewer, community, q, null, 20).items().stream()
                .map(FeedService.FeedItem::sourceId).toList();
    }

    @Test
    void searchFindsPostsByEveryWordNewestFirst() {
        UUID older = textPost(u1, "Visas", "Which immigration lawyer do you trust?");
        UUID newer = textPost(u2, null, "My lawyer sorted my visa in a week");
        UUID amharic = textPost(u1, null, "\u1230\u120B\u121D \u1208\u1201\u120B\u127D\u1201");
        textPost(u1, null, "Coffee on Sunday?");
        publishedHoursAgo(older, 24 * 400);

        assertEquals(List.of(newer, older), found(u2, "visa lawyers"));   // title, body, word forms
        assertEquals(List.of(older), found(u2, "immigrati"));             // half typed
        assertEquals(List.of(older), found(u2, "  Immigration & LAWYER?! "));
        assertEquals(List.of(amharic), found(u2, "\u1230\u120B"));
        assertEquals(List.of(), found(u2, "visa coffee"));
        for (String nothing : new String[]{"", "a", " &|!:*() ' ", "%"}) {
            assertEquals(List.of(), found(u2, nothing), nothing);
        }
    }

    @Test
    void searchPagesWithoutRepeatingAPost() {
        for (int i = 0; i < 5; i++) {
            textPost(u1, null, "visa question " + i);
        }
        var seen = new ArrayList<UUID>();
        String cursor = null;
        do {
            var page = service.searchPosts(u2, community, "visa", cursor, 2);
            page.items().forEach(it -> seen.add(it.sourceId()));
            cursor = page.nextCursor();
        } while (cursor != null);
        assertEquals(5, seen.size());
        assertEquals(5, new java.util.HashSet<>(seen).size());
    }

    @Test
    void searchShowsOnlyWhatTheFeedWouldShow() throws Exception {
        setupMultiCommunityFixtures();
        grantPremium(u1);
        UUID visible = textPost(u1, null, "visa help");
        UUID shared = service.createPost(u1, communityB, "GENERAL", null, "visa for both", null,
                "COMMUNITY", null, null, null, "SELECTED_COMMUNITIES",
                List.of(community, communityB), null, null).id();
        service.createPost(u1, communityB, "GENERAL", null, "visa elsewhere", null,
                "COMMUNITY", null, null);
        service.deletePost(u1, textPost(u1, null, "visa deleted"));
        UUID draft = textPost(u1, null, "visa draft");
        jdbc.update("UPDATE feed_posts SET status='DRAFT' WHERE id=?", draft);
        UUID ad = textPost(u1, null, "visa ad");
        jdbc.update("UPDATE feed_posts SET is_sponsored=true WHERE id=?", ad);
        service.createPost(u1, community, "REEL", null, "visa reel", null, "COMMUNITY",
                null, List.of(readyMedia(u1, "FEED_VIDEO", "video/mp4", 10_000L)));

        assertEquals(java.util.Set.of(visible, shared), java.util.Set.copyOf(found(u2, "visa")));
        blockUser(u1, u2);
        assertEquals(List.of(), found(u2, "visa"));
        assertThrows(ResponseStatusException.class, () -> found(u3, "visa"));     // not a member
        mvc.perform(get("/api/v1/feed/search").param("communityId", community.toString())
                        .param("q", "visa"))
                .andExpect(status().isUnauthorized());
    }

    // ---- multi-community targeting (target_mode) ----

    /** Enables a metered feature on the FREE and SILVER (premium) plans. */
    private void enableFreePlanEntitlement(String featureKey) {
        jdbc.update("INSERT INTO billing_plan_entitlements(plan_id,feature_id,enabled)"
                + " SELECT p.id,f.id,true FROM billing_plans p,billing_features f"
                + " WHERE p.plan_key IN ('FREE','SILVER') AND f.feature_key=?"
                + " ON CONFLICT(plan_id,feature_id) DO UPDATE SET enabled=true",
                featureKey);
    }

    /** Gives the user an active paid personal subscription. */
    private void grantPremium(UUID userId) {
        jdbc.update("INSERT INTO billing_subscriptions(plan_id,user_id,status,"
                + "current_period_start,current_period_end) SELECT id,?,'ACTIVE',now(),"
                + "now() + interval '30 days' FROM billing_plans WHERE plan_key='SILVER'",
                userId);
    }

    private UUID communityB, communityDiffOrigin;
    private UUID u3;

    /** A second same-origin community (different destination) + a different-origin one. */
    private void setupMultiCommunityFixtures() {
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES"
                + "('United Kingdom','GB','GBR'),('France','FR','FRA')");
        var gb = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='GB'", UUID.class);
        var fr = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='FR'", UUID.class);
        var de = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='DE'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,"
                + "destination_country_id) VALUES('ET in GB','et-in-gb',?,?),"
                + "('FR in DE','fr-in-de',?,?)", origin, gb, fr, de);
        communityB = jdbc.queryForObject(
                "SELECT id FROM communities WHERE slug='et-in-gb'", UUID.class);
        communityDiffOrigin = jdbc.queryForObject(
                "SELECT id FROM communities WHERE slug='fr-in-de'", UUID.class);
        // u1 picks up a SECONDARY membership in communityB (same origin ET,
        // different destination — u1's current country stays DE).
        communityService.join(u1, communityB);
        // u3: different origin (FR), joins communityDiffOrigin as PRIMARY.
        u3 = user("f3");
        jdbc.update("UPDATE profiles SET origin_country_id=?,"
                + " current_country_id=? WHERE id=?", fr, de, u3);
        communityService.join(u3, communityDiffOrigin);
    }

    @Test
    void targetModeDefaultsToSingleCommunity() {
        UUID id = makePost(u1, "GENERAL");
        assertEquals("SINGLE_COMMUNITY", service.getPost(u1, id).targetMode());
    }

    @Test
    void ctaValidation() {
        assertThrows(ResponseStatusException.class,               // label w/o url
                () -> service.createPost(u1, community, "GENERAL", "t", "b", null,
                        "COMMUNITY", category, null, null, "SINGLE_COMMUNITY", null,
                        "Learn more", null));
        assertThrows(ResponseStatusException.class,               // url w/o label
                () -> service.createPost(u1, community, "GENERAL", "t", "b", null,
                        "COMMUNITY", category, null, null, "SINGLE_COMMUNITY", null,
                        null, "https://example.com"));
        assertThrows(ResponseStatusException.class,               // bad scheme
                () -> service.createPost(u1, community, "GENERAL", "t", "b", null,
                        "COMMUNITY", category, null, null, "SINGLE_COMMUNITY", null,
                        "Learn more", "ftp://example.com"));
        var p = service.createPost(u1, community, "GENERAL", "t", "b", null,
                "COMMUNITY", category, null, null, "SINGLE_COMMUNITY", null,
                "Learn more", "https://example.com");
        assertEquals("Learn more", service.getPost(u1, p.id()).ctaLabel());
        assertEquals("https://example.com", service.getPost(u1, p.id()).ctaUrl());
    }

    @Test
    void selectedCommunitiesRequirePremiumOnlyForNonDefaultTargets() {
        setupMultiCommunityFixtures();
        // Default community alone: free.
        service.createPost(u1, community, "GENERAL", "t0", "b0", null,
                "COMMUNITY", category, null, null, "SELECTED_COMMUNITIES",
                List.of(community), null, null);
        // Adding a non-default target needs an active premium subscription.
        assertEquals("PREMIUM_REQUIRED", reason(() -> service.createPost(u1, community,
                "GENERAL", "t", "b", null, "COMMUNITY", category, null, null,
                "SELECTED_COMMUNITIES", List.of(community, communityB), null, null)));
        grantPremium(u1);
        var p = service.createPost(u1, community, "GENERAL", "t", "b", null,
                "COMMUNITY", category, null, null, "SELECTED_COMMUNITIES",
                List.of(community, communityB), null, null);
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM feed_post_communities"
                + " WHERE post_id=?", Integer.class, p.id()));
        // One allowance unit for the one non-default community; the default one is free.
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM billing_usage_records"
                + " WHERE user_id=? AND target_id=?", Integer.class, u1, communityB));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM billing_usage_records"
                + " WHERE user_id=? AND target_id=?", Integer.class, u1, community));
    }

    @Test
    void premiumPostingInANonDefaultCommunityIsLimitedByThePlanAllowance() {
        setupMultiCommunityFixtures();
        grantPremium(u1);
        jdbc.update("UPDATE billing_plan_entitlements SET quantity_limit=1 WHERE plan_id=(SELECT id"
                + " FROM billing_plans WHERE plan_key='SILVER') AND feature_id=(SELECT id FROM"
                + " billing_features WHERE feature_key='EXTENDED_FEED_POST_PUBLISH')");
        try {
            service.createPost(u1, communityB, "GENERAL", "t", "b", null, "COMMUNITY", null,
                    null, null, "SINGLE_COMMUNITY", null, null, null);
            assertEquals("ENTITLEMENT_QUOTA_EXCEEDED", reason(() -> service.createPost(u1, communityB,
                    "GENERAL", "t2", "b2", null, "COMMUNITY", null, null, null,
                    "SINGLE_COMMUNITY", null, null, null)));
            // The default community is never limited.
            service.createPost(u1, community, "GENERAL", "t3", "b3", null, "COMMUNITY", category,
                    null, null, "SINGLE_COMMUNITY", null, null, null);
        } finally {
            jdbc.update("UPDATE billing_plan_entitlements SET quantity_limit=30 WHERE plan_id=(SELECT id"
                    + " FROM billing_plans WHERE plan_key='SILVER') AND feature_id=(SELECT id FROM"
                    + " billing_features WHERE feature_key='EXTENDED_FEED_POST_PUBLISH')");
        }
    }

    @Test
    void everyPostTypeInNonDefaultCommunityRequiresPremium() {
        setupMultiCommunityFixtures();
        assertEquals("PREMIUM_REQUIRED", reason(() -> service.createPost(u1, communityB,
                "GENERAL", "t", "b", null, "COMMUNITY", null, null, null,
                "SINGLE_COMMUNITY", null, null, null)));
        assertEquals("PREMIUM_REQUIRED", reason(() -> service.createPost(u1, communityB,
                "RECOMMENDATION", "t", "b", null, "COMMUNITY", null, null, null,
                "SINGLE_COMMUNITY", null, null, null)));
        assertEquals("PREMIUM_REQUIRED", reason(() -> service.createPoll(u1, communityB,
                null, "Which?", List.of("A", "B"), null)));
        assertEquals("PREMIUM_REQUIRED", reason(() -> service.createHelpPost(u1, communityB,
                null, "OFFER", "Help", "I can help", null)));
        // Paused or past-due subscriptions are not premium.
        grantPremium(u1);
        jdbc.update("UPDATE billing_subscriptions SET status='PAUSED' WHERE user_id=?", u1);
        assertEquals("PREMIUM_REQUIRED", reason(() -> service.createPost(u1, communityB,
                "GENERAL", "t", "b", null, "COMMUNITY", null, null, null,
                "SINGLE_COMMUNITY", null, null, null)));
        jdbc.update("UPDATE billing_subscriptions SET status='ACTIVE' WHERE user_id=?", u1);
        service.createPost(u1, communityB, "GENERAL", "t", "b", null, "COMMUNITY", null,
                null, null, "SINGLE_COMMUNITY", null, null, null);
        service.createPoll(u1, communityB, null, "Which?", List.of("A", "B"), null);
        service.createHelpPost(u1, communityB, null, "OFFER", "Help", "I can help", null);
    }

    @Test
    void retargetingRequiresTheAuthorAndPremium() {
        setupMultiCommunityFixtures();
        var p = service.createPost(u1, community, "GENERAL", "t", "b", null,
                "COMMUNITY", category, null, null, "SINGLE_COMMUNITY", null, null, null);
        assertEquals("PREMIUM_REQUIRED", reason(() -> service.updatePost(u1, p.id(), null,
                null, null, null, null, "SELECTED_COMMUNITIES",
                List.of(community, communityB), null, null)));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM feed_posts WHERE id=?"
                + " AND target_mode='SINGLE_COMMUNITY'", Integer.class, p.id()));
    }

    @Test
    void selectedCommunitiesRequiresMembershipAndNonEmptyTargets() {
        setupMultiCommunityFixtures();
        // u1 is not a member of communityDiffOrigin (different origin country).
        assertThrows(ResponseStatusException.class,               // not a member
                () -> service.createPost(u1, community, "GENERAL", "t", "b", null,
                        "COMMUNITY", category, null, null, "SELECTED_COMMUNITIES",
                        List.of(communityDiffOrigin), null, null));
        assertThrows(ResponseStatusException.class,               // empty targets
                () -> service.createPost(u1, community, "GENERAL", "t", "b", null,
                        "COMMUNITY", category, null, null, "SELECTED_COMMUNITIES",
                        List.of(), null, null));
    }

    @Test
    void communityFeedResolvesSelectedCommunities() {
        setupMultiCommunityFixtures();
        grantPremium(u1);
        var p = service.createPost(u1, community, "GENERAL", "t", "b", null,
                "COMMUNITY", category, null, null, "SELECTED_COMMUNITIES",
                List.of(community, communityB), null, null);
        var inCommunity = service.communityFeed(u2, community, null, null, null, 10);
        assertEquals(1, inCommunity.items().size());
        assertEquals("FEED_POST:" + p.id(), inCommunity.items().get(0).itemId());
        var inCommunityB = service.communityFeed(u1, communityB, null, null, null, 10);
        assertEquals(1, inCommunityB.items().size());
        var inOther = service.communityFeed(u3, communityDiffOrigin, null, null, null, 10);
        assertEquals(0, inOther.items().size());
    }

    @Test
    void allSameOriginFailsClosedThenSucceedsOnceConfigured() {
        setupMultiCommunityFixtures();
        assertEquals("PREMIUM_REQUIRED", reason(() -> service.createPost(u1, community,
                "GENERAL", "t", "b", null, "COMMUNITY", category, null, null,
                "ALL_SAME_ORIGIN", null, null, null)));
        grantPremium(u1);
        var denied = assertThrows(ResponseStatusException.class,
                () -> service.createPost(u1, community, "GENERAL", "t", "b", null,
                        "COMMUNITY", category, null, null, "ALL_SAME_ORIGIN", null,
                        null, null));
        assertTrue(denied.getReason() != null
                && denied.getReason().contains("ENTITLEMENT_NOT_CONFIGURED"));
        enableFreePlanEntitlement("TARGET_ALL_SAME_ORIGIN_COMMUNITIES");
        var p = service.createPost(u1, community, "GENERAL", "t", "b", null,
                "COMMUNITY", category, null, null, "ALL_SAME_ORIGIN", null, null, null);
        assertEquals(1, service.communityFeed(u2, community, null, null, null, 10)
                .items().size());                              // same origin, in community
        assertEquals(1, service.communityFeed(u1, communityB, null, null, null, 10)
                .items().size());                              // same origin, communityB
        assertEquals(0, service.communityFeed(u3, communityDiffOrigin, null, null, null, 10)
                .items().size());                              // different origin, excluded
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM billing_usage_records"
                + " WHERE user_id=? AND feature_id=(SELECT id FROM billing_features"
                + " WHERE feature_key='TARGET_ALL_SAME_ORIGIN_COMMUNITIES')",
                Integer.class, u1));
    }

    @Test
    void allSameCurrentCountryResolvesByDestinationCountry() {
        setupMultiCommunityFixtures();
        grantPremium(u1);
        enableFreePlanEntitlement("TARGET_ALL_SAME_CURRENT_COUNTRY_COMMUNITIES");
        service.createPost(u1, community, "GENERAL", "t", "b", null,
                "COMMUNITY", category, null, null, "ALL_SAME_CURRENT_COUNTRY", null,
                null, null);
        assertEquals(1, service.communityFeed(u2, community, null, null, null, 10)
                .items().size());                 // community's destination == u1's current (DE)
        assertEquals(0, service.communityFeed(u1, communityB, null, null, null, 10)
                .items().size());                 // communityB's destination is GB, not DE
    }

    @Test
    void followingFeedShowsBroadcastAndSelectedPostsAcrossCommunities() {
        setupMultiCommunityFixtures();
        grantPremium(u1);
        enableFreePlanEntitlement("TARGET_ALL_SAME_ORIGIN_COMMUNITIES");
        // u4: same origin as u1 (ET), never joins u1's home community.
        UUID u4 = user("f4");
        var gb = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='GB'", UUID.class);
        jdbc.update("UPDATE profiles SET origin_country_id=?,"
                + " current_country_id=? WHERE id=?", origin, gb, u4);
        communityService.join(u4, communityB);     // PRIMARY there, not in `community`
        socialFollow(u4, u1);
        service.createPost(u1, community, "GENERAL", "t", "b", null,
                "COMMUNITY", category, null, null, "ALL_SAME_ORIGIN", null, null, null);
        var broadcastFeed = service.followingFeed(u4, null, 10);
        assertEquals(1, broadcastFeed.items().size());

        var selected = service.createPost(u1, community, "GENERAL", "t2", "b2", null,
                "COMMUNITY", category, null, null, "SELECTED_COMMUNITIES",
                List.of(community, communityB), null, null);
        var afterSelected = service.followingFeed(u4, null, 10);
        assertTrue(afterSelected.items().stream()
                .anyMatch(i -> i.itemId().equals("FEED_POST:" + selected.id())));
    }

    @Test
    void impressionsAccumulatePerCommunityPerDay() {
        UUID id = makePost(u1, "GENERAL");
        service.communityFeed(u2, community, null, null, null, 10);
        service.communityFeed(u2, community, null, null, null, 10);
        service.communityFeed(u2, community, null, null, null, 10);
        // Impressions are written asynchronously (off the request path): wait for them.
        long deadline = System.currentTimeMillis() + 5000;
        Long count = null;
        while (System.currentTimeMillis() < deadline) {
            count = jdbc.query("SELECT impressions_count FROM feed_post_community_stats WHERE post_id=?"
                    + " AND community_id=? AND metric_date=CURRENT_DATE", rs -> rs.next() ? rs.getLong(1) : null,
                    id, community);
            if (count != null && count >= 3) {
                break;
            }
            Thread.onSpinWait();
        }
        assertEquals(3L, count);
    }

    @Test
    void postStatsAreForTheAuthorAndWhereItWasSeenNeedsPremium() throws Exception {
        UUID id = makePost(u1, "GENERAL");
        jdbc.update("INSERT INTO feed_post_community_stats(post_id,community_id,metric_date,impressions_count)"
                + " VALUES(?,?,CURRENT_DATE,4),(?,?,CURRENT_DATE-1,3)", id, community, id, community);

        var free = service.stats(u1, id);
        assertEquals(7, free.views());
        assertEquals(0, free.boostViews());
        assertFalse(free.breakdownIncluded());
        assertTrue(free.communities().isEmpty());
        assertEquals("NOT_POST_AUTHOR", reason(() -> service.stats(u2, id)));

        grantPremium(u1);
        var premium = service.stats(u1, id);
        assertEquals(1, premium.communities().size());
        assertEquals(community, premium.communities().get(0).id());
        assertEquals(7, premium.communities().get(0).views());
        assertEquals(7, premium.countries().get(0).views());
    }

    @Test
    void ownPostsInTheFeedAreNotCountedAsViews() throws Exception {
        UUID own = makePost(u1, "GENERAL");
        UUID other = makePost(u2, "GENERAL");
        service.communityFeed(u1, community, null, null, null, 10);
        long deadline = System.currentTimeMillis() + 5000;
        while (service.stats(u2, other).views() == 0 && System.currentTimeMillis() < deadline) {
            Thread.onSpinWait();
        }
        assertEquals(1, service.stats(u2, other).views());
        assertEquals(0, service.stats(u1, own).views());
    }

    @Test
    void premiumBadgeShowsOnAuthorsUntilTheMemberHidesIt() throws Exception {
        var asU2 = authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(u2, UUID.randomUUID(), "u2@test.com", List.of()), null, List.of()));
        grantPremium(u1);
        makePost(u1, "GENERAL");
        mvc.perform(get("/api/v1/feed/authors").param("ids", u1 + "," + u2).with(asU2))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id=='" + u1 + "')].premiumBadge").value(true))
                .andExpect(jsonPath("$[?(@.id=='" + u2 + "')].premiumBadge").value(false));
        mvc.perform(get("/api/v1/feed/community").param("communityId", community.toString()).with(asU2))
                .andExpect(jsonPath("$.items[0].author.id").value(u1.toString()))
                .andExpect(jsonPath("$.items[0].author.premiumBadge").value(true));

        jdbc.update("UPDATE user_privacy_settings SET show_premium_badge=false WHERE user_id=?", u1);
        mvc.perform(get("/api/v1/feed/authors").param("ids", u1.toString()).with(asU2))
                .andExpect(jsonPath("$[0].premiumBadge").value(false));
    }

    // ---- cross-module consistency (social review) ----

    private String reason(org.junit.jupiter.api.function.Executable call) {
        return assertThrows(ResponseStatusException.class, call).getReason();
    }

    @Test
    void targetedPostsAreInteractableByTheAudienceThatListsThem() {
        setupMultiCommunityFixtures();
        grantPremium(u1);
        enableFreePlanEntitlement("TARGET_ALL_SAME_ORIGIN_COMMUNITIES");
        // u4 is PRIMARY in communityB only — never a member of u1's home community.
        UUID u4 = user("f4");
        var gb = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='GB'", UUID.class);
        jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=? WHERE id=?",
                origin, gb, u4);
        communityService.join(u4, communityB);
        var broadcast = service.createPost(u1, community, "GENERAL", "t", "b", null,
                "COMMUNITY", category, null, null, "ALL_SAME_ORIGIN", null, null, null);
        var selected = service.createPost(u1, community, "GENERAL", "t2", "b2", null,
                "COMMUNITY", category, null, null, "SELECTED_COMMUNITIES",
                List.of(community, communityB), null, null);
        var single = makePost(u1, "GENERAL");

        // Listed in communityB's feed, so detail + interactions must work too.
        assertEquals(2, service.communityFeed(u4, communityB, null, null, null, 10)
                .items().size());
        for (UUID id : List.of(broadcast.id(), selected.id())) {
            assertTrue(api.canView(u4, id));
            service.react(u4, id, "LIKE");
            service.comment(u4, id, null, "hello from GB");
            service.recordView(u4, "FEED_POST", id);
        }
        // A single-community post stays private to its community ...
        assertFalse(api.canView(u4, single));
        // ... and the different-origin user is outside every audience.
        assertFalse(api.canView(u3, broadcast.id()));
        assertFalse(api.canView(u3, selected.id()));
    }

    @Test
    void extendedCommunityReadsRequireTheViewEntitlementOnceConfigured() {
        setupMultiCommunityFixtures();                  // u1: SECONDARY in communityB
        UUID u4 = user("f4");
        var gb = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='GB'", UUID.class);
        jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=? WHERE id=?",
                origin, gb, u4);
        communityService.join(u4, communityB);          // PRIMARY there
        UUID post = service.createPost(u4, communityB, "GENERAL", "t", "b", null,
                "COMMUNITY", null, null).id();
        // Launch default: unconfigured view entitlement is free.
        assertEquals(1, service.communityFeed(u1, communityB, null, null, null, 10)
                .items().size());
        String config = jdbc.queryForObject("SELECT config::text FROM feature_access_rules"
                + " WHERE feature_key='VIEW_SAME_ORIGIN_COMMUNITY_CONTENT'"
                + " AND community_id IS NULL AND country_id IS NULL", String.class);
        try {
            jdbc.update("UPDATE feature_access_rules SET config='{}'::jsonb"
                    + " WHERE feature_key='VIEW_SAME_ORIGIN_COMMUNITY_CONTENT'");
            // An explicit communityId no longer bypasses the gate that guards
            // switching into the community.
            assertEquals("COMMUNITY_ACCESS_DENIED", reason(() ->
                    service.communityFeed(u1, communityB, null, null, null, 10)));
            assertEquals("COMMUNITY_ACCESS_DENIED", reason(() ->
                    service.tagFeed(u1, communityB, "anything", null, 10)));
            assertFalse(api.canView(u1, post));
            assertThrows(ResponseStatusException.class, () -> service.react(u1, post, "LIKE"));
            // The Default community is never gated.
            assertEquals(1, service.communityFeed(u4, communityB, null, null, null, 10)
                    .items().size());
        } finally {
            jdbc.update("UPDATE feature_access_rules SET config=?::jsonb"
                    + " WHERE feature_key='VIEW_SAME_ORIGIN_COMMUNITY_CONTENT'", config);
        }
    }

    @Test
    void postingRestrictionsBlockPostsCommentsAndHelpLikeDmMutes() {
        UUID post = makePost(u1, "GENERAL");
        // Community-scoped mute issued by a community moderator (the schema's
        // validate_user_mute_scope() rule).
        jdbc.update("UPDATE community_memberships SET role='MODERATOR'"
                + " WHERE user_id=? AND community_id=?", u1, community);
        jdbc.update("INSERT INTO user_mutes(user_id,muted_by,community_id,scope,reason)"
                + " VALUES(?,?,?,'POSTING','spam')", u2, u1, community);
        assertEquals("POSTING_RESTRICTED", reason(() -> makePost(u2, "GENERAL")));
        assertEquals("POSTING_RESTRICTED", reason(() ->
                service.comment(u2, post, null, "muted")));
        assertEquals("POSTING_RESTRICTED", reason(() -> service.createHelpPost(u2,
                community, category, "REQUEST", "t", "b", null)));
        service.react(u2, post, "LIKE");                // reading/reacting is not posting
        // A revoked restriction no longer applies.
        jdbc.update("UPDATE user_mutes SET revoked_at=now() WHERE user_id=?", u2);
        assertNotNull(makePost(u2, "GENERAL"));
    }

    @Test
    void aReportedCommentIsRemovedByAModeratorAndItsAuthorMuted() {
        UUID post = makePost(u1, "GENERAL");
        UUID comment = service.comment(u2, post, null, "abusive").id();
        UUID report = service.reportComment(u1, comment, "HARASSMENT", null);

        assertEquals("MODERATOR_REQUIRED", reason(() -> queue.queue(u1, community, null)));
        jdbc.update("UPDATE community_memberships SET role='MODERATOR' WHERE user_id=? AND community_id=?",
                u1, community);
        var items = queue.queue(u1, community, null);
        assertEquals(1, items.size());
        assertEquals(u2, items.get(0).authorId());
        assertEquals("abusive", items.get(0).excerpt());
        // Bans are platform-wide decisions.
        assertEquals("PLATFORM_ADMIN_REQUIRED",
                reason(() -> queue.act(u1, report, new ActionCommand("BAN", "abuse", null))));

        queue.act(u1, report, new ActionCommand("REMOVE_CONTENT", "Harassment", null));
        assertEquals("REMOVED", jdbc.queryForObject("SELECT status::text FROM feed_post_comments WHERE id=?",
                String.class, comment));
        assertEquals("ACTIONED", jdbc.queryForObject("SELECT status::text FROM reports WHERE id=?",
                String.class, report));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM moderation_actions WHERE target_id=?",
                Integer.class, comment));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM notifications WHERE recipient_user_id=?"
                + " AND type='MODERATION'", Integer.class, u2));
        assertEquals("REPORT_ALREADY_RESOLVED",
                reason(() -> queue.act(u1, report, new ActionCommand("DISMISS", "again", null))));

        UUID second = service.comment(u2, post, null, "abusive again").id();
        queue.act(u1, service.reportComment(u1, second, "SPAM", null), new ActionCommand("MUTE", "Spam", 7));
        assertEquals("POSTING_RESTRICTED", reason(() -> service.comment(u2, post, null, "muted")));
    }

    @Test
    void aModeratorCannotRewriteAnotherMembersPostOrJudgeTheirOwn() {
        UUID post = makePost(u1, "GENERAL");
        jdbc.update("UPDATE community_memberships SET role='MODERATOR' WHERE user_id=? AND community_id=?",
                u2, community);
        assertEquals("NOT_AUTHOR", reason(() -> service.updatePost(u2, post, "x", "rewritten", null)));
        jdbc.update("UPDATE community_memberships SET role='MODERATOR' WHERE user_id=? AND community_id=?",
                u1, community);
        UUID own = service.reportPost(u2, post, "SPAM", null);
        assertEquals("CANNOT_MODERATE_OWN_CONTENT",
                reason(() -> queue.act(u1, own, new ActionCommand("DISMISS", "fine", null))));
    }

    @Test
    void commentsAndRepliesNotifyThroughNotificationsApi() {
        UUID post = makePost(u1, "GENERAL");
        var comment = service.comment(u2, post, null, "Great post");
        service.comment(u1, post, comment.id(), "Thanks!");   // author replies
        service.comment(u1, post, null, "Own comment");       // self: no notification
        assertEquals(List.of("COMMENT"), jdbc.queryForList("SELECT type::text"
                + " FROM notifications WHERE recipient_user_id=? AND target_id=?",
                String.class, u1, post));
        assertEquals(List.of("REPLY"), jdbc.queryForList("SELECT type::text"
                + " FROM notifications WHERE recipient_user_id=? AND target_id=?",
                String.class, u2, post));
    }

    @Test
    void reelsFeedPaginatesOverReelsOnly() {
        UUID video = readyMedia(u1, "FEED_VIDEO", "video/mp4", 30_000L);
        var reel = service.createPost(u1, community, "REEL", null, "cap", null,
                "COMMUNITY", null, List.of(video));
        for (int i = 0; i < 3; i++) {
            makePost(u1, "GENERAL");                   // newer non-reel posts
        }
        var page = service.reelsFeed(u2, community, "community", null, 1);
        assertEquals(1, page.items().size());
        assertEquals("FEED_POST:" + reel.id(), page.items().get(0).itemId());
        assertNull(page.nextCursor());
    }
}
