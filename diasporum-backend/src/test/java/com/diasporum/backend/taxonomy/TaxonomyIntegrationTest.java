package com.diasporum.backend.taxonomy;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import java.util.List;
import java.util.UUID;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;


import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.taxonomy.internal.application.TaxonomyReferenceSeeder;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.ApplicationContext;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Taxonomy module against real migrated PostgreSQL; seed data is disposable. */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class TaxonomyIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @Autowired TaxonomyApi api;
    @Autowired TaxonomyReferenceSeeder seeder;
    @Autowired com.diasporum.backend.taxonomy.internal.application.TaxonomyAdminService adminService;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired ApplicationContext ctx;

    @BeforeEach
    void clean() {
        for (String t : new String[]{"user_languages", "user_interests",
                "external_identities", "profiles", "communities", "interests",
                "languages", "airports", "country_categories", "countries"}) {
            jdbc.update("DELETE FROM " + t);
        }
    }

    private void seedAll() {
        seeder.seedCountries(List.of(
                new TaxonomyReferenceSeeder.CountrySeed("Portugal", "PT", "PRT",
                        "Portuguese", "PT"),
                new TaxonomyReferenceSeeder.CountrySeed("Germany", "DE", "DEU",
                        "German", "DE")));
        seeder.seedLanguages(List.of(
                new TaxonomyReferenceSeeder.LanguageSeed("en", "English", 1),
                new TaxonomyReferenceSeeder.LanguageSeed("pt", "Portuguese", 2)));
        seeder.seedInterests(List.of(
                new TaxonomyReferenceSeeder.InterestSeed("hiking", "Hiking",
                        "outdoors", 10)));
        UUID pt = api.findCountryByIso2("PT").orElseThrow().id();
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,"
                        + "destination_country_id) VALUES('PT in DE','pt-in-de',?,?)",
                pt, pt);
    }

    @Test
    void seededCommunitiesAreNamedInTheShortForm() throws Exception {
        ctx.getBean("taxonomyStartupSeeder", org.springframework.boot.ApplicationRunner.class)
                .run(new org.springframework.boot.DefaultApplicationArguments());
        var names = jdbc.queryForList("SELECT name FROM communities", String.class);
        assertFalse(names.isEmpty());
        assertTrue(names.contains("Ethiopians in UK"));
        assertEquals(java.util.List.of(), names.stream()
                .filter(n -> !n.matches("[A-Z][a-z]+ in [A-Z][A-Za-z ]+") || n.contains(" the "))
                .toList());
    }

    @Test
    void shortNameMigrationLeavesAdministratorNamesAlone() throws Exception {
        seedAll();
        UUID pt = api.findCountryByIso2("PT").orElseThrow().id();
        UUID de = api.findCountryByIso2("DE").orElseThrow().id();
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('Brazilian community in Portugal','br-diaspora-in-pt',?,?),"
                + " ('Our own name','et-diaspora-in-gb',?,?)", pt, de, de, pt);
        jdbc.execute(new org.springframework.core.io.ClassPathResource(
                "db/migration/V83__short_community_names.sql")
                .getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
        assertEquals("Brazilians in Portugal", jdbc.queryForObject(
                "SELECT name FROM communities WHERE slug='br-diaspora-in-pt'", String.class));
        assertEquals("Our own name", jdbc.queryForObject(
                "SELECT name FROM communities WHERE slug='et-diaspora-in-gb'", String.class));
    }

    @Test
    void lookupsAndValidationWork() {
        seedAll();
        var pt = api.findCountryByIso2("pt").orElseThrow();   // case-insensitive input
        assertEquals("Portugal", pt.name());
        assertTrue(api.isCountryActive(pt.id()));
        assertFalse(api.isCountryActive(UUID.randomUUID()));
        assertTrue(api.findCountryById(pt.id()).isPresent());
        assertTrue(api.findLanguageByCode("EN").isPresent());
        assertTrue(api.isLanguageActive("pt"));
        assertFalse(api.isLanguageActive("xx"));
        var c = jdbc.queryForObject("SELECT id FROM communities", UUID.class);
        assertTrue(api.isCommunityActive(c));
        assertTrue(api.findCommunityById(c).isPresent());
        assertTrue(api.findInterestByKey("Hiking").isPresent());
        assertTrue(api.isInterestActive("hiking"));
    }

    @Test
    void seederIsIdempotentAndPreservesAdminFlags() {
        seedAll();
        UUID pt = api.findCountryByIso2("PT").orElseThrow().id();
        jdbc.update("UPDATE countries SET is_active=false WHERE id=?", pt);
        // re-running upserts display fields but does NOT flip is_active back
        seeder.seedCountries(List.of(
                new TaxonomyReferenceSeeder.CountrySeed("Portugal", "PT", "PRT",
                        "Portuguese", "PT")));
        assertFalse(api.isCountryActive(pt));
        Integer n = jdbc.queryForObject("SELECT count(*) FROM countries", Integer.class);
        assertEquals(2, n);   // upsert did not duplicate
    }

    @Test
    void searchAndPaginationWorkOverHttp() throws Exception {
        seedAll();
        String sub = "tax-http";
        UUID uid = IdentityTestSupport.provision(ctx, ISSUER, sub);
        mvc.perform(get("/api/v1/taxonomy/countries")
                        .with(authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(uid, UUID.randomUUID(), "test@test.com", List.of()), null, List.of())))
                        .param("search", "port").param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].iso2").value("PT"));
        mvc.perform(get("/api/v1/taxonomy/communities")
                        .with(authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(uid, UUID.randomUUID(), "test@test.com", List.of()), null, List.of())))
                        .param("originCountryId",
                                api.findCountryByIso2("PT").orElseThrow().id().toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].slug").value("pt-in-de"));
        // The destination filter is what the Shop's community picker uses for the chosen country.
        mvc.perform(get("/api/v1/taxonomy/communities")
                        .with(authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(uid, UUID.randomUUID(), "test@test.com", List.of()), null, List.of())))
                        .param("destinationCountryId",
                                api.findCountryByIso2("PT").orElseThrow().id().toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].slug").value("pt-in-de"));
        mvc.perform(get("/api/v1/taxonomy/communities")
                        .with(authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(uid, UUID.randomUUID(), "test@test.com", List.of()), null, List.of())))
                        .param("destinationCountryId",
                                api.findCountryByIso2("DE").orElseThrow().id().toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(0));
        mvc.perform(get("/api/v1/taxonomy/interests")
                        .with(authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(uid, UUID.randomUUID(), "test@test.com", List.of()), null, List.of())))
                        .param("category", "outdoors"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(1))
                .andExpect(jsonPath("$.items[0].interestKey").value("hiking"));
        mvc.perform(get("/api/v1/taxonomy/countries/" + UUID.randomUUID())
                        .with(authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(uid, UUID.randomUUID(), "test@test.com", List.of()), null, List.of()))))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/taxonomy/countries"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void identityCountryValidationUsesTaxonomyApi() {
        seedAll();
        UUID pt = api.findCountryByIso2("PT").orElseThrow().id();
        var uid = IdentityTestSupport.provision(ctx, ISSUER, "tax-ident");
        var req = new com.diasporum.backend.identity.internal.api.rest.UpdateProfileRequest(
                null, null, null, null, null, pt, null, null);
        var p = new com.diasporum.backend.identity.internal.application.ProfileService(
                jdbc, api, event -> { }).updateProfile(uid, req);
        assertEquals(pt, p.originCountryId());
    }

    private UUID insertCategory(UUID countryId, String slug, String name,
            String categoryCode, int sortOrder, boolean active) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO country_categories(id,country_id,name,slug,"
                        + "description,color_token,icon_key,sort_order,is_active,"
                        + "category_code) VALUES(?,?,?,?,?,?,?,?,?,?)",
                id, countryId, name, slug, name + " description", "indigo",
                "briefcase-outline", sortOrder, active, categoryCode);
        jdbc.update("INSERT INTO country_category_modules(category_id,module_key)"
                + " VALUES(?,'FEED')", id);
        return id;
    }

    @Test
    void categoriesEndpointReturnsCanonicalPresentationFields() throws Exception {
        seedAll();
        UUID de = api.findCountryByIso2("DE").orElseThrow().id();
        insertCategory(de, "job", "Jobs", "JOB", 5, true);
        insertCategory(de, "legacy-housing", "Housing", null, 2, false);

        UUID uid = IdentityTestSupport.provision(ctx, ISSUER, "tax-cats");
        var auth = authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(uid, UUID.randomUUID(),
                        "test@test.com", List.of()), null, List.of()));

        // Active canonical row exposes every presentation field over HTTP.
        mvc.perform(get("/api/v1/taxonomy/categories").with(auth)
                        .param("countryId", de.toString()).param("module", "FEED"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].categoryCode").value("JOB"))
                .andExpect(jsonPath("$.items[0].iconKey").value("briefcase-outline"))
                .andExpect(jsonPath("$.items[0].colorToken").value("indigo"))
                .andExpect(jsonPath("$.items[0].sortOrder").value(5))
                .andExpect(jsonPath("$.items[0].description")
                        .value("Jobs description"));

        // findCategoryByCode is case-insensitive, active-only and per-country.
        var found = api.findCategoryByCode(de, "job");
        assertTrue(found.isPresent());
        assertEquals("JOB", found.get().categoryCode());
        assertTrue(api.findCategoryByCode(de, "NONEXISTENT").isEmpty());
        assertTrue(api.findCategoryByCode(de, null).isEmpty());
        // Inactive rows are not resolved by code (legacy-housing has no code,
        // but inactive rows with a code must not resolve either).
        jdbc.update("UPDATE country_categories SET category_code='LEGACY',"
                + " is_active=false WHERE slug='legacy-housing'");
        assertTrue(api.findCategoryByCode(de, "LEGACY").isEmpty());
    }

    @Test
    void countryCategoryConfigurationsAreIndependent() {
        seedAll();
        UUID pt = api.findCountryByIso2("PT").orElseThrow().id();
        UUID de = api.findCountryByIso2("DE").orElseThrow().id();
        UUID ptJob = insertCategory(pt, "job", "Emprego", "JOB", 3, true);
        UUID deJob = insertCategory(de, "job", "Jobs", "JOB", 9, false);

        // Same canonical code — different rows, labels, ordering and activation.
        var ptView = api.findCategoryByCode(pt, "JOB").orElseThrow();
        assertEquals(ptJob, ptView.id());
        assertEquals("Emprego", ptView.name());
        assertEquals(3, ptView.sortOrder());
        // DE's JOB row is inactive — it must not resolve nor validate.
        assertTrue(api.findCategoryByCode(de, "JOB").isEmpty());
        assertFalse(api.isCategoryActiveInCountry(deJob, de, "FEED"));
        assertTrue(api.isCategoryActiveInCountry(ptJob, pt, "FEED"));
    }

    @Test
    void adminCreatePersistsCategoryCodeAndRejectsDuplicates() {
        seedAll();
        UUID de = api.findCountryByIso2("DE").orElseThrow().id();
        UUID admin = IdentityTestSupport.provision(ctx, ISSUER, "tax-admin");
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type)"
                + " VALUES(?,'PLATFORM_ADMIN','GLOBAL')", admin);

        var created = adminService.create(admin, de, "Jobs", "job",
                "Employment", "indigo", "briefcase-outline", 5,
                List.of("FEED"), "job");   // lowercase input is normalised
        assertEquals("JOB", created.categoryCode());
        assertEquals("JOB", jdbc.queryForObject(
                "SELECT category_code FROM country_categories WHERE id=?",
                String.class, created.id()));

        // Same code in the same country → conflict; same code in another
        // country is fine.
        var dup = org.junit.jupiter.api.Assertions.assertThrows(
                org.springframework.web.server.ResponseStatusException.class,
                () -> adminService.create(admin, de, "Jobs 2", "job-2", null,
                        null, null, null, List.of("FEED"), "JOB"));
        assertEquals(org.springframework.http.HttpStatus.CONFLICT,
                dup.getStatusCode());
        UUID pt = api.findCountryByIso2("PT").orElseThrow().id();
        var ptCreated = adminService.create(admin, pt, "Emprego", "job", null,
                null, null, null, List.of("FEED"), "JOB");
        assertEquals("JOB", ptCreated.categoryCode());

        // category_code is immutable — update() leaves it untouched.
        var updated = adminService.update(admin, created.id(), "Careers", null,
                null, null, null, null, null, null);
        assertEquals("Careers", updated.name());
        assertEquals("JOB", updated.categoryCode());
        assertEquals("JOB", jdbc.queryForObject(
                "SELECT category_code FROM country_categories WHERE id=?",
                String.class, created.id()));
    }
}
