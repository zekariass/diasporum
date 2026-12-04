package com.diasporum.backend.events.internal.application.ticketing;

import com.diasporum.backend.events.internal.application.ticketing.TicketOrderStore.OrderRow;
import com.diasporum.backend.events.internal.application.ticketing.TicketingAccess.TicketedEvent;
import com.diasporum.backend.payments.PaymentsApi;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Ticket payment providers (PAY-P1-11). A paid order is routed when it is created — by the
 * event's country through {@code ticket_payment_routes} — and keeps that provider for its
 * intent, cancellation, refunds and reconciliation. A provider suspended in the payments
 * console is skipped by routing.
 */
@Component
public class TicketPaymentGateways {
    private static final String ROUTES = "SELECT provider_key FROM ticket_payment_routes WHERE is_active"
            + " AND (country_id=? OR country_id IS NULL) ORDER BY (country_id IS NULL), priority, provider_key";

    private final Map<String, TicketPaymentGateway> byKey = new LinkedHashMap<>();
    private final JdbcTemplate jdbc;
    private final PaymentsApi payments;

    public TicketPaymentGateways(List<TicketPaymentGateway> gateways, JdbcTemplate jdbc, PaymentsApi payments) {
        for (TicketPaymentGateway g : gateways) {
            String key = g.key().toUpperCase(Locale.ROOT);
            TicketPaymentGateway existing = byKey.get(key);
            // Two adapters for one key (a test double next to the real one): the usable one wins.
            if (existing == null || !existing.available() && g.available()) {
                byKey.put(key, g);
            }
        }
        this.jdbc = jdbc;
        this.payments = payments;
    }

    /** The provider a new paid order for this event is collected through, or null when none can. */
    public TicketPaymentGateway route(TicketedEvent event) {
        for (String key : jdbc.queryForList(ROUTES, String.class, event.countryId())) {
            TicketPaymentGateway g = byKey.get(key.toUpperCase(Locale.ROOT));
            if (g != null && g.available() && g.supportsCurrency(event.currencyCode())
                    && !payments.providerSuspended(key)) {
                return g;
            }
        }
        return null;
    }

    /** The adapter for a provider key; 503 PAYMENT_PROVIDER_UNAVAILABLE when none is installed. */
    public TicketPaymentGateway require(String providerKey) {
        TicketPaymentGateway g = providerKey == null ? null : byKey.get(providerKey.toUpperCase(Locale.ROOT));
        if (g == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        return g;
    }

    /** Installed providers whose cancelled orders must be swept for late payments. */
    public List<String> withoutProviderCancel() {
        return byKey.values().stream().filter(g -> !g.cancelsAtProvider()).map(TicketPaymentGateway::key).toList();
    }

    /** Installed providers whose refunds are paid out by hand. */
    public List<String> withManualRefunds() {
        return byKey.values().stream().filter(g -> !g.refundsAtProvider()).map(TicketPaymentGateway::key).toList();
    }

    /** The provider the order was routed to. */
    public TicketPaymentGateway forOrder(OrderRow order) {
        return require(order.paymentProvider());
    }
}
