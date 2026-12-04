package com.diasporum.backend.billing.internal.infrastructure.integration;

import com.diasporum.backend.billing.internal.domain.BillingModels.BillingPaymentView;
import com.diasporum.backend.billing.internal.domain.BillingModels.CheckoutCommand;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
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
 * ArifPay hosted checkout (Ethiopia): the app shows ArifPay's checkout page in a WebView, where
 * the customer pays with telebirr, CBE Birr, a card or a bank enabled on the merchant account.
 *
 * <p>ArifPay's notify callback carries no documented signature, so it is only a hint: the
 * backend settles a payment from {@link #retrieve}, which asks ArifPay's API for the session.
 * ArifPay documents no refund API; refunds are rejected here and handled manually.
 *
 * <p>Endpoints (developer.arifpay.net, production Postman collection): {@code POST
 * /api/checkout/session} with header {@code x-arifpay-key}, response {@code data.sessionId} and
 * {@code data.paymentUrl}; {@code GET /api/checkout/session/{sessionId}} for the session.
 * Session status values are not documented, so they are parsed leniently and anything not
 * clearly final stays PENDING. Verify against the sandbox before enabling the provider.
 */
@Component
public class ArifPayPaymentProvider implements PaymentProvider {
    private static final Logger log = LoggerFactory.getLogger(ArifPayPaymentProvider.class);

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
    private final String returnUrl;
    private final String notifyUrl;
    private final Duration sessionTtl;
    private final String lang;
    private final ObjectMapper json;
    private final HttpClient http;
    private final Clock clock;

    @Autowired
    public ArifPayPaymentProvider(
            @Value("${diasporum.billing.arifpay.api-key:}") String apiKey,
            @Value("${diasporum.billing.arifpay.base-url:https://gateway.arifpay.net}") String baseUrl,
            @Value("${diasporum.billing.arifpay.session-path:/api/checkout/session}") String sessionPath,
            @Value("${diasporum.billing.arifpay.return-url:}") String returnUrl,
            @Value("${diasporum.billing.arifpay.notify-url:}") String notifyUrl,
            @Value("${diasporum.billing.arifpay.session-ttl:PT1H}") Duration sessionTtl,
            @Value("${diasporum.billing.arifpay.lang:EN}") String lang,
            ObjectMapper json) {
        this(apiKey, baseUrl, sessionPath, returnUrl, notifyUrl, sessionTtl, lang, json,
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build(), Clock.systemUTC());
    }

    ArifPayPaymentProvider(String apiKey, String baseUrl, String sessionPath, String returnUrl,
            String notifyUrl, Duration sessionTtl, String lang, ObjectMapper json, HttpClient http, Clock clock) {
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.baseUrl = stripTrailingSlash(baseUrl);
        this.sessionPath = sessionPath;
        this.returnUrl = returnUrl == null ? "" : returnUrl.trim();
        this.notifyUrl = notifyUrl == null ? "" : notifyUrl.trim();
        this.sessionTtl = sessionTtl;
        this.lang = lang;
        this.json = json;
        this.http = http;
        this.clock = clock;
    }

    @Override
    public String providerKey() {
        return PROVIDER_KEY;
    }

    /** Fails closed without an API key and HTTPS return/notify URLs. */
    @Override
    public boolean available(Map<String, Object> providerConfig) {
        return !apiKey.isEmpty() && returnUrl.startsWith("https://") && notifyUrl.startsWith("https://");
    }

    @Override
    public PaymentInitiation initiate(CheckoutCommand command) {
        if (!"ETB".equals(command.currencyCode())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "PAYMENT_CURRENCY_NOT_SUPPORTED");
        }
        String phone = normalizePhone(command.payerPhone());
        if (command.payerPhone() != null && phone == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "PAYER_PHONE_INVALID");
        }
        Instant expiresAt = clock.instant().plus(sessionTtl).truncatedTo(ChronoUnit.SECONDS);
        // Unique per call (ArifPay requires it); the payment id prefix ties a callback to its payment.
        String nonce = command.paymentId() + "." + UUID.randomUUID().toString().substring(0, 8);
        String back = returnUrl + (returnUrl.contains("?") ? "&" : "?") + "paymentId=" + command.paymentId();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("cancelUrl", back + "&result=cancelled");
        body.put("errorUrl", back + "&result=error");
        body.put("successUrl", back + "&result=success");
        body.put("notifyUrl", notifyUrl);
        if (phone != null) {
            body.put("phone", phone);
        }
        if (command.payerEmail() != null) {
            body.put("email", command.payerEmail());
        }
        body.put("nonce", nonce);
        body.put("expireDate", LocalDateTime.ofInstant(expiresAt, GATEWAY_ZONE).format(EXPIRE_FORMAT));
        String name = command.price() == null || command.price().planDisplayName() == null
                ? "Diasporum subscription" : "Diasporum " + command.price().planDisplayName();
        body.put("items", List.of(Map.of("name", name, "quantity", 1, "price", command.amount(),
                "description", "Prepaid subscription term")));
        body.put("lang", lang);

        JsonNode response = send(HttpRequest.newBuilder(URI.create(baseUrl + sessionPath))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))), "create session");
        JsonNode data = response.has("data") && response.get("data").isObject() ? response.get("data") : response;
        String sessionId = text(data, "sessionId", "SessionId", "uuid");
        String paymentUrl = text(data, "paymentUrl");
        if (sessionId == null || paymentUrl == null || !paymentUrl.startsWith("https://")) {
            log.warn("ArifPay session response without sessionId/paymentUrl for payment {}", command.paymentId());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        Map<String, Object> details = new LinkedHashMap<>();
        details.put(HOSTED_CHECKOUT_URL, paymentUrl);
        details.put(PROVIDER_PAYMENT_ID, sessionId);
        details.put(HOSTED_CHECKOUT_EXPIRES_AT, expiresAt.toString());
        details.put(RETURN_URL_PREFIX, returnUrl);
        return new PaymentInitiation(PROVIDER_KEY, "REQUIRES_ACTION",
                "Complete the payment on ArifPay's secure checkout page.", details);
    }

    /** Callbacks are not trusted; payments are settled from {@link #retrieve}. */
    @Override
    public PaymentConfirmation confirm(WebhookContext event) {
        throw new UnsupportedOperationException("ArifPay callbacks are unsigned; use retrieve()");
    }

    @Override
    public Optional<PaymentConfirmation> retrieve(BillingPaymentView payment, Map<String, Object> providerConfig) {
        if (payment.providerPaymentId() == null || !available(providerConfig)) {
            return Optional.empty();
        }
        JsonNode response = send(HttpRequest.newBuilder(URI.create(baseUrl + sessionPath + "/"
                + URLEncoder.encode(payment.providerPaymentId(), StandardCharsets.UTF_8))).GET(), "get session");
        JsonNode data = response.has("data") && response.get("data").isObject() ? response.get("data") : response;
        JsonNode transaction = data.path("transaction");
        String raw = firstNonNull(text(transaction, "transactionStatus", "status"),
                text(data, "transactionStatus", "paymentStatus", "status"));
        String status = raw == null ? "PENDING" : normalizeStatus(raw.trim().toUpperCase(Locale.ROOT));
        BigDecimal amount = decimal(data, "totalAmount");
        String transactionId = text(transaction, "transactionId");
        String failureCode = switch (status) {
            case "FAILED" -> EXPIRED.contains(raw.trim().toUpperCase(Locale.ROOT)) ? "EXPIRED" : "PROVIDER_FAILED";
            case "CANCELED" -> "CANCELLED_BY_CUSTOMER";
            default -> null;
        };
        return Optional.of(new PaymentConfirmation(PROVIDER_KEY, transactionId, status, amount,
                amount == null ? null : "ETB", failureCode, raw));
    }

    @Override
    public RefundResult refund(BillingPaymentView payment, BigDecimal amount) {
        return new RefundResult(false, null, "UNSUPPORTED",
                "ArifPay has no refund API; refund the customer manually and record it.");
    }

    // ------------------------------------------------------------------ helpers

    static String normalizePhone(String phone) {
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

    private static String stripTrailingSlash(String url) {
        String u = url == null ? "" : url.trim();
        return u.endsWith("/") ? u.substring(0, u.length() - 1) : u;
    }
}
