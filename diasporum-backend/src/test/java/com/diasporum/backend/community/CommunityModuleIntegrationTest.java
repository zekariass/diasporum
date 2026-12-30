package com.diasporum.backend.community;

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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.billing.BillingApi;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.community.internal.application.CommunityCountryChangeListener;
import com.diasporum.backend.community.internal.application.CommunityPulseService;
import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.feed.internal.application.FeedService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Community module on real migrated PostgreSQL. */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class CommunityModuleIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @Autowired CommunityApi api;
    @Autowired CommunityService service;
    @Autowired CommunityPulseService pulseService;
    @Autowired com.diasporum.backend.community.internal.application.CommunityOverviewService overviews;
    @Autowired FeedService feedService;
    @Autowired CommunityCountryChangeListener countryChanges;
    @Autowired com.diasporum.backend.community.internal.application.CommunityHomeService homes;
    @Autowired com.diasporum.backend.community.internal.application.CommunityAccessAdminService accessAdmin;
    @Autowired BillingApi billing;
    @Autowired IdentityApi identity;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID user(String sub) {
        return IdentityTestSupport.provision(ctx, ISSUER, sub);
    }

    private UUID origin, dest, community;
    private UUID u1, u2;

    @BeforeEach
    void setup() {
        jdbc.update("UPDATE user_settings SET active_community_id=NULL,"
                + " default_community_id=NULL");
        for (String t : new String[]{"idempotency_keys", "feed_posts",
                "events", "billing_usage_records", "billing_subscriptions",
                "community_memberships", "community_country_changes",
                "community_waitlist", "notifications", "user_follows", "user_blocks",
                "external_identities", "profiles", "communities", "airports", "countries"}) {
            jdbc.update("DELETE FROM " + t);
        }
        // One test switches secondary viewing off; the rest expect the launch default.
        jdbc.update("UPDATE feature_access_rules SET is_enabled=true"
                + " WHERE feature_key='VIEW_SAME_ORIGIN_COMMUNITY_CONTENT'");
        jdbc.update("DELETE FROM billing_entitlement_grants WHERE feature_id IN "
                + "(SELECT id FROM billing_features WHERE feature_key LIKE 'EXTENDED_%')");
        jdbc.update("DELETE FROM billing_plan_entitlements WHERE feature_id IN "
                + "(SELECT id FROM billing_features WHERE feature_key LIKE 'EXTENDED_%')");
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
        u1 = user("c1");
        u2 = user("c2");
        // give both profiles the matching origin country
        for (UUID u : new UUID[]{u1, u2}) {
            jdbc.update("UPDATE profiles SET origin_country_id=?,"
                    + " current_country_id=? WHERE id=?", origin, dest, u);
        }
    }

    @Test
    void overviewShowsSizeForAllButFollowedMembersOnlyWhereTheViewerBelongs() {
        service.join(u2, community);
        jdbc.update("INSERT INTO user_follows(follower_user_id,followed_user_id) VALUES(?,?)", u1, u2);

        var outside = overviews.overviews(u1, List.of(community, UUID.randomUUID()));
        assertEquals(1, outside.size());                       // unknown ids are dropped
        assertEquals(1, outside.get(0).memberCount());
        assertEquals("DE", outside.get(0).destination().iso2());
        assertEquals(false, outside.get(0).joined());
        assertEquals(0, outside.get(0).followedCount());       // not a member: no names
        assertTrue(outside.get(0).followedPreview().isEmpty());

        service.join(u1, community);
        var inside = overviews.overviews(u1, List.of(community)).get(0);
        assertEquals(2, inside.memberCount());
        assertEquals(1, inside.followedCount());
        assertEquals(u2, inside.followedPreview().get(0).userId());

        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?)", u2, u1);
        assertEquals(0, overviews.overviews(u1, List.of(community)).get(0).followedCount());

        assertThrows(ResponseStatusException.class, () -> overviews.overviews(u1,
                java.util.stream.Stream.generate(UUID::randomUUID).limit(51).toList()));
    }

    @Test
    void joinIsIdempotentAndEligible() {
        var m = service.join(u1, community);
        assertEquals("ACTIVE", m.status());
        assertEquals("MEMBER", m.role());
        var m2 = service.join(u1, community);       // duplicate → same record
        assertEquals("ACTIVE", m2.status());
        assertEquals(1, api.activeMemberCount(community));
    }

    @Test
    void joinAllowsAnyOriginAsSecondaryButRejectsInactiveCommunity() {
        UUID other = user("c3");
        jdbc.update("UPDATE profiles SET origin_country_id=? WHERE id=?",
                dest, other);
        // Any active community can be joined (owner decision Q4); it is SECONDARY.
        assertEquals("SECONDARY", service.join(other, community).membershipType());
        jdbc.update("UPDATE communities SET is_active=false WHERE id=?", community);
        assertThrows(ResponseStatusException.class,
                () -> service.join(u1, community));
    }

    @Test
    void leavingTheViewedCommunityReturnsHomeAndRejoiningRestores() {
        service.completeOnboarding(u1);
        UUID other = anotherCommunity("ET in FR", "et-in-fr", "France", "FR", "FRA");
        service.join(u1, other);
        service.setActiveCommunity(u1, other);
        service.leave(u1, other);
        assertEquals("LEFT", api.membershipOf(u1, other).orElseThrow().status());
        assertEquals(community, api.activeCommunityId(u1).orElseThrow());
        assertEquals("ACTIVE", service.join(u1, other).status());
    }

    @Test
    void leavingTheViewedCommunityWithoutAHomeFallsBackToAnotherMembership() {
        UUID first = anotherCommunity("ET in FR", "et-in-fr", "France", "FR", "FRA");
        UUID second = anotherCommunity("ET in IT", "et-in-it", "Italy", "IT", "ITA");
        service.join(u1, first);
        service.join(u1, second);
        service.setActiveCommunity(u1, second);
        service.leave(u1, second);
        assertEquals(first, api.activeCommunityId(u1).orElseThrow());
        service.leave(u1, first);                            // nothing left to view
        assertTrue(api.activeCommunityId(u1).isEmpty());
    }

    @Test
    void leavingAnUnviewedCommunityKeepsTheSelection() {
        service.completeOnboarding(u1);
        UUID viewed = anotherCommunity("ET in FR", "et-in-fr", "France", "FR", "FRA");
        UUID left = anotherCommunity("ET in IT", "et-in-it", "Italy", "IT", "ITA");
        service.join(u1, viewed);
        service.join(u1, left);
        service.setActiveCommunity(u1, viewed);
        service.leave(u1, left);
        assertEquals(viewed, api.activeCommunityId(u1).orElseThrow());
    }

    @Test
    void suspensionCannotBeShakenOffByLeaving() {
        UUID other = anotherCommunity("ET in FR", "et-in-fr", "France", "FR", "FRA");
        service.join(u1, other);
        jdbc.update("UPDATE community_memberships SET status='SUSPENDED' WHERE user_id=?", u1);
        assertEquals("MEMBERSHIP_SUSPENDED", assertThrows(ResponseStatusException.class,
                () -> service.leave(u1, other)).getReason());
        assertEquals("MEMBERSHIP_SUSPENDED", assertThrows(ResponseStatusException.class,
                () -> service.join(u1, other)).getReason());
    }

    @Test
    void removedMemberViewingTheCommunityIsSentHome() {
        service.completeOnboarding(u1);
        UUID other = anotherCommunity("ET in FR", "et-in-fr", "France", "FR", "FRA");
        service.join(u1, other);
        service.join(u2, other);
        jdbc.update("UPDATE community_memberships SET role='COMMUNITY_ADMIN'"
                + " WHERE user_id=? AND community_id=?", u2, other);
        service.setActiveCommunity(u1, other);
        service.removeMember(u2, other, u1);
        assertEquals(community, api.activeCommunityId(u1).orElseThrow());
    }

    @Test
    void membersOfADeactivatedCommunityCanStillMoveAndLeave() {
        service.completeOnboarding(u1);
        UUID other = anotherCommunity("ET in FR", "et-in-fr", "France", "FR", "FRA");
        service.join(u1, other);
        jdbc.update("UPDATE communities SET is_active=false WHERE id=?", community);
        service.setActiveCommunity(u1, other);               // home is deactivated
        assertEquals(other, api.activeCommunityId(u1).orElseThrow());
    }

    /** A second community of the test origin, in a new destination country. */
    private UUID anotherCommunity(String name, String slug, String country, String iso2, String iso3) {
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES(?,?,?)", country, iso2, iso3);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " SELECT ?,?,?,id FROM countries WHERE iso2=?", name, slug, origin, iso2);
        return jdbc.queryForObject("SELECT id FROM communities WHERE slug=?", UUID.class, slug);
    }

    @Test
    void activeCommunityRequiresMembership() {
        assertThrows(ResponseStatusException.class,
                () -> service.setActiveCommunity(u1, community));   // not a member
        service.join(u1, community);
        service.setActiveCommunity(u1, community);
        assertEquals(community, api.activeCommunityId(u1).orElseThrow());
        service.setActiveCommunity(u1, null);                       // clear
        assertTrue(api.activeCommunityId(u1).isEmpty());
    }

    @Test
    void memberListRequiresMembershipAndCounts() {
        service.join(u1, community);
        service.join(u2, community);
        var page = service.members(u1, community, 0, 20);
        assertEquals(2, page.size());
        assertEquals(2, api.activeMemberCount(community));
        UUID outsider = user("c4");
        assertThrows(ResponseStatusException.class,
                () -> service.members(outsider, community, 0, 20));
    }

    @Test
    void communityPulseAggregatesMembersEventsAndOpenHelp() {
        service.join(u1, community);
        service.join(u2, community);
        var u3 = user("c3");
        jdbc.update("UPDATE profiles SET origin_country_id=?,"
                + " current_country_id=? WHERE id=?", origin, dest, u3);
        service.join(u3, community);
        // u2's account predates the "new to the platform" window; u3 stays fresh.
        jdbc.update("UPDATE users SET created_at = now() - interval '60 days'"
                + " WHERE id=?", u2);

        jdbc.update("INSERT INTO country_categories(id,country_id,name,slug)"
                + " VALUES(gen_random_uuid(),?,'General','general')", dest);
        var category = jdbc.queryForObject("SELECT id FROM country_categories",
                UUID.class);
        jdbc.update("INSERT INTO country_category_modules(category_id,module_key)"
                + " VALUES(?,'COMMUNITY_HELP'),(?,'EVENT')", category, category);
        feedService.createHelpPost(u1, community, category, "REQUEST",
                "Need a lift", "to the airport Saturday", null);
        feedService.createHelpPost(u1, community, category, "OFFER",
                "Offering rides", "anywhere in the city", null);   // offers don't count

        var eventCategory = jdbc.queryForObject(
                "SELECT id FROM event_categories WHERE category_key='SOCIAL_GATHERING'",
                UUID.class);
        jdbc.update("INSERT INTO events(country_id,community_id,organizer_id,"
                        + "event_category_id,title,description,event_mode,starts_at,"
                        + "timezone,location_name,status,owner_user_id,published_at)"
                        + " VALUES(?,?,?,?,'Coffee meetup','Weekly coffee','IN_PERSON',"
                        + " now() + interval '5 days','Europe/Berlin','Brixton',"
                        + "'PUBLISHED',?,now())", dest, community, u1, eventCategory, u1);
        jdbc.update("INSERT INTO events(country_id,community_id,organizer_id,"
                        + "event_category_id,title,description,event_mode,starts_at,"
                        + "timezone,location_name,status,owner_user_id,published_at)"
                        + " VALUES(?,?,?,?,'Past event','Long ago','IN_PERSON',"
                        + " now() - interval '5 days','Europe/Berlin','Brixton',"
                        + "'PUBLISHED',?,now())", dest, community, u1, eventCategory, u1);

        var pulse = pulseService.pulse(u1, community);
        assertEquals(3, pulse.memberCount());
        assertEquals(1, pulse.newMemberCount());              // u3 — u2 aged out, u1 is viewer
        assertEquals(u3, pulse.newMembers().get(0).userId());
        assertEquals("Coffee meetup", pulse.nextEvent().title());
        assertEquals("Brixton", pulse.nextEvent().locationName());
        assertEquals(1, pulse.openHelpRequestCount());

        UUID outsider = user("c5");
        assertThrows(ResponseStatusException.class,
                () -> pulseService.pulse(outsider, community));
    }

    @Test
    void communityPulseSuggestsRandomFollowableMembers() {
        service.join(u1, community);                            // viewer
        var suggestable = user("s1");
        var alreadyFollowed = user("s2");
        var followsViewer = user("s3");
        var blockedMember = user("s4");
        var nonMember = user("s5");                             // never joins
        for (UUID id : new UUID[]{suggestable, alreadyFollowed,
                followsViewer, blockedMember}) {
            jdbc.update("UPDATE profiles SET origin_country_id=?,"
                    + " current_country_id=?, profile_completed_at=now() WHERE id=?",
                    origin, dest, id);
            service.join(id, community);
        }
        // Viewer already follows one member (friends included — mutual edges
        // are a strict subset of "already following").
        jdbc.update("INSERT INTO user_follows(follower_user_id,followed_user_id)"
                + " VALUES(?,?)", u1, alreadyFollowed);
        // One member follows the viewer — stays suggestable as "Follow back".
        jdbc.update("INSERT INTO user_follows(follower_user_id,followed_user_id)"
                + " VALUES(?,?)", followsViewer, u1);
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id)"
                + " VALUES(?,?)", u1, blockedMember);

        var pulse = pulseService.pulse(u1, community);
        var suggested = pulse.suggestedMembers();
        var ids = suggested.stream().map(s -> s.profile().id()).toList();

        assertEquals(2, suggested.size());
        assertTrue(ids.containsAll(List.of(suggestable, followsViewer)));
        assertFalse(ids.contains(alreadyFollowed));
        assertFalse(ids.contains(blockedMember));
        assertFalse(ids.contains(nonMember));
        assertFalse(ids.contains(u1));
        var followBack = suggested.stream()
                .filter(s -> s.profile().id().equals(followsViewer))
                .findFirst().orElseThrow();
        assertTrue(followBack.followsYou());
        var fresh = suggested.stream()
                .filter(s -> s.profile().id().equals(suggestable))
                .findFirst().orElseThrow();
        assertFalse(fresh.followsYou());
    }

    @Test
    void communityPulseSuggestsTenMembersAndRefreshStaysFull() {
        service.join(u1, community);                            // viewer
        for (int i = 0; i < 13; i++) {
            var id = user("ten" + i);
            jdbc.update("UPDATE profiles SET origin_country_id=?,"
                    + " current_country_id=?, profile_completed_at=now() WHERE id=?",
                    origin, dest, id);
            service.join(id, community);
        }

        var first = suggestedIds(java.util.Set.of());
        assertEquals(10, first.size());

        // Three members are new to the viewer: they lead, and shown ones fill up.
        var second = suggestedIds(first);
        assertEquals(10, second.size());
        assertTrue(java.util.Collections.disjoint(first, List.copyOf(second).subList(0, 3)));
    }

    private java.util.Set<UUID> suggestedIds(java.util.Set<UUID> shown) {
        return pulseService.pulse(u1, community, shown).suggestedMembers().stream()
                .map(s -> s.profile().id())
                .collect(java.util.stream.Collectors.toCollection(java.util.LinkedHashSet::new));
    }

    private UUID member(String sub, String name, String username, String bio) {
        var id = user(sub);
        jdbc.update("UPDATE profiles SET origin_country_id=?, current_country_id=?,"
                        + " display_name=?, username=?, bio=? WHERE id=?",
                origin, dest, name, username, bio, id);
        service.join(id, community);
        return id;
    }

    private List<UUID> searched(String q) {
        return service.searchMembers(u1, community, q, 0, 20).userIds();
    }

    @Test
    void memberPagesListEveryoneOnceInJoiningOrder() throws Exception {
        service.join(u1, community);
        for (int i = 0; i < 6; i++) {
            member("p" + i, "Member " + i, "member" + i, null);
        }
        // Everyone but the first joined at the same moment.
        jdbc.update("UPDATE community_memberships SET joined_at=now() WHERE user_id<>?", u1);
        jdbc.update("UPDATE community_memberships SET joined_at=now() - interval '1 day' WHERE user_id=?", u1);
        var expected = jdbc.queryForList("SELECT user_id::text FROM community_memberships"
                + " ORDER BY joined_at, user_id", String.class);

        var listed = new java.util.ArrayList<String>();
        for (int page = 0; page < 3; page++) {
            var body = mvc.perform(get("/api/v1/communities/" + community + "/members")
                            .param("page", "" + page).param("s", "3").with(as(u1)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.total").value(7))
                    .andReturn().getResponse().getContentAsString();
            listed.addAll(com.jayway.jsonpath.JsonPath.<List<String>>read(body, "$.items[*].id"));
        }
        assertEquals(expected, listed);
    }

    @Test
    void memberSearchCoversEveryoneAndPutsNamesFirst() throws Exception {
        service.join(u1, community);
        var hanna = member("m1", "Hanna Tesfaye", "hannat", "Nurse in Leeds");
        var tesfa = member("m2", "Tesfa Alemu", "tesfa_a", null);
        var helper = member("m3", "Elias Getachew", "elias", "Electrician, ask for Tesfaye");

        assertEquals(List.of(tesfa, hanna, helper), searched("tesfa"));
        assertEquals(List.of(hanna), searched("HANNA tes"));
        assertEquals(List.of(tesfa), searched("@tesfa_"));               // _ is not a wildcard
        assertEquals(List.of(helper), searched("electric"));
        assertEquals(List.of(), searched("%%"));
        assertEquals(List.of(), searched("h"));
        var second = service.searchMembers(u1, community, "tesfa", 1, 2);
        assertEquals(List.of(helper), second.userIds());
        assertEquals(3, second.total());

        mvc.perform(get("/api/v1/communities/" + community + "/members").param("q", "tesfa").with(as(u1)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(3))
                .andExpect(jsonPath("$.items[0].id").value(tesfa.toString()))
                .andExpect(jsonPath("$.items[2].id").value(helper.toString()));
    }

    @Test
    void memberSearchLeavesOutPeopleTheViewerMayNotFind() {
        service.join(u1, community);
        var visible = member("m1", "Sara One", "sara1", null);
        var blocked = member("m2", "Sara Two", "sara2", null);
        var blocker = member("m3", "Sara Three", "sara3", null);
        var hidden = member("m4", "Sara Four", "sara4", null);
        var suspended = member("m5", "Sara Five", "sara5", null);
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?),(?,?)",
                u1, blocked, blocker, u1);
        jdbc.update("INSERT INTO user_privacy_settings(user_id,profile_discoverable) VALUES(?,false)"
                + " ON CONFLICT(user_id) DO UPDATE SET profile_discoverable=false", hidden);
        jdbc.update("UPDATE users SET account_status='SUSPENDED' WHERE id=?", suspended);
        var left = member("m6", "Sara Six", "sara6", null);
        jdbc.update("UPDATE community_memberships SET status='LEFT' WHERE user_id=?", left);

        assertEquals(List.of(visible), searched("sara"));
        assertEquals("NOT_A_MEMBER", assertThrows(ResponseStatusException.class,
                () -> service.searchMembers(user("m7"), community, "sara", 0, 20)).getReason());
    }

    @Test
    void roleChangesAndLastAdminProtection() {
        service.join(u1, community);
        service.join(u2, community);
        jdbc.update("UPDATE community_memberships SET role='COMMUNITY_ADMIN'"
                + " WHERE user_id=?", u1);
        assertTrue(api.isCommunityAdmin(u1, community));
        assertFalse(api.isCommunityAdmin(u2, community));
        // admin promotes u2
        service.changeRole(u1, community, u2, "MODERATOR");
        assertTrue(api.isModeratorOrAbove(u2, community));
        // demoting sole admin is blocked
        assertThrows(ResponseStatusException.class,
                () -> service.changeRole(u1, community, u1, "MEMBER"));
        // non-admin cannot change roles
        assertThrows(ResponseStatusException.class,
                () -> service.changeRole(u2, community, u1, "MEMBER"));
        // non-admin cannot remove
        assertThrows(ResponseStatusException.class,
                () -> service.removeMember(u2, community, u1));
    }

    @Test
    void defaultAndExtendedCapabilitiesUseCentralPolicyAndReversibleBilling() {
        service.completeOnboarding(u1);
        assertEquals("DEFAULT", api.activeContext(u1).accessType());
        assertTrue(api.activeContext(u1).moduleEnabled("BUSINESS_DIRECTORY"));
        assertEquals("DEFAULT_COMMUNITY",
                api.actionEligibility(u1, "EXTENDED_FEED_POST_PUBLISH").source());

        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('France','FR','FRA')");
        UUID france = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='FR'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('ET in FR','et-in-fr',?,?)", origin, france);
        UUID extended = jdbc.queryForObject("SELECT id FROM communities WHERE slug='et-in-fr'", UUID.class);
        service.join(u1, extended);
        service.setActiveCommunity(u1, extended);

        var context = api.activeContext(u1);
        assertEquals("ORIGIN_EXTENDED", context.accessType());
        assertTrue(context.moduleEnabled("FEED"));
        assertTrue(context.moduleEnabled("REELS"));
        assertTrue(context.moduleEnabled("MATCHMAKING"));
        assertTrue(context.moduleEnabled("COMMUNITY_HELP"));
        assertFalse(context.moduleEnabled("BUSINESS_DIRECTORY"));
        assertThrows(ResponseStatusException.class, () -> api.requireModule(u1, extended, "BUSINESS_DIRECTORY"));
        // Posting outside the default community is a premium right: denied on
        // the free plan, with no credit or per-post path.
        var denied = api.actionEligibility(u1, "EXTENDED_FEED_POST_PUBLISH");
        assertFalse(denied.allowed());
        assertEquals("PREMIUM_REQUIRED", denied.reason());
        var noPremium = assertThrows(ResponseStatusException.class, () -> api.consumeExtendedAction(
                u1, extended, "EXTENDED_FEED_POST_PUBLISH", "community-test-0"));
        assertEquals("PREMIUM_REQUIRED", noPremium.getReason());
        grantPremium(u1, "PAST_DUE");
        assertFalse(api.actionEligibility(u1, "EXTENDED_FEED_POST_PUBLISH").allowed());
        jdbc.update("UPDATE billing_subscriptions SET status='ACTIVE' WHERE user_id=?", u1);
        // Premium members get a configurable allowance per non-default community.
        allowance("EXTENDED_FEED_POST_PUBLISH", 1);
        var eligible = api.actionEligibility(u1, "EXTENDED_FEED_POST_PUBLISH");
        assertTrue(eligible.allowed());
        assertEquals(1, eligible.remainingFreeQuota());
        api.consumeExtendedAction(u1, extended, "EXTENDED_FEED_POST_PUBLISH", "community-test-1");
        api.consumeExtendedAction(u1, extended, "EXTENDED_FEED_POST_PUBLISH", "community-test-1");
        assertEquals("ENTITLEMENT_QUOTA_EXCEEDED", assertThrows(ResponseStatusException.class,
                () -> api.consumeExtendedAction(u1, extended, "EXTENDED_FEED_POST_PUBLISH",
                        "community-test-1b")).getReason());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM billing_usage_records"
                + " WHERE target_id=?", Integer.class, extended));
        jdbc.update("DELETE FROM billing_usage_records WHERE target_id=?", extended);

        // Metered Extended actions (matchmaking likes) keep reversible quota billing.
        jdbc.update("INSERT INTO billing_plan_entitlements(plan_id,feature_id,enabled,"
                + "quantity_limit,reset_period) SELECT p.id,f.id,true,2,'MONTH'"
                + " FROM billing_plans p,billing_features f WHERE p.plan_key='SILVER'"
                + " AND f.feature_key='EXTENDED_MATCHMAKING_LIKE'"
                + " ON CONFLICT(plan_id,feature_id) DO UPDATE SET enabled=true,"
                + "quantity_limit=2,reset_period='MONTH'");
        assertEquals(2, api.actionEligibility(u1, "EXTENDED_MATCHMAKING_LIKE")
                .remainingFreeQuota());
        api.consumeExtendedAction(u1, extended, "EXTENDED_MATCHMAKING_LIKE", "community-test-2");
        api.consumeExtendedAction(u1, extended, "EXTENDED_MATCHMAKING_LIKE", "community-test-2");
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM billing_usage_records"
                + " WHERE target_id=?", Integer.class, extended));
        assertEquals(1, api.actionEligibility(u1, "EXTENDED_MATCHMAKING_LIKE")
                .remainingFreeQuota());

        UUID usage = jdbc.queryForObject("SELECT id FROM billing_usage_records WHERE target_id=?",
                UUID.class, extended);
        billing.reverseUsage(usage, u1, "Integration test reversal");
        assertEquals(2, api.actionEligibility(u1, "EXTENDED_MATCHMAKING_LIKE")
                .remainingFreeQuota());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM billing_usage_records"
                + " WHERE target_id=? AND reversed_at IS NOT NULL", Integer.class, extended));

        service.leave(u1, extended);
        assertEquals("LEFT", api.membershipOf(u1, extended).orElseThrow().status());
        assertEquals("ACTIVE", service.join(u1, extended).status());
    }

    /** Sets the SILVER (premium) plan's monthly allowance for a feature. */
    private void allowance(String featureKey, int perMonth) {
        jdbc.update("INSERT INTO billing_plan_entitlements(plan_id,feature_id,enabled,"
                + "quantity_limit,reset_period) SELECT p.id,f.id,true,?,'MONTH'"
                + " FROM billing_plans p,billing_features f WHERE p.plan_key='SILVER'"
                + " AND f.feature_key=? ON CONFLICT(plan_id,feature_id) DO UPDATE SET enabled=true,"
                + "quantity_limit=EXCLUDED.quantity_limit,reset_period='MONTH'", perMonth, featureKey);
    }

    private void grantPremium(UUID userId, String status) {
        jdbc.update("INSERT INTO billing_subscriptions(plan_id,user_id,status,"
                + "current_period_start,current_period_end) SELECT id,?,?,now(),"
                + "now() + interval '30 days' FROM billing_plans WHERE plan_key='SILVER'",
                userId, status);
    }

    @Test
    void extendedPublicationRequiresPremiumAndReplayCreatesOnePost() throws Exception {
        service.completeOnboarding(u1);
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('France','FR','FRA')");
        UUID france = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='FR'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('ET in FR','et-in-fr',?,?)", origin, france);
        UUID extended = jdbc.queryForObject("SELECT id FROM communities WHERE slug='et-in-fr'",
                UUID.class);
        service.join(u1, extended);
        service.setActiveCommunity(u1, extended);

        var asU1 = authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(u1, UUID.randomUUID(), "c1@test.com", List.of()),
                null, List.of()));
        String request = "{\"communityId\":\"" + extended
                + "\",\"postType\":\"GENERAL\",\"body\":\"one allowance\","
                + "\"idempotencyKey\":\"extended-publication-replay\"}";
        mvc.perform(post("/api/v1/feed/posts").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("PREMIUM_REQUIRED"));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM feed_posts WHERE community_id=?",
                Integer.class, extended));
        grantPremium(u1, "ACTIVE");
        allowance("EXTENDED_FEED_POST_PUBLISH", 5);
        var first = mvc.perform(post("/api/v1/feed/posts").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(status().isOk()).andReturn();
        String id = com.jayway.jsonpath.JsonPath.read(
                first.getResponse().getContentAsString(), "$.id");
        mvc.perform(post("/api/v1/feed/posts").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON).content(request))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id));

        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM feed_posts WHERE community_id=?",
                Integer.class, extended));
        // One allowance unit for the one post, not one per replay.
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM billing_usage_records"
                + " WHERE target_id=?", Integer.class, extended));
    }

    @Test
    void anyActiveCommunityCanBeDiscoveredJoinedAndBrowsed() {
        service.completeOnboarding(u1);
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('Eritrea','ER','ERI')");
        UUID eritrea = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='ER'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('ER in DE','er-in-de',?,?)", eritrea, dest);
        UUID otherOrigin = jdbc.queryForObject("SELECT id FROM communities WHERE slug='er-in-de'", UUID.class);

        // Listed; the user's own default community is not offered again.
        var available = service.availableCommunities(u1);
        assertTrue(available.stream().anyMatch(c -> c.id().equals(otherOrigin)));
        assertTrue(available.stream().noneMatch(c -> c.id().equals(community)));

        // Joining never changes the user's countries, and the default stays the default.
        var before = jdbc.queryForMap("SELECT origin_country_id,current_country_id FROM profiles WHERE id=?", u1);
        service.join(u1, otherOrigin);
        assertEquals("SECONDARY", api.membershipOf(u1, otherOrigin).orElseThrow().membershipType());
        assertEquals(before, jdbc.queryForMap("SELECT origin_country_id,current_country_id FROM profiles"
                + " WHERE id=?", u1));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM community_memberships WHERE user_id=?"
                + " AND membership_type='PRIMARY' AND status='ACTIVE'", Integer.class, u1));

        // Browsable as the active community.
        service.setActiveCommunity(u1, otherOrigin);
        assertEquals(otherOrigin, api.activeCommunityId(u1).orElseThrow());
        assertEquals(otherOrigin, api.activeContext(u1).communityId());
    }

    @Test
    void countryChangesMoveTheHomeAndKeepEveryMembership() {
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('France','FR','FRA')");
        UUID france = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='FR'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('ET in FR','et-in-fr',?,?),('DE in DE','de-in-de',?,?)",
                origin, france, dest, dest);
        UUID extended = jdbc.queryForObject("SELECT id FROM communities WHERE slug='et-in-fr'", UUID.class);
        UUID newDefault = jdbc.queryForObject("SELECT id FROM communities WHERE slug='de-in-de'", UUID.class);
        service.completeOnboarding(u1);
        service.join(u1, extended);

        jdbc.update("UPDATE profiles SET current_country_id=? WHERE id=?", france, u1);
        countryChanges.onCountriesChanged(new IdentityApi.CountriesChangedEvent(
                u1, origin, dest, origin, france));
        assertEquals(extended, identity.defaultCommunityId(u1).orElseThrow());
        assertEquals(extended, identity.activeCommunityId(u1).orElseThrow());
        assertEquals("ACTIVE", api.membershipOf(u1, community).orElseThrow().status());
        assertEquals("SECONDARY", api.membershipOf(u1, community).orElseThrow().membershipType());
        assertEquals("PRIMARY", api.membershipOf(u1, extended).orElseThrow().membershipType());

        waivePreviousMove(u1);
        jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=? WHERE id=?",
                dest, dest, u1);
        countryChanges.onCountriesChanged(new IdentityApi.CountriesChangedEvent(
                u1, origin, france, dest, dest));
        assertEquals(newDefault, identity.defaultCommunityId(u1).orElseThrow());
        assertEquals(newDefault, identity.activeCommunityId(u1).orElseThrow());
        // Communities of the old origin stay joined, now as secondary ones.
        assertEquals("ACTIVE", api.membershipOf(u1, community).orElseThrow().status());
        assertEquals("ACTIVE", api.membershipOf(u1, extended).orElseThrow().status());
        assertEquals("SECONDARY", api.membershipOf(u1, extended).orElseThrow().membershipType());
        assertEquals("ACTIVE", api.membershipOf(u1, newDefault).orElseThrow().status());
        assertEquals("PRIMARY", api.membershipOf(u1, newDefault).orElseThrow().membershipType());
    }

    @Test
    void theHomeCanMoveOnlyOncePerWaitingPeriodUnlessSupportWaivesIt() {
        UUID french = anotherCommunity("ET in FR", "et-in-fr", "France", "FR", "FRA");
        UUID france = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='FR'", UUID.class);
        service.completeOnboarding(u1);

        var before = homes.previewMove(u1, null, france);
        assertTrue(before.homeChanges());
        assertTrue(before.allowed());
        assertEquals(community, before.currentHome().id());
        assertEquals(french, before.newHome().id());
        assertEquals(30, before.cooldownDays());

        moveTo(u1, dest, france);
        assertEquals(french, identity.defaultCommunityId(u1).orElseThrow());

        var after = homes.previewMove(u1, null, dest);
        assertFalse(after.allowed());
        assertTrue(after.nextChangeAllowedAt().isAfter(java.time.Instant.now()));
        assertEquals("COUNTRY_CHANGE_COOLDOWN", assertThrows(ResponseStatusException.class,
                () -> moveTo(u1, france, dest)).getReason());
        assertEquals(french, identity.defaultCommunityId(u1).orElseThrow());

        UUID admin = user("admin");
        assertThrows(ResponseStatusException.class,
                () -> accessAdmin.waiveCountryChangeWait(u1, u1));
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type)"
                + " VALUES(?,'PLATFORM_ADMIN','GLOBAL')", admin);
        assertEquals(1, accessAdmin.waiveCountryChangeWait(admin, u1));
        moveTo(u1, france, dest);
        assertEquals(community, identity.defaultCommunityId(u1).orElseThrow());
    }

    @Test
    void theProfileUpdateItselfIsRolledBackDuringTheWaitingPeriod() throws Exception {
        anotherCommunity("ET in FR", "et-in-fr", "France", "FR", "FRA");
        UUID france = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='FR'", UUID.class);
        jdbc.update("UPDATE profiles SET username='mover', display_name='Mover',"
                + " profile_completed_at=now() WHERE id=?", u1);
        service.completeOnboarding(u1);

        mvc.perform(patch("/api/v1/me/profile").with(as(u1)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentCountryId\":\"" + france + "\"}")).andExpect(status().isOk());
        mvc.perform(patch("/api/v1/me/profile").with(as(u1)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentCountryId\":\"" + dest + "\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("COUNTRY_CHANGE_COOLDOWN"));
        assertEquals(france, jdbc.queryForObject(
                "SELECT current_country_id FROM profiles WHERE id=?", UUID.class, u1));
    }

    @Test
    void anUnfinishedProfileCannotHopBetweenHomes() throws Exception {
        UUID french = anotherCommunity("ET in FR", "et-in-fr", "France", "FR", "FRA");
        UUID france = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='FR'", UUID.class);
        jdbc.update("UPDATE profiles SET display_name=NULL, profile_completed_at=NULL WHERE id=?", u1);
        service.completeOnboarding(u1);

        mvc.perform(patch("/api/v1/me/profile").with(as(u1)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentCountryId\":\"" + france + "\"}")).andExpect(status().isOk());
        assertEquals(french, identity.defaultCommunityId(u1).orElseThrow());
        mvc.perform(patch("/api/v1/me/profile").with(as(u1)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentCountryId\":\"" + dest + "\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("COUNTRY_CHANGE_COOLDOWN"));
    }

    @Test
    void movingToAPairWithoutACommunityGivesUpTheHomeButKeepsReading() {
        service.completeOnboarding(u1);
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('Italy','IT','ITA')");
        UUID italy = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='IT'", UUID.class);

        var preview = homes.previewMove(u1, null, italy);
        assertTrue(preview.homeChanges());
        assertEquals(null, preview.newHome());
        moveTo(u1, dest, italy);

        assertTrue(identity.defaultCommunityId(u1).isEmpty());
        assertEquals("SECONDARY", api.membershipOf(u1, community).orElseThrow().membershipType());
        assertEquals(community, api.activeCommunityId(u1).orElseThrow());
    }

    @Test
    void changingCountriesBeforeJoiningAnythingIsFreeAndJoinsNothing() {
        anotherCommunity("ET in FR", "et-in-fr", "France", "FR", "FRA");
        UUID france = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='FR'", UUID.class);
        moveTo(u1, dest, france);
        moveTo(u1, france, dest);
        assertTrue(api.membershipsOf(u1).isEmpty());
    }

    @Test
    void aPairWithoutACommunityStartsByReadingOthersAndIsToldWhenItsOwnOpens() throws Exception {
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('Italy','IT','ITA')");
        UUID italy = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='IT'", UUID.class);
        jdbc.update("UPDATE profiles SET current_country_id=? WHERE id=?", italy, u1);

        mvc.perform(post("/api/v1/me/onboarding/read-only").with(as(u1))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"communityIds\":[],\"notifyMe\":true}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/me/onboarding/read-only").with(as(u1))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"communityIds\":[\"" + community + "\"],\"notifyMe\":true}"))
                .andExpect(status().isNoContent());

        assertEquals(community, api.activeCommunityId(u1).orElseThrow());
        assertTrue(identity.defaultCommunityId(u1).isEmpty());
        assertEquals("PREMIUM_REQUIRED",
                api.actionEligibility(u1, "EXTENDED_FEED_POST_PUBLISH").reason());
        assertTrue(homes.isWaiting(u1));
        assertEquals(0, homes.notifyOpenedCommunities());

        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('ET in IT','et-in-it',?,?)", origin, italy);
        assertEquals(1, homes.notifyOpenedCommunities());
        assertEquals(0, homes.notifyOpenedCommunities());       // told once
        assertFalse(homes.isWaiting(u1));
        assertEquals("Now open: ET in IT", jdbc.queryForObject(
                "SELECT title FROM notifications WHERE recipient_user_id=?", String.class, u1));
        assertThrows(ResponseStatusException.class, () -> homes.joinWaitlist(u1));
    }

    @Test
    void aPairWithACommunityCannotSkipItsHome() {
        assertEquals("COMMUNITY_AVAILABLE", assertThrows(ResponseStatusException.class,
                () -> homes.startWithoutHome(u1, List.of(community), false)).getReason());
    }

    /** What a profile update does: change the country, then tell the listener. */
    private void moveTo(UUID userId, UUID from, UUID to) {
        jdbc.update("UPDATE profiles SET current_country_id=? WHERE id=?", to, userId);
        try {
            countryChanges.onCountriesChanged(new IdentityApi.CountriesChangedEvent(
                    userId, origin, from, origin, to));
        } catch (ResponseStatusException e) {
            // The real update shares the listener's transaction and rolls back.
            jdbc.update("UPDATE profiles SET current_country_id=? WHERE id=?", from, userId);
            throw e;
        }
    }

    private void waivePreviousMove(UUID userId) {
        jdbc.update("UPDATE community_country_changes SET waived_at=now() WHERE user_id=?", userId);
    }

    private static org.springframework.test.web.servlet.request.RequestPostProcessor as(UUID userId) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(userId, UUID.randomUUID(), "c1@test.com", List.of()),
                null, List.of()));
    }

    @Test
    void aCommunitySharingNoCountryIsReadableButWithoutDatingOrItsMemberList() throws Exception {
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES"
                + "('Eritrea','ER','ERI'),('France','FR','FRA')");
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " SELECT 'ER in FR','er-in-fr',o.id,d.id FROM countries o, countries d"
                + " WHERE o.iso2='ER' AND d.iso2='FR'");
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " SELECT 'ER in DE','er-in-de',id,? FROM countries WHERE iso2='ER'", dest);
        UUID unrelated = jdbc.queryForObject("SELECT id FROM communities WHERE slug='er-in-fr'", UUID.class);
        UUID neighbours = jdbc.queryForObject("SELECT id FROM communities WHERE slug='er-in-de'", UUID.class);
        service.completeOnboarding(u1);
        service.join(u1, neighbours);                       // shares the residence country
        service.join(u2, unrelated);
        jdbc.update("INSERT INTO user_follows(follower_user_id,followed_user_id) VALUES(?,?)", u1, u2);
        service.join(u1, unrelated);
        service.setActiveCommunity(u1, unrelated);

        var context = api.activeContext(u1);
        assertFalse(context.sharesCountry());
        assertTrue(context.moduleEnabled("FEED"));
        assertFalse(context.moduleEnabled("MATCHMAKING"));
        assertTrue(api.context(u1, neighbours).sharesCountry());
        assertTrue(api.context(u1, neighbours).moduleEnabled("MATCHMAKING"));
        assertEquals("MEMBER_LIST_RESTRICTED", assertThrows(ResponseStatusException.class,
                () -> service.members(u1, unrelated, 0, 20)).getReason());
        assertEquals("MEMBER_LIST_RESTRICTED", assertThrows(ResponseStatusException.class,
                () -> service.searchMembers(u1, unrelated, "te", 0, 20)).getReason());
        assertEquals(1, service.members(u1, neighbours, 0, 20).size());
        mvc.perform(get("/api/v1/communities/" + unrelated + "/members/" + u2).with(as(u1)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("MEMBER_LIST_RESTRICTED"));
        mvc.perform(get("/api/v1/communities/" + unrelated + "/members/" + u1).with(as(u1)))
                .andExpect(status().isOk());                // their own membership
        var pulse = pulseService.pulse(u1, unrelated);
        assertEquals(2, pulse.memberCount());
        assertTrue(pulse.newMembers().isEmpty());
        assertTrue(pulse.suggestedMembers().isEmpty());
        var card = overviews.overviews(u1, List.of(unrelated)).get(0);
        assertTrue(card.followedPreview().isEmpty());
        assertEquals(0, card.followedCount());

        // Its moderators still need the list.
        jdbc.update("UPDATE community_memberships SET role='MODERATOR'"
                + " WHERE user_id=? AND community_id=?", u1, unrelated);
        assertEquals(2, service.members(u1, unrelated, 0, 20).size());
    }

    @Test
    void theHomeCommunityCannotBeLeft() {
        service.completeOnboarding(u1);

        assertEquals("DEFAULT_COMMUNITY_REQUIRED", assertThrows(ResponseStatusException.class,
                () -> service.leave(u1, community)).getReason());

        assertEquals("ACTIVE", api.membershipOf(u1, community).orElseThrow().status());
        assertEquals(community, identity.activeCommunityId(u1).orElseThrow());
        assertEquals(community, identity.defaultCommunityId(u1).orElseThrow());
    }

    @Test
    void joiningTheMatchingCommunityMakesItHome() {
        service.join(u1, community);
        assertEquals(community, identity.defaultCommunityId(u1).orElseThrow());
    }

    @Test
    void switchingToSecondaryCommunityIsGatedByViewEntitlement() throws Exception {
        service.completeOnboarding(u1);
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('France','FR','FRA')");
        UUID france = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='FR'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('ET in FR','et-in-fr',?,?)", origin, france);
        UUID extended = jdbc.queryForObject("SELECT id FROM communities WHERE slug='et-in-fr'", UUID.class);
        service.join(u1, extended);
        assertEquals("SECONDARY", api.membershipOf(u1, extended).orElseThrow().membershipType());

        var asU1 = authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(u1, UUID.randomUUID(), "c1@test.com", List.of()),
                null, List.of()));

        // Unconfigured -> free by default (V34 seed row).
        mvc.perform(put("/api/v1/me/active-community").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"communityId\":\"" + extended + "\"}"))
                .andExpect(status().isOk());
        assertEquals(extended, api.activeCommunityId(u1).orElseThrow());

        // Admin disables the feature globally -> denied.
        jdbc.update("UPDATE feature_access_rules SET is_enabled=false"
                + " WHERE feature_key='VIEW_SAME_ORIGIN_COMMUNITY_CONTENT'"
                + " AND community_id IS NULL AND country_id IS NULL");
        service.setActiveCommunity(u1, null);

        mvc.perform(put("/api/v1/me/active-community").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"communityId\":\"" + extended + "\"}"))
                .andExpect(status().isForbidden());
        assertTrue(api.activeCommunityId(u1).isEmpty());
    }

    @Test
    void shopModuleGateBlocksShopDiscoveryAndPurchasesButNotOrdersSellersOrWebhooks() throws Exception {
        service.completeOnboarding(u1);
        var asU1 = authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(u1, UUID.randomUUID(), "c1@test.com", List.of()),
                null, List.of()));
        UUID ref = UUID.randomUUID();
        String code = "COMMUNITY_MODULE_NOT_AVAILABLE";

        // Module on (launch default): discovery is not blocked by the gate.
        var open = mvc.perform(get("/api/v1/shop/products").param("marketCountryId", ref.toString())
                .with(asU1)).andReturn().getResponse().getContentAsString();
        assertFalse(open.contains(code), open);

        jdbc.update("INSERT INTO feature_flags(flag_key,community_id,is_enabled)"
                + " VALUES('COMMUNITY_MODULE_SHOP_MARKETPLACE',?,false)", community);
        assertFalse(api.activeContext(u1).moduleEnabled("SHOP_MARKETPLACE"));

        // Discovery and new purchases are gated.
        mvc.perform(get("/api/v1/shop/products").param("marketCountryId", ref.toString()).with(asU1))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value(code));
        mvc.perform(get("/api/v1/shop/products/" + ref).param("marketCountryId", ref.toString())
                .with(asU1)).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value(code));
        mvc.perform(get("/api/v1/shop/shops/" + ref).with(asU1))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value(code));
        mvc.perform(get("/api/v1/shop/me/cart/count").with(asU1))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value(code));
        mvc.perform(post("/api/v1/shop/me/cart/items").with(asU1).contentType(MediaType.APPLICATION_JSON)
                        .content("{}")).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(code));
        mvc.perform(get("/api/v1/shop/me/wishlist").param("marketCountryId", ref.toString()).with(asU1))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value(code));
        mvc.perform(post("/api/v1/shop/me/checkout/quote").with(asU1).contentType(MediaType.APPLICATION_JSON)
                        .content("{}")).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(code));

        // Global reference data, in-flight orders, seller operations, webhooks and the hosted
        // checkout return are never gated by the active community.
        for (var request : List.of(
                get("/api/v1/shop/markets"), get("/api/v1/shop/categories"),
                get("/api/v1/shop/me/orders"), get("/api/v1/shop/me/returns"),
                get("/api/v1/shop/me/addresses"), get("/api/v1/shop/seller/onboarding"),
                get("/api/v1/shop/seller/shops"),
                post("/api/v1/shop/webhooks/stripe").contentType(MediaType.APPLICATION_JSON).content("{}"),
                get("/api/v1/shop/checkout/return").param("orderId", ref.toString()))) {
            String body = mvc.perform(request.with(asU1)).andReturn().getResponse().getContentAsString();
            assertFalse(body.contains(code), request + " -> " + body);
        }

        // Switching the module back on lifts the gate.
        jdbc.update("UPDATE feature_flags SET is_enabled=true WHERE flag_key='COMMUNITY_MODULE_SHOP_MARKETPLACE'");
        String reopened = mvc.perform(get("/api/v1/shop/me/cart/count").with(asU1))
                .andReturn().getResponse().getContentAsString();
        assertFalse(reopened.contains(code), reopened);
    }

    @Test
    void httpEndpointsWork() throws Exception {
        var asU1 = authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(u1, UUID.randomUUID(), "c1@test.com", List.of()), null, List.of()));
        mvc.perform(get("/api/v1/me/communities/available").with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(community.toString()));
        mvc.perform(post("/api/v1/communities/" + community + "/join").with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"));
        mvc.perform(get("/api/v1/me/communities").with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].communityId").value(community.toString()));
        mvc.perform(put("/api/v1/me/active-community").with(asU1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"communityId\":\"" + community + "\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/me/active-community").with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.communityId").value(community.toString()));
        mvc.perform(get("/api/v1/communities/my-access").with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.communities[0].accessType").value("DEFAULT"))
                .andExpect(jsonPath("$.communities[0].modules.BUSINESS_DIRECTORY").value(true));
        mvc.perform(get("/api/v1/me/community-actions/EXTENDED_FEED_POST_PUBLISH/eligibility")
                        .with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.source").value("DEFAULT_COMMUNITY"))
                .andExpect(jsonPath("$.consumptionRequired").value(false));
        mvc.perform(get("/api/v1/communities/" + community + "/members").with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1));
        mvc.perform(delete("/api/v1/communities/" + community + "/membership")
                        .with(asU1)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DEFAULT_COMMUNITY_REQUIRED"));
        UUID other = anotherCommunity("ET in FR", "et-in-fr", "France", "FR", "FRA");
        mvc.perform(post("/api/v1/communities/" + other + "/join").with(asU1))
                .andExpect(status().isOk());
        mvc.perform(delete("/api/v1/communities/" + other + "/membership")
                        .with(asU1)).andExpect(status().isOk());
        mvc.perform(get("/api/v1/me/communities").with(asU1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/v1/me/communities"))
                .andExpect(status().isUnauthorized());
    }
}
