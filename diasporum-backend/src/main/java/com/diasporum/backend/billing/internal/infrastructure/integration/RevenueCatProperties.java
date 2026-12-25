package com.diasporum.backend.billing.internal.infrastructure.integration;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * RevenueCat configuration. The adapter stays unavailable until the API key is set.
 * The webhook authorization header is optional but strongly recommended in production:
 * RevenueCat sends it with every webhook so the backend can reject forged calls.
 */
@Component
public class RevenueCatProperties {

    private final String apiKey;
    private final String webhookAuthorizationHeader;
    private final String baseUrl;

    public RevenueCatProperties(
            @Value("${diasporum.billing.revenuecat.api-key:}") String apiKey,
            @Value("${diasporum.billing.revenuecat.webhook-authorization-header:}") String webhookAuthorizationHeader,
            @Value("${diasporum.billing.revenuecat.base-url:https://api.revenuecat.com/v1}") String baseUrl) {
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.webhookAuthorizationHeader = webhookAuthorizationHeader == null ? ""
                : webhookAuthorizationHeader.trim();
        this.baseUrl = baseUrl == null ? "https://api.revenuecat.com/v1" : baseUrl.trim();
    }

    public String apiKey() {
        return apiKey;
    }

    public String baseUrl() {
        return baseUrl;
    }

    public boolean configured() {
        return !apiKey.isEmpty();
    }

    public boolean webhookAuthorizationMatches(String authorization) {
        if (webhookAuthorizationHeader.isEmpty()) return true;
        return webhookAuthorizationHeader.equals(authorization);
    }
}
