package com.diasporum.backend.events.internal.infrastructure.arifpay;

import com.diasporum.backend.events.internal.application.ticketing.TicketPaymentGateway;
import com.diasporum.backend.payments.arifpay.ArifPayClient;
import com.diasporum.backend.payments.arifpay.ArifPayClient.Item;
import com.diasporum.backend.payments.arifpay.ArifPayClient.Session;
import com.diasporum.backend.payments.arifpay.ArifPayClient.SessionRequest;
import com.diasporum.backend.payments.arifpay.ArifPayClient.SessionState;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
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
 * Ticket payments through ArifPay's hosted checkout (Ethiopia, ETB). The buyer pays on ArifPay's
 * page in the app's WebView; the order is confirmed only after ArifPay's API reports the session
 * paid (on the buyer's return, on the unsigned notify callback, or by the expiry job).
 *
 * <p>ArifPay has no cancel and no refund API:
 * <ul>
 *   <li>the payment page expires with the order ({@code expires_at} in the metadata); a buyer can
 *       still pay on it until then after cancelling, so closed orders are swept for late payments
 *       and those are refunded ({@link #cancelsAtProvider()} is false);</li>
 *   <li>refunds stay PROCESSING with {@code MANUAL_REFUND_REQUIRED} until an admin pays the buyer
 *       back outside ArifPay and records the reference.</li>
 * </ul>
 */
@Component
public class ArifPayTicketPaymentGateway implements TicketPaymentGateway {
    private static final Logger log = LoggerFactory.getLogger(ArifPayTicketPaymentGateway.class);

    public static final String MANUAL_REFUND_REQUIRED = "MANUAL_REFUND_REQUIRED";

    private final ArifPayClient client;
    private final String returnUrl;
    private final String notifyUrl;

    public ArifPayTicketPaymentGateway(ArifPayClient client,
            @Value("${diasporum.events.ticketing.arifpay.return-url:}") String returnUrl,
            @Value("${diasporum.events.ticketing.arifpay.notify-url:}") String notifyUrl) {
        this.client = client;
        this.returnUrl = returnUrl == null ? "" : returnUrl.trim();
        this.notifyUrl = notifyUrl == null ? "" : notifyUrl.trim();
    }

    @Override
    public String key() {
        return ArifPayClient.PROVIDER_KEY;
    }

    /** Fails closed without an API key and HTTPS return/notify URLs. */
    @Override
    public boolean available() {
        return client.configured() && returnUrl.startsWith("https://") && notifyUrl.startsWith("https://");
    }

    @Override
    public boolean supportsCurrency(String currencyCode) {
        return "ETB".equalsIgnoreCase(currencyCode);
    }

    @Override
    public boolean cancelsAtProvider() {
        return false;
    }

    @Override
    public boolean refundsAtProvider() {
        return false;
    }

    @Override
    public String returnUrlPrefix() {
        return returnUrl;
    }

    @Override
    public Intent createPaymentIntent(String idempotencyKey, long amountMinor, String currency,
            Map<String, String> metadata) {
        if (!supportsCurrency(currency)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "PAYMENT_CURRENCY_NOT_SUPPORTED");
        }
        String orderId = metadata.getOrDefault("ticket_order_id", idempotencyKey);
        Instant expiresAt = metadata.containsKey("expires_at")
                ? Instant.parse(metadata.get("expires_at"))
                : Instant.now().plus(30, ChronoUnit.MINUTES);
        String back = returnUrl + (returnUrl.contains("?") ? "&" : "?") + "orderId=" + orderId;
        String name = "Diasporum tickets" + (metadata.containsKey("order_number")
                ? " " + metadata.get("order_number") : "");
        // Unique per call (ArifPay requires it); the order id prefix ties a callback to its order.
        Session session = client.createSession(new SessionRequest(
                orderId + "." + UUID.randomUUID().toString().substring(0, 8),
                back + "&result=success", back + "&result=cancelled", back + "&result=error", notifyUrl,
                null, null, expiresAt.truncatedTo(ChronoUnit.SECONDS),
                List.of(new Item(name, 1, major(amountMinor), "Event tickets"))));
        return new Intent(session.sessionId(), null, "requires_action", amountMinor, "ETB", "ArifPay",
                session.paymentUrl());
    }

    @Override
    public Intent retrieve(String sessionId) {
        SessionState state = client.getSession(sessionId);
        String status = switch (state.status()) {
            case "SUCCEEDED" -> "succeeded";
            case "CANCELED", "FAILED" -> "canceled";
            default -> "requires_action";
        };
        long amount = state.totalAmount() == null ? -1
                : state.totalAmount().movePointRight(2).setScale(0, RoundingMode.HALF_UP).longValueExact();
        return new Intent(sessionId, null, status, amount, "ETB", "ArifPay", null);
    }

    /**
     * ArifPay cannot cancel a session. A paid session is reported as such; anything else is
     * treated as closed here, and the page expires with the order (late payments are swept).
     */
    @Override
    public Intent cancel(String sessionId) {
        Intent current = retrieve(sessionId);
        if (current.succeeded() || current.canceled()) {
            return current;
        }
        return new Intent(sessionId, null, "canceled", current.amountMinor(), "ETB", "ArifPay", null);
    }

    @Override
    public Refund refund(String idempotencyKey, String sessionId, long amountMinor, Map<String, String> metadata) {
        log.warn("ArifPay ticket refund {} for session {} ({} ETB minor) needs a manual payout", idempotencyKey,
                sessionId, amountMinor);
        return new Refund(null, "PENDING", MANUAL_REFUND_REQUIRED);
    }

    @Override
    public Refund retrieveRefund(String refundId) {
        return new Refund(refundId, "PENDING", MANUAL_REFUND_REQUIRED);
    }

    private static BigDecimal major(long minor) {
        return BigDecimal.valueOf(minor).movePointLeft(2);
    }
}
