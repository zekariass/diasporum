package com.diasporum.backend.translation.internal.infrastructure.provider;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/** Minimal JSON HTTP client for translation providers; same pattern as the
 *  shop marketplace's ProviderHttp (no provider SDK leaks). */
final class TranslationHttp {

    private static final HttpClient CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10)).build();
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
            Map<String, Object> parsed = parse(response.body());
            if (response.statusCode() / 100 != 2) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                        "TRANSLATION_FAILED");
            }
            return parsed;
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "TRANSLATION_FAILED");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "TRANSLATION_FAILED");
        }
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
