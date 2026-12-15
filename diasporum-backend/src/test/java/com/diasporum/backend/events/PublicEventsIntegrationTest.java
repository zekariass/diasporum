package com.diasporum.backend.events;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.events.internal.application.EventService;
import com.diasporum.backend.identity.IdentityTestSupport;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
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

/** The unauthenticated public event API: what is visible, what is not, and
 * that nothing personal leaves the server. */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class PublicEventsIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @Autowired EventService service;
    @Autowired CommunityService communities;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID origin, dest, community, categoryId, organizer, attendee;

    private Instant inHours(long h) {
        return Instant.now().plus(h, ChronoUnit.HOURS)
                .truncatedTo(ChronoUnit.MINUTES);
    }

    @BeforeEach
    void setup() {
        jdbc.execute("TRUNCATE reports,notifications,event_saves,event_rsvps,"
                + "event_media,events CASCADE");
        for (String t : new String[]{"community_memberships",
                "external_identities", "profiles", "communities", "airports",
                "countries"}) {
            jdbc.update("DELETE FROM " + t);
        }
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES"
                + "('Ethiopia','ET','ETH'),('Germany','DE','DEU')");
        origin = jdbc.queryForObject(
                "SELECT id FROM countries WHERE iso2='ET'", UUID.class);
        dest = jdbc.queryForObject(
                "SELECT id FROM countries WHERE iso2='DE'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,"
                + "destination_country_id) VALUES('ET in DE','et-in-de',?,?)",
                origin, dest);
        community = jdbc.queryForObject("SELECT id FROM communities",
                UUID.class);
        categoryId = jdbc.queryForObject(
                "SELECT id FROM event_categories WHERE category_key='WORKSHOP'"
                        + " AND country_id IS NULL", UUID.class);
        organizer = IdentityTestSupport.provision(ctx, ISSUER, "pub-organizer");
        attendee = IdentityTestSupport.provision(ctx, ISSUER, "pub-attendee");
        for (UUID u : new UUID[]{organizer, attendee}) {
            jdbc.update("UPDATE profiles SET origin_country_id=?,"
                    + " current_country_id=?,city='Hamburg',bio='private bio'"
                    + " WHERE id=?", origin, dest, u);
            communities.join(u, community);
        }
        jdbc.update("UPDATE profiles SET display_name='Aster Organiser'"
                + " WHERE id=?", organizer);
    }

    private UUID create(String scope, boolean publicListing, boolean draft,
            String title) {
        return service.create(organizer, community, scope, null, categoryId,
                null, title, "Line one.\n\nLine two of the description.",
                "IN_PERSON", inHours(48), inHours(50), "Europe/Berlin",
                "Meskel Hall", null, 100, null, null, draft, publicListing)
                .event().id();
    }

    @Test
    void publicEventIsServedWithoutLoginAndLeaksNothingPersonal()
            throws Exception {
        UUID id = create("COUNTRY", true, false, "Open to all");
        service.setRsvp(attendee, id, "GOING");

        var body = mvc.perform(get("/api/v1/public/events/" + id))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control",
                        org.hamcrest.Matchers.containsString("public")))
                .andExpect(jsonPath("$.id").value(id.toString()))
                .andExpect(jsonPath("$.title").value("Open to all"))
                .andExpect(jsonPath("$.description")
                        .value("Line one.\n\nLine two of the description."))
                .andExpect(jsonPath("$.category.key").value("WORKSHOP"))
                .andExpect(jsonPath("$.timezone").value("Europe/Berlin"))
                .andExpect(jsonPath("$.venueName").value("Meskel Hall"))
                .andExpect(jsonPath("$.country.iso2").value("DE"))
                .andExpect(jsonPath("$.organizerName").value("Aster Organiser"))
                .andExpect(jsonPath("$.organizerIsBusiness").value(false))
                .andExpect(jsonPath("$.ticketed").value(false))
                .andExpect(jsonPath("$.tickets").doesNotExist())
                .andExpect(jsonPath("$.attendeeCount").value(1))
                .andExpect(jsonPath("$.updatedAt").isNotEmpty())
                .andExpect(jsonPath("$.coverImageUrl").doesNotExist())
                .andReturn().getResponse().getContentAsString();

        // No identities, no ids of people, no private organiser fields.
        for (String leak : new String[]{organizer.toString(),
                attendee.toString(), "private bio", "Hamburg", "username",
                "organizerId", "ownerUserId", "businessAccountId", "myRsvp",
                "canManage", "saved", "externalUrl", "capacity",
                "communityId", "email"}) {
            assertFalse(body.contains(leak), "leaked: " + leak + " in " + body);
        }
    }

    @Test
    void nonPublicEventsAreNotFoundAndNotListed() throws Exception {
        UUID open = create("COUNTRY", true, false, "Visible one");
        UUID draft = create("COUNTRY", true, true, "Draft one");
        UUID optedOut = create("COUNTRY", false, false, "Country but private");
        UUID community = create("COMMUNITY", false, false, "Community only");
        UUID cancelled = create("COUNTRY", true, false, "Cancelled one");
        service.cancel(organizer, cancelled, "Rain");
        UUID deleted = create("COUNTRY", true, false, "Deleted one");
        service.delete(organizer, deleted);
        UUID suspendedOrganiser = create("COUNTRY", true, false, "Suspended");
        jdbc.update("UPDATE users SET account_status='SUSPENDED' WHERE id=?",
                organizer);

        // organiser is suspended now: even the open one disappears
        mvc.perform(get("/api/v1/public/events/" + open))
                .andExpect(status().isNotFound());
        jdbc.update("UPDATE users SET account_status='ACTIVE' WHERE id=?",
                organizer);
        mvc.perform(get("/api/v1/public/events/" + open))
                .andExpect(status().isOk());

        for (UUID hidden : new UUID[]{draft, optedOut, community, cancelled,
                deleted}) {
            mvc.perform(get("/api/v1/public/events/" + hidden))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("EVENT_NOT_FOUND"));
            mvc.perform(get("/api/v1/public/events/" + hidden + "/cover"))
                    .andExpect(status().isNotFound());
        }
        mvc.perform(get("/api/v1/public/events/" + UUID.randomUUID()))
                .andExpect(status().isNotFound());

        mvc.perform(get("/api/v1/public/events"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].id").exists());
        var body = mvc.perform(get("/api/v1/public/events?size=50"))
                .andReturn().getResponse().getContentAsString();
        assertTrue(body.contains(open.toString()));
        assertTrue(body.contains(suspendedOrganiser.toString()));
        for (UUID hidden : new UUID[]{draft, optedOut, community, cancelled,
                deleted}) {
            assertFalse(body.contains(hidden.toString()));
        }
    }

    @Test
    void publicListingNeedsCountryVisibilityAndIsWithdrawnWithIt() {
        var ex = assertThrows(ResponseStatusException.class,
                () -> create("COMMUNITY", true, false, "Bad combo"));
        assertEquals("PUBLIC_REQUIRES_COUNTRY_SCOPE", ex.getReason());

        UUID id = create("COUNTRY", true, false, "Narrowed later");
        assertTrue(service.detail(organizer, id).event().publicListing());
        var narrowed = service.update(organizer, id, "COMMUNITY", null, null,
                null, null, null, null, false, null, null, null, null, null,
                null, false, null, false, null);
        assertFalse(narrowed.event().publicListing());
        assertEquals(Boolean.FALSE, jdbc.queryForObject(
                "SELECT public_listing FROM events WHERE id=?", Boolean.class,
                id));
        // the database refuses the combination as well
        assertThrows(Exception.class, () -> jdbc.update(
                "UPDATE events SET public_listing=true WHERE id=?", id));
    }

    @Test
    void listFiltersByCountryCategorySearchAndDates() throws Exception {
        UUID a = create("COUNTRY", true, false, "Coffee ceremony 100%");
        UUID b = create("COUNTRY", true, false, "Workshop night");
        jdbc.update("UPDATE events SET starts_at=?,ends_at=? WHERE id=?",
                java.sql.Timestamp.from(inHours(200)),
                java.sql.Timestamp.from(inHours(202)), b);

        mvc.perform(get("/api/v1/public/events?country=de"))
                .andExpect(jsonPath("$.items.length()").value(2));
        mvc.perform(get("/api/v1/public/events?country=ET"))
                .andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(get("/api/v1/public/events?country=ZZ"))
                .andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(get("/api/v1/public/events?category=workshop"))
                .andExpect(jsonPath("$.items.length()").value(2));
        mvc.perform(get("/api/v1/public/events?category=NOPE"))
                .andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(get("/api/v1/public/events?search=coffee"))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(a.toString()));
        // wildcard characters in the search are plain text
        mvc.perform(get("/api/v1/public/events").param("search", "100%"))
                .andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/v1/public/events").param("search", "%"))
                .andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/v1/public/events?search=_____"))
                .andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(get("/api/v1/public/events?to=" + inHours(100)))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(a.toString()));
        mvc.perform(get("/api/v1/public/events?from=" + inHours(150)))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].id").value(b.toString()));
    }

    @Test
    void paginationWalksEveryEventOnce() throws Exception {
        for (int i = 0; i < 5; i++) {
            create("COUNTRY", true, false, "Event " + i);
        }
        var seen = new java.util.ArrayList<String>();
        String cursor = null;
        for (int guard = 0; guard < 10; guard++) {
            var res = mvc.perform(get("/api/v1/public/events?size=2"
                            + (cursor == null ? "" : "&cursor=" + cursor)))
                    .andExpect(status().isOk()).andReturn().getResponse()
                    .getContentAsString();
            java.util.List<String> ids = com.jayway.jsonpath.JsonPath.read(
                    res, "$.items[*].id");
            seen.addAll(ids);
            cursor = com.jayway.jsonpath.JsonPath.read(res, "$.nextCursor");
            if (cursor == null) {
                break;
            }
        }
        assertEquals(5, seen.size());
        assertEquals(5, new java.util.HashSet<>(seen).size());
        mvc.perform(get("/api/v1/public/events?cursor=garbage"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void ticketedEventShowsPriceRangeAndCoverPathOnly() throws Exception {
        UUID id = create("COUNTRY", true, false, "Gala");
        jdbc.update("UPDATE events SET is_ticketed=true,"
                + "ticket_currency_code='EUR' WHERE id=?", id);
        for (String[] t : new String[][]{{"Standard", "15.00"},
                {"VIP", "60.50"}}) {
            jdbc.update("INSERT INTO event_ticket_types(event_id,name,"
                    + "price_amount,currency_code,quantity_total,"
                    + "sales_start_at,sales_end_at) VALUES(?,?,?::numeric,"
                    + "'EUR',50, now()-interval '1 day',"
                    + " now()+interval '1 day')", id, t[0], t[1]);
        }
        UUID asset = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,"
                + "object_key,purpose,mime_type,status) VALUES(?,?,?,?,?,?,"
                + "'READY')", asset, organizer, "test-bucket",
                organizer + "/event/" + asset, "EVENT", "image/jpeg");
        jdbc.update("INSERT INTO event_media(event_id,media_id,sort_order,"
                + "is_cover) VALUES(?,?,0,true)", id, asset);

        mvc.perform(get("/api/v1/public/events/" + id))
                .andExpect(jsonPath("$.ticketed").value(true))
                .andExpect(jsonPath("$.tickets.lowestPrice").value(15.0))
                .andExpect(jsonPath("$.tickets.highestPrice").value(60.5))
                .andExpect(jsonPath("$.tickets.currency").value("EUR"))
                .andExpect(jsonPath("$.coverImageUrl").value(
                        "/api/v1/public/events/" + id + "/cover"));
        mvc.perform(get("/api/v1/public/events"))
                .andExpect(jsonPath("$.items[0].summary")
                        .value("Line one. Line two of the description."))
                .andExpect(jsonPath("$.items[0].tickets.currency").value("EUR"));
        assertNotNull(id);
    }
}
