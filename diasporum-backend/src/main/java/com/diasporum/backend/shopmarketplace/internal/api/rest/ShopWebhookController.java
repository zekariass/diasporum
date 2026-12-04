package com.diasporum.backend.shopmarketplace.internal.api.rest;

import com.diasporum.backend.shopmarketplace.internal.application.PaymentService;
import com.diasporum.backend.shopmarketplace.internal.application.TrackingWebhookService;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Provider webhooks — unauthenticated endpoints (permitAll) that prove authenticity by
 * signature/token verification inside the services, never by trusting the network.
 */
@RestController
@RequestMapping("/api/v1/shop/webhooks")
public class ShopWebhookController {
    private final PaymentService payments;
    private final TrackingWebhookService tracking;

    public ShopWebhookController(PaymentService payments, TrackingWebhookService tracking) {
        this.payments = payments;
        this.tracking = tracking;
    }

    /**
     * Stripe webhook. {@code PaymentService} verifies the Stripe-Signature header, persists
     * the event idempotently, and answers 2xx only after successful processing.
     */
    @PostMapping("/stripe")
    public ResponseEntity<Map<String, String>> stripe(@RequestBody String payload,
            @RequestHeader(name = "Stripe-Signature", required = false) String signature) {
        payments.handleWebhook("STRIPE", payload, signature);
        return ResponseEntity.ok(Map.of("status", "received"));
    }

    /**
     * Shippo tracking webhook, authenticated by the shared-secret {@code token} query parameter
     * (Shippo does not sign payloads). See {@link TrackingWebhookService}.
     */
    @PostMapping("/shippo")
    public ResponseEntity<Map<String, String>> shippo(@RequestBody Map<String, Object> payload,
            @RequestParam(name = "token", required = false) String token) {
        tracking.handleShippo(payload, token);
        return ResponseEntity.ok(Map.of("status", "received"));
    }
}
