package com.diasporum.backend.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.identity.internal.application.AccountDeletionService;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Account deletion (request, sign-out, cancel on sign-in, erasure after the grace period),
 * account-status enforcement on sessions, and rate limiting of public auth endpoints.
 */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
@TestPropertySource(properties = "diasporum.rate-limit.enabled=true")
class AccountSafetyIntegrationTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired AccountDeletionService deletion;

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String PASSWORD = "a-very-secure-password-15";

    @BeforeEach
    void clean() {
        for (String t : new String[]{"rate_limit_counters", "privacy_data_requests", "user_refresh_tokens",
                "user_sessions", "external_identities", "user_credentials", "profiles", "users"}) {
            jdbc.update("DELETE FROM " + t);
        }
    }

    private UUID register(String email) throws Exception {
        MvcResult r = mvc.perform(post("/api/v1/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isCreated()).andReturn();
        UUID id = UUID.fromString(JSON.readTree(r.getResponse().getContentAsString()).get("userId").asString());
        // Email verification is mandatory; these tests are about what happens afterwards.
        jdbc.update("UPDATE users SET account_status='ACTIVE',email_verified_at=now() WHERE id=?", id);
        return id;
    }

    private JsonNode login(String email) throws Exception {
        MvcResult r = mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().isOk()).andReturn();
        return JSON.readTree(r.getResponse().getContentAsString());
    }

    private String accountStatus(UUID userId) {
        return jdbc.queryForObject("SELECT account_status::text FROM users WHERE id=?", String.class, userId);
    }

    @Test
    void deletionSignsOutEverywhereAndSigningInAgainCancelsIt() throws Exception {
        String email = "leaving@diasporum.test";
        UUID userId = register(email);
        String token = login(email).get("accessToken").asString();

        mvc.perform(post("/api/v1/me/account-deletion").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"confirmation\":\"nope\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/me/account-deletion").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"confirmation\":\"DELETE\"}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("DELETION_PENDING"))
                .andExpect(jsonPath("$.scheduledFor").exists());
        assertEquals("DELETION_PENDING", accountStatus(userId));

        // Every session is gone at once.
        mvc.perform(get("/api/v1/me").header("Authorization", "Bearer " + token))
                .andExpect(status().isUnauthorized());

        // Signing in during the grace period cancels the deletion.
        login(email);
        assertEquals("ACTIVE", accountStatus(userId));
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status::text FROM privacy_data_requests"
                + " WHERE user_id=?", String.class, userId));
    }

    @Test
    void accountIsErasedWhenTheGracePeriodEnds() throws Exception {
        String email = "erase-me@diasporum.test";
        UUID userId = register(email);
        String token = login(email).get("accessToken").asString();
        mvc.perform(post("/api/v1/me/account-deletion").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"confirmation\":\"DELETE\"}"))
                .andExpect(status().isAccepted());
        jdbc.update("UPDATE privacy_data_requests SET scheduled_for=now() - interval '1 minute'"
                + " WHERE user_id=?", userId);
        // A private current address on the profile (other modules can't scrub it while it is linked).
        UUID country = UUID.randomUUID();
        jdbc.update("INSERT INTO countries(id,name,iso2,iso3) VALUES(?,?,?,?)", country, "Erasureland", "ZE", "ZEZ");
        UUID address = UUID.randomUUID();
        jdbc.update("INSERT INTO addresses(id,country_id,address_line_1,city,postal_code,formatted_address,"
                + "latitude,longitude,owner_user_id,visibility) VALUES(?,?,?,?,?,?,?,?,?,'PRIVATE')",
                address, country, "1 Home Street", "Hometown", "HT1 1AA", "1 Home Street, Hometown", 9.01, 38.75,
                userId);
        jdbc.update("INSERT INTO profiles(id,display_name,origin_country_id,current_country_id,trust_score)"
                + " VALUES(?,?,?,?,0) ON CONFLICT (id) DO NOTHING", userId, "Leaving Person", country, country);
        jdbc.update("UPDATE profiles SET current_country_id=?,current_address_id=? WHERE id=?", country, address,
                userId);

        deletion.eraseDue();

        assertEquals("DELETED", accountStatus(userId));
        assertNull(jdbc.queryForObject("SELECT current_address_id FROM profiles WHERE id=?", UUID.class, userId));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM addresses WHERE id=? AND address_line_1 IS NULL"
                + " AND city IS NULL AND postal_code IS NULL AND latitude IS NULL AND owner_user_id IS NULL"
                + " AND formatted_address='Address removed'", Integer.class, address));
        assertNotNull(jdbc.queryForObject("SELECT deleted_at FROM users WHERE id=?", java.sql.Timestamp.class,
                userId));
        String storedEmail = jdbc.queryForObject("SELECT email FROM users WHERE id=?", String.class, userId);
        assertTrue(storedEmail.endsWith("@deleted.invalid"));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM user_credentials WHERE user_id=?",
                Integer.class, userId));
        assertEquals("COMPLETED", jdbc.queryForObject("SELECT status::text FROM privacy_data_requests"
                + " WHERE user_id=?", String.class, userId));
        // The address is free again and the old account cannot be signed into.
        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
                .andExpect(status().is4xxClientError());
        assertNull(jdbc.query("SELECT 1 FROM users WHERE email_normalized=? AND deleted_at IS NULL",
                rs -> rs.next() ? 1 : null, email));
    }

    @Test
    void suspendedAccountLosesAccessEvenIfItsSessionWasNotRevoked() throws Exception {
        String email = "suspended@diasporum.test";
        UUID userId = register(email);
        String token = login(email).get("accessToken").asString();
        // Simulate a suspension whose session revocation did not happen.
        jdbc.update("ALTER TABLE users DISABLE TRIGGER trg_revoke_sessions_on_account_restriction");
        try {
            jdbc.update("UPDATE users SET account_status='SUSPENDED' WHERE id=?", userId);
        } finally {
            jdbc.update("ALTER TABLE users ENABLE TRIGGER trg_revoke_sessions_on_account_restriction");
        }
        mvc.perform(get("/api/v1/me").header("Authorization", "Bearer " + token))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void loginIsRateLimitedPerClientAddress() throws Exception {
        String body = "{\"email\":\"nobody@diasporum.test\",\"password\":\"wrong-password-123\"}";
        for (int i = 0; i < 10; i++) {
            mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isUnauthorized());
        }
        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"));
        // Another client address has its own budget.
        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(body)
                        .with(r -> { r.setRemoteAddr("203.0.113.9"); return r; }))
                .andExpect(status().isUnauthorized());
    }
}
