package com.diasporum.backend.shopmarketplace.internal.application;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/**
 * Shop Marketplace operational configuration. Provider secrets are injected from the
 * environment only and never returned to clients.
 */
@ConfigurationProperties(prefix = "diasporum.shop")
public record ShopProperties(
        /** MANUAL keeps products/shops/sellers in PENDING_REVIEW until moderated; AUTO_APPROVE is for local/dev. */
        String moderationMode,
        boolean reviewsAutoPublish,
        Duration reservationTtl,
        Duration quoteTtl,
        /**
         * Provider-hosted checkout success/cancel URLs (HTTPS; Stripe redirects the buyer here).
         * {@code {ORDER_ID}} is replaced with the order id. Point both at
         * {@code GET /api/v1/shop/checkout/return?result=success|cancelled&orderId={ORDER_ID}},
         * which hands the buyer back to the app via {@link #appOrderUrl}.
         */
        String paymentReturnUrl,
        String paymentCancelUrl,
        String connectReturnUrl,
        String connectRefreshUrl,
        /** The website's page for sellers coming back from connected-account onboarding they started there. */
        String connectWebUrl,
        /** App deep link for an order ({@code {ORDER_ID}} replaced); default diasporummobile://shop/orders/{ORDER_ID}. */
        String appOrderUrl,
        String taxEnvironment,
        Stripe stripe,
        Shippo shippo,
        Fulfilment fulfilment) {

    public static final String ORDER_ID_TOKEN = "{ORDER_ID}";

    /**
     * Shortest life of a provider-hosted checkout page. Stripe requires {@code expires_at} to be at
     * least 30 minutes after creation; a minute of margin covers clock skew and the truncation of
     * {@code expires_at} to whole seconds.
     */
    public static final Duration MIN_HOSTED_CHECKOUT_TTL = Duration.ofMinutes(31);

    /** How long stock stays reserved after the hosted checkout page closes (late webhooks, clock skew). */
    public static final Duration RESERVATION_GRACE = Duration.ofMinutes(5);

    public ShopProperties {
        moderationMode = moderationMode == null ? "MANUAL" : moderationMode.toUpperCase();
        appOrderUrl = appOrderUrl == null || appOrderUrl.isBlank() ? "diasporummobile://shop/orders/" + ORDER_ID_TOKEN
                : appOrderUrl;
        reservationTtl = reservationTtl == null ? Duration.ofMinutes(30) : reservationTtl;
        quoteTtl = quoteTtl == null ? Duration.ofMinutes(30) : quoteTtl;
        taxEnvironment = taxEnvironment == null ? "TEST" : taxEnvironment.toUpperCase();
        stripe = stripe == null ? new Stripe(null, null, null, null, null) : stripe;
        shippo = shippo == null ? new Shippo(null, null, null) : shippo;
        fulfilment = fulfilment == null ? new Fulfilment(null, null, null, null) : fulfilment;
    }

    /**
     * Where the provider's onboarding page sends a seller who started on the website: {@code again} when
     * the link ran out before they finished. Null when the website's page isn't configured.
     */
    public String connectWebUrlFor(java.util.UUID shopId, boolean again) {
        if (connectWebUrl == null || !(connectWebUrl.startsWith("https://") || connectWebUrl.startsWith("http://localhost"))) {
            return null;
        }
        return connectWebUrl + "?shop=" + shopId + (again ? "&again=1" : "");
    }

    /** The configured hosted-checkout success URL for this order, or null when unset. */
    public String paymentReturnUrlFor(java.util.UUID orderId) {
        return withOrder(paymentReturnUrl, orderId);
    }

    /** The configured hosted-checkout cancel URL for this order, or null when unset. */
    public String paymentCancelUrlFor(java.util.UUID orderId) {
        return withOrder(paymentCancelUrl, orderId);
    }

    /**
     * The return page's address without its query (e.g. {@code https://api.example.com/api/v1/shop/checkout/return}):
     * an app showing a hosted payment page in a WebView closes it when the page navigates here. Null when unset.
     */
    public String paymentReturnUrlPrefix() {
        if (paymentReturnUrl == null || paymentReturnUrl.isBlank()) {
            return null;
        }
        int query = paymentReturnUrl.indexOf('?');
        return query < 0 ? paymentReturnUrl : paymentReturnUrl.substring(0, query);
    }

    /** The app deep link for an order, with the payment {@code result} as a query parameter. */
    public String appOrderUrlFor(java.util.UUID orderId, String result) {
        String base = withOrder(appOrderUrl, orderId);
        return base + (base.contains("?") ? "&" : "?") + "payment=" + result;
    }

    private static String withOrder(String template, java.util.UUID orderId) {
        return template == null || template.isBlank() ? null : template.replace(ORDER_ID_TOKEN, orderId.toString());
    }

    /** Life of the provider-hosted checkout page: {@link #reservationTtl}, but never under {@link #MIN_HOSTED_CHECKOUT_TTL}. */
    public Duration hostedCheckoutTtl() {
        return reservationTtl.compareTo(MIN_HOSTED_CHECKOUT_TTL) < 0 ? MIN_HOSTED_CHECKOUT_TTL : reservationTtl;
    }

    /**
     * How long placed-order stock is reserved: as long as the hosted checkout can still be paid,
     * plus {@link #RESERVATION_GRACE}, so a late payment never takes stock released to another buyer.
     */
    public Duration reservationHold() {
        return hostedCheckoutTtl().plus(RESERVATION_GRACE);
    }

    public boolean autoApprove() {
        return "AUTO_APPROVE".equals(moderationMode);
    }

    /**
     * @param webhookSecret signing secret of the platform webhook endpoint (checkout, refunds, disputes)
     * @param connectWebhookSecret signing secret of the Connect endpoint (connected-account events such as
     *     {@code payout.*} and {@code account.updated}); Stripe signs the two with different secrets (PAY-P2-6)
     */
    public record Stripe(String secretKey, String webhookSecret, String apiBase, String connectAccountType,
            String connectWebhookSecret) {
        public java.util.List<String> webhookSecrets() {
            return java.util.stream.Stream.of(webhookSecret, connectWebhookSecret)
                    .filter(s -> s != null && !s.isBlank()).toList();
        }

        public boolean configured() {
            return secretKey != null && !secretKey.isBlank();
        }

        public String base() {
            return apiBase == null || apiBase.isBlank() ? "https://api.stripe.com" : apiBase;
        }

        public String accountType() {
            return connectAccountType == null || connectAccountType.isBlank() ? "express"
                    : connectAccountType.toLowerCase();
        }
    }

    public record Shippo(String apiToken, String webhookToken, String apiBase) {
        public boolean configured() {
            return apiToken != null && !apiToken.isBlank();
        }

        public String base() {
            return apiBase == null || apiBase.isBlank() ? "https://api.goshippo.com" : apiBase;
        }
    }

    /**
     * Seller-order fulfilment deadlines.
     *
     * @param defaultHandlingDays handling days when the shop has no active shipping profile
     *     (otherwise the profile's {@code handling_time_max_days}); default 3
     * @param shipByGrace added to the handling time to form the ship-by deadline; default 1 day
     * @param autoCancelAfterShipBy how long after the ship-by deadline undispatched items are
     *     cancelled and refunded automatically; default 7 days
     * @param caseWindow how long after delivery a buyer can still open a case; default 30 days
     */
    public record Fulfilment(Integer defaultHandlingDays, Duration shipByGrace, Duration autoCancelAfterShipBy,
            Duration caseWindow) {
        public Fulfilment {
            defaultHandlingDays = defaultHandlingDays == null || defaultHandlingDays < 0 ? 3 : defaultHandlingDays;
            shipByGrace = shipByGrace == null || shipByGrace.isNegative() ? Duration.ofDays(1) : shipByGrace;
            autoCancelAfterShipBy = autoCancelAfterShipBy == null || autoCancelAfterShipBy.isNegative()
                    ? Duration.ofDays(7) : autoCancelAfterShipBy;
            caseWindow = caseWindow == null || caseWindow.isNegative() ? Duration.ofDays(30) : caseWindow;
        }
    }

    @Configuration
    @EnableConfigurationProperties(ShopProperties.class)
    static class ShopConfiguration {
    }
}
