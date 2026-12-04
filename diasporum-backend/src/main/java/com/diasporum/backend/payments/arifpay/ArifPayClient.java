package com.diasporum.backend.payments.arifpay;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * ArifPay hosted checkout (Ethiopia), shared by every module that collects through ArifPay
 * (subscriptions, tickets). One merchant account: {@code diasporum.arifpay.*}, falling back to the
 * original {@code diasporum.billing.arifpay.*} keys.
 *
 * <p>Endpoints (developer.arifpay.net, production Postman collection): {@code POST
 * /api/checkout/session} with header {@code x-arifpay-key}, response {@code data.sessionId} and
 * {@code data.paymentUrl}; {@code GET /api/checkout/session/{sessionId}} reads the session.
 * Session status values are not documented, so they are parsed leniently and anything not
 * clearly final reads PENDING. ArifPay documents no refund, cancel or callback-signature API:
 * callers settle only from {@link #getSession} and refund manually. Not verified against a live
 * ArifPay account.
 */
@Component
public class ArifPayClient {
    private static final Logger log = LoggerFactory.getLogger(ArifPayClient.class);

    public static final String PROVIDER_KEY = "ARIFPAY";
    /** ArifPay's expireDate is a local date-time; the gateway runs on Ethiopian time. */
    private static final ZoneId GATEWAY_ZONE = ZoneId.of("Africa/Addis_Ababa");
    private static final DateTimeFormatter EXPIRE_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss");
    private static final Pattern ET_PHONE = Pattern.compile("^251[79]\\d{8}$");
    private static final List<String> SUCCEEDED = List.of("SUCCESS", "SUCCEEDED", "SUCCESSFUL", "COMPLETED", "PAID");
    private static final List<String> FAILED = List.of("FAILED", "FAILURE", "ERROR", "DECLINED");
    private static final List<String> CANCELED = List.of("CANCELLED", "CANCELED");
    private static final List<String> EXPIRED = List.of("EXPIRED");

    private final String apiKey;
    private final String baseUrl;
    private final String sessionPath;
    private final String lang;
    private final ObjectMapper json;
    private final HttpClient http;

    @Autowired
    public ArifPayClient(
            @Value("${diasporum.arifpay.api-key:${diasporum.billing.arifpay.api-key:}}") String apiKey,
            @Value("${diasporum.arifpay.base-url:${diasporum.billing.arifpay.base-url:https://gateway.arifpay.net}}")
            String baseUrl,
            @Value("${diasporum.arifpay.session-path:${diasporum.billing.arifpay.session-path:/api/checkout/session}}")
            String sessionPath,
            @Value("${diasporum.arifpay.lang:${diasporum.billing.arifpay.lang:EN}}") String lang,
            ObjectMapper json) {
        this(apiKey, baseUrl, sessionPath, lang, json,
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build());
    }

    public ArifPayClient(String apiKey, String baseUrl, String sessionPath, String lang, ObjectMapper json,
            HttpClient http) {
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        String base = baseUrl == null ? "" : baseUrl.trim();
        this.baseUrl = base.endsWith("/") ? base.substring(0, base.length() - 1) : base;
        this.sessionPath = sessionPath;
        this.lang = lang;
        this.json = json;
        this.http = http;
    }

    public boolean configured() {
        return !apiKey.isEmpty();
    }

    /** One line of the checkout; {@code price} is in major units (ETB). */
    public record Item(String name, int quantity, BigDecimal price, String description) {
    }

    /**
     * @param nonce unique per call (ArifPay requires it); callers prefix it with their own id so
     *     a callback can be traced back
     */
    public record SessionRequest(String nonce, String successUrl, String cancelUrl, String errorUrl,
            String notifyUrl, String phone, String email, Instant expiresAt, List<Item> items) {
    }

    public record Session(String sessionId, String paymentUrl) {
    }

    /**
     * @param status SUCCEEDED, FAILED, CANCELED or PENDING
     * @param rawStatus what ArifPay said, for logs and audit
     * @param totalAmount major units, null when ArifPay did not report it
     */
    public record SessionState(String status, String rawStatus, BigDecimal totalAmount, String transactionId,
            boolean expired) {
    }

    public Session createSession(SessionRequest r) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("cancelUrl", r.cancelUrl());
        body.put("errorUrl", r.errorUrl());
        body.put("successUrl", r.successUrl());
        body.put("notifyUrl", r.notifyUrl());
        if (r.phone() != null) {
            body.put("phone", r.phone());
        }
        if (r.email() != null) {
            body.put("email", r.email());
        }
        body.put("nonce", r.nonce());
        body.put("expireDate", LocalDateTime.ofInstant(r.expiresAt(), GATEWAY_ZONE).format(EXPIRE_FORMAT));
        body.put("items", r.items().stream().map(i -> Map.of("name", i.name(), "quantity", i.quantity(),
                "price", i.price(), "description", i.description())).toList());
        body.put("lang", lang);
        JsonNode response = send(HttpRequest.newBuilder(URI.create(baseUrl + sessionPath))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))), "create session");
        JsonNode data = data(response);
        String sessionId = text(data, "sessionId", "SessionId", "uuid");
        String paymentUrl = text(data, "paymentUrl");
        if (sessionId == null || paymentUrl == null || !paymentUrl.startsWith("https://")) {
            log.warn("ArifPay session response without sessionId/paymentUrl for nonce {}", r.nonce());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        return new Session(sessionId, paymentUrl);
    }

    public SessionState getSession(String sessionId) {
        JsonNode data = data(send(HttpRequest.newBuilder(URI.create(baseUrl + sessionPath + "/"
                + URLEncoder.encode(sessionId, StandardCharsets.UTF_8))).GET(), "get session"));
        JsonNode transaction = data.path("transaction");
        String raw = firstNonNull(text(transaction, "transactionStatus", "status"),
                text(data, "transactionStatus", "paymentStatus", "status"));
        String upper = raw == null ? null : raw.trim().toUpperCase(Locale.ROOT);
        String status = upper == null ? "PENDING" : normalizeStatus(upper);
        return new SessionState(status, raw, decimal(data, "totalAmount"), text(transaction, "transactionId"),
                upper != null && EXPIRED.contains(upper));
    }

    /** {@code 2519XXXXXXXX} / {@code 2517XXXXXXXX}, or null when the input is not an Ethiopian mobile number. */
    public static String normalizePhone(String phone) {
        if (phone == null || phone.isBlank()) {
            return null;
        }
        String digits = phone.replaceAll("[\\s()+-]", "");
        if (digits.startsWith("0") && digits.length() == 10) {
            digits = "251" + digits.substring(1);
        } else if (digits.length() == 9) {
            digits = "251" + digits;
        }
        return ET_PHONE.matcher(digits).matches() ? digits : null;
    }

    /** The session id or nonce an (unsigned) ArifPay callback names; either may be null. */
    public static String[] callbackReferences(Map<String, Object> payload) {
        Object data = payload.get("data") instanceof Map<?, ?> m ? m : payload;
        Map<?, ?> fields = (Map<?, ?>) data;
        return new String[] {first(fields, "sessionId", "SessionId", "uuid"), first(fields, "nonce")};
    }

    private static String first(Map<?, ?> fields, String... names) {
        for (String name : names) {
            Object v = fields.get(name);
            if (v != null && !String.valueOf(v).isBlank()) {
                return String.valueOf(v);
            }
        }
        return null;
    }

    private static String normalizeStatus(String raw) {
        if (SUCCEEDED.contains(raw)) {
            return "SUCCEEDED";
        }
        if (CANCELED.contains(raw)) {
            return "CANCELED";
        }
        if (FAILED.contains(raw) || EXPIRED.contains(raw)) {
            return "FAILED";
        }
        return "PENDING";
    }

    private JsonNode send(HttpRequest.Builder request, String what) {
        HttpResponse<String> response;
        try {
            response = http.send(request.timeout(Duration.ofSeconds(20)).header("x-arifpay-key", apiKey)
                    .header("Accept", "application/json").build(), HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            log.warn("ArifPay {} failed: {}", what, e.toString());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_UNAVAILABLE");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        if (response.statusCode() / 100 != 2) {
            log.warn("ArifPay {} answered HTTP {}", what, response.statusCode());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        try {
            return json.readTree(response.body());
        } catch (RuntimeException e) {
            log.warn("ArifPay {} returned a non-JSON body", what);
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_UNAVAILABLE");
        }
    }

    private static JsonNode data(JsonNode response) {
        return response.has("data") && response.get("data").isObject() ? response.get("data") : response;
    }

    private static String text(JsonNode node, String... names) {
        if (node == null || !node.isObject()) {
            return null;
        }
        for (String name : names) {
            JsonNode v = node.get(name);
            if (v != null && !v.isNull() && !v.asString().isBlank()) {
                return v.asString();
            }
        }
        return null;
    }

    private static BigDecimal decimal(JsonNode node, String name) {
        JsonNode v = node == null ? null : node.get(name);
        if (v == null || v.isNull()) {
            return null;
        }
        try {
            return new BigDecimal(v.asString());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String firstNonNull(String a, String b) {
        return a != null ? a : b;
    }
}
