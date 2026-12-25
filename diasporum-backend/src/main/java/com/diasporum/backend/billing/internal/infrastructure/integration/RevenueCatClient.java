package com.diasporum.backend.billing.internal.infrastructure.integration;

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
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * RevenueCat REST API client for server-to-server subscriber lookups.
 * Used by the reconcile job and by {@code retrieve()} to verify entitlement status
 * when a webhook is missed or needs confirmation.
 */
@Component
public class RevenueCatClient {

    public static final String PROVIDER_KEY = "REVENUECAT";
    private static final Logger log = LoggerFactory.getLogger(RevenueCatClient.class);

    private final RevenueCatProperties properties;
    private final ObjectMapper json;
    private final HttpClient http;

    @Autowired
    public RevenueCatClient(RevenueCatProperties properties, ObjectMapper json) {
        this(properties, json, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build());
    }

    RevenueCatClient(RevenueCatProperties properties, ObjectMapper json, HttpClient http) {
        this.properties = properties;
        this.json = json;
        this.http = http;
    }

    public boolean configured() {
        return properties.configured();
    }

    public record Entitlement(String productIdentifier, String purchaseDate, String expiresDate) {}

    public record Subscription(String productIdentifier, String purchaseDate, String expiresDate,
            String originalPurchaseDate, String store, boolean isSandbox,
            String unsubscribeDetectedAt, String billingIssuesDetectedAt, String periodType) {}

    public record Subscriber(Map<String, Entitlement> entitlements,
            Map<String, Subscription> subscriptions) {}

    public record SubscriberResponse(Subscriber subscriber) {}

    public Optional<SubscriberResponse> getSubscriber(String appUserId) {
        if (!configured() || appUserId == null || appUserId.isBlank()) return Optional.empty();
        String url = properties.baseUrl() + "/subscribers/"
                + URLEncoder.encode(appUserId, StandardCharsets.UTF_8);
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .GET()
                .timeout(Duration.ofSeconds(15))
                .header("Authorization", "Bearer " + properties.apiKey())
                .header("Accept", "application/json")
                .build();
        HttpResponse<String> response;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            log.warn("RevenueCat getSubscriber failed: {}", e.toString());
            return Optional.empty();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Optional.empty();
        }
        if (response.statusCode() == 404) return Optional.empty();
        if (response.statusCode() / 100 != 2) {
            log.warn("RevenueCat getSubscriber answered HTTP {}", response.statusCode());
            return Optional.empty();
        }
        try {
            JsonNode root = json.readTree(response.body());
            JsonNode sub = root.path("subscriber");
            if (sub.isMissingNode()) return Optional.empty();

            Map<String, Entitlement> entitlements = new LinkedHashMap<>();
            JsonNode ents = sub.path("entitlements");
            if (ents.isObject()) {
                var it = ents.properties().iterator();
                while (it.hasNext()) {
                    var entry = it.next();
                    JsonNode v = entry.getValue();
                    entitlements.put(entry.getKey(), new Entitlement(
                            text(v, "product_identifier"), text(v, "purchase_date"),
                            text(v, "expires_date")));
                }
            }

            Map<String, Subscription> subscriptions = new LinkedHashMap<>();
            JsonNode subs = sub.path("subscriptions");
            if (subs.isObject()) {
                var it = subs.properties().iterator();
                while (it.hasNext()) {
                    var entry = it.next();
                    JsonNode v = entry.getValue();
                    subscriptions.put(entry.getKey(), new Subscription(
                            text(v, "product_identifier"), text(v, "purchase_date"),
                            text(v, "expires_date"), text(v, "original_purchase_date"),
                            text(v, "store"), bool(v, "is_sandbox"),
                            text(v, "unsubscribe_detected_at"),
                            text(v, "billing_issues_detected_at"), text(v, "period_type")));
                }
            }

            return Optional.of(new SubscriberResponse(new Subscriber(entitlements, subscriptions)));
        } catch (RuntimeException e) {
            log.warn("RevenueCat getSubscriber returned unparseable body: {}", e.toString());
            return Optional.empty();
        }
    }

    public boolean hasActiveEntitlement(String appUserId, String entitlementId) {
        return getSubscriber(appUserId).map(r -> {
            Entitlement ent = r.subscriber().entitlements().get(entitlementId);
            if (ent == null) return false;
            if (ent.expiresDate() == null) return true;
            try {
                return Instant.parse(ent.expiresDate()).isAfter(Instant.now());
            } catch (RuntimeException e) {
                return false;
            }
        }).orElse(false);
    }

    private static String text(JsonNode node, String name) {
        if (node == null || !node.isObject()) return null;
        JsonNode v = node.get(name);
        return v != null && !v.isNull() ? v.asString() : null;
    }

    private static boolean bool(JsonNode node, String name) {
        if (node == null || !node.isObject()) return false;
        JsonNode v = node.get(name);
        return v != null && v.isBoolean() && v.asBoolean();
    }
}
