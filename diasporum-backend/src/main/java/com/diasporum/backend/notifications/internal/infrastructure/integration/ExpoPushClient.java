package com.diasporum.backend.notifications.internal.infrastructure.integration;

import com.diasporum.backend.notifications.internal.infrastructure.config.PushProperties;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/**
 * Minimal Expo Push Service client (no SDK): {@code POST /--/api/v2/push/send}
 * and {@code POST /--/api/v2/push/getReceipts}. Callers batch (100 messages,
 * 1000 receipt ids). A request-level failure (network, HTTP status, unreadable
 * body) throws {@link ExpoPushException}; per-message outcomes come back as
 * {@link Ticket}s / {@link Receipt}s in request order. Response bodies and
 * the access token are never logged or copied into an exception.
 */
@Component
public class ExpoPushClient {

    private static final ObjectMapper JSON = new ObjectMapper();

    private final PushProperties props;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10)).build();

    public ExpoPushClient(PushProperties props) {
        this.props = props;
    }

    /** One Expo push message; {@code data} values are strings or null. */
    public record Message(String to, String title, String body,
            Map<String, String> data, Long badge) {
    }

    /** Push ticket: {@code ok} with a receipt {@code id}, or an Expo {@code error} code. */
    public record Ticket(boolean ok, String id, String error, String message) {
    }

    /** Push receipt: {@code ok}, or an Expo {@code error} code such as {@code DeviceNotRegistered}. */
    public record Receipt(boolean ok, String error, String message) {
    }

    /** The whole request failed; {@code code} is a short machine code (e.g. {@code HTTP_503}). */
    public static class ExpoPushException extends Exception {
        private final String code;

        public ExpoPushException(String code, String message) {
            super(message);
            this.code = code;
        }

        public String code() {
            return code;
        }
    }

    public List<Ticket> send(List<Message> messages) throws ExpoPushException {
        var payload = new ArrayList<Map<String, Object>>(messages.size());
        for (Message m : messages) {
            var msg = new LinkedHashMap<String, Object>();
            msg.put("to", m.to());
            msg.put("title", m.title());
            if (m.body() != null) {
                msg.put("body", m.body());
            }
            msg.put("sound", "default");
            msg.put("channelId", "default");
            msg.put("priority", "high");
            msg.put("data", m.data());
            if (m.badge() != null) {
                msg.put("badge", m.badge());
            }
            payload.add(msg);
        }
        Object data = post("/--/api/v2/push/send", payload).get("data");
        if (!(data instanceof List<?> list) || list.size() != messages.size()) {
            throw new ExpoPushException("BAD_RESPONSE", "push tickets missing or misaligned");
        }
        var tickets = new ArrayList<Ticket>(list.size());
        for (Object item : list) {
            Map<String, Object> t = map(item);
            if ("ok".equals(t.get("status")) && t.get("id") != null) {
                tickets.add(new Ticket(true, String.valueOf(t.get("id")), null, null));
            } else {
                tickets.add(new Ticket(false, null, errorCode(t), str(t.get("message"))));
            }
        }
        return tickets;
    }

    /** Receipts by id; ids Expo has no receipt for (yet) are absent from the result. */
    public Map<String, Receipt> receipts(List<String> ids) throws ExpoPushException {
        Object data = post("/--/api/v2/push/getReceipts", Map.of("ids", ids)).get("data");
        if (!(data instanceof Map<?, ?> byId)) {
            throw new ExpoPushException("BAD_RESPONSE", "push receipts missing");
        }
        var out = new LinkedHashMap<String, Receipt>();
        byId.forEach((id, value) -> {
            Map<String, Object> r = map(value);
            out.put(String.valueOf(id), "ok".equals(r.get("status"))
                    ? new Receipt(true, null, null)
                    : new Receipt(false, errorCode(r), str(r.get("message"))));
        });
        return out;
    }

    private Map<String, Object> post(String path, Object body) throws ExpoPushException {
        var builder = HttpRequest.newBuilder(URI.create(props.baseUrl() + path))
                .timeout(Duration.ofSeconds(30))
                .header("Content-Type", "application/json")
                .header("Accept", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
        if (props.accessToken() != null) {
            builder.header("Authorization", "Bearer " + props.accessToken());
        }
        HttpResponse<String> response;
        try {
            response = http.send(builder.build(), HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new ExpoPushException("NETWORK_ERROR", e.getClass().getSimpleName());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ExpoPushException("INTERRUPTED", "interrupted");
        }
        int status = response.statusCode();
        if (status / 100 != 2) {
            throw new ExpoPushException("HTTP_" + status, "Expo push returned HTTP " + status);
        }
        try {
            return map(JSON.readValue(response.body(), Object.class));
        } catch (Exception e) {
            throw new ExpoPushException("BAD_RESPONSE", "unreadable Expo response");
        }
    }

    /** {@code details.error} (e.g. DeviceNotRegistered) when present, else a generic code. */
    private static String errorCode(Map<String, Object> item) {
        Object error = map(item.get("details")).get("error");
        return error == null ? "EXPO_ERROR" : String.valueOf(error);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object value) {
        return value instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
    }

    private static String str(Object value) {
        return value == null ? null : String.valueOf(value);
    }
}
