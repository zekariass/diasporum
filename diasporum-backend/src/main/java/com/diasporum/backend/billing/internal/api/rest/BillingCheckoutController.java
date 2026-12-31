package com.diasporum.backend.billing.internal.api.rest;

import com.diasporum.backend.billing.internal.application.BillingCheckoutService;
import com.diasporum.backend.billing.internal.application.BillingPaymentConfirmationService;
import com.diasporum.backend.billing.internal.application.BillingCheckoutService.CheckoutRequest;
import com.diasporum.backend.billing.internal.application.BillingCheckoutService.CheckoutResult;
import com.diasporum.backend.billing.internal.application.BillingSubscriptionService;
import com.diasporum.backend.billing.internal.application.ManualTransferService;
import com.diasporum.backend.billing.internal.domain.BillingModels.BillingOptionsView;
import com.diasporum.backend.platform.ClientPlatform;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Subscription purchase endpoints for the authenticated caller. The billing
 * country, price and provider are all server-resolved; the client only picks
 * from what {@code /me/billing/options} offered it.
 */
@RestController
@RequestMapping("/api/v1/me/billing")
public class BillingCheckoutController {

    private final BillingCheckoutService checkout;
    private final BillingSubscriptionService subscriptions;
    private final BillingPaymentConfirmationService confirmations;
    private final ManualTransferService transfers;

    public BillingCheckoutController(BillingCheckoutService checkout, ManualTransferService transfers,
            BillingSubscriptionService subscriptions, BillingPaymentConfirmationService confirmations) {
        this.checkout = checkout;
        this.transfers = transfers;
        this.subscriptions = subscriptions;
        this.confirmations = confirmations;
    }

    /** Plans, terms and providers purchasable in the caller's billing country. */
    @GetMapping("/options")
    public BillingOptionsView options(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam(required = false) UUID countryId,
            @RequestHeader(name = ClientPlatform.HEADER, required = false) String platform) {
        return checkout.options(principal.userId(), countryId, platform);
    }

    /** Creates the order and payment, and returns what the client must do next. */
    @PostMapping("/checkout")
    public CheckoutResult checkout(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestBody Map<String, Object> body,
            @RequestHeader(name = ClientPlatform.HEADER, required = false) String platform) {
        return checkout.checkout(principal.userId(), request(body, platform));
    }

    /**
     * The caller's current subscription, including arrangement and period, with
     * the price option bought for this term ({@code null} when nothing was paid).
     */
    @GetMapping("/subscription")
    public Map<String, Object> subscription(
            @AuthenticationPrincipal DiasporumUserPrincipal principal) {
        var current = subscriptions.currentSubscription(principal.userId());
        var out = new java.util.HashMap<String, Object>();
        out.put("subscription", current.orElse(null));
        out.put("price", current.flatMap(subscriptions::purchasedPrice).orElse(null));
        return out;
    }

    /** Buys another prepaid term for the caller's existing subscription. */
    @PostMapping("/subscription/renew")
    public CheckoutResult renew(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestBody Map<String, Object> body,
            @RequestHeader(name = ClientPlatform.HEADER, required = false) String platform) {
        return checkout.renew(principal.userId(), request(body, platform));
    }

    /**
     * The app is back from a provider-hosted checkout. The backend asks the provider for the
     * payment's state (the client's word is not taken) and returns it: SUCCEEDED, FAILED or
     * still PENDING.
     */
    @PostMapping("/payments/{paymentId}/confirm")
    public BillingPaymentConfirmationService.PaymentState confirm(
            @AuthenticationPrincipal DiasporumUserPrincipal principal, @PathVariable UUID paymentId) {
        return confirmations.confirmForUser(principal.userId(), paymentId);
    }

    /** The accounts to pay into for a manual transfer, and where the transfer stands. */
    @GetMapping("/payments/{paymentId}/transfer")
    public ManualTransferService.TransferView transfer(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID paymentId) {
        return transfers.view(principal.userId(), paymentId);
    }

    /**
     * Submits the reference of a manual transfer. Answers VERIFIED when the receipt was found and
     * matches, so the payment is settled; otherwise PENDING, with what the check said.
     */
    @PostMapping("/payments/{paymentId}/proofs")
    public ManualTransferService.Submission submitProof(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID paymentId, @RequestBody Map<String, Object> body) {
        return transfers.submit(principal.userId(), paymentId,
                string(body.get("proofReference")), uuid(body.get("mediaObjectId")),
                string(body.get("notes")), string(body.get("bank")), string(body.get("payerDetail")));
    }

    private static CheckoutRequest request(Map<String, Object> body, String platform) {
        return new CheckoutRequest(uuid(body.get("countryId")), string(body.get("planKey")),
                uuid(body.get("priceId")), string(body.get("billingArrangement")),
                string(body.get("billingInterval")), integer(body.get("intervalCount")),
                string(body.get("currencyCode")), string(body.get("providerKey")),
                string(body.get("method")), requireIdempotencyKey(body.get("idempotencyKey")),
                string(body.get("payerPhone")), platform);
    }

    private static String requireIdempotencyKey(Object value) {
        String key = string(value);
        if (key == null || key.length() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "IDEMPOTENCY_KEY_REQUIRED");
        }
        return key;
    }

    private static String string(Object value) {
        return value == null || value.toString().isBlank() ? null : value.toString().trim();
    }

    private static Integer integer(Object value) {
        return value == null ? null : Integer.valueOf(value.toString());
    }

    private static UUID uuid(Object value) {
        return value == null || value.toString().isBlank() ? null
                : UUID.fromString(value.toString());
    }
}
