package com.diasporum.backend.translation.internal.infrastructure.provider;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/** Minimal JSON HTTP client for translation providers; same pattern as the
 *  shop marketplace's ProviderHttp (no provider SDK leaks).
 *
 *  <p>Failures are mapped to client-safe codes. Provider response bodies, URLs
 *  (the Google key travels in the query string) and request text are never
 *  logged or copied into an exception: only the HTTP status or exception class.
 *  <ul>
 *    <li>timeout: 504 {@code TRANSLATION_TIMEOUT}</li>
 *    <li>provider 429: 503 {@code TRANSLATION_BUSY}</li>
 *    <li>provider 401/403 (bad key, billing off): 503 {@code TRANSLATION_UNAVAILABLE}</li>
 *    <li>anything else: 502 {@code TRANSLATION_FAILED}</li>
 *  </ul></p> */
final class TranslationHttp {

    private static final HttpClient CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10)).build();
    private static final Logger log = LoggerFactory.getLogger(TranslationHttp.class);
    private static final ObjectMapper JSON = new ObjectMapper();

    private TranslationHttp() {
    }

    static Map<String, Object> postJson(String url, Map<String, String> headers,
            Object body) {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(30))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
        headers.forEach(builder::header);
        try {
            HttpResponse<String> response = CLIENT.send(builder.build(),
                    HttpResponse.BodyHandlers.ofString());
            int status = response.statusCode();
            if (status / 100 != 2) {
                throw statusFailure(status);
            }
            return parse(response.body());
        } catch (HttpTimeoutException e) {
            log.warn("Translation provider timed out");
            throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT,
                    "TRANSLATION_TIMEOUT");
        } catch (IOException e) {
            // Class name only: the message can embed the request URL (API key).
            log.warn("Translation provider call failed: {}",
                    e.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "TRANSLATION_FAILED");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "TRANSLATION_FAILED");
        }
    }

    static ResponseStatusException statusFailure(int status) {
        if (status == 429) {
            log.warn("Translation provider is rate limiting us (HTTP 429)");
            return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "TRANSLATION_BUSY");
        }
        if (status == 401 || status == 403) {
            log.error("Translation provider rejected our credentials or quota"
                    + " (HTTP {}) - check the API key and billing", status);
            return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "TRANSLATION_UNAVAILABLE");
        }
        log.warn("Translation provider returned HTTP {}", status);
        return new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                "TRANSLATION_FAILED");
    }

    static Map<String, Object> parse(String body) {
        if (body == null || body.isBlank()) {
            return new LinkedHashMap<>();
        }
        try {
            Object value = JSON.readValue(body, Object.class);
            return value instanceof Map<?, ?> m
                    ? cast(m) : new LinkedHashMap<>();
        } catch (Exception e) {
            return new LinkedHashMap<>();
        }
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> cast(Object value) {
        return value instanceof Map<?, ?> m
                ? (Map<String, Object>) m : new LinkedHashMap<>();
    }

    static List<Object> arr(Object value) {
        return value instanceof List<?> l ? List.copyOf(l) : List.of();
    }

    static String str(Object value) {
        return value == null ? null : String.valueOf(value);
    }
}
