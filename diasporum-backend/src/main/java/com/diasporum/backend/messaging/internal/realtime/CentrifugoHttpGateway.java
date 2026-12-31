package com.diasporum.backend.messaging.internal.realtime;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.client.ClientHttpRequestFactory;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * {@link RealtimeGateway} backed by the server HTTP API of a self-hosted
 * Centrifugo (v6): {@code POST {apiUrl}/api/publish} and
 * {@code POST {apiUrl}/api/broadcast}, authenticated with
 * {@code X-API-Key}. The backend never opens client sockets; it only
 * publishes. Connection tokens are signed by {@link RealtimeTokenService}.
 *
 * <p>Centrifugo answers API errors with HTTP 200 and a top-level
 * {@code {"error":{"code","message"}}}, and a broadcast reports each channel
 * separately in {@code result.responses}. A transport failure, a non-2xx
 * status, a body that is not a JSON object, a top-level error or any
 * per-channel error all raise {@link RealtimePublishException}, so the
 * outbox row stays retryable.
 */
@Component
class CentrifugoHttpGateway implements RealtimeGateway {

    static final String API_KEY_HEADER = "X-API-Key";

    private final RealtimeProperties props;
    private final RestClient rest;
    private final ObjectMapper mapper = new ObjectMapper();

    @Autowired
    CentrifugoHttpGateway(RealtimeProperties props) {
        this(props, RestClient.builder()
                .requestFactory(requestFactory(props.requestTimeout())));
    }

    /** Tests bind the builder to a mock server before handing it in. */
    CentrifugoHttpGateway(RealtimeProperties props, RestClient.Builder builder) {
        this.props = props;
        this.rest = builder.build();
    }

    /** JDK client with connect and read timeouts; HTTP/1.1 for the plain-HTTP API. */
    static ClientHttpRequestFactory requestFactory(Duration timeout) {
        HttpClient http = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(timeout)
                .build();
        var factory = new JdkClientHttpRequestFactory(http);
        factory.setReadTimeout(timeout);
        return factory;
    }

    @Override
    public boolean isUsable() {
        return props.usable();
    }

    @Override
    public void publish(String channel, String eventType, Map<String, Object> data)
            throws RealtimePublishException {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("channel", channel);
        body.put("data", withType(eventType, data));
        call("publish", body);
    }

    @Override
    public void broadcast(Collection<String> channels, String eventType,
            Map<String, Object> data) throws RealtimePublishException {
        if (channels.isEmpty()) {
            return;
        }
        List<String> targets = List.copyOf(channels);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("channels", targets);
        body.put("data", withType(eventType, data));
        JsonNode responses = call("broadcast", body).path("responses");
        if (!responses.isArray()) {
            return;
        }
        List<String> failed = new ArrayList<>();
        for (int i = 0; i < responses.size(); i++) {
            JsonNode error = responses.get(i).get("error");
            if (error != null && !error.isNull()) {
                String channel = i < targets.size() ? targets.get(i) : "#" + i;
                failed.add(channel + " " + describe(error));
            }
        }
        if (!failed.isEmpty()) {
            throw new RealtimePublishException("centrifugo broadcast failed on "
                    + failed.size() + " of " + targets.size() + " channels: "
                    + String.join(", ", failed));
        }
    }

    /** The published data always names its event: clients dispatch on {@code type}. */
    private static Map<String, Object> withType(String eventType, Map<String, Object> data) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("type", eventType);
        if (data != null) {
            out.putAll(data);
        }
        return out;
    }

    /** POSTs one server API command and returns its {@code result} node. */
    private JsonNode call(String method, Map<String, Object> body) {
        if (!props.usable()) {
            throw new RealtimePublishException("realtime is disabled");
        }
        String response;
        try {
            response = rest.post()
                    .uri(endpoint(method))
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .header(API_KEY_HEADER, props.apiKey())
                    .body(mapper.writeValueAsString(body))
                    .retrieve()
                    .body(String.class);
        } catch (RuntimeException e) {
            throw new RealtimePublishException(
                    "centrifugo " + method + " failed: " + reason(e), e);
        }
        JsonNode root;
        try {
            root = response == null ? null : mapper.readTree(response);
        } catch (RuntimeException e) {
            throw new RealtimePublishException(
                    "centrifugo " + method + " returned a body that is not JSON", e);
        }
        if (root == null || !root.isObject()) {
            throw new RealtimePublishException(
                    "centrifugo " + method + " returned no JSON object");
        }
        JsonNode error = root.get("error");
        if (error != null && !error.isNull()) {
            throw new RealtimePublishException(
                    "centrifugo " + method + " error " + describe(error));
        }
        return root.path("result");
    }

    private String endpoint(String method) {
        String base = props.apiUrl().strip();
        while (base.endsWith("/")) {
            base = base.substring(0, base.length() - 1);
        }
        return base + "/api/" + method;
    }

    /** The message plus the root cause's type: a timeout's own message is empty. */
    private static String reason(Throwable e) {
        Throwable root = e;
        while (root.getCause() != null && root.getCause() != root) {
            root = root.getCause();
        }
        return root == e ? String.valueOf(e.getMessage())
                : e.getMessage() + " [" + root.getClass().getSimpleName() + "]";
    }

    private static String describe(JsonNode error) {
        return error.path("code").asInt() + ": " + error.path("message").asString();
    }
}
