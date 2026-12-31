package com.diasporum.backend.billing.internal.api.rest;

import com.diasporum.backend.billing.internal.application.BillingPaymentConfirmationService;
import com.diasporum.backend.billing.internal.application.BillingStripeWebhookService;
import com.diasporum.backend.billing.internal.application.StoreEventService;
import com.diasporum.backend.billing.internal.infrastructure.integration.RevenueCatProperties;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.HtmlUtils;

/**
 * Public endpoints of provider-hosted subscription checkouts (ArifPay, Stripe). None of them
 * trusts what it receives: the ArifPay notify callback only names a payment, which is then
 * confirmed with the provider's API; the Stripe webhook is signature-verified and the session it
 * names is re-fetched from Stripe; the return page settles nothing and just hands the customer
 * back to the app (the in-app WebView closes when it reaches this URL and asks the API to confirm).
 */
@RestController
@RequestMapping("/api/v1/billing")
public class BillingProviderCallbackController {
    private final BillingPaymentConfirmationService confirmations;
    private final RevenueCatProperties revenueCatProperties;
    private final BillingStripeWebhookService stripeWebhooks;
    private final StoreEventService storeEvents;
    private final String appReturnUrl;

    public BillingProviderCallbackController(BillingPaymentConfirmationService confirmations,
            StoreEventService storeEvents,
            RevenueCatProperties revenueCatProperties, BillingStripeWebhookService stripeWebhooks,
            @Value("${diasporum.billing.app-return-url:diasporummobile://billing}") String appReturnUrl) {
        this.confirmations = confirmations;
        this.storeEvents = storeEvents;
        this.revenueCatProperties = revenueCatProperties;
        this.stripeWebhooks = stripeWebhooks;
        this.appReturnUrl = appReturnUrl;
    }

    /**
     * Stripe events for subscription checkouts. The body is taken as an untouched String because
     * the signature is an HMAC over the raw bytes; an invalid signature is a 400 and stores nothing.
     */
    @PostMapping("/webhooks/stripe")
    public Map<String, Object> stripeWebhook(@RequestBody String payload,
            @RequestHeader(name = "Stripe-Signature", required = false) String signature) {
        return Map.of("status", stripeWebhooks.handle(payload, signature));
    }

    /** ArifPay notifyUrl. Unsigned, so it is only a hint to go and ask ArifPay. */
    @PostMapping("/webhooks/arifpay")
    public Map<String, Object> arifPayNotify(@RequestBody(required = false) Map<String, Object> body) {
        confirmations.onProviderCallback("ARIFPAY", body == null ? Map.of() : body);
        return Map.of("received", true);
    }

    @PostMapping("/webhooks/revenuecat")
    public Map<String, Object> revenueCatNotify(
            @RequestHeader(value = "Authorization", required = false) String authorization,
            @RequestBody(required = false) Map<String, Object> body) {
        if (!revenueCatProperties.webhookAuthorizationMatches(authorization)) {
            return Map.of("received", false, "error", "unauthorized");
        }
        if (!storeEvents.handle(body == null ? Map.of() : body)) {
            // Anything but a 200 makes RevenueCat send the event again.
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "STORE_EVENT_NOT_PROCESSED");
        }
        return Map.of("received", true);
    }

    @GetMapping(value = "/checkout/return", produces = MediaType.TEXT_HTML_VALUE)
    public ResponseEntity<String> checkoutReturn(@RequestParam(required = false) UUID paymentId,
            @RequestParam(defaultValue = "success") String result) {
        String message = switch (result.toLowerCase(java.util.Locale.ROOT)) {
            case "cancelled" -> "Payment cancelled. Returning you to Diasporum…";
            case "error" -> "The payment did not go through. Returning you to Diasporum…";
            default -> "Checking your payment. Returning you to Diasporum…";
        };
        String link = HtmlUtils.htmlEscape(appReturnUrl);
        String html = "<!doctype html><html><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<meta http-equiv=\"refresh\" content=\"0;url=" + link + "\"><title>Diasporum</title></head>"
                + "<body style=\"font-family:system-ui,sans-serif;text-align:center;padding:48px 16px\">"
                + "<p>" + HtmlUtils.htmlEscape(message) + "</p>"
                + "<p><a href=\"" + link + "\">Open Diasporum</a></p></body></html>";
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.TEXT_HTML).body(html);
    }
}
