package com.diasporum.backend.messaging.internal.realtime;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Realtime transport settings ({@code diasporum.realtime.*}) for the
 * self-hosted Centrifugo server.
 *
 * <p>The API key and the token HMAC secret are server-side only. Clients
 * receive a short-lived connection JWT from {@code POST /api/v1/realtime/token}
 * that subscribes them to their own {@code user:{id}} channel. When
 * {@code enabled=false} realtime is inert: outbox rows stay queued, the
 * token endpoint answers {@code 503 REALTIME_UNAVAILABLE}, and the REST
 * messaging API keeps working without a Centrifugo server.
 *
 * <p>With {@code enabled=true} every credential must be present and the
 * secret must be at least {@value #MIN_SECRET_BYTES} bytes (HS256), or the
 * application refuses to start.
 */
@ConfigurationProperties(prefix = "diasporum.realtime")
public record RealtimeProperties(
        /** Master switch; keeps realtime off where no server is configured. */
        boolean enabled,
        /** Base URL of Centrifugo's server HTTP API, e.g. {@code http://centrifugo:8000}. */
        String apiUrl,
        /** Centrifugo {@code http_api.key}; loaded from {@code CENTRIFUGO_API_KEY}. */
        String apiKey,
        /** WebSocket URL handed to apps, e.g. {@code wss://rt.example.com/connection/websocket}. */
        String clientUrl,
        /** Centrifugo {@code client.token.hmac_secret_key}; signs connection JWTs. */
        String tokenHmacSecret,
        /** Lifetime of issued connection tokens; the client SDK refreshes before expiry. */
        Duration tokenTtl,
        /** Connect and read timeout for each server API call. */
        Duration requestTimeout) {

    /** HS256 needs a key of at least 256 bits. */
    public static final int MIN_SECRET_BYTES = 32;

    public RealtimeProperties {
        if (tokenTtl == null || tokenTtl.isZero() || tokenTtl.isNegative()) {
            tokenTtl = Duration.ofHours(1);
        }
        if (requestTimeout == null || requestTimeout.isZero()
                || requestTimeout.isNegative()) {
            requestTimeout = Duration.ofSeconds(5);
        }
        if (enabled) {
            List<String> problems = new ArrayList<>();
            if (blank(apiUrl)) {
                problems.add("diasporum.realtime.api-url (CENTRIFUGO_API_URL) is not set");
            }
            if (blank(apiKey)) {
                problems.add("diasporum.realtime.api-key (CENTRIFUGO_API_KEY) is not set");
            }
            if (blank(clientUrl)) {
                problems.add("diasporum.realtime.client-url (CENTRIFUGO_CLIENT_URL) is not set");
            }
            if (blank(tokenHmacSecret)) {
                problems.add("diasporum.realtime.token-hmac-secret"
                        + " (CENTRIFUGO_TOKEN_HMAC_SECRET) is not set");
            } else if (tokenHmacSecret.getBytes(StandardCharsets.UTF_8).length
                    < MIN_SECRET_BYTES) {
                problems.add("diasporum.realtime.token-hmac-secret"
                        + " (CENTRIFUGO_TOKEN_HMAC_SECRET) must be at least "
                        + MIN_SECRET_BYTES + " bytes for HS256"
                        + " (generate one with: openssl rand -hex 32)");
            }
            if (!problems.isEmpty()) {
                throw new IllegalStateException("Realtime is enabled"
                        + " (CENTRIFUGO_ENABLED=true) but misconfigured: "
                        + String.join("; ", problems));
            }
        }
    }

    /** Realtime is usable only when enabled; enabled implies fully configured. */
    public boolean usable() {
        return enabled;
    }

    private static boolean blank(String s) {
        return s == null || s.isBlank();
    }
}
