package com.diasporum.backend.shopmarketplace.internal.api.rest;

import com.diasporum.backend.shopmarketplace.internal.application.PaymentService;
import com.diasporum.backend.shopmarketplace.internal.application.ShopProperties;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.HtmlUtils;

/**
 * Public landing for provider-hosted checkout redirects. Stripe only redirects to HTTPS pages,
 * so its success/cancel URLs point here and this page hands the buyer back to the app's order
 * screen via the configured deep link. It reveals nothing: the order id came from the buyer's
 * own redirect, the link target is built from configuration, and payment state is only ever
 * read by the authenticated app (confirmed by webhook or reconciliation, never by this page).
 */
@RestController
@RequestMapping("/api/v1/shop/checkout")
public class ShopCheckoutReturnController {
    private final ShopProperties properties;
    private final PaymentService payments;

    public ShopCheckoutReturnController(ShopProperties properties, PaymentService payments) {
        this.properties = properties;
        this.payments = payments;
    }

    /**
     * For a provider without signed webhooks (ArifPay) the return also triggers a check of the
     * payment with the provider's API; the redirect itself is never taken as proof of payment.
     */
    @GetMapping(value = "/return", produces = MediaType.TEXT_HTML_VALUE)
    public ResponseEntity<String> paymentReturn(@RequestParam UUID orderId,
            @RequestParam(defaultValue = "success") String result) {
        boolean failed = "error".equalsIgnoreCase(result);
        String outcome = failed || "cancelled".equalsIgnoreCase(result) ? "cancelled" : "success";
        if ("success".equals(outcome)) {
            payments.confirmOnReturn(orderId);
        }
        String link = HtmlUtils.htmlEscape(properties.appOrderUrlFor(orderId, outcome));
        String message = failed ? "The payment did not go through. Returning you to Diasporum…"
                : "success".equals(outcome) ? "Payment received. Returning you to Diasporum…"
                : "Payment cancelled. Returning you to Diasporum…";
        String html = "<!doctype html><html><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<meta http-equiv=\"refresh\" content=\"0;url=" + link + "\"><title>Diasporum</title></head>"
                + "<body style=\"font-family:system-ui,sans-serif;text-align:center;padding:48px 16px\">"
                + "<p>" + HtmlUtils.htmlEscape(message) + "</p>"
                + "<p><a href=\"" + link + "\">Open Diasporum</a></p></body></html>";
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.TEXT_HTML).body(html);
    }
}
