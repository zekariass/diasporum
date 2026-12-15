package com.diasporum.backend.events.internal.application.ticketing;

import java.time.Duration;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/**
 * Event ticketing configuration ({@code diasporum.events.ticketing.*}). Stripe
 * credentials are the platform account's — buyers pay Diasporum, organisers are
 * paid out manually from the ledger, so no Connect account is involved. Every
 * secret is env-only (see application.yaml); blank values make the payment
 * gateway and the payout cipher fail closed.
 */
@ConfigurationProperties(prefix = "diasporum.events.ticketing")
public record TicketingProperties(Duration reservationTtl, Duration paymentTtl,
        String payoutDataKey, Stripe stripe, Set<String> allowedCurrencies) {

    /**
     * Currencies tickets can be sold in until a deployment says otherwise: the standard two-decimal
     * currencies of the markets Diasporum launches in, on the well-trodden Stripe path. Currencies
     * that need special handling (ISK, UGX, ETB via ArifPay, ...) are added only after the live
     * checks in docs/events/ticketing-live-verification.md have passed.
     */
    public static final Set<String> DEFAULT_ALLOWED_CURRENCIES = Set.of("GBP", "USD", "CAD", "EUR", "AUD");

    public TicketingProperties {
        reservationTtl = reservationTtl == null ? Duration.ofMinutes(15) : reservationTtl;
        paymentTtl = paymentTtl == null ? Duration.ofMinutes(15) : paymentTtl;
        stripe = stripe == null ? new Stripe(null, null, null) : stripe;
        allowedCurrencies = allowedCurrencies == null || allowedCurrencies.isEmpty()
                ? DEFAULT_ALLOWED_CURRENCIES
                : allowedCurrencies.stream().map(c -> c.trim().toUpperCase(Locale.ROOT))
                        .filter(c -> !c.isEmpty()).collect(Collectors.toUnmodifiableSet());
    }

    /** Whether tickets may be sold in this currency (case-insensitive). */
    public boolean currencyAllowed(String currency) {
        return currency != null && allowedCurrencies.contains(currency.trim().toUpperCase(Locale.ROOT));
    }

    /** Platform Stripe account; webhook secret is per endpoint (ticket payments). */
    public record Stripe(String secretKey, String webhookSecret, String apiBase) {

        public boolean configured() {
            return secretKey != null && !secretKey.isBlank();
        }

        public String base() {
            return apiBase == null || apiBase.isBlank() ? "https://api.stripe.com" : apiBase;
        }
    }

    @Configuration
    @EnableConfigurationProperties(TicketingProperties.class)
    static class TicketingConfiguration {
    }
}
