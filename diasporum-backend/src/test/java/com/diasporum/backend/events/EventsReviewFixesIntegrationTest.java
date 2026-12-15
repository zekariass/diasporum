package com.diasporum.backend.events;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.businessaccounts.internal.application.BusinessAccountService;
import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.events.internal.application.EventService;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Review fixes in the events backend: suspended businesses, stale drafts,
 * participant privacy, saved events of every scope, staff identities of
 * business events and the reminder worker. */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class EventsReviewFixesIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @Autowired EventService service;
    @Autowired CommunityService communities;
    @Autowired BusinessAccountService businessService;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID origin, dest, community, categoryId;
    private UUID organizer, member, member2;

    private RequestPostProcessor asUser(UUID userId) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(userId, UUID.randomUUID(),
                        userId + "@test.com", List.of()), null, List.of()));
    }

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
        organizer = IdentityTestSupport.provision(ctx, ISSUER, "rf-organizer");
        member = IdentityTestSupport.provision(ctx, ISSUER, "rf-member");
        member2 = IdentityTestSupport.provision(ctx, ISSUER, "rf-member2");
        for (UUID u : new UUID[]{organizer, member, member2}) {
            jdbc.update("UPDATE profiles SET origin_country_id=?,"
                    + " current_country_id=?,city='Hamburg',bio='private bio'"
                    + " WHERE id=?", origin, dest, u);
            communities.join(u, community);
        }
    }

    private EventService.EventItem create(UUID actor, String scope,
            UUID businessId, boolean draft) {
        return service.create(actor, community, scope, null, categoryId, null,
                "Review event", "Body", "IN_PERSON", inHours(24), null, "UTC",
                "Hall", null, null, null, businessId, draft);
    }

    private void addMember(UUID account, UUID user, String role) {
        jdbc.update("INSERT INTO business_account_members(business_account_id,"
                + "user_id,role_key,invited_by_user_id,updated_by_user_id,"
                + "accepted_at) VALUES(?,?,?,?,?,now())",
                account, user, role, organizer, organizer);
    }

    private void schedule(UUID id, String starts, String ends) {
        jdbc.update("UPDATE events SET starts_at=now()+?::interval,ends_at=now()+?::interval WHERE id=?",
                starts, ends, id);
    }

    @Test
    void anEventCannotBeCancelledOnceItIsOver() {
        var over = create(organizer, "COMMUNITY", null, false).event().id();
        schedule(over, "-5 hours", "-1 hour");
        var ended = assertThrows(ResponseStatusException.class,
                () -> service.cancel(organizer, over, "Too late"));
        assertEquals("EVENT_ENDED", ended.getReason());

        var running = create(organizer, "COMMUNITY", null, false).event().id();
        schedule(running, "-1 hour", "2 hours");
        assertTrue(service.cancel(organizer, running, "Power cut").event().cancelledAt() != null);
        // Without an end time it can still be called off during the first day.
        var open = create(organizer, "COMMUNITY", null, false).event().id();
        schedule(open, "-3 hours", null);
        assertTrue(service.cancel(organizer, open, "Nobody came").event().cancelledAt() != null);
    }

    @Test
    void myEventsListWhatIsAheadFirstAndThenTheMostRecentPast() {
        var ids = new java.util.ArrayList<UUID>();
        for (int i = 0; i < 4; i++) {
            ids.add(create(organizer, "COMMUNITY", null, false).event().id());
        }
        schedule(ids.get(0), "-10 days", "-9 days");
        schedule(ids.get(1), "5 days", "6 days");
        schedule(ids.get(2), "-2 days", "-1 day");
        schedule(ids.get(3), "1 day", "2 days");
        List<UUID> seen = new java.util.ArrayList<>();
        for (int page = 0; page < 2; page++) {
            ((List<?>) service.myEvents(organizer, "organized", page, 2).get("items"))
                    .forEach(i -> seen.add(((EventService.EventItem) i).event().id()));
        }
        assertEquals(List.of(ids.get(3), ids.get(1), ids.get(2), ids.get(0)), seen);
    }

    @Test
    void searchMatchesPercentAndUnderscoreAsTyped() {
        var plain = create(organizer, "COMMUNITY", null, false).event().id();
        var offer = create(organizer, "COMMUNITY", null, false).event().id();
        jdbc.update("UPDATE events SET title='Half off 50% night',location_name='Room_7' WHERE id=?", offer);
        jdbc.update("UPDATE events SET title='Half off 500 night',location_name='Room 7' WHERE id=?", plain);
        assertEquals(List.of(offer), found(null, "50%"));
        assertEquals(List.of(offer), found("room_7", null));
        assertEquals(2, found(null, "half off").size());
    }

    private List<UUID> found(String location, String search) {
        return service.discover(member, null, null, null, null, null, location, null, null, search, null, 20)
                .items().stream().map(i -> i.event().id()).toList();
    }

    @Test
    void suspendedBusinessKeepsNoEventRights() {
        var account = businessService.create(organizer, "Suspendable Co");
        var e = create(organizer, "COMMUNITY", account.id(), false);
        assertTrue(service.canManage(organizer, e.event()));

        jdbc.update("UPDATE business_accounts SET status='SUSPENDED' WHERE id=?",
                account.id());
        assertFalse(service.canManage(organizer, e.event()));
        var create = assertThrows(ResponseStatusException.class,
                () -> create(organizer, "COMMUNITY", account.id(), false));
        assertEquals(HttpStatus.FORBIDDEN, create.getStatusCode());
        for (Runnable action : new Runnable[]{
                () -> service.cancel(organizer, e.event().id(), null),
                () -> service.publish(organizer, e.event().id()),
                () -> service.delete(organizer, e.event().id()),
                () -> service.update(organizer, e.event().id(), null, null,
                        "New title", null, null, null, null, false, null, null,
                        null, null, null, null, false, null, false)}) {
            var ex = assertThrows(ResponseStatusException.class, action::run);
            assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        }
        // the event stays visible to the community
        assertEquals("Review event",
                service.detail(member, e.event().id()).event().title());

        jdbc.update("UPDATE business_accounts SET status='ACTIVE' WHERE id=?",
                account.id());
        assertTrue(service.canManage(organizer, e.event()));
    }

    @Test
    void staleDraftCanStillBeRescheduledAndPublished() {
        var draft = create(organizer, "COMMUNITY", null, true);
        jdbc.update("UPDATE events SET starts_at=now()-interval '2 days'"
                + " WHERE id=?", draft.event().id());
        var moved = service.update(organizer, draft.event().id(), null, null,
                null, null, null, inHours(72), null, false, null, null, null,
                null, null, null, false, null, false);
        assertEquals(inHours(72), moved.event().startsAt());
        assertEquals("PUBLISHED", service.publish(organizer,
                draft.event().id()).event().status());
        // a live event that has started still cannot be moved
        jdbc.update("UPDATE events SET starts_at=now()-interval '1 hour'"
                + " WHERE id=?", draft.event().id());
        var ex = assertThrows(ResponseStatusException.class,
                () -> service.update(organizer, draft.event().id(), null, null,
                        null, null, null, inHours(5), null, false, null, null,
                        null, null, null, null, false, null, false));
        assertEquals("EVENT_ALREADY_STARTED", ex.getReason());
    }

    @Test
    void participantListHidesPrivateProfileFieldsAndDeclinedPeople() {
        var e = create(organizer, "COMMUNITY", null, false);
        service.setRsvp(member, e.event().id(), "GOING");
        service.setRsvp(member2, e.event().id(), "NOT_GOING");
        var page = service.participants(organizer, e.event().id(), null, 0, 20);
        assertEquals(1, page.items().size());
        var shown = page.items().get(0).profile();
        assertEquals(member, shown.id());
        assertNull(shown.city(), "city is private unless the user shows it");
        assertNull(shown.bio());

        jdbc.update("INSERT INTO user_privacy_settings(user_id,show_city)"
                + " VALUES(?,true) ON CONFLICT (user_id) DO UPDATE SET"
                + " show_city=true", member);
        assertEquals("Hamburg", service.participants(organizer, e.event().id(),
                null, 0, 20).items().get(0).profile().city());

        // only the organiser's team can list the people who declined
        assertEquals(0, service.participants(member, e.event().id(),
                "NOT_GOING", 0, 20).items().size());
        assertEquals(1, service.participants(organizer, e.event().id(),
                "NOT_GOING", 0, 20).items().size());
    }

    @Test
    void savedEventsKeepOriginAndSelectedScopes() {
        var originEvent = create(organizer, "ORIGIN", null, false);
        service.save(member, originEvent.event().id());
        var selected = service.create(organizer, community, "SELECTED_COMMUNITIES",
                List.of(community), categoryId, null, "Selected", "Body",
                "IN_PERSON", inHours(30), null, "UTC", "Hall", null, null, null,
                null, false);
        service.save(member, selected.event().id());
        var items = (List<?>) service.savedEvents(member, 0, 20).get("items");
        assertEquals(2, items.size());
    }

    @Test
    void businessEventsHideTheStaffMemberFromOutsiders() throws Exception {
        var account = businessService.create(organizer, "Hall Collective");
        addMember(account.id(), member, "EDITOR");
        var e = create(member, "COMMUNITY", account.id(), false);
        String id = e.event().id().toString();

        mvc.perform(get("/api/v1/events/" + id).with(asUser(member2)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.businessAccountName")
                        .value("Hall Collective"))
                .andExpect(jsonPath("$.organizer").doesNotExist())
                .andExpect(jsonPath("$.event.organizerId").doesNotExist())
                .andExpect(jsonPath("$.event.ownerUserId").doesNotExist())
                .andExpect(jsonPath("$.event.createdByUserId").doesNotExist());
        mvc.perform(get("/api/v1/events").with(asUser(member2)))
                .andExpect(jsonPath("$.items[0].event.createdByUserId")
                        .doesNotExist());
        // the team still sees who created it
        mvc.perform(get("/api/v1/events/" + id).with(asUser(member)))
                .andExpect(jsonPath("$.event.createdByUserId")
                        .value(member.toString()));
        // the business name survives the creator leaving the workspace
        jdbc.update("UPDATE business_account_members SET revoked_at=now()"
                + " WHERE user_id=?", member);
        mvc.perform(get("/api/v1/events/" + id).with(asUser(member2)))
                .andExpect(jsonPath("$.businessAccountName")
                        .value("Hall Collective"));
    }

    @Test
    void organiserCityFollowsThePrivacySetting() throws Exception {
        var e = create(organizer, "COMMUNITY", null, false);
        mvc.perform(get("/api/v1/events/" + e.event().id())
                        .with(asUser(member)))
                .andExpect(jsonPath("$.organizer.id")
                        .value(organizer.toString()))
                .andExpect(jsonPath("$.organizer.city").doesNotExist());
    }

    @Test
    void reminderWorkerClaimsEventsAndRemindsAgainAfterReschedule() {
        var e = create(organizer, "COMMUNITY", null, false);
        service.setRsvp(member, e.event().id(), "GOING");
        var worker = ctx.getBean(
                com.diasporum.backend.events.internal.application
                        .EventReminderWorker.class);
        worker.sendReminders();
        assertEquals(Boolean.TRUE, jdbc.queryForObject(
                "SELECT reminder_sent_for=starts_at FROM events WHERE id=?",
                Boolean.class, e.event().id()));
        assertEquals(1, reminders(e.event().id()));
        worker.sendReminders();
        assertEquals(1, reminders(e.event().id()));

        service.update(organizer, e.event().id(), null, null, null, null, null,
                inHours(10), null, false, null, null, null, null, null, null,
                false, null, false);
        worker.sendReminders();
        assertEquals(2, reminders(e.event().id()));
    }

    private int reminders(UUID eventId) {
        return jdbc.queryForObject("SELECT count(*) FROM notifications"
                + " WHERE type='EVENT_REMINDER' AND target_id=?",
                Integer.class, eventId);
    }
}
