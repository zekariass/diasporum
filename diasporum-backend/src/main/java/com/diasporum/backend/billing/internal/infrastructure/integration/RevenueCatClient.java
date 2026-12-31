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
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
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
 * What it answers is what settles a store payment; webhooks only say whose account to look at.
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

    /** {@code gracePeriodExpiresDate}: the store keeps access open while it retries a failed payment. */
    public record Entitlement(String productIdentifier, String purchaseDate, String expiresDate,
            String gracePeriodExpiresDate) {

        /** When access ends, or null when it never does. */
        public Instant activeUntil() {
            if (expiresDate == null) return null;
            Instant expires = Instant.parse(expiresDate);
            Instant grace = gracePeriodExpiresDate == null ? expires : Instant.parse(gracePeriodExpiresDate);
            return grace.isAfter(expires) ? grace : expires;
        }
    }

    public record Subscription(String productIdentifier, String purchaseDate, String expiresDate,
            String originalPurchaseDate, String store, boolean isSandbox,
            String unsubscribeDetectedAt, String billingIssuesDetectedAt, String periodType,
            String refundedAt) {}

    /** A one-time purchase; {@code id} is RevenueCat's own and unique per purchase. */
    public record OneTimeTransaction(String id, String storeTransactionId, String purchaseDate, String store,
            boolean isSandbox) {}

    /** {@code oneTimePurchases} are keyed by store product, oldest first. */
    public record Subscriber(Map<String, Entitlement> entitlements,
            Map<String, Subscription> subscriptions,
            Map<String, List<OneTimeTransaction>> oneTimePurchases) {}

    public record SubscriberResponse(Subscriber subscriber) {}

    /** The subscriber, or empty when RevenueCat cannot be asked or does not know the user. */
    public Optional<SubscriberResponse> getSubscriber(String appUserId) {
        try {
            return lookupSubscriber(appUserId);
        } catch (UnavailableException e) {
            log.warn("RevenueCat getSubscriber failed: {}", e.getMessage());
            return Optional.empty();
        }
    }

    /**
     * Like {@link #getSubscriber}, but tells "RevenueCat could not be asked" (an
     * {@link UnavailableException}) apart from "RevenueCat does not know this user" (empty).
     */
    public Optional<SubscriberResponse> lookupSubscriber(String appUserId) {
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
            throw new UnavailableException(e.toString());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new UnavailableException("interrupted");
        }
        if (response.statusCode() == 404) return Optional.empty();
        if (response.statusCode() / 100 != 2) {
            throw new UnavailableException("HTTP " + response.statusCode());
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
                            text(v, "expires_date"), text(v, "grace_period_expires_date")));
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
                            text(v, "billing_issues_detected_at"), text(v, "period_type"),
                            text(v, "refunded_at")));
                }
            }

            Map<String, List<OneTimeTransaction>> oneTime = new LinkedHashMap<>();
            JsonNode products = sub.path("non_subscriptions");
            if (products.isObject()) {
                for (var entry : products.properties()) {
                    List<OneTimeTransaction> transactions = new ArrayList<>();
                    for (JsonNode v : entry.getValue()) {
                        if (text(v, "id") != null) {
                            transactions.add(new OneTimeTransaction(text(v, "id"),
                                    text(v, "store_transaction_id"), text(v, "purchase_date"), text(v, "store"), bool(v, "is_sandbox")));
                        }
                    }
                    transactions.sort(Comparator.comparing(OneTimeTransaction::purchaseDate,
                            Comparator.nullsLast(Comparator.naturalOrder())));
                    oneTime.put(entry.getKey(), transactions);
                }
            }

            return Optional.of(new SubscriberResponse(
                    new Subscriber(entitlements, subscriptions, oneTime)));
        } catch (RuntimeException e) {
            throw new UnavailableException("unparseable body: " + e);
        }
    }

    /** Google Play may name a subscription {@code productId:basePlanId}, or only its product. */
    public static boolean sameProduct(String storeProduct, String ourProduct) {
        if (storeProduct == null || ourProduct == null) return false;
        return storeProduct.equals(ourProduct) || withoutPlan(storeProduct).equals(ourProduct)
                || storeProduct.equals(withoutPlan(ourProduct));
    }

    private static String withoutPlan(String product) {
        int colon = product.indexOf(':');
        return colon < 0 ? product : product.substring(0, colon);
    }

    /** The entitlement when it is active now: no expiry (lifetime) or an end in the future. */
    public static Optional<Entitlement> activeEntitlement(SubscriberResponse response,
            String entitlementId) {
        if (response == null || response.subscriber() == null
                || response.subscriber().entitlements() == null) {
            return Optional.empty();
        }
        Entitlement ent = response.subscriber().entitlements().get(entitlementId);
        if (ent == null) return Optional.empty();
        try {
            Instant until = ent.activeUntil();
            return until == null || until.isAfter(Instant.now()) ? Optional.of(ent) : Optional.empty();
        } catch (RuntimeException e) {
            return Optional.empty();
        }
    }

    /** RevenueCat could not be asked: network, non-2xx answer or an unreadable body. */
    public static final class UnavailableException extends RuntimeException {
        public UnavailableException(String message) {
            super(message);
        }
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
