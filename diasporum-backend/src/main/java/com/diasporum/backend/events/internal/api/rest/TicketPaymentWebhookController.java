package com.diasporum.backend.events.internal.api.rest;

import com.diasporum.backend.events.internal.application.ticketing.TicketOrderService;
import com.diasporum.backend.events.internal.application.ticketing.TicketPaymentWebhookService;
import com.diasporum.backend.payments.arifpay.ArifPayClient;
import java.util.Locale;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.HtmlUtils;

/**
 * Provider callbacks for ticket payments, unauthenticated at the HTTP layer.
 * Stripe: authenticity is the Stripe-Signature HMAC over the raw body, which is
 * why the body is taken as an untouched String. ArifPay: the notify callback is
 * unsigned, so it only names a session that is then checked with ArifPay's API;
 * the return page settles nothing and hands the buyer back to the app.
 */
@RestController
@RequestMapping("/api/v1/webhooks")
public class TicketPaymentWebhookController {

    private final TicketPaymentWebhookService webhooks;
    private final TicketOrderService orders;
    private final String appReturnUrl;

    public TicketPaymentWebhookController(TicketPaymentWebhookService webhooks, TicketOrderService orders,
            @Value("${diasporum.events.ticketing.app-return-url:diasporummobile://events/tickets}")
            String appReturnUrl) {
        this.webhooks = webhooks;
        this.orders = orders;
        this.appReturnUrl = appReturnUrl;
    }

    @PostMapping("/ticket-payments/arifpay")
    public Map<String, Object> arifPayNotify(@RequestBody(required = false) Map<String, Object> body) {
        String[] refs = ArifPayClient.callbackReferences(body == null ? Map.of() : body);
        orders.onProviderCallback(ArifPayClient.PROVIDER_KEY, refs[0], refs[1]);
        return Map.of("received", true);
    }

    @GetMapping(value = "/ticket-payments/arifpay/return", produces = MediaType.TEXT_HTML_VALUE)
    public ResponseEntity<String> arifPayReturn(@RequestParam(defaultValue = "success") String result) {
        String message = switch (result.toLowerCase(Locale.ROOT)) {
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

    @PostMapping("/ticket-payments")
    public ResponseEntity<Map<String, String>> ticketPayments(@RequestBody String payload,
            @RequestHeader(name = "Stripe-Signature", required = false) String signature) {
        return ResponseEntity.ok(Map.of("status", webhooks.handle(payload, signature)));
    }
}
