package com.diasporum.backend.feed;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.events.EventsApi.EventSummary;
import com.diasporum.backend.events.internal.application.EventService;
import com.diasporum.backend.feed.internal.application.FeedService;
import com.diasporum.backend.identity.IdentityTestSupport;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Event references in the community feed on real migrated PostgreSQL:
 * visibility mirroring, cancellation badges, facet-filter exclusion,
 * merged ordering and cursor pagination across the post/event streams. */
@SpringBootTest
@Testcontainers
class FeedEventIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @Autowired FeedService service;
    @Autowired EventService events;
    @Autowired CommunityService communities;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;

    private UUID user(String sub) {
        return IdentityTestSupport.provision(ctx, ISSUER, sub);
    }

    private UUID origin, dest, community, eventCategory;
    private UUID organizer, member;

    @BeforeEach
    void setup() {
        // Events reference countries/communities — truncate them first so the
        // plain DELETEs below do not violate FK constraints.
        jdbc.execute("TRUNCATE event_saves,event_rsvps,event_media,events CASCADE");
        for (String t : new String[]{"user_content_views", "feed_posts",
                "community_memberships", "external_identities", "profiles",
                "communities", "country_categories", "airports", "countries"}) {
            jdbc.update("DELETE FROM " + t);
        }
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES"
                + "('Ethiopia','ET','ETH'),('Germany','DE','DEU')");
        origin = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='ET'",
                UUID.class);
        dest = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='DE'",
                UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,"
                + "destination_country_id) VALUES('ET in DE','et-in-de',?,?)",
                origin, dest);
        community = jdbc.queryForObject("SELECT id FROM communities", UUID.class);
        eventCategory = jdbc.queryForObject(
                "SELECT id FROM event_categories WHERE category_key='WORKSHOP'"
                        + " AND country_id IS NULL", UUID.class);
        organizer = user("fe-organizer");
        member = user("fe-member");
        for (UUID u : new UUID[]{organizer, member}) {
            jdbc.update("UPDATE profiles SET origin_country_id=?,"
                    + " current_country_id=? WHERE id=?", origin, dest, u);
            communities.join(u, community);
        }
    }

    private Instant inHours(long h) {
        return Instant.now().plus(h, ChronoUnit.HOURS)
                .truncatedTo(ChronoUnit.MINUTES);
    }

    private UUID createEvent(UUID actor, UUID inCommunity, String scope,
            List<UUID> scopeCommunities, String title, boolean draft) {
        return events.create(actor, inCommunity, scope, scopeCommunities,
                eventCategory, null, title, "Feed integration test event",
                "IN_PERSON", inHours(24), null, "Europe/Berlin",
                "Community hall", null, null, null, null, draft).event().id();
    }

    private UUID createEvent(UUID actor, String title) {
        return createEvent(actor, community, "COMMUNITY", null, title, false);
    }

    private UUID makePost(UUID author, String title) {
        return service.createPost(author, community, "GENERAL", title, "body",
                null, "COMMUNITY", null, null).id();
    }

    private List<FeedService.FeedItem> feedItems(UUID viewer, String cursor) {
        return service.communityFeed(viewer, community, "LATEST", null, cursor,
                20).items();
    }

    private FeedService.FeedItem findEventItem(List<FeedService.FeedItem> items,
            UUID eventId) {
        return items.stream()
                .filter(i -> ("EVENT_REFERENCE:" + eventId).equals(i.itemId()))
                .findFirst().orElse(null);
    }

    private EventSummary payloadEvent(FeedService.FeedItem item) {
        return (EventSummary) item.payload().get("event");
    }

    // =================== visibility ===================

    @Test
    void publishedEventAppearsAsEventReference() {
        UUID eventId = createEvent(organizer, "Spring Festival");
        makePost(organizer, "hello");

        var items = feedItems(member, null);
        var item = findEventItem(items, eventId);
        assertNotNull(item, "published event must appear in the community feed");
        assertEquals("EVENT_REFERENCE", item.contentType());
        assertEquals("events", item.sourceModule());
        assertEquals(eventId, item.sourceId());
        assertEquals("Spring Festival", item.title());

        var event = payloadEvent(item);
        assertNotNull(event, "payload must carry the event summary");
        assertEquals(eventId, event.eventId());
        assertEquals("Spring Festival", event.title());
        assertEquals("PUBLISHED", event.status());
        assertFalse(event.cancelled());
        assertNotNull(event.organizerDisplayName(),
                "organizer display name is hydrated for the feed card");
        assertEquals("IN_PERSON", event.eventMode());
        assertNotNull(event.startsAt());
    }

    @Test
    void draftEventIsExcluded() {
        UUID draftId = createEvent(organizer, community, "COMMUNITY", null,
                "Secret draft", true);
        var items = feedItems(member, null);
        assertNull(findEventItem(items, draftId),
                "draft events must never appear in the feed");
    }

    @Test
    void cancelledEventAppearsWithCancelledBadge() {
        UUID eventId = createEvent(organizer, "Cancelled picnic");
        events.cancel(organizer, eventId, "bad weather");

        var item = findEventItem(feedItems(member, null), eventId);
        assertNotNull(item, "cancelled events stay in the feed with a badge");
        assertTrue(payloadEvent(item).cancelled(),
                "payload event must expose cancelled=true");
    }

    /** Communities are unique per (origin, destination), and membership
     *  requires the member's origin country to match the community's — so a
     *  second community the organizer can join must share the Ethiopian
     *  origin and differ in destination. */
    private UUID secondCommunity(String name, String slug) {
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES"
                + "('France','FR','FRA') ON CONFLICT (iso2) DO NOTHING");
        var fr = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='FR'",
                UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,"
                + "destination_country_id) VALUES(?,?,?,?)", name, slug,
                origin, fr);
        return jdbc.queryForObject(
                "SELECT id FROM communities WHERE slug=?", UUID.class, slug);
    }

    @Test
    void eventOfOtherCommunityIsExcluded() {
        var other = secondCommunity("ET in FR", "et-in-fr");
        communities.join(organizer, other);
        UUID foreign = createEvent(organizer, other, "COMMUNITY", null,
                "Other community event", false);

        assertNull(findEventItem(feedItems(member, null), foreign),
                "events of other communities must not leak into the feed");

        // ...but they DO appear in their own community's feed.
        var ownFeed = service.communityFeed(organizer, other, "LATEST", null,
                null, 20).items();
        assertNotNull(findEventItem(ownFeed, foreign));
    }

    @Test
    void selectedCommunitiesEventAppearsInListedCommunity() {
        var host = secondCommunity("ET in FR", "et-in-fr");
        communities.join(organizer, host);
        // Organised in `host`, explicitly listing `community` as an audience.
        UUID eventId = createEvent(organizer, host, "SELECTED_COMMUNITIES",
                List.of(host, community), "Cross-community fair", false);

        var item = findEventItem(feedItems(member, null), eventId);
        assertNotNull(item, "SELECTED_COMMUNITIES events must surface in a"
                + " listed community's feed");
    }

    // =================== facet filters ===================

    @Test
    void categoryFilterOmitsEvents() {
        jdbc.update("INSERT INTO country_categories(id,country_id,name,slug)"
                + " VALUES(gen_random_uuid(),?,'General','general')", dest);
        var category = jdbc.queryForObject(
                "SELECT id FROM country_categories WHERE slug='general'",
                UUID.class);
        jdbc.update("INSERT INTO country_category_modules(category_id,module_key)"
                + " VALUES(?,'FEED')", category);
        UUID eventId = createEvent(organizer, "Uncategorisable event");
        service.createPost(organizer, community, "GENERAL", "cat post", "body",
                null, "COMMUNITY", category, null);

        var filtered = service.communityFeed(member, community, "LATEST",
                category, null, 20).items();
        assertNull(findEventItem(filtered, eventId),
                "events are outside the category system and must be omitted"
                        + " when a category filter is active");
        assertFalse(filtered.isEmpty(), "the categorized post should remain");
    }

    // =================== ordering + pagination ===================

    @Test
    void eventsInterleaveWithPostsByTimestamp() {
        UUID eventId = createEvent(organizer, "Interleaved event");
        UUID postId = makePost(organizer, "newer post");

        var items = feedItems(member, null);
        assertEquals(2, items.size());
        // Posts stamp published_at with the DB clock while events stamp it
        // with the JVM clock — sub-second creation order is not meaningful
        // across the two clock domains. What must hold is that the feed
        // ordering matches the actual timestamps, whatever they are.
        var evTs = jdbc.queryForObject("SELECT GREATEST(COALESCE(published_at,"
                + "created_at),updated_at) FROM events WHERE id=?",
                java.sql.Timestamp.class, eventId);
        var postTs = jdbc.queryForObject("SELECT published_at FROM feed_posts"
                + " WHERE id=?", java.sql.Timestamp.class, postId);
        String expectedFirst = postTs.after(evTs)
                ? "FEED_POST:" + postId : "EVENT_REFERENCE:" + eventId;
        assertEquals(expectedFirst, items.get(0).itemId(),
                "the item with the newer sort timestamp must come first");
        assertEquals(2, items.size());

        // Touching the event bumps updated_at to now() through the row
        // trigger, making the event strictly newest — a deterministic check
        // that recently-updated events surface at the top of the feed.
        jdbc.update("UPDATE events SET title=title WHERE id=?", eventId);
        var afterTouch = feedItems(member, null);
        assertEquals("EVENT_REFERENCE:" + eventId, afterTouch.get(0).itemId(),
                "recently-updated event must surface above the older post");
    }

    @Test
    void paginationSpansMergedStreamWithoutLoss() {
        // 3 posts + 2 events, page size 2 — walk all pages and collect ids.
        UUID e1 = createEvent(organizer, "event one");
        UUID e2 = createEvent(organizer, "event two");
        UUID p1 = makePost(organizer, "post one");
        UUID p2 = makePost(organizer, "post two");
        UUID p3 = makePost(organizer, "post three");

        var seen = new ArrayList<String>();
        String cursor = null;
        int pages = 0;
        do {
            var pageResult = service.communityFeed(member, community, "LATEST",
                    null, cursor, 2);
            pageResult.items().forEach(i -> seen.add(i.itemId()));
            cursor = pageResult.nextCursor();
            pages++;
        } while (cursor != null && pages < 20);

        assertEquals(5, seen.size(), "every post and event appears exactly once"
                + " across the paginated merged stream: " + seen);
        assertTrue(seen.contains("EVENT_REFERENCE:" + e1));
        assertTrue(seen.contains("EVENT_REFERENCE:" + e2));
        assertTrue(seen.contains("FEED_POST:" + p1));
        assertTrue(seen.contains("FEED_POST:" + p2));
        assertTrue(seen.contains("FEED_POST:" + p3));
    }

    @Test
    void viewedEventsSinkInForYouMode() {
        UUID eventId = createEvent(organizer, "ranked event");
        UUID postId = makePost(organizer, "fresh post");
        // Touching the event bumps updated_at through the row trigger,
        // making the event deterministically newest across the JVM/DB clock
        // domains — LATEST must therefore open with the event.
        jdbc.update("UPDATE events SET title=title WHERE id=?", eventId);

        var latest = service.communityFeed(member, community, "LATEST", null,
                null, 20).items();
        assertEquals("EVENT_REFERENCE:" + eventId, latest.get(0).itemId());

        // Record a view on the EVENT — in FOR_YOU the viewed event sinks
        // below the unviewed post regardless of timestamps.
        service.recordView(member, "EVENT", eventId);
        var forYou = service.communityFeed(member, community, "FOR_YOU", null,
                null, 20).items();
        assertEquals("FEED_POST:" + postId, forYou.get(0).itemId(),
                "unviewed post must outrank the viewed event in FOR_YOU");
        assertFalse(forYou.get(0).viewed());

        // Recording a view on the POST too reverses it back to timestamps.
        service.recordView(member, "FEED_POST", postId);
        var after = service.communityFeed(member, community, "FOR_YOU", null,
                null, 20).items();
        assertEquals("EVENT_REFERENCE:" + eventId, after.get(0).itemId(),
                "once both are viewed, timestamp order reasserts");
        var eventItem = findEventItem(after, eventId);
        assertNotNull(eventItem);
        assertTrue(eventItem.viewed(), "viewed flag must be exposed on the item");
    }

    @Test
    void forYouEventsKeepTheirPublishTime() {
        UUID eventId = createEvent(organizer, "timed event");
        UUID postId = makePost(organizer, "followed post");
        // A trigger keeps the original publish time on update.
        jdbc.execute("ALTER TABLE feed_posts DISABLE TRIGGER USER");
        jdbc.update("UPDATE feed_posts SET published_at=now() - interval '3 hours'"
                + " WHERE id=?", postId);
        jdbc.execute("ALTER TABLE feed_posts ENABLE TRIGGER USER");
        jdbc.update("INSERT INTO user_follows(follower_user_id,"
                + "followed_user_id)"
                + " VALUES(?,?)", member, organizer);

        var seen = new ArrayList<FeedService.FeedItem>();
        String cursor = null;
        do {
            var page = service.communityFeed(member, community, "FOR_YOU", null,
                    cursor, 1);
            seen.addAll(page.items());
            cursor = page.nextCursor();
        } while (cursor != null && seen.size() < 10);

        assertEquals(List.of("FEED_POST:" + postId, "EVENT_REFERENCE:" + eventId),
                seen.stream().map(FeedService.FeedItem::itemId).toList());
        assertTrue(seen.get(0).publishedAt().isBefore(Instant.now()),
                "the rank must not leak into the shown time");
        assertTrue(seen.get(1).publishedAt().isBefore(Instant.now()
                .plus(1, ChronoUnit.MINUTES)));
    }

    // =================== summary hydration ===================

    @Test
    void eventSummaryCarriesOrganizerAndRsvpCount() {
        UUID eventId = createEvent(organizer, "RSVP Gala");
        events.setRsvp(member, eventId, "GOING");

        var item = findEventItem(feedItems(member, null), eventId);
        assertNotNull(item);
        var event = payloadEvent(item);
        assertEquals(1, event.rsvpCount(), "GOING rsvp must count");
        assertEquals("GOING", item.payload().get("myRsvp"));
        assertNull(findEventItem(feedItems(organizer, null), eventId)
                .payload().get("myRsvp"), "someone else's RSVP is not mine");
        assertNotNull(event.organizerDisplayName());
        assertFalse(event.ticketsAvailable(),
                "non-ticketed events report ticketsAvailable=false");
    }

    @Test
    void eventSummaryCarriesInterestedCountAndCategory() {
        UUID eventId = createEvent(organizer, "Cultural night");
        var other = user("fe-interested");
        jdbc.update("UPDATE profiles SET origin_country_id=?,"
                + " current_country_id=? WHERE id=?", origin, dest, other);
        communities.join(other, community);
        events.setRsvp(member, eventId, "GOING");
        events.setRsvp(other, eventId, "INTERESTED");

        var event = payloadEvent(findEventItem(feedItems(member, null), eventId));
        assertEquals(1, event.rsvpCount(), "rsvpCount tracks GOING only");
        assertEquals(1, event.interestedCount(),
                "interestedCount must track INTERESTED rsvps separately");
        assertEquals("Workshop", event.categoryDisplayName(),
                "the Events taxonomy display name must be hydrated");
        assertEquals(organizer, event.organizerId(),
                "personal events expose the organizer id for avatar resolution");
        assertFalse(event.organizerBusiness());
        assertFalse(event.soldOut(), "non-ticketed events are never sold out");
    }

    @Test
    void ticketedEventWithNoActiveTypesIsNotSoldOut() {
        UUID eventId = createEvent(organizer, "Tickets coming soon");
        jdbc.update("UPDATE events SET is_ticketed=true WHERE id=?", eventId);
        // An inactive type exists — nothing purchasable, but the detail
        // screen treats this event as unticketed, so the feed must agree.
        jdbc.update("INSERT INTO event_ticket_types(event_id,name,price_amount,"
                + "currency_code,quantity_total,sales_start_at,sales_end_at,"
                + "is_active) VALUES(?,'Paused batch',10.00,'GBP',50,"
                + " now()-interval '1 day', now()+interval '1 day', false)",
                eventId);

        var event = payloadEvent(findEventItem(feedItems(member, null), eventId));
        assertFalse(event.soldOut(),
                "a ticketed event with zero active types must not read"
                        + " as sold out — the detail screen treats it as"
                        + " unticketed");
    }

    @Test
    void ticketedEventFullyBookedReadsSoldOut() {
        UUID eventId = createEvent(organizer, "Sold out gala");
        jdbc.update("UPDATE events SET is_ticketed=true WHERE id=?", eventId);
        jdbc.update("INSERT INTO event_ticket_types(event_id,name,price_amount,"
                + "currency_code,quantity_total,quantity_sold,sales_start_at,"
                + "sales_end_at,is_active) VALUES(?,'General',10.00,'GBP',10,"
                + "10, now()-interval '1 day', now()+interval '1 day', true)",
                eventId);

        var event = payloadEvent(findEventItem(feedItems(member, null), eventId));
        assertTrue(event.soldOut(),
                "every purchasable seat gone must read as sold out");
    }
}
