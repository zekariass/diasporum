package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.forbidden;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.unavailable;

import com.diasporum.backend.shopmarketplace.internal.application.ShippingProvider.TrackingUpdate;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Shippo tracking webhooks. Shippo does not sign payloads, so the configured webhook URL carries
 * a shared-secret token, compared in constant time before anything is stored. Events are then
 * claimed exactly like Stripe events: inserted as PROCESSING, marked PROCESSED only after the
 * tracking update committed, and left as RETRY (answering 5xx) on failure, so Shippo's
 * redelivery reprocesses them instead of being dropped as duplicates.
 */
@Service
public class TrackingWebhookService {
    private static final String PROVIDER = "SHIPPO";

    private final JdbcTemplate jdbc;
    private final SellerOrderService sellerOrders;
    private final List<ShippingProvider> shippingProviders;
    private final ShopProperties properties;

    public TrackingWebhookService(ShopSupport support, SellerOrderService sellerOrders,
            List<ShippingProvider> shippingProviders, ShopProperties properties) {
        this.jdbc = support.jdbc();
        this.sellerOrders = sellerOrders;
        this.shippingProviders = shippingProviders;
        this.properties = properties;
    }

    public void handleShippo(Map<String, Object> payload, String token) {
        String expected = properties.shippo().webhookToken();
        if (expected == null || expected.isBlank()) {
            throw unavailable("SHIPPING_WEBHOOK_NOT_CONFIGURED");
        }
        if (token == null || !MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8),
                token.getBytes(StandardCharsets.UTF_8))) {
            throw forbidden("INVALID_WEBHOOK_TOKEN");
        }
        ShippingProvider shippo = shippingProviders.stream()
                .filter(p -> p.key().equals(PROVIDER)).findFirst().orElse(null);
        if (shippo == null || !shippo.available()) {
            throw unavailable("SHIPPING_PROVIDER_UNAVAILABLE");
        }
        TrackingUpdate update = shippo.parseTrackingWebhook(payload);
        if (update == null || update.trackingNumber() == null) {
            return;
        }
        String eventId = payload.get("event_id") == null
                ? "tracking:" + update.trackingNumber() + ":" + update.status()
                : String.valueOf(payload.get("event_id"));
        int claimed = jdbc.update("INSERT INTO marketplace_webhook_events(provider_key,external_event_id,event_type,"
                + "payload,signature_verified,processing_status,claimed_at,attempt_count) VALUES(?,?,?,?::jsonb,true,"
                + "'PROCESSING',now(),1) ON CONFLICT(provider_key,external_event_id) DO NOTHING", PROVIDER, eventId,
                "track.updated", ShopSupport.json(payload));
        if (claimed == 0) {
            claimed = jdbc.update("UPDATE marketplace_webhook_events SET processing_status='PROCESSING',claimed_at=now(),"
                    + "attempt_count=attempt_count+1 WHERE provider_key=? AND external_event_id=? AND "
                    + "(processing_status IN ('RECEIVED','RETRY') OR (processing_status='PROCESSING' "
                    + "AND claimed_at<now()-interval '10 minutes'))", PROVIDER, eventId);
        }
        if (claimed == 0) {
            return; // already processed, or another worker holds it: acknowledging is safe
        }
        try {
            sellerOrders.applyTrackingUpdate(update); // its own transaction
            jdbc.update("UPDATE marketplace_webhook_events SET processing_status='PROCESSED',processed_at=now(),"
                    + "last_error=NULL WHERE provider_key=? AND external_event_id=?", PROVIDER, eventId);
        } catch (RuntimeException e) {
            String message = String.valueOf(e.getMessage());
            jdbc.update("UPDATE marketplace_webhook_events SET processing_status='RETRY',last_error=? "
                    + "WHERE provider_key=? AND external_event_id=?", message.substring(0, Math.min(500, message.length())),
                    PROVIDER, eventId);
            throw e; // 5xx so Shippo redelivers
        }
    }
}
