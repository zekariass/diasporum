package com.diasporum.backend.administration;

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

/** {@code GET /api/v1/admin/access}: the admin-console probe used by the web console. */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class AdminAccessIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID admin, moderator, revoked, member;

    @BeforeEach
    void setup() {
        jdbc.update("DELETE FROM global_user_roles");
        admin = IdentityTestSupport.provision(ctx, ISSUER, "access-admin-" + UUID.randomUUID());
        moderator = IdentityTestSupport.provision(ctx, ISSUER, "access-moderator-" + UUID.randomUUID());
        revoked = IdentityTestSupport.provision(ctx, ISSUER, "access-revoked-" + UUID.randomUUID());
        member = IdentityTestSupport.provision(ctx, ISSUER, "access-member-" + UUID.randomUUID());
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')",
                admin);
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'SUPPORT_AGENT','GLOBAL')",
                admin);
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_MODERATOR','GLOBAL')",
                moderator);
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type,revoked_at)"
                + " VALUES(?,'PLATFORM_ADMIN','GLOBAL',now())", revoked);
    }

    @Test
    void platformAdminGetsIdentityAndActiveGlobalRoles() throws Exception {
        mvc.perform(get("/api/v1/admin/access").with(as(admin, "admin@example.test")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userId").value(admin.toString()))
                .andExpect(jsonPath("$.email").value("admin@example.test"))
                .andExpect(jsonPath("$.roles[0]").value("PLATFORM_ADMIN"))
                .andExpect(jsonPath("$.roles[1]").value("SUPPORT_AGENT"));
    }

    @Test
    void nonAdminsAreForbiddenWithMachineCode() throws Exception {
        for (UUID user : List.of(moderator, revoked, member)) {
            mvc.perform(get("/api/v1/admin/access").with(as(user, "user@example.test")))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("PLATFORM_ADMIN_REQUIRED"));
        }
    }

    @Test
    void anonymousIsUnauthorized() throws Exception {
        mvc.perform(get("/api/v1/admin/access")).andExpect(status().isUnauthorized());
    }

    private static RequestPostProcessor as(UUID id, String email) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(id, UUID.randomUUID(), email, List.of()), null, List.of()));
    }
}
