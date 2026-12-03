package com.diasporum.backend.billing;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Read side of the billing admin API, as used by the web admin console. */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class BillingAdminIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID admin, member;

    @BeforeEach
    void setup() {
        jdbc.update("DELETE FROM global_user_roles");
        admin = IdentityTestSupport.provision(ctx, ISSUER, "billing-admin-" + UUID.randomUUID());
        member = IdentityTestSupport.provision(ctx, ISSUER, "billing-member-" + UUID.randomUUID());
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')",
                admin);
    }

    @Test
    void extendedFeatureConfigurationsListEveryExtendedFeatureForThePlan() throws Exception {
        mvc.perform(get("/api/v1/admin/billing/extended-features").param("planKey", "SILVER").with(as(admin)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(4))
                .andExpect(jsonPath("$[0].featureKey").value("EXTENDED_COMMUNITY_HELP_REQUEST_PUBLISH"))
                .andExpect(jsonPath("$[0].enabled").isBoolean());
    }

    @Test
    void extendedFeatureConfigurationsRequirePlatformAdmin() throws Exception {
        mvc.perform(get("/api/v1/admin/billing/extended-features").with(as(member)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("PLATFORM_ADMIN_REQUIRED"));
    }

    private static RequestPostProcessor as(UUID id) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(id, UUID.randomUUID(), "billing@example.test", List.of()), null, List.of()));
    }
}
