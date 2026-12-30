package com.diasporum.backend.notifications.internal.infrastructure.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Expo push delivery settings ({@code diasporum.push.expo.*}). Disabled by
 * default: device tokens are still registered, but no delivery rows are
 * created and Expo is never called. Defaults are pinned in the compact
 * constructor so an unset or zero property cannot stall the dispatcher.
 */
@ConfigurationProperties(prefix = "diasporum.push.expo")
public record PushProperties(
        /** Master switch: fan-out, sending and receipt checks. */
        boolean enabled,
        /** Expo push service origin; {@code /--/api/v2/push/...} is appended. */
        String baseUrl,
        /** Optional Expo access token (enhanced push security); sent as a bearer token. */
        String accessToken,
        /** Runs the polling loops; the beans exist either way (tests invoke them directly). */
        Boolean schedulingEnabled,
        /** Delay between fan-out + send cycles. */
        Duration dispatchInterval,
        /** Delay between receipt checks. */
        Duration receiptInterval,
        /** How long after sending a receipt is first asked for. */
        Duration receiptDelay,
        /** Send attempts before a delivery is given up. */
        int maxAttempts,
        /** First retry delay; doubles per attempt. */
        Duration retryBackoff,
        /** Notifications older than this are never pushed (cancelled instead). */
        Duration maxAge,
        /** A SENDING row older than this is treated as a dead worker's claim. */
        Duration lockTimeout) {

    /** Expo accepts at most 100 messages per send request. */
    public static final int SEND_BATCH = 100;
    /** Expo accepts at most 1000 ids per receipts request. */
    public static final int RECEIPT_BATCH = 1000;

    public PushProperties {
        if (baseUrl == null || baseUrl.isBlank()) {
            baseUrl = "https://exp.host";
        }
        baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        accessToken = accessToken == null || accessToken.isBlank() ? null : accessToken.trim();
        if (schedulingEnabled == null) {
            schedulingEnabled = true;
        }
        dispatchInterval = positive(dispatchInterval, Duration.ofSeconds(5));
        receiptInterval = positive(receiptInterval, Duration.ofMinutes(5));
        receiptDelay = positive(receiptDelay, Duration.ofMinutes(15));
        if (maxAttempts <= 0) {
            maxAttempts = 5;
        }
        retryBackoff = positive(retryBackoff, Duration.ofSeconds(30));
        maxAge = positive(maxAge, Duration.ofHours(24));
        lockTimeout = positive(lockTimeout, Duration.ofMinutes(2));
    }

    private static Duration positive(Duration value, Duration fallback) {
        return value == null || value.isNegative() || value.isZero() ? fallback : value;
    }
}
