package com.diasporum.backend.billing.internal.infrastructure.integration;

import com.diasporum.backend.billing.internal.domain.BillingModels.BillingPaymentView;
import com.diasporum.backend.billing.internal.domain.BillingModels.CheckoutCommand;
import com.diasporum.backend.payments.arifpay.ArifPayClient;
import com.diasporum.backend.payments.arifpay.ArifPayClient.Item;
import com.diasporum.backend.payments.arifpay.ArifPayClient.Session;
import com.diasporum.backend.payments.arifpay.ArifPayClient.SessionRequest;
import com.diasporum.backend.payments.arifpay.ArifPayClient.SessionState;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * ArifPay hosted checkout for subscriptions and one-time purchases such as ad deposits (Ethiopia): the app shows ArifPay's checkout page in a
 * WebView, where the customer pays with telebirr, CBE Birr, a card or a bank enabled on the
 * merchant account. HTTP and status parsing live in the shared {@link ArifPayClient}.
 *
 * <p>ArifPay's notify callback carries no documented signature, so it is only a hint: the
 * backend settles a payment from {@link #retrieve}, which asks ArifPay's API for the session.
 * ArifPay documents no refund API; refunds are rejected here and handled manually.
 */
@Component
public class ArifPayPaymentProvider implements PaymentProvider {

    public static final String PROVIDER_KEY = ArifPayClient.PROVIDER_KEY;

    private final ArifPayClient client;
    private final String returnUrl;
    private final String notifyUrl;
    private final Duration sessionTtl;
    private final Clock clock;

    @Autowired
    public ArifPayPaymentProvider(ArifPayClient client,
            @Value("${diasporum.billing.arifpay.return-url:}") String returnUrl,
            @Value("${diasporum.billing.arifpay.notify-url:}") String notifyUrl,
            @Value("${diasporum.billing.arifpay.session-ttl:PT1H}") Duration sessionTtl) {
        this(client, returnUrl, notifyUrl, sessionTtl, Clock.systemUTC());
    }

    ArifPayPaymentProvider(ArifPayClient client, String returnUrl, String notifyUrl, Duration sessionTtl,
            Clock clock) {
        this.client = client;
        this.returnUrl = returnUrl == null ? "" : returnUrl.trim();
        this.notifyUrl = notifyUrl == null ? "" : notifyUrl.trim();
        this.sessionTtl = sessionTtl;
        this.clock = clock;
    }

    @Override
    public String providerKey() {
        return PROVIDER_KEY;
    }

    /** Fails closed without an API key and HTTPS return/notify URLs. */
    @Override
    public boolean available(Map<String, Object> providerConfig) {
        return client.configured() && returnUrl.startsWith("https://") && notifyUrl.startsWith("https://");
    }

    @Override
    public PaymentInitiation initiate(CheckoutCommand command) {
        if (!"ETB".equals(command.currencyCode())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "PAYMENT_CURRENCY_NOT_SUPPORTED");
        }
        String phone = ArifPayClient.normalizePhone(command.payerPhone());
        if (command.payerPhone() != null && phone == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "PAYER_PHONE_INVALID");
        }
        Instant expiresAt = clock.instant().plus(sessionTtl).truncatedTo(ChronoUnit.SECONDS);
        // Unique per call (ArifPay requires it); the payment id prefix ties a callback to its payment.
        String nonce = command.paymentId() + "." + UUID.randomUUID().toString().substring(0, 8);
        String page = command.returnUrl() == null ? returnUrl : command.returnUrl();
        String back = page + (page.contains("?") ? "&" : "?") + "paymentId=" + command.paymentId();
        String name = command.description() != null ? command.description()
                : command.price() == null || command.price().planDisplayName() == null
                ? "Diasporum subscription" : "Diasporum " + command.price().planDisplayName();
        String itemDescription = command.price() == null && command.description() != null
                ? "One-time payment" : "Prepaid subscription term";
        Session session = client.createSession(new SessionRequest(nonce, back + "&result=success",
                back + "&result=cancelled", back + "&result=error", notifyUrl, phone, command.payerEmail(),
                expiresAt, List.of(new Item(name, 1, command.amount(), itemDescription))));
        Map<String, Object> details = new LinkedHashMap<>();
        details.put(HOSTED_CHECKOUT_URL, session.paymentUrl());
        details.put(PROVIDER_PAYMENT_ID, session.sessionId());
        details.put(HOSTED_CHECKOUT_EXPIRES_AT, expiresAt.toString());
        details.put(RETURN_URL_PREFIX, page);
        return new PaymentInitiation(PROVIDER_KEY, "REQUIRES_ACTION",
                "Complete the payment on ArifPay's secure checkout page.", details);
    }

    /** Callbacks are not trusted; payments are settled from {@link #retrieve}. */
    @Override
    public PaymentConfirmation confirm(WebhookContext event) {
        throw new UnsupportedOperationException("ArifPay callbacks are unsigned; use retrieve()");
    }

    @Override
    public Optional<PaymentConfirmation> retrieve(BillingPaymentView payment, Map<String, Object> providerConfig) {
        if (payment.providerPaymentId() == null || !available(providerConfig)) {
            return Optional.empty();
        }
        SessionState state = client.getSession(payment.providerPaymentId());
        String failureCode = switch (state.status()) {
            case "FAILED" -> state.expired() ? "EXPIRED" : "PROVIDER_FAILED";
            case "CANCELED" -> "CANCELLED_BY_CUSTOMER";
            default -> null;
        };
        return Optional.of(new PaymentConfirmation(PROVIDER_KEY, state.transactionId(), state.status(),
                state.totalAmount(), state.totalAmount() == null ? null : "ETB", failureCode, state.rawStatus()));
    }

    @Override
    public RefundResult refund(BillingPaymentView payment, BigDecimal amount) {
        return new RefundResult(false, null, "UNSUPPORTED",
                "ArifPay has no refund API; refund the customer manually and record it.");
    }
}
