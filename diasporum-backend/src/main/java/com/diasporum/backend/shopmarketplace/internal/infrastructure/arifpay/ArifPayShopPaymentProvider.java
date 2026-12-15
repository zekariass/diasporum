package com.diasporum.backend.shopmarketplace.internal.infrastructure.arifpay;

import com.diasporum.backend.payments.arifpay.ArifPayClient;
import com.diasporum.backend.payments.arifpay.ArifPayClient.Item;
import com.diasporum.backend.payments.arifpay.ArifPayClient.Session;
import com.diasporum.backend.payments.arifpay.ArifPayClient.SessionRequest;
import com.diasporum.backend.payments.arifpay.ArifPayClient.SessionState;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider;
import java.math.BigDecimal;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Shop checkout through ArifPay's hosted checkout (Ethiopia, ETB). One ArifPay session covers the
 * whole checkout (every seller order is one line); the money lands in the platform's ArifPay
 * merchant account and each seller is paid on the manual payout rail (ArifPay cannot split a
 * payment or pay out).
 *
 * <p>Which checkouts reach this adapter is decided by the payments routing tables (an active
 * collection route on an ArifPay provider account for the market, buyer country and currency),
 * never by country here. The adapter only refuses what ArifPay cannot do (currencies other than
 * ETB).
 *
 * <p>Trust: ArifPay's notify callback is unsigned and the buyer's redirect proves nothing, so both
 * only make the backend ask ArifPay's API for the session ({@link #retrieveHostedCheckout}); the
 * amount ArifPay reports must equal the order total exactly (an unreported amount counts as a
 * mismatch). ArifPay documents no cancel, refund, transfer, dispute or callback-signature API:
 * <ul>
 *   <li>a page cannot be closed early; it expires at the {@code expireDate} we send, which is the
 *       order's payment window (the stock hold outlives it), and the expiry job then fails the
 *       order ({@link #reportsCheckoutExpiry()} is false). A page paid after its order closed is a
 *       late payment, refunded like any other;</li>
 *   <li>refunds are owed by the platform and paid by finance staff ({@link #refundsAtProvider()});</li>
 *   <li>transfers and reversals are never called for these payments: payouts resolve to the manual
 *       rail, and this adapter answers a definite failure if they ever were.</li>
 * </ul>
 */
@Component
public class ArifPayShopPaymentProvider implements PaymentProvider {
    private static final Logger log = LoggerFactory.getLogger(ArifPayShopPaymentProvider.class);

    static final String CURRENCY = "ETB";
    /** ETB has two decimal places (ISO 4217); ArifPay prices are in birr. */
    private static final int MINOR_DIGITS = 2;
    static final String NOT_SUPPORTED = "NOT_SUPPORTED_BY_ARIFPAY";

    private final ArifPayClient client;
    private final String notifyUrl;

    public ArifPayShopPaymentProvider(ArifPayClient client,
            @Value("${diasporum.shop.arifpay.notify-url:}") String notifyUrl) {
        this.client = client;
        this.notifyUrl = notifyUrl == null ? "" : notifyUrl.trim();
    }

    @Override
    public String key() {
        return ArifPayClient.PROVIDER_KEY;
    }

    /** Fails closed without the merchant API key and an HTTPS notify URL. */
    @Override
    public boolean available() {
        return client.configured() && notifyUrl.startsWith("https://");
    }

    @Override
    public boolean refundsAtProvider() {
        return false;
    }

    @Override
    public boolean reportsCheckoutExpiry() {
        return false;
    }

    @Override
    public boolean supportsPlatformTaxFiling() {
        return false;
    }

    @Override
    public boolean confirmsOnReturn() {
        return true;
    }

    @Override
    public HostedCheckout createHostedCheckout(HostedCheckoutRequest request) {
        if (!CURRENCY.equalsIgnoreCase(request.currency())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "PAYMENT_CURRENCY_NOT_SUPPORTED");
        }
        if (!https(request.successUrl()) || !https(request.cancelUrl())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "PAYMENT_RETURN_URL_NOT_CONFIGURED");
        }
        String orderId = request.metadata() == null ? null : request.metadata().get("orderId");
        // Unique per call (ArifPay requires it); the order id prefix ties a callback to its order.
        String nonce = (orderId == null ? request.idempotencyKey() : orderId) + "."
                + UUID.randomUUID().toString().substring(0, 8);
        List<Item> items = request.lines().stream().map(l -> new Item(l.name(), l.quantity(),
                major(l.unitAmountMinor()), "Diasporum marketplace order")).toList();
        Session session = client.createSession(new SessionRequest(nonce, request.successUrl(), request.cancelUrl(),
                errorUrl(request.cancelUrl()), notifyUrl, ArifPayClient.normalizePhone(request.payerPhone()), null,
                request.expiresAt().truncatedTo(ChronoUnit.SECONDS), items));
        return new HostedCheckout(session.sessionId(), session.paymentUrl(), request.expiresAt());
    }

    /**
     * ArifPay's view of the session: PAID with the amount it collected (in ETB minor units; -1 when
     * ArifPay did not report it or reported a fraction of a cent, so finalisation flags it rather
     * than accepting it), FAILED or EXPIRED, or OPEN while the buyer can still pay.
     */
    @Override
    public CheckoutStatus retrieveHostedCheckout(String sessionId) {
        SessionState state = client.getSession(sessionId);
        return switch (state.status()) {
            case "SUCCEEDED" -> new CheckoutStatus("PAID", sessionId, state.transactionId(), null, null,
                    minor(state.totalAmount()), CURRENCY);
            case "CANCELED" -> new CheckoutStatus("FAILED", sessionId, null, "CANCELLED_BY_CUSTOMER",
                    "The payment was cancelled.");
            case "FAILED" -> state.expired()
                    ? new CheckoutStatus("EXPIRED", sessionId, null, "CHECKOUT_EXPIRED", "The payment page expired.")
                    : new CheckoutStatus("FAILED", sessionId, null, "PAYMENT_FAILED", "The payment did not go through.");
            default -> new CheckoutStatus("OPEN", sessionId, null, null, null);
        };
    }

    /** ArifPay cannot close a session; it expires at the expireDate it was created with. */
    @Override
    public void expireHostedCheckout(String providerCheckoutId) {
        log.info("ArifPay session {} cannot be closed early; it expires on its own", providerCheckoutId);
    }

    @Override
    public String createConnectedAccount(String idempotencyKey, String countryIso2, String businessType,
            String companyName, Map<String, String> metadata) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "PAYOUT_METHOD_NOT_AVAILABLE");
    }

    @Override
    public OnboardingLinkResult accountLink(String connectedAccountId, String returnUrl, String refreshUrl) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "PAYOUT_METHOD_NOT_AVAILABLE");
    }

    @Override
    public ConnectedAccountStatus retrieveConnectedAccount(String connectedAccountId) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "PAYOUT_METHOD_NOT_AVAILABLE");
    }

    /** Never routed here (sellers of ArifPay-collected orders are paid manually); a definite no if it were. */
    @Override
    public TransferResult transfer(String idempotencyKey, long amountMinor, String currency, String destination,
            String transferGroup, String sourceChargeId) {
        log.error("Transfer {} was sent to ArifPay, which cannot pay out; nothing moved", idempotencyKey);
        return new TransferResult(null, "FAILED", NOT_SUPPORTED);
    }

    /** ArifPay has no refund API: the refund is owed and paid by finance staff (see refundsAtProvider). */
    @Override
    public RefundResult refund(String idempotencyKey, String paymentIntentId, long amountMinor, String reason) {
        log.warn("ArifPay refund {} for session {} needs a manual payment", idempotencyKey, paymentIntentId);
        return new RefundResult(null, "PENDING", "MANUAL_REFUND_REQUIRED");
    }

    @Override
    public TransferResult reverseTransfer(String idempotencyKey, String transferId, long amountMinor) {
        return new TransferResult(null, "FAILED", NOT_SUPPORTED);
    }

    /** ArifPay callbacks carry no signature; they go to PaymentService.onUnsignedCallback instead. */
    @Override
    public WebhookEvent verifyWebhook(String payload, String signatureHeader) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "WEBHOOK_SIGNATURE_INVALID");
    }

    private static boolean https(String url) {
        return url != null && url.startsWith("https://");
    }

    /** The cancel URL with {@code result=error}, so the return page can say the payment failed. */
    static String errorUrl(String cancelUrl) {
        return cancelUrl.contains("result=cancelled") ? cancelUrl.replace("result=cancelled", "result=error")
                : cancelUrl;
    }

    static BigDecimal major(long minor) {
        return BigDecimal.valueOf(minor).movePointLeft(MINOR_DIGITS);
    }

    static long minor(BigDecimal major) {
        if (major == null) {
            return -1;
        }
        try {
            return major.movePointRight(MINOR_DIGITS).longValueExact();
        } catch (ArithmeticException e) {
            return -1;
        }
    }
}
