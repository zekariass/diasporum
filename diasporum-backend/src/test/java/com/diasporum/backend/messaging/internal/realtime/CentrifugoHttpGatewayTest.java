package com.diasporum.backend.messaging.internal.realtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

/**
 * Centrifugo v6 server HTTP API contract: paths, {@code X-API-Key}, request
 * bodies, and that every failure shape surfaces as
 * {@link RealtimePublishException} (the outbox keeps the row).
 */
class CentrifugoHttpGatewayTest {

    private static final String API = "http://centrifugo.test:8000";
    private static final String KEY = "test-api-key";
    private static final String SECRET = "0123456789abcdef0123456789abcdef";

    private MockRestServiceServer server;
    private CentrifugoHttpGateway gateway;

    private static RealtimeProperties props(String apiUrl, Duration timeout) {
        return new RealtimeProperties(true, apiUrl, KEY,
                "wss://rt.test/connection/websocket", SECRET, null, timeout);
    }

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        // Trailing slash on the configured URL must not double up.
        gateway = new CentrifugoHttpGateway(props(API + "/", null), builder);
    }

    @Test
    void publishPostsChannelAndTypedDataWithApiKey() {
        server.expect(requestTo(API + "/api/publish"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("X-API-Key", KEY))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(content().json("""
                        {"channel":"user:u1",
                         "data":{"type":"MESSAGE_CREATED","eventId":"e1","conversationId":"c1"}}
                        """, JsonCompareMode.STRICT))
                .andRespond(withSuccess("{\"result\":{}}", MediaType.APPLICATION_JSON));

        gateway.publish("user:u1", "MESSAGE_CREATED",
                Map.of("eventId", "e1", "conversationId", "c1"));
        server.verify();
    }

    @Test
    void publishKeepsATypeTheCallerAlreadySet() {
        server.expect(requestTo(API + "/api/publish"))
                .andExpect(content().json("""
                        {"channel":"user:u1","data":{"type":"TYPING_STARTED","userId":"u2"}}
                        """, JsonCompareMode.STRICT))
                .andRespond(withSuccess("{\"result\":{\"offset\":3,\"epoch\":\"x\"}}",
                        MediaType.APPLICATION_JSON));

        gateway.publish("user:u1", "TYPING_STARTED",
                Map.of("type", "TYPING_STARTED", "userId", "u2"));
        server.verify();
    }

    @Test
    void broadcastPostsAllChannelsInOneCall() {
        server.expect(requestTo(API + "/api/broadcast"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("X-API-Key", KEY))
                .andExpect(content().json("""
                        {"channels":["user:u1","user:u2"],
                         "data":{"type":"MESSAGE_READ","readerId":"u2"}}
                        """, JsonCompareMode.STRICT))
                .andRespond(withSuccess(
                        "{\"result\":{\"responses\":[{\"result\":{}},{\"result\":{}}]}}",
                        MediaType.APPLICATION_JSON));

        gateway.broadcast(List.of("user:u1", "user:u2"), "MESSAGE_READ",
                Map.of("readerId", "u2"));
        server.verify();
    }

    @Test
    void broadcastToNoChannelsMakesNoCall() {
        gateway.broadcast(List.of(), "MESSAGE_READ", Map.of());
        server.verify();
    }

    @Test
    void topLevelApiErrorFails() {
        server.expect(requestTo(API + "/api/publish"))
                .andRespond(withSuccess(
                        "{\"error\":{\"code\":102,\"message\":\"unknown channel\"}}",
                        MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> gateway.publish("nope:u1", "X", Map.of()))
                .isInstanceOf(RealtimePublishException.class)
                .hasMessageContaining("102")
                .hasMessageContaining("unknown channel");
    }

    @Test
    void perChannelBroadcastErrorFails() {
        server.expect(requestTo(API + "/api/broadcast"))
                .andRespond(withSuccess("""
                        {"result":{"responses":[
                          {"result":{}},
                          {"error":{"code":100,"message":"internal server error"}}]}}
                        """, MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> gateway.broadcast(List.of("user:u1", "user:u2"),
                "MESSAGE_CREATED", Map.of()))
                .isInstanceOf(RealtimePublishException.class)
                .hasMessageContaining("1 of 2")
                .hasMessageContaining("user:u2")
                .hasMessageNotContaining("user:u1");
    }

    @Test
    void serverErrorFails() {
        server.expect(requestTo(API + "/api/publish")).andRespond(withServerError());

        assertThatThrownBy(() -> gateway.publish("user:u1", "X", Map.of()))
                .isInstanceOf(RealtimePublishException.class)
                .hasMessageContaining("500");
    }

    @Test
    void rejectedApiKeyFails() {
        server.expect(requestTo(API + "/api/broadcast"))
                .andRespond(withStatus(HttpStatus.UNAUTHORIZED));

        assertThatThrownBy(() -> gateway.broadcast(List.of("user:u1"), "X", Map.of()))
                .isInstanceOf(RealtimePublishException.class)
                .hasMessageContaining("401");
    }

    @Test
    void nonJsonSuccessBodyFails() {
        server.expect(requestTo(API + "/api/publish"))
                .andRespond(withSuccess("<html>proxy</html>", MediaType.TEXT_HTML));

        assertThatThrownBy(() -> gateway.publish("user:u1", "X", Map.of()))
                .isInstanceOf(RealtimePublishException.class);
    }

    @Test
    void disabledGatewayIsNotUsableAndNeverCalls() {
        var disabled = new CentrifugoHttpGateway(new RealtimeProperties(
                false, null, null, null, null, null, null), RestClient.builder());
        assertThat(disabled.isUsable()).isFalse();
        assertThatThrownBy(() -> disabled.publish("user:u1", "X", Map.of()))
                .isInstanceOf(RealtimePublishException.class);
        assertThat(gateway.isUsable()).isTrue();
    }

    /** The production constructor's JDK client over real HTTP, then its read timeout. */
    @Test
    void realHttpClientSendsTheRequestAndTimesOut() throws Exception {
        HttpServer http = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var seen = new AtomicReference<String>();
        http.createContext("/api/publish", exchange -> {
            seen.set(exchange.getRequestHeaders().getFirst("X-API-Key") + " "
                    + new String(exchange.getRequestBody().readAllBytes(),
                    StandardCharsets.UTF_8));
            byte[] body = "{\"result\":{}}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        http.createContext("/api/broadcast", exchange -> {
            try {
                Thread.sleep(10_000);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            exchange.close();
        });
        // A handler thread per request, so the slow endpoint cannot hold up stop().
        var executor = Executors.newCachedThreadPool();
        http.setExecutor(executor);
        http.start();
        String url = "http://127.0.0.1:" + http.getAddress().getPort();
        try {
            // Generous timeout for the happy path: a loaded build machine must not flake it.
            var patient = new CentrifugoHttpGateway(props(url, Duration.ofSeconds(10)));
            patient.publish("user:u1", "PRESENCE_ONLINE", Map.of("online", true));
            assertThat(seen.get()).isEqualTo(KEY
                    + " {\"channel\":\"user:u1\",\"data\":{\"type\":\"PRESENCE_ONLINE\",\"online\":true}}");

            // A server that never answers is cut off by the read timeout.
            var impatient = new CentrifugoHttpGateway(props(url, Duration.ofMillis(500)));
            long started = System.nanoTime();
            assertThatThrownBy(() -> impatient.broadcast(List.of("user:u1"), "X", Map.of()))
                    .isInstanceOf(RealtimePublishException.class)
                    .hasMessageContaining("HttpTimeoutException");
            assertThat(Duration.ofNanos(System.nanoTime() - started))
                    .isLessThan(Duration.ofSeconds(8));
        } finally {
            http.stop(0);
            executor.shutdownNow();
        }
    }
}
