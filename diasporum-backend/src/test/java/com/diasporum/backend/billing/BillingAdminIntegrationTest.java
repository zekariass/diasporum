package com.diasporum.backend.billing;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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
    @Autowired BillingApi billing;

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

    @Test
    void anAdminChangesABenefitAndMembersSeeItWithoutARelease() throws Exception {
        jdbc.update("INSERT INTO billing_subscriptions(plan_id,user_id,status,current_period_start,current_period_end)"
                + " SELECT id,?,'ACTIVE',now(),now()+interval '30 days' FROM billing_plans WHERE plan_key='SILVER'",
                member);
        benefits(member).andExpect(jsonPath("$.premium").value(true))
                .andExpect(jsonPath(BOOST + ".limit").value(1))
                .andExpect(jsonPath(BOOST + ".settings.views").value(2000));
        mvc.perform(get("/api/v1/me/billing/subscription").with(as(member))).andExpect(status().isOk())
                .andExpect(jsonPath("$.subscription.planDisplayName").value("Premium"));

        feature("SILVER", "POST_BOOST_FREE", """
                {"enabled":true,"quantityLimit":3,"resetPeriod":"MONTH","settings":{"views":500,"days":2}}""", admin)
                .andExpect(status().isOk());
        benefits(member).andExpect(jsonPath(BOOST + ".limit").value(3))
                .andExpect(jsonPath(BOOST + ".remaining").value(3))
                .andExpect(jsonPath(BOOST + ".settings.days").value(2));

        feature("SILVER", "POST_BOOST_FREE", "{\"enabled\":false}", admin).andExpect(status().isOk());
        benefits(member).andExpect(jsonPath(BOOST).doesNotExist());

        // Back to the seeded values, since the schema is shared by the class.
        feature("SILVER", "POST_BOOST_FREE", """
                {"enabled":true,"quantityLimit":1,"resetPeriod":"MONTH","settings":{"views":2000,"days":3}}""", admin)
                .andExpect(status().isOk());
    }

    @Test
    void membersWithoutPremiumSeeTheOfferOfThePlanOnSale() throws Exception {
        benefits(member).andExpect(jsonPath("$.premium").value(false))
                .andExpect(jsonPath("$.offer.planKey").value("SILVER"))
                .andExpect(jsonPath("$.offer.planName").value("Premium"))
                .andExpect(jsonPath("$.offer.benefits[?(@.featureKey=='PREMIUM_BADGE')]").isNotEmpty());
    }

    @Test
    void planChangesAreForAdminsAndChecked() throws Exception {
        mvc.perform(get("/api/v1/admin/billing/plans").with(as(member))).andExpect(status().isForbidden());
        feature("SILVER", "POST_BOOST_FREE", "{\"enabled\":false}", member).andExpect(status().isForbidden());
        feature("SILVER", "NO_SUCH_FEATURE", "{\"enabled\":true}", admin).andExpect(status().is4xxClientError());
        feature("SILVER", "BUSINESS_AD_CREDIT", "{\"enabled\":true,\"quantityLimit\":5,\"resetPeriod\":\"MONTH\"}",
                admin).andExpect(status().is4xxClientError());
        feature("SILVER", "POST_BOOST_FREE", "{\"enabled\":true,\"quantityLimit\":-1,\"resetPeriod\":\"MONTH\"}",
                admin).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/admin/billing/plans").with(as(admin))).andExpect(status().isOk());
    }

    @Test
    void adminPutsABusinessOnAPlan() throws Exception {
        UUID business = UUID.randomUUID();
        jdbc.update("INSERT INTO business_accounts(id,created_by_user_id,account_name) VALUES(?,?,'Plan Test Foods')",
                business, member);
        mvc.perform(get("/api/v1/admin/billing/business-accounts").param("q", "plan test").with(as(admin)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].businessAccountId").value(business.toString()));
        mvc.perform(put("/api/v1/admin/billing/business-accounts/" + business + "/plan").with(as(admin))
                        .contentType("application/json").content("{\"planKey\":\"BUSINESS_SILVER\"}"))
                .andExpect(status().isOk());
        org.junit.jupiter.api.Assertions.assertEquals(10L,
                billing.businessAccess(business, "BUSINESS_TEAM_SEATS").limit());
        mvc.perform(put("/api/v1/admin/billing/business-accounts/" + business + "/plan").with(as(admin))
                        .contentType("application/json").content("{\"planKey\":\"SILVER\"}"))
                .andExpect(status().is4xxClientError());
    }

    private static final String BOOST = "$.benefits[?(@.featureKey=='POST_BOOST_FREE')]";

    private org.springframework.test.web.servlet.ResultActions benefits(UUID user) throws Exception {
        return mvc.perform(get("/api/v1/me/billing/benefits").with(as(user))).andExpect(status().isOk());
    }

    private org.springframework.test.web.servlet.ResultActions feature(String plan, String key, String body,
            UUID actor) throws Exception {
        return mvc.perform(put("/api/v1/admin/billing/plans/" + plan + "/features/" + key).with(as(actor))
                .contentType("application/json").content(body));
    }

    private static RequestPostProcessor as(UUID id) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(id, UUID.randomUUID(), "billing@example.test", List.of()), null, List.of()));
    }
}
