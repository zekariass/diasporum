package com.diasporum.backend.identity.internal.application;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** ZeptoMail send request shape, auth header and failure handling against a local stub. */
class ZeptoMailEmailServiceTest {

    private HttpServer server;
    private final AtomicReference<String> auth = new AtomicReference<>();
    private final AtomicReference<String> body = new AtomicReference<>();
    private volatile int status = 200;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1.1/email", ex -> {
            auth.set(ex.getRequestHeaders().getFirst("Authorization"));
            body.set(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] out = (status == 200
                    ? "{\"data\":[{\"code\":\"EM_104\",\"message\":\"OK\"}],\"message\":\"OK\",\"request_id\":\"req-1\"}"
                    : "{\"data\":{\"error_code\":\"TM_3004\",\"message\":\"Invalid request\"},\"message\":\"error\"}")
                    .getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(status, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private ZeptoMailEmailService service(String bounce) {
        return new ZeptoMailEmailService("http://127.0.0.1:" + server.getAddress().getPort() + "/v1.1/email",
                "secret-token", "no-reply@diasporum.app", "Diasporum", bounce, "https://app.diasporum.app/");
    }

    @Test
    void verificationEmailUsesTheDocumentedRequestShape() throws Exception {
        service("bounce@mail.diasporum.app").sendVerification("ama@example.org", "tok123");

        assertEquals("Zoho-enczapikey secret-token", auth.get());
        JsonNode json = JsonMapper.builder().build().readTree(body.get());
        assertEquals("no-reply@diasporum.app", json.get("from").get("address").asString());
        assertEquals("ama@example.org", json.get("to").get(0).get("email_address").get("address").asString());
        assertEquals("Verify your Diasporum email", json.get("subject").asString());
        assertEquals("bounce@mail.diasporum.app", json.get("bounce_address").asString());
        assertTrue(json.get("htmlbody").asString().contains("https://app.diasporum.app/verify-email?token=tok123"));
        assertTrue(json.get("textbody").asString().contains("https://app.diasporum.app/verify-email?token=tok123"));
    }

    @Test
    void bounceAddressIsOmittedWhenNotConfigured() throws Exception {
        service("").sendPasswordReset("ama@example.org", "reset1");
        JsonNode json = JsonMapper.builder().build().readTree(body.get());
        assertFalse(json.has("bounce_address"));
        assertTrue(json.get("htmlbody").asString().contains("/reset-password?token=reset1"));
    }

    @Test
    void aRejectedSendIsLoggedNotThrown() {
        status = 400;
        service(null).sendSecurityNotification("ama@example.org", "New sign-in", "A new device signed in.");
        assertTrue(body.get().contains("New sign-in"));
    }

    @Test
    void startupFailsWithoutAToken() {
        assertThrows(IllegalStateException.class, () -> new ZeptoMailEmailService("http://localhost/v1.1/email",
                " ", "no-reply@diasporum.app", "Diasporum", null, "https://app.diasporum.app"));
    }
}
