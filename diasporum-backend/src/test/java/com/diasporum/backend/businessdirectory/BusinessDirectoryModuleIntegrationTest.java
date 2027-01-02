package com.diasporum.backend.businessdirectory;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.businessaccounts.internal.application.BusinessAccountService;
import com.diasporum.backend.businessdirectory.internal.application.BusinessBranchService;
import com.diasporum.backend.businessdirectory.internal.application.BusinessDirectoryAdminService;
import com.diasporum.backend.businessdirectory.internal.application.BusinessDirectoryService;
import com.diasporum.backend.businessdirectory.internal.application.BusinessEngagementService;
import com.diasporum.backend.businessdirectory.internal.domain.DirectoryTypes;
import com.diasporum.backend.businessdirectory.internal.domain.DirectoryTypes.BusinessView;
import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.media.internal.infrastructure.integration.storage.StorageClient;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.math.BigDecimal;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.flywaydb.core.Flyway;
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
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Directory behavior against the real migrated PostgreSQL/PostGIS schema. */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class BusinessDirectoryModuleIntegrationTest {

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
            return new StorageClient() {
                public String presignPut(String key, String contentType, java.time.Duration ttl) {
                    return "https://r2.test/put/" + key;
                }
                public String presignGet(String key, java.time.Duration ttl) {
                    return "https://r2.test/get/" + key;
                }
                public java.util.Optional<StorageClient.ObjectMeta> head(String key) {
                    return java.util.Optional.of(new StorageClient.ObjectMeta(1024, "image/png"));
                }
                public java.util.Optional<byte[]> get(String key) {
                    return java.util.Optional.empty();
                }
                public void put(String key, byte[] data, String contentType) {
                }
                public void delete(String key) {
                }
            };
        }
    }

    @Autowired BusinessDirectoryService directory;
    @Autowired BusinessBranchService branches;
    @Autowired BusinessEngagementService engagement;
    @Autowired BusinessDirectoryAdminService admin;
    @Autowired BusinessAccountService accounts;
    @Autowired CommunityService communities;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID origin;
    private UUID destination;
    private UUID community;
    private UUID category;
    private UUID owner;
    private UUID reviewer;
    private UUID reviewer2;
    private UUID outsider;
    private UUID abroad;
    private UUID administrator;

    @BeforeEach
    void setup() {
        jdbc.execute("TRUNCATE business_listings,business_accounts,reports,"
                + "moderation_actions,audit_logs,direct_conversations CASCADE");
        jdbc.update("DELETE FROM global_user_roles");
        jdbc.update("DELETE FROM media_objects WHERE purpose='BUSINESS'");
        jdbc.update("DELETE FROM business_categories");
        jdbc.update("DELETE FROM addresses");
        for (String table : new String[]{"community_memberships", "external_identities",
                "profiles", "communities", "airports", "countries"}) {
            jdbc.update("DELETE FROM " + table);
        }
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES"
                + "('Ethiopia','ET','ETH'),('Germany','DE','DEU')");
        origin = country("ET");
        destination = country("DE");
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,"
                + "destination_country_id) VALUES('ET in DE','et-in-de',?,?)", origin,
                destination);
        community = jdbc.queryForObject("SELECT id FROM communities", UUID.class);
        jdbc.update("INSERT INTO business_categories(id,country_id,name,slug) VALUES"
                + "(?,NULL,'Restaurant','restaurant')", UUID.randomUUID());
        category = jdbc.queryForObject("SELECT id FROM business_categories", UUID.class);
        owner = user("bd-owner");
        reviewer = user("bd-reviewer");
        reviewer2 = user("bd-reviewer-two");
        outsider = user("bd-outsider");
        abroad = user("bd-abroad");
        administrator = user("bd-administrator");
        for (UUID user : new UUID[]{owner, reviewer, reviewer2, outsider, administrator}) {
            jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=?"
                    + " WHERE id=?", origin, destination, user);
        }
        jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=? WHERE id=?",
                origin, origin, abroad);
        for (UUID user : new UUID[]{owner, reviewer, reviewer2}) {
            communities.join(user, community);
        }
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type)"
                + " VALUES(?,'PLATFORM_ADMIN','GLOBAL')", administrator);
    }

    private UUID user(String subject) {
        return IdentityTestSupport.provision(ctx, ISSUER, subject);
    }

    private UUID country(String iso2) {
        return jdbc.queryForObject("SELECT id FROM countries WHERE iso2=?", UUID.class, iso2);
    }

    private RequestPostProcessor asUser(UUID userId) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(userId, UUID.randomUUID(), "directory@test.com",
                        List.of()), null, List.of()));
    }

    private BusinessView create(UUID actor, String name) {
        return directory.create(actor, new BusinessDirectoryService.CreateCommand(destination,
                null, category, name, "A directory integration test business", "+49 30 1234567",
                "hello@example.com", "https://example.com", "COUNTRY", null, null));
    }

    private BusinessView published(UUID actor, String name) {
        var business = create(actor, name);
        return directory.publish(actor, business.id());
    }

    private BusinessBranchService.AddressCommand address(String city, double latitude,
            double longitude) {
        return new BusinessBranchService.AddressCommand("Main street 1", null, city, null,
                "10115", null, latitude, longitude, false);
    }

    private BusinessBranchService.BranchCommand branch(String name, double latitude,
            double longitude, boolean primary) {
        return new BusinessBranchService.BranchCommand(name, null, primary, true,
                "Europe/Berlin", address("Berlin", latitude, longitude));
    }

    @Test
    void freshMigrationProvidesMessagingCompatibleDirectorySchemaAndSeparateTaxonomy() {
        assertEquals(3, jdbc.queryForObject("SELECT count(*) FROM flyway_schema_history"
                + " WHERE version IN ('6','7','8') AND success", Integer.class));
        for (String column : new String[]{"is_active", "timezone"}) {
            assertTrue(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM information_schema.columns"
                    + " WHERE table_name='business_locations' AND column_name='" + column + "')",
                    Boolean.class));
        }
        assertTrue(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM information_schema.columns"
                + " WHERE table_name='business_media' AND column_name='is_logo')", Boolean.class));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM job_categories WHERE id=?",
                Integer.class, category));

        String mediaConstraint = jdbc.queryForObject("SELECT pg_get_constraintdef(oid)"
                + " FROM pg_constraint WHERE conrelid='media_objects'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%purpose%'", String.class);
        assertTrue(mediaConstraint.contains("MESSAGE_IMAGE"));
        assertTrue(mediaConstraint.contains("MESSAGE_DOCUMENT"));
        assertTrue(mediaConstraint.contains("JOB"));
        assertTrue(mediaConstraint.contains("BUSINESS"));
    }

    @Test
    void directoryMigrationUpgradesDatabaseAtMessagingM4AndJobs() {
        try (PostgreSQLContainer upgraded = new PostgreSQLContainer(
                DockerImageName.parse("postgis/postgis:17-3.5")
                        .asCompatibleSubstituteFor("postgres"))) {
            upgraded.start();
            var dataSource = new DriverManagerDataSource(upgraded.getJdbcUrl(),
                    upgraded.getUsername(), upgraded.getPassword());
            Flyway.configure().dataSource(dataSource).target("7").load().migrate();
            var upgradeJdbc = new JdbcTemplate(dataSource);
            assertEquals(1, upgradeJdbc.queryForObject("SELECT count(*) FROM flyway_schema_history"
                    + " WHERE version='6' AND script='V6__messaging_m4_attachments.sql' AND success",
                    Integer.class));
            assertFalse(upgradeJdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM flyway_schema_history"
                    + " WHERE version='8')", Boolean.class));
            assertFalse(upgradeJdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM information_schema.columns"
                    + " WHERE table_name='business_locations' AND column_name='is_active')",
                    Boolean.class));
            assertEquals(1, upgradeJdbc.queryForObject("SELECT count(*)"
                    + " FROM flyway_schema_history WHERE version='7'"
                    + " AND script='V7__jobs_module.sql' AND success", Integer.class));
            assertTrue(upgradeJdbc.queryForObject("SELECT EXISTS(SELECT 1"
                    + " FROM information_schema.columns WHERE table_name='job_listings'"
                    + " AND column_name='deleted_at')", Boolean.class));

            Flyway.configure().dataSource(dataSource).load().migrate();

            assertEquals(1, upgradeJdbc.queryForObject("SELECT count(*) FROM flyway_schema_history"
                    + " WHERE version='8' AND script='V8__business_directory_operations.sql'"
                    + " AND success", Integer.class));
            assertTrue(upgradeJdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM information_schema.columns"
                    + " WHERE table_name='business_locations' AND column_name='is_active')",
                    Boolean.class));
            assertTrue(upgradeJdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM information_schema.columns"
                    + " WHERE table_name='business_media' AND column_name='is_logo')", Boolean.class));
            String mediaConstraint = upgradeJdbc.queryForObject("SELECT pg_get_constraintdef(oid)"
                    + " FROM pg_constraint WHERE conrelid='media_objects'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%purpose%'", String.class);
            assertTrue(mediaConstraint.contains("MESSAGE_IMAGE"));
            assertTrue(mediaConstraint.contains("MESSAGE_DOCUMENT"));
            assertTrue(mediaConstraint.contains("JOB"));
            assertTrue(mediaConstraint.contains("BUSINESS"));
        }
    }

    @Test
    void personalProfileLifecycleAndVisibilityAreEnforced() {
        var draft = create(owner, "Lifecycle Restaurant");
        assertEquals("DRAFT", draft.status());
        assertTrue(draft.canManage());
        assertThrows(ResponseStatusException.class, () -> directory.detail(reviewer, draft.id()));

        var published = directory.publish(owner, draft.id());
        assertEquals("PUBLISHED", published.status());
        assertFalse(directory.detail(reviewer, draft.id()).canManage());
        assertThrows(ResponseStatusException.class, () -> directory.detail(abroad, draft.id()));
        assertEquals("DRAFT", directory.unpublish(owner, draft.id()).status());
        assertThrows(ResponseStatusException.class, () -> directory.detail(reviewer, draft.id()));
        assertThrows(ResponseStatusException.class, () -> directory.update(reviewer, draft.id(),
                new BusinessDirectoryService.UpdateCommand(null, false, "Stolen", null, null,
                        null, null, null, null, null)));

        directory.delete(owner, draft.id());
        assertThrows(ResponseStatusException.class, () -> directory.detail(owner, draft.id()));
    }

    @Test
    void accountRolesRevocationAndMultipleProfilesAreLive() {
        var workspace = accounts.create(owner, "Habesha Group");
        onBusinessPlan(workspace.id(), "BUSINESS_SILVER");
        jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,role_key,"
                        + "invited_by_user_id,updated_by_user_id,accepted_at)"
                        + " VALUES(?,?,'EDITOR',?,?,now())", workspace.id(), reviewer, owner, owner);
        jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,role_key,"
                        + "invited_by_user_id,updated_by_user_id,accepted_at)"
                        + " VALUES(?,?,'LISTING_MANAGER',?,?,now())", workspace.id(), reviewer2,
                owner, owner);
        var command = new BusinessDirectoryService.CreateCommand(destination, workspace.id(),
                category, "Account Restaurant", "Business-owned directory profile", null, null,
                null, "COUNTRY", null, null);
        var first = directory.create(reviewer, command);
        var second = directory.create(reviewer, new BusinessDirectoryService.CreateCommand(
                destination, workspace.id(), category, "Account Travel", "Another public profile",
                null, null, null, "COUNTRY", null, null));
        var managedPage = directory.managed(reviewer, workspace.id(), null, 20);
        assertEquals(2, managedPage.items().size());
        assertTrue(managedPage.items().stream()
                .allMatch(b -> "Habesha Group".equals(b.businessAccountName())));
        assertTrue(directory.canManage(owner, directory.requireViewable(owner, first.id())));
        assertThrows(ResponseStatusException.class, () -> directory.create(reviewer2, command));

        jdbc.update("UPDATE business_account_members SET revoked_at=now(),revoked_by_user_id=?"
                + " WHERE business_account_id=? AND user_id=?", owner, workspace.id(), reviewer);
        assertThrows(ResponseStatusException.class,
                () -> directory.unpublish(reviewer, first.id()));
        assertTrue(directory.canManage(owner, directory.requireViewable(owner, second.id())));
    }

    @Test
    void branchesPrimarySelectionHoursAndDeactivationWork() {
        var business = published(owner, "Branch Restaurant");
        var first = branches.create(owner, business.id(), branch("Mitte", 52.5200, 13.4050, false));
        var second = branches.create(owner, business.id(), branch("East", 52.5210, 13.4150, true));
        assertTrue(first.primary());
        assertTrue(second.primary());
        assertFalse(branches.list(owner, business.id()).stream()
                .filter(b -> b.id().equals(first.id())).findFirst().orElseThrow().primary());

        var hours = branches.replaceHours(owner, business.id(), first.id(), List.of(
                new BusinessBranchService.HourCommand(1, LocalTime.of(9, 0),
                        LocalTime.of(17, 30), false),
                new BusinessBranchService.HourCommand(7, null, null, true)));
        assertEquals(2, hours.size());
        assertTrue(hours.get(1).closed());
        assertEquals("Europe/Berlin", branches.list(reviewer, business.id()).get(0).timezone());
        assertThrows(ResponseStatusException.class, () -> branches.deactivate(reviewer,
                business.id(), first.id()));

        branches.deactivate(owner, business.id(), second.id());
        var remaining = branches.list(reviewer, business.id());
        assertEquals(1, remaining.size());
        assertTrue(remaining.get(0).primary());
        assertEquals(2, remaining.get(0).hours().size());
    }

    @Test
    void primaryBranchIsReassignedOnEveryDeactivationPathAndCardsShowItsCity() {
        var business = published(owner, "Primary Restaurant");
        var mitte = branches.create(owner, business.id(), branch("Mitte", 52.5200, 13.4050, false));
        var potsdam = branches.create(owner, business.id(),
                new BusinessBranchService.BranchCommand("Potsdam", null, false, true,
                        "Europe/Berlin", address("Potsdam", 52.3906, 13.0645)));
        assertTrue(mitte.primary());
        assertFalse(potsdam.primary());
        assertEquals("Berlin", directory.detail(reviewer, business.id()).primaryCity());

        // Deactivating the primary through PATCH (not only DELETE) hands primary over.
        branches.update(owner, business.id(), mitte.id(),
                new BusinessBranchService.BranchCommand(null, null, null, false, null, null));
        var listed = branches.list(owner, business.id());
        assertFalse(listed.stream().filter(b -> b.id().equals(mitte.id())).findFirst()
                .orElseThrow().primary());
        assertTrue(listed.stream().filter(b -> b.id().equals(potsdam.id())).findFirst()
                .orElseThrow().primary());
        assertEquals("Potsdam", directory.detail(reviewer, business.id()).primaryCity());
        assertEquals("Potsdam", directory.discover(reviewer,
                new BusinessDirectoryService.SearchCommand(null, null, null, null,
                        "Primary Restaurant", null, null, null, null, null, null, null, null, null, 10))
                .items().get(0).primaryCity());

        // Un-flagging the only active primary keeps one primary.
        branches.update(owner, business.id(), potsdam.id(),
                new BusinessBranchService.BranchCommand(null, null, false, null, null, null));
        assertTrue(branches.list(reviewer, business.id()).get(0).primary());

        // An inactive branch is never primary, and inactive history does not stop the next
        // active branch from becoming primary.
        branches.deactivate(owner, business.id(), potsdam.id());
        assertNull(directory.detail(reviewer, business.id()).primaryCity());
        var dormant = branches.create(owner, business.id(),
                new BusinessBranchService.BranchCommand("Dormant", null, true, false,
                        "Europe/Berlin", address("Hamburg", 53.55, 9.99)));
        assertFalse(dormant.primary());
        var reopened = branches.create(owner, business.id(), branch("Reopened", 52.52, 13.40,
                false));
        assertTrue(reopened.primary());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM business_locations"
                + " WHERE business_id=? AND is_primary", Integer.class, business.id()));
    }

    @Test
    void branchAndOpeningHoursAreSavedTogetherOrNotAtAll() {
        var business = published(owner, "Hours Restaurant");
        var invalidHours = List.of(new BusinessBranchService.HourCommand(1, null, null, false));
        assertThrows(ResponseStatusException.class, () -> branches.create(owner, business.id(),
                new BusinessBranchService.BranchCommand("Mitte", null, true, true,
                        "Europe/Berlin", address("Berlin", 52.52, 13.405), invalidHours)));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM business_locations"
                + " WHERE business_id=?", Integer.class, business.id()));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM addresses",
                Integer.class));

        var created = branches.create(owner, business.id(),
                new BusinessBranchService.BranchCommand("Mitte", null, true, true,
                        "Europe/Berlin", address("Berlin", 52.52, 13.405), List.of(
                        new BusinessBranchService.HourCommand(1, LocalTime.of(9, 0),
                                LocalTime.of(18, 0), false),
                        new BusinessBranchService.HourCommand(7, null, null, true))));
        assertEquals(2, created.hours().size());

        // A failing hours update leaves the branch edit unapplied as well.
        assertThrows(ResponseStatusException.class, () -> branches.update(owner, business.id(),
                created.id(), new BusinessBranchService.BranchCommand("Renamed", null, null,
                        null, null, null, invalidHours)));
        var unchanged = branches.list(owner, business.id()).get(0);
        assertEquals("Mitte", unchanged.locationName());
        assertEquals(2, unchanged.hours().size());
        var updated = branches.update(owner, business.id(), created.id(),
                new BusinessBranchService.BranchCommand("Renamed", null, null, null, null,
                        null, List.of()));
        assertEquals("Renamed", updated.locationName());
        assertTrue(updated.hours().isEmpty());
    }

    @Test
    void managersSeeTheSelectedAudienceAndViewersFindTheirOwnReview() throws Exception {
        var selected = directory.create(owner, new BusinessDirectoryService.CreateCommand(
                destination, null, category, "Selected Restaurant", "Selected communities",
                null, null, null, "SELECTED_COMMUNITIES", null, List.of(community)));
        directory.publish(owner, selected.id());
        assertEquals(List.of(community),
                directory.detail(owner, selected.id()).selectedCommunityIds());
        assertNull(directory.detail(reviewer, selected.id()).selectedCommunityIds());
        assertNull(directory.discover(owner, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, "Selected", null, null, null, null, null, null, null, null, null, 10))
                .items().get(0).selectedCommunityIds());

        var business = published(owner, "Reviewed Restaurant");
        assertNull(engagement.myReview(reviewer, business.id()));
        var mine = engagement.createReview(reviewer, business.id(), 4, "Lovely injera");
        engagement.createReview(reviewer2, business.id(), 5, "Newer review on page one");
        // Even when the viewer's review is not on the first page, it is found directly.
        assertFalse(engagement.reviews(reviewer, business.id(), false, null, 1).items().get(0).mine());
        var found = engagement.myReview(reviewer, business.id());
        assertEquals(mine.id(), found.id());
        assertTrue(found.mine());
        assertNull(engagement.myReview(outsider, business.id()));

        mvc.perform(get("/api/v1/businesses/" + business.id() + "/reviews/me")
                        .with(asUser(reviewer)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.review.rating").value(4))
                .andExpect(jsonPath("$.review.mine").value(true));
        mvc.perform(get("/api/v1/businesses/" + business.id() + "/reviews/me")
                        .with(asUser(outsider)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.review").doesNotExist());
        mvc.perform(post("/api/v1/businesses/" + business.id() + "/locations")
                        .with(asUser(owner)).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"locationName\":\"HTTP\",\"address\":{\"city\":\"Berlin\"},"
                                + "\"hours\":[{\"dayOfWeek\":2,\"openTime\":\"10:00\","
                                + "\"closeTime\":\"20:00\",\"closed\":false}]}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.primaryCity").doesNotExist())
                .andExpect(jsonPath("$.hours[0].dayOfWeek").value(2))
                .andExpect(jsonPath("$.hours[0].openTime").value("10:00:00"));
    }

    @Test
    void keywordSearchTreatsWildcardCharactersLiterally() {
        published(owner, "100% Halal Grill");
        published(owner, "Plain Bakery");
        var percent = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, "%", null, null, null, null, null, null, null, null, null, 10));
        assertEquals(List.of("100% Halal Grill"),
                percent.items().stream().map(BusinessView::name).toList());
        var underscore = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, "_", null, null, null, null, null, null, null, null, null, 10));
        assertTrue(underscore.items().isEmpty());
    }

    @Test
    void discoveryFiltersPostGisNearbyAndCursorPagination() {
        var near = published(owner, "Near Restaurant");
        var far = published(owner, "Far Restaurant");
        var other = published(owner, "Other Cafe");
        branches.create(owner, near.id(), branch("Near", 52.5200, 13.4050, true));
        branches.create(owner, far.id(), branch("Far", 52.5300, 13.4150, true));
        branches.create(owner, other.id(), branch("Other", 52.5400, 13.4250, true));
        jdbc.update("UPDATE business_listings SET verification_status='VERIFIED' WHERE id=?",
                near.id());

        var firstPage = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                destination, null, category, "Berlin", "restaurant", null, null, null, null,
                null, null, null, "newest", null, 1));
        assertEquals(1, firstPage.items().size());
        assertNotNull(firstPage.nextCursor());
        var secondPage = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                destination, null, category, "Berlin", "restaurant", null, null, null, null,
                null, null, null, "newest", firstPage.nextCursor(), 1));
        assertEquals(1, secondPage.items().size());
        assertFalse(firstPage.items().get(0).id().equals(secondPage.items().get(0).id()));

        var nearby = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, true, null, null, null, 52.5201, 13.4051, 5000,
                "distance", null, 10));
        assertEquals(1, nearby.items().size());
        assertEquals(near.id(), nearby.items().get(0).id());
        assertNotNull(nearby.items().get(0).distanceMeters());
        assertTrue(nearby.items().get(0).distanceMeters() < 100);
    }

    @Test
    void communityAndSelectedCommunityVisibilityUseMembership() {
        var communityBusiness = directory.create(owner,
                new BusinessDirectoryService.CreateCommand(destination, null, category,
                        "Community Restaurant", "Only for community members", null, null, null,
                        "COMMUNITY", community, null));
        directory.publish(owner, communityBusiness.id());
        assertTrue(directory.detail(reviewer, communityBusiness.id()).id()
                .equals(communityBusiness.id()));
        assertThrows(ResponseStatusException.class,
                () -> directory.detail(outsider, communityBusiness.id()));

        var selected = directory.create(owner, new BusinessDirectoryService.CreateCommand(
                destination, null, category, "Selected Restaurant", "Selected communities", null,
                null, null, "SELECTED_COMMUNITIES", null, List.of(community)));
        directory.publish(owner, selected.id());
        assertEquals(2, directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, community, null, null, null, null, null, null, null, null, null, null, null, null, 20))
                .items().size());
        assertTrue(directory.discover(outsider, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, null, null, null, null, null, null, null, null, 20))
                .items().isEmpty());
    }

    @Test
    void discoveryReportsTotalCountsOpenNowAndTrustFilters() {
        var open = published(owner, "Always Open Cafe");
        var closed = published(owner, "Never Open Bistro");
        var noHours = published(owner, "Unscheduled Bakery");
        branches.create(owner, open.id(),
                new BusinessBranchService.BranchCommand("Mitte", null, true, true,
                        "Europe/Berlin", address("Berlin", 52.52, 13.405),
                        List.of(
                                new BusinessBranchService.HourCommand(1, LocalTime.of(0, 0), LocalTime.of(23, 59), false),
                                new BusinessBranchService.HourCommand(2, LocalTime.of(0, 0), LocalTime.of(23, 59), false),
                                new BusinessBranchService.HourCommand(3, LocalTime.of(0, 0), LocalTime.of(23, 59), false),
                                new BusinessBranchService.HourCommand(4, LocalTime.of(0, 0), LocalTime.of(23, 59), false),
                                new BusinessBranchService.HourCommand(5, LocalTime.of(0, 0), LocalTime.of(23, 59), false),
                                new BusinessBranchService.HourCommand(6, LocalTime.of(0, 0), LocalTime.of(23, 59), false),
                                new BusinessBranchService.HourCommand(7, LocalTime.of(0, 0), LocalTime.of(23, 59), false))));
        branches.create(owner, closed.id(),
                new BusinessBranchService.BranchCommand("Mitte", null, true, true,
                        "Europe/Berlin", address("Berlin", 52.52, 13.405),
                        List.of(
                                new BusinessBranchService.HourCommand(1, null, null, true),
                                new BusinessBranchService.HourCommand(2, null, null, true),
                                new BusinessBranchService.HourCommand(3, null, null, true),
                                new BusinessBranchService.HourCommand(4, null, null, true),
                                new BusinessBranchService.HourCommand(5, null, null, true),
                                new BusinessBranchService.HourCommand(6, null, null, true),
                                new BusinessBranchService.HourCommand(7, null, null, true))));

        var all = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, 20));
        assertEquals(3, all.totalCount());
        assertEquals(3, all.items().size());
        // The total reflects the whole filtered set, not the current page.
        var first = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, 1));
        assertEquals(3, first.totalCount());
        assertEquals(1, first.items().size());
        var rest = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, first.nextCursor(), 20));
        assertEquals(3, rest.totalCount());
        assertEquals(2, rest.items().size());

        var openNow = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, null, null, true,
                null, null, null, null, null, 20));
        assertEquals(List.of(open.id()), openNow.items().stream().map(BusinessView::id).toList());
        var closedNow = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, null, null, false,
                null, null, null, null, null, 20));
        assertEquals(List.of(closed.id()), closedNow.items().stream().map(BusinessView::id).toList());

        // Per-card open status resolves from the same hours data.
        var views = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, 20));
        var openView = views.items().stream().filter(v -> v.id().equals(open.id())).findFirst().orElseThrow();
        assertEquals(Boolean.TRUE, openView.openNow());
        assertNotNull(openView.openStatusTime());
        var closedView = views.items().stream().filter(v -> v.id().equals(closed.id())).findFirst().orElseThrow();
        assertEquals(Boolean.FALSE, closedView.openNow());
        var unscheduledView = views.items().stream().filter(v -> v.id().equals(noHours.id())).findFirst().orElseThrow();
        assertNull(unscheduledView.openNow());

        jdbc.update("UPDATE business_listings SET is_sponsored=true WHERE id=?", open.id());
        var sponsored = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, true, null, null,
                null, null, null, null, null, 20));
        assertEquals(1, sponsored.totalCount());
        assertEquals(open.id(), sponsored.items().get(0).id());

        jdbc.update("UPDATE business_listings SET average_rating=4.6,review_count=10 WHERE id=?", open.id());
        jdbc.update("UPDATE business_listings SET average_rating=4.9,review_count=3 WHERE id=?", closed.id());
        var rated = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, null, 4.8, null,
                null, null, null, null, null, 20));
        assertEquals(List.of(closed.id()), rated.items().stream().map(BusinessView::id).toList());

        // Most relevant: rating first, then review count, then recency.
        var relevant = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, null, null, null,
                null, null, null, "relevant", null, 20));
        assertEquals(List.of(closed.id(), open.id(), noHours.id()),
                relevant.items().stream().map(BusinessView::id).toList());
        var relevantPage = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, null, null, null,
                null, null, null, "relevant", null, 1));
        assertEquals(List.of(closed.id()),
                relevantPage.items().stream().map(BusinessView::id).toList());
        var relevantNext = directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                null, null, null, null, null, null, null, null, null,
                null, null, null, "relevant", relevantPage.nextCursor(), 20));
        assertTrue(relevantNext.items().stream().noneMatch(v -> v.id().equals(closed.id())));
    }

    @Test
    void reviewsRatingsOwnershipResponsesAndReportsWork() {
        var business = published(owner, "Review Restaurant");
        assertThrows(ResponseStatusException.class,
                () -> engagement.createReview(owner, business.id(), 5, "Own business"));
        var first = engagement.createReview(reviewer, business.id(), 5, "Excellent");
        assertThrows(ResponseStatusException.class,
                () -> engagement.createReview(reviewer, business.id(), 4, "Duplicate"));
        engagement.createReview(reviewer2, business.id(), 3, "Good");
        assertEquals(0, engagement.rating(reviewer, business.id()).averageRating()
                .compareTo(new BigDecimal("4.00")));
        assertEquals(2, engagement.rating(reviewer, business.id()).reviewCount());
        assertThrows(ResponseStatusException.class, () -> engagement.updateReview(reviewer2,
                business.id(), first.id(), 1, "Changed"));
        engagement.updateReview(reviewer, business.id(), first.id(), 1, "Updated");
        assertEquals(0, engagement.rating(reviewer, business.id()).averageRating()
                .compareTo(new BigDecimal("2.00")));
        var response = engagement.respondToReview(owner, business.id(), first.id(), "Thank you");
        assertEquals("Thank you", response.ownerResponse());
        assertEquals(2, engagement.reviews(reviewer, business.id(), false, null, 20).items().size());

        UUID report = engagement.reportReview(reviewer2, business.id(), first.id(), "SPAM", null);
        assertNotNull(report);
        assertThrows(ResponseStatusException.class, () -> engagement.reportReview(reviewer2,
                business.id(), first.id(), "SPAM", null));
        engagement.deleteReview(reviewer, business.id(), first.id());
        assertEquals(1, engagement.rating(reviewer, business.id()).reviewCount());
    }

    @Test
    void managersReadAndAnswerReviewsWhileTheProfileIsADraft() {
        var business = published(owner, "Review Bakery");
        var first = engagement.createReview(reviewer, business.id(), 5, "Excellent");
        var second = engagement.createReview(reviewer2, business.id(), 3, null);
        directory.unpublish(owner, business.id());
        assertThrows(ResponseStatusException.class,
                () -> engagement.reviews(reviewer, business.id(), false, null, 20));
        assertThrows(ResponseStatusException.class, () -> engagement.rating(reviewer, business.id()));
        assertEquals(2, engagement.rating(owner, business.id()).reviewCount());
        assertEquals(List.of(second.id(), first.id()), engagement.reviews(owner, business.id(), true, null, 20)
                .items().stream().map(r -> r.id()).toList());
        engagement.respondToReview(owner, business.id(), second.id(), "Thank you");
        assertEquals(List.of(first.id()), engagement.reviews(owner, business.id(), true, null, 20)
                .items().stream().map(r -> r.id()).toList());
        assertEquals(2, engagement.reviews(owner, business.id(), false, null, 20).items().size());
    }

    @Test
    void allPhotosOfAProfileAreSavedInOneStep() {
        var business = published(owner, "Photo Studio");
        UUID logo = businessImage(owner, "business/set-logo");
        UUID cover = businessImage(owner, "business/set-cover");
        UUID one = businessImage(owner, "business/set-1");
        UUID two = businessImage(owner, "business/set-2");
        directory.replaceMedia(owner, business.id(), logo, cover, List.of(one, two));
        // Photos change places and a new logo comes in; what was the logo is taken off.
        UUID next = businessImage(owner, "business/set-logo-2");
        directory.replaceMedia(owner, business.id(), next, two, List.of(one, cover));
        var media = directory.media(reviewer, business.id());
        assertEquals(List.of(next, two, one, cover), media.stream().map(m -> m.mediaId()).toList());
        assertEquals(List.of("LOGO", "COVER", "GALLERY", "GALLERY"), media.stream().map(m -> m.role()).toList());
        assertFalse("READY".equals(jdbc.queryForObject("SELECT status::text FROM media_objects WHERE id=?",
                String.class, logo)));

        assertThrows(ResponseStatusException.class,
                () -> directory.replaceMedia(reviewer, business.id(), null, null, List.of()));
        assertThrows(ResponseStatusException.class,
                () -> directory.replaceMedia(owner, business.id(), next, next, List.of()));
        UUID foreign = businessImage(reviewer, "business/set-foreign");
        assertThrows(ResponseStatusException.class,
                () -> directory.replaceMedia(owner, business.id(), foreign, null, List.of()));
        assertEquals(4, directory.media(owner, business.id()).size());
        directory.replaceMedia(owner, business.id(), null, null, List.of());
        assertTrue(directory.media(owner, business.id()).isEmpty());
    }

    @Test
    void savedBusinessesAreIdempotentVisibleAndPaginated() {
        var first = published(owner, "Saved One");
        var second = published(owner, "Saved Two");
        engagement.save(reviewer, first.id());
        engagement.save(reviewer, first.id());
        engagement.save(reviewer, second.id());
        var page = engagement.saved(reviewer, null, 1);
        assertEquals(1, page.items().size());
        assertTrue(page.items().get(0).saved());
        assertNotNull(page.nextCursor());
        assertEquals(1, engagement.saved(reviewer, page.nextCursor(), 1).items().size());
        directory.unpublish(owner, first.id());
        assertEquals(1, engagement.saved(reviewer, null, 20).items().size());
        engagement.unsave(reviewer, second.id());
        assertTrue(engagement.saved(reviewer, null, 20).items().isEmpty());
    }

    @Test
    void verificationRequiresStaffAndWritesAuditTrail() {
        var business = published(owner, "Verified Restaurant");
        assertThrows(ResponseStatusException.class,
                () -> admin.changeVerification(owner, business.id(), "VERIFIED", "Self approve"));
        assertEquals("PENDING", admin.requestVerification(owner, business.id()).status());
        assertThrows(ResponseStatusException.class,
                () -> admin.changeVerification(reviewer, business.id(), "VERIFIED", "No role"));
        assertEquals("VERIFIED", admin.changeVerification(administrator, business.id(),
                "VERIFIED", "Documents reviewed").status());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM moderation_actions"
                + " WHERE target_id=? AND action_type='APPROVE_CONTENT'", Integer.class,
                business.id()));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM audit_logs"
                + " WHERE target_id=? AND action_key='BUSINESS_VERIFICATION_VERIFIED'",
                Integer.class, business.id()));
        assertEquals("REVOKED", admin.changeVerification(administrator, business.id(),
                "REVOKED", "Information changed").status());
        assertEquals("PENDING", admin.requestVerification(owner, business.id()).status());
    }

    @Test
    void mediaPurposeOwnershipRolesAndMessagingIntegrationWork() {
        var business = published(owner, "Media Restaurant");
        UUID logo = UUID.randomUUID();
        UUID foreign = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,"
                        + "mime_type,status,size_bytes) VALUES(?,?,'test','business/logo',"
                        + "'BUSINESS','image/png','READY',10)", logo, owner);
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,"
                        + "mime_type,status,size_bytes) VALUES(?,?,'test','business/foreign',"
                        + "'BUSINESS','image/png','READY',10)", foreign, reviewer);
        assertEquals("LOGO", directory.attachMedia(owner, business.id(), logo, 0, "LOGO").role());
        assertThrows(ResponseStatusException.class,
                () -> directory.attachMedia(owner, business.id(), foreign, 1, "GALLERY"));
        assertEquals(1, directory.media(reviewer, business.id()).size());
        assertTrue(directory.mediaDownloadUrl(reviewer, business.id(), logo)
                .endsWith("/get/business/logo"));
        assertThrows(ResponseStatusException.class,
                () -> directory.mediaDownloadUrl(abroad, business.id(), logo));
        assertThrows(ResponseStatusException.class,
                () -> directory.mediaDownloadUrl(reviewer, business.id(), foreign));

        UUID conversation = directory.contact(reviewer, business.id());
        assertNotNull(conversation);
        assertEquals(conversation, directory.contact(reviewer, business.id()));
        assertThrows(ResponseStatusException.class, () -> directory.contact(owner, business.id()));
    }

    @Test
    void mediaSortOrderCollisionsAreResolvedInsteadOfFailing() {
        var business = published(owner, "Banner Bakery");
        UUID logo = businessImage(owner, "business/banner-logo");
        UUID cover = businessImage(owner, "business/banner-cover");
        UUID replacement = businessImage(owner, "business/banner-cover-2");
        UUID photo = businessImage(owner, "business/banner-photo");

        directory.attachMedia(owner, business.id(), logo, 0, "LOGO");
        var attachedCover = directory.attachMedia(owner, business.id(), cover, 0, "COVER");
        assertEquals("COVER", attachedCover.role());
        assertTrue(attachedCover.sortOrder() > 0);
        var attachedReplacement = directory.attachMedia(owner, business.id(), replacement, 0,
                "COVER");
        directory.attachMedia(owner, business.id(), photo, 0, "GALLERY");

        var media = directory.media(owner, business.id());
        assertEquals(4, media.size());
        assertEquals(4, media.stream().map(m -> m.sortOrder()).distinct().count());
        assertEquals(1, media.stream().filter(m -> "COVER".equals(m.role())).count());
        assertEquals(replacement, media.stream().filter(m -> "COVER".equals(m.role()))
                .findFirst().orElseThrow().mediaId());

        int coverOrder = attachedReplacement.sortOrder();
        var moved = directory.updateMedia(owner, business.id(), cover, coverOrder, null);
        assertEquals(coverOrder, moved.sortOrder());
        var after = directory.media(owner, business.id());
        assertEquals(4, after.stream().map(m -> m.sortOrder()).distinct().count());
        assertEquals("COVER", after.stream().filter(m -> m.mediaId().equals(replacement))
                .findFirst().orElseThrow().role());
    }

    @Test
    void theBusinessPlanLimitsProfilesAndLocationsButNotPersonalListings() {
        UUID account = accounts.create(owner, "Limits Ltd").id();
        var first = accountProfile(owner, account, "Limits Kitchen");
        assertEquals("BUSINESS_PROFILE_LIMIT", assertThrows(ResponseStatusException.class,
                () -> accountProfile(owner, account, "Limits Bakery")).getReason());
        for (int i = 0; i < 3; i++) {
            branches.create(owner, first.id(), branch("Spot " + i, 52.5, 13.4 + i / 100.0, false));
        }
        assertEquals("BUSINESS_LOCATION_LIMIT", assertThrows(ResponseStatusException.class,
                () -> branches.create(owner, first.id(), branch("Spot 4", 52.5, 13.5, false))).getReason());

        onBusinessPlan(account, "BUSINESS_SILVER");
        accountProfile(owner, account, "Limits Bakery");
        branches.create(owner, first.id(), branch("Spot 4", 52.5, 13.5, false));

        // Back on the free plan everything stays; only adding is refused.
        jdbc.update("DELETE FROM billing_subscriptions WHERE business_account_id=?", account);
        assertEquals(4, branches.list(owner, first.id()).size());
        assertEquals("BUSINESS_LOCATION_LIMIT", assertThrows(ResponseStatusException.class,
                () -> branches.create(owner, first.id(), branch("Spot 5", 52.5, 13.6, false))).getReason());

        published(owner, "Personal One");
        published(owner, "Personal Two");
    }

    private void onBusinessPlan(UUID accountId, String planKey) {
        jdbc.update("INSERT INTO billing_subscriptions(plan_id,business_account_id,status) SELECT id,?,'ACTIVE'"
                + " FROM billing_plans WHERE plan_key=?", accountId, planKey);
    }

    private UUID businessImage(UUID ownerId, String key) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,"
                + "mime_type,status,size_bytes) VALUES(?,?,'test',?,'BUSINESS','image/png',"
                + "'READY',10)", id, ownerId, key);
        return id;
    }

    private BusinessView accountProfile(UUID actor, UUID accountId, String name) {
        var created = directory.create(actor, new BusinessDirectoryService.CreateCommand(
                destination, accountId, category, name, "Business-owned directory profile",
                null, null, null, "COUNTRY", null, null));
        return directory.publish(actor, created.id());
    }

    private static boolean listed(DirectoryTypes.DiscoverPage<BusinessView> page, UUID id) {
        return page.items().stream().anyMatch(b -> b.id().equals(id));
    }

    private DirectoryTypes.DiscoverPage<BusinessView> everything(UUID viewer) {
        return directory.discover(viewer, new BusinessDirectoryService.SearchCommand(null, null,
                null, null, null, null, null, null, null, null, null, null, null, null, 50));
    }

    @Test
    void profilesOfSuspendedOrClosedAccountsLeaveEveryPublicSurface() {
        var workspace = accounts.create(owner, "Closing Group");
        var profile = accountProfile(owner, workspace.id(), "Account Cafe");
        engagement.save(reviewer, profile.id());
        assertTrue(listed(everything(reviewer), profile.id()));
        assertEquals(1, engagement.saved(reviewer, null, 20).items().size());

        jdbc.update("UPDATE business_accounts SET status='SUSPENDED' WHERE id=?", workspace.id());
        assertFalse(listed(everything(reviewer), profile.id()));
        assertTrue(engagement.saved(reviewer, null, 20).items().isEmpty());
        assertThrows(ResponseStatusException.class, () -> directory.detail(reviewer, profile.id()));
        assertThrows(ResponseStatusException.class,
                () -> engagement.reviews(reviewer, profile.id(), false, null, 20));
        assertThrows(ResponseStatusException.class, () -> directory.contact(reviewer, profile.id()));
        assertThrows(ResponseStatusException.class,
                () -> directory.unpublish(owner, profile.id()));

        jdbc.update("UPDATE business_accounts SET status='ACTIVE' WHERE id=?", workspace.id());
        assertTrue(listed(everything(reviewer), profile.id()));

        accounts.close(owner, workspace.id(), "Winding down");
        assertFalse(listed(everything(reviewer), profile.id()));
        assertTrue(engagement.saved(reviewer, null, 20).items().isEmpty());
        assertThrows(ResponseStatusException.class, () -> directory.detail(reviewer, profile.id()));
        assertThrows(ResponseStatusException.class, () -> directory.detail(owner, profile.id()));
    }

    @Test
    void anyMemberOfTheOwningAccountIsBarredFromReviewingItsBusiness() {
        var workspace = accounts.create(owner, "Review Group");
        jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,role_key,"
                        + "invited_by_user_id,updated_by_user_id,accepted_at)"
                        + " VALUES(?,?,'LISTING_MANAGER',?,?,now())", workspace.id(), reviewer2,
                owner, owner);
        jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,role_key,"
                        + "invited_by_user_id,updated_by_user_id,accepted_at)"
                        + " VALUES(?,?,'BILLING_MANAGER',?,?,now())", workspace.id(), outsider,
                owner, owner);
        var profile = accountProfile(owner, workspace.id(), "Rated Cafe");
        for (UUID member : new UUID[]{owner, reviewer2, outsider}) {
            var error = assertThrows(ResponseStatusException.class,
                    () -> engagement.createReview(member, profile.id(), 5, "Best in town"));
            assertEquals("BUSINESS_MANAGER_CANNOT_REVIEW", error.getReason());
        }
        assertNotNull(engagement.createReview(reviewer, profile.id(), 4, "Fine"));
        assertEquals(1, engagement.rating(reviewer, profile.id()).reviewCount());
    }

    @Test
    void concurrentReviewsNeverLeaveTheRatingSummaryBehindThePublishedReviews()
            throws Exception {
        var business = published(owner, "Busy Restaurant");
        int raters = 8;
        var users = new ArrayList<UUID>();
        for (int i = 0; i < raters; i++) {
            UUID user = user("bd-rater-" + i);
            jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=?"
                    + " WHERE id=?", origin, destination, user);
            users.add(user);
        }
        var pool = Executors.newFixedThreadPool(raters);
        try {
            var start = new CountDownLatch(1);
            var futures = new ArrayList<Future<?>>();
            for (int i = 0; i < raters; i++) {
                UUID user = users.get(i);
                int rating = i % 5 + 1;
                futures.add(pool.submit(() -> {
                    start.await();
                    return engagement.createReview(user, business.id(), rating, "Concurrent");
                }));
            }
            start.countDown();
            for (var future : futures) {
                future.get(60, TimeUnit.SECONDS);
            }
        } finally {
            pool.shutdownNow();
        }
        var summary = engagement.rating(reviewer, business.id());
        assertEquals(raters, summary.reviewCount());
        assertEquals(0, summary.averageRating().compareTo(jdbc.queryForObject(
                "SELECT round(avg(rating)::numeric,2) FROM business_reviews"
                        + " WHERE business_id=?", BigDecimal.class, business.id())));
        assertEquals(raters, summary.distribution().values().stream()
                .mapToInt(Integer::intValue).sum());
    }

    @Test
    void editingStillWorksAfterTheCategoryIsDeactivatedAndTheManagerLeftTheAudience() {
        var created = directory.create(owner, new BusinessDirectoryService.CreateCommand(
                destination, null, category, "Community Cafe", "Scoped to one community", null,
                null, null, "COMMUNITY", community, null));
        directory.publish(owner, created.id());
        admin.setCategoryActive(administrator, category, false);
        jdbc.update("UPDATE community_memberships SET status='LEFT',left_at=now()"
                + " WHERE user_id=? AND community_id=?", owner, community);

        var edited = directory.update(owner, created.id(),
                new BusinessDirectoryService.UpdateCommand(null, false, null,
                        "Now with a longer description", "+49 30 7654321", null, null, null,
                        null, null));
        assertEquals("Now with a longer description", edited.description());
        // The same audience sent back unchanged (a full edit form) must not be re-checked either.
        directory.update(owner, created.id(), new BusinessDirectoryService.UpdateCommand(null,
                false, null, null, null, null, null, "COMMUNITY", community, null));
        // Widening or moving the audience still requires membership; so does picking a
        // deactivated category.
        assertThrows(ResponseStatusException.class, () -> directory.update(owner, created.id(),
                new BusinessDirectoryService.UpdateCommand(null, false, null, null, null, null,
                        null, "SELECTED_COMMUNITIES", null, List.of(community))));
        var otherCategory = UUID.randomUUID();
        jdbc.update("INSERT INTO business_categories(id,country_id,name,slug,is_active)"
                + " VALUES(?,NULL,'Closed','closed',false)", otherCategory);
        assertThrows(ResponseStatusException.class, () -> directory.update(owner, created.id(),
                new BusinessDirectoryService.UpdateCommand(otherCategory, false, null, null,
                        null, null, null, null, null, null)));
    }

    @Test
    void branchTimezonesMustBeRegionIdsPostgresUnderstands() {
        var business = published(owner, "Zone Cafe");
        for (String bad : new String[]{"+05:00", "GMT+3", "UTC+01:00", "Mars/Base", "Z"}) {
            var error = assertThrows(ResponseStatusException.class, () -> branches.create(owner,
                    business.id(), new BusinessBranchService.BranchCommand("Zone", null, null,
                            true, bad, address("Berlin", 52.5, 13.4))), bad);
            assertEquals("INVALID_TIMEZONE", error.getReason(), bad);
        }
        assertEquals("Africa/Addis_Ababa", branches.create(owner, business.id(),
                new BusinessBranchService.BranchCommand("Addis", null, null, true,
                        "Africa/Addis_Ababa", address("Berlin", 52.5, 13.4))).timezone());
        assertEquals("UTC", branches.create(owner, business.id(),
                new BusinessBranchService.BranchCommand("Default", null, null, true, null,
                        address("Berlin", 52.6, 13.5))).timezone());
    }

    @Test
    void nonFiniteQueryNumbersAreRejectedInsteadOfReachingPostgis() {
        var nan = Double.NaN;
        var coordinates = assertThrows(ResponseStatusException.class,
                () -> directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                        null, null, null, null, null, null, null, null, null, nan, 13.0, null,
                        null, null, 20)));
        assertEquals("INVALID_COORDINATES", coordinates.getReason());
        var rating = assertThrows(ResponseStatusException.class,
                () -> directory.discover(reviewer, new BusinessDirectoryService.SearchCommand(
                        null, null, null, null, null, null, null, nan, null, null, null, null,
                        null, null, 20)));
        assertEquals("INVALID_MIN_RATING", rating.getReason());
    }

    @Test
    void duplicateCategorySlugIsAConflictNotAServerError() {
        admin.createCategory(administrator, null, "Bakery", "bakery", null);
        var error = assertThrows(ResponseStatusException.class,
                () -> admin.createCategory(administrator, null, "Another Bakery", "bakery", null));
        assertEquals("CATEGORY_SLUG_EXISTS", error.getReason());
    }

    @Test
    void galleryAndBranchCountsAreCapped() {
        var business = published(owner, "Capped Cafe");
        for (int i = 0; i < BusinessDirectoryService.MAX_MEDIA; i++) {
            directory.attachMedia(owner, business.id(),
                    businessImage(owner, "business/cap-" + i), i, "GALLERY");
        }
        var extra = businessImage(owner, "business/cap-extra");
        var media = assertThrows(ResponseStatusException.class,
                () -> directory.attachMedia(owner, business.id(), extra, 99, "GALLERY"));
        assertEquals("BUSINESS_MEDIA_LIMIT", media.getReason());
        // Re-sending an attached photo (role or order change) is not "one more".
        UUID attached = directory.media(owner, business.id()).get(0).mediaId();
        assertEquals("COVER", directory.attachMedia(owner, business.id(), attached, 0, "COVER")
                .role());

        for (int i = 0; i < BusinessBranchService.MAX_ACTIVE_BRANCHES; i++) {
            branches.create(owner, business.id(), branch("Branch " + i, 52.0 + i / 1000.0,
                    13.0 + i / 1000.0, false));
        }
        var branch = assertThrows(ResponseStatusException.class, () -> branches.create(owner,
                business.id(), branch("One too many", 53.0, 14.0, false)));
        assertEquals("BRANCH_LIMIT_REACHED", branch.getReason());
    }

    @Test
    void erasingAUserTakesTheirPersonalDirectoryFootprintOffline() {
        var mine = published(owner, "Erased Owner Cafe");
        var other = published(reviewer2, "Neighbour Cafe");
        engagement.createReview(reviewer, mine.id(), 5, "Loved it");
        engagement.createReview(reviewer, other.id(), 2, "Not great");
        engagement.save(reviewer, mine.id());
        assertEquals(1, engagement.rating(outsider, other.id()).reviewCount());

        ctx.publishEvent(new IdentityApi.AccountErasedEvent(reviewer));
        assertEquals(0, engagement.rating(outsider, other.id()).reviewCount());
        assertNull(engagement.rating(outsider, other.id()).averageRating());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM business_saves WHERE user_id=?",
                Integer.class, reviewer));

        ctx.publishEvent(new IdentityApi.AccountErasedEvent(owner));
        assertFalse(listed(everything(outsider), mine.id()));
        assertTrue(listed(everything(outsider), other.id()));
        assertEquals("DELETED", jdbc.queryForObject(
                "SELECT status::text FROM business_listings WHERE id=?", String.class, mine.id()));
    }

    @Test
    void openingStatusIsReturnedOnDetailSavedAndManagedReadsToo() {
        var business = published(owner, "Always Shut Cafe");
        var location = branches.create(owner, business.id(),
                branch("Main", 52.52, 13.405, true));
        branches.replaceHours(owner, business.id(), location.id(), List.of(
                new BusinessBranchService.HourCommand(1, null, null, true),
                new BusinessBranchService.HourCommand(2, null, null, true),
                new BusinessBranchService.HourCommand(3, null, null, true),
                new BusinessBranchService.HourCommand(4, null, null, true),
                new BusinessBranchService.HourCommand(5, null, null, true),
                new BusinessBranchService.HourCommand(6, null, null, true),
                new BusinessBranchService.HourCommand(7, null, null, true)));
        engagement.save(reviewer, business.id());
        assertEquals(Boolean.FALSE, directory.detail(reviewer, business.id()).openNow());
        assertEquals(Boolean.FALSE, engagement.saved(reviewer, null, 20).items().get(0).openNow());
        assertEquals(Boolean.FALSE, directory.managed(owner, null, null, 20).items().get(0)
                .openNow());
        // No branch hours on file stays null instead of guessing.
        var plain = published(owner, "No Hours Cafe");
        assertNull(directory.detail(reviewer, plain.id()).openNow());
    }

    @Test
    void httpEndpointsUsePrincipalAndValidation() throws Exception {
        mvc.perform(get("/api/v1/businesses")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/businesses").with(asUser(owner))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/businesses").with(asUser(owner))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"countryId\":\"" + destination + "\",\"categoryId\":\""
                                + category + "\",\"name\":\"HTTP Restaurant\","
                                + "\"description\":\"Created through the REST endpoint\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andExpect(jsonPath("$.canManage").value(true));
        mvc.perform(get("/api/v1/businesses/categories").with(asUser(reviewer)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].slug").value("restaurant"));
    }
}
