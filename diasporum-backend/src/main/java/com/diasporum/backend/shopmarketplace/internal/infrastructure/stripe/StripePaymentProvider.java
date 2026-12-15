package com.diasporum.backend.shopmarketplace.internal.infrastructure.stripe;

import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.arr;
import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.bool;
import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.lng;
import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.obj;
import static com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.str;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.stripe.StripeAmounts;
import com.diasporum.backend.payments.stripe.StripeErrors;
import com.diasporum.backend.payments.stripe.StripeSignatures;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider;
import com.diasporum.backend.shopmarketplace.internal.application.ShopProperties;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp;
import com.diasporum.backend.shopmarketplace.internal.infrastructure.ProviderHttp.ProviderException;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Stripe adapter: Checkout Sessions for the single customer charge, Connect hosted onboarding,
 * separate transfers per seller order, refunds, transfer reversals and signed webhooks.
 * The secret key never leaves the backend.
 *
 * <p>Every amount sent to or read from Stripe is converted between ISO minor units (Diasporum's
 * {@code currencies.minor_unit}) and Stripe's precision by {@link StripeAmounts} (zero-decimal,
 * three-decimal, ISK, UGX, MGA). An amount Stripe cannot represent is never rounded: the call is refused
 * (checkout) or reported as a definite failure AMOUNT_PRECISION_NOT_SUPPORTED (refunds, transfers,
 * reversals), before anything reaches Stripe.
 */
@Component
public class StripePaymentProvider implements PaymentProvider {

    private final ShopProperties.Stripe config;
    private final PaymentsApi payments;

    /** Standalone (tests): ISO exponents from {@link java.util.Currency}. */
    public StripePaymentProvider(ShopProperties properties) {
        this(properties, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public StripePaymentProvider(ShopProperties properties, PaymentsApi payments) {
        this.config = properties.stripe();
        this.payments = payments;
    }

    /** ISO 4217 minor-unit digits: the payments module's currency table, else the JDK's ISO data. */
    int isoExponent(String currency) {
        String code = currency.trim().toUpperCase();
        if (payments != null) {
            return payments.currencyMinorUnit(code);
        }
        return java.util.Currency.getInstance(code).getDefaultFractionDigits();
    }

    long toStripe(long isoMinor, String currency) {
        return StripeAmounts.toStripe(isoMinor, currency, isoExponent(currency));
    }

    @Override
    public long fromProviderAmount(long providerAmount, String currency) {
        return currency == null ? providerAmount
                : StripeAmounts.fromStripe(providerAmount, currency, isoExponent(currency));
    }

    @Override
    public long amountQuantum(String currency) {
        return StripeAmounts.quantum(currency, isoExponent(currency));
    }

    private static TransferResult precisionFailure() {
        return new TransferResult(null, "FAILED", StripeAmounts.PRECISION_NOT_SUPPORTED);
    }

    @Override
    public String key() {
        return "STRIPE";
    }

    @Override
    public boolean available() {
        return config.configured();
    }

    private Map<String, Object> call(String method, String path, List<String[]> form, String idempotencyKey) {
        if (!available()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PAYMENT_PROVIDER_UNAVAILABLE");
        }
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "Bearer " + config.secretKey());
        if (idempotencyKey != null) {
            headers.put("Idempotency-Key", idempotencyKey);
        }
        return ProviderHttp.send(method, config.base() + path, headers, "application/x-www-form-urlencoded",
                form == null ? null : ProviderHttp.form(form));
    }

    private static void add(List<String[]> form, String key, Object value) {
        if (value != null) {
            form.add(new String[] {key, String.valueOf(value)});
        }
    }

    @Override
    public HostedCheckout createHostedCheckout(HostedCheckoutRequest request) {
        List<String[]> form = ProviderHttp.pairs();
        add(form, "mode", "payment");
        add(form, "success_url", request.successUrl());
        add(form, "cancel_url", request.cancelUrl());
        add(form, "expires_at", request.expiresAt().getEpochSecond());
        add(form, "payment_intent_data[transfer_group]", request.transferGroup());
        int i = 0;
        for (CheckoutLine line : request.lines()) {
            String p = "line_items[" + i++ + "]";
            add(form, p + "[quantity]", line.quantity());
            add(form, p + "[price_data][currency]", request.currency().toLowerCase());
            long unit;
            try {
                unit = toStripe(line.unitAmountMinor(), request.currency());
            } catch (IllegalArgumentException e) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, StripeAmounts.PRECISION_NOT_SUPPORTED);
            }
            add(form, p + "[price_data][unit_amount]", unit);
            add(form, p + "[price_data][product_data][name]", line.name());
        }
        request.metadata().forEach((k, v) -> {
            add(form, "metadata[" + k + "]", v);
            add(form, "payment_intent_data[metadata][" + k + "]", v);
        });
        Map<String, Object> session = call("POST", "/v1/checkout/sessions", form, request.idempotencyKey());
        Long expires = lng(session.get("expires_at"));
        return new HostedCheckout(str(session.get("id")), str(session.get("url")),
                expires == null ? request.expiresAt() : Instant.ofEpochSecond(expires));
    }

    @Override
    public CheckoutStatus retrieveHostedCheckout(String providerCheckoutId) {
        Map<String, Object> session = call("GET", "/v1/checkout/sessions/" + providerCheckoutId, null, null);
        String paymentIntent = str(session.get("payment_intent"));
        String status = str(session.get("status"));
        if ("paid".equals(session.get("payment_status")) || "no_payment_required".equals(session.get("payment_status"))) {
            String charge = null;
            if (paymentIntent != null) {
                charge = str(call("GET", "/v1/payment_intents/" + paymentIntent, null, null).get("latest_charge"));
            }
            Object total = session.get("amount_total");
            String currency = str(session.get("currency"));
            Long amount = total instanceof Number n ? fromProviderAmount(n.longValue(), currency) : null;
            return new CheckoutStatus("PAID", paymentIntent, charge, null, null, amount,
                    currency == null ? null : currency.toUpperCase());
        }
        if ("expired".equals(status)) {
            return new CheckoutStatus("EXPIRED", paymentIntent, null, "checkout_expired", "Payment window expired");
        }
        if (paymentIntent != null) {
            Map<String, Object> pi = call("GET", "/v1/payment_intents/" + paymentIntent, null, null);
            Map<String, Object> error = obj(pi.get("last_payment_error"));
            if (!error.isEmpty() && "requires_payment_method".equals(pi.get("status"))) {
                return new CheckoutStatus("OPEN", paymentIntent, null, str(error.get("code")), str(error.get("message")));
            }
        }
        return new CheckoutStatus("OPEN", paymentIntent, null, null, null);
    }

    /**
     * Reads the fee from the charge's balance transaction (separate charges and transfers: the fee
     * is charged to the platform). The balance transaction exists once Stripe has booked the
     * charge; until then the fee is not known yet.
     */
    @Override
    public java.util.Optional<ProcessingFee> processingFee(String chargeId) {
        if (chargeId == null || !available()) {
            return java.util.Optional.empty();
        }
        String balanceTransaction = str(call("GET", "/v1/charges/" + chargeId, null, null).get("balance_transaction"));
        if (balanceTransaction == null) {
            return java.util.Optional.empty();
        }
        Map<String, Object> txn = call("GET", "/v1/balance_transactions/" + balanceTransaction, null, null);
        Long fee = lng(txn.get("fee"));
        String currency = str(txn.get("currency"));
        if (fee == null || currency == null) {
            return java.util.Optional.empty();
        }
        Object rate = txn.get("exchange_rate");
        return java.util.Optional.of(new ProcessingFee(balanceTransaction, fromProviderAmount(fee, currency),
                currency.toUpperCase(),
                rate == null ? null : new java.math.BigDecimal(rate.toString())));
    }

    @Override
    public void expireHostedCheckout(String providerCheckoutId) {
        try {
            call("POST", "/v1/checkout/sessions/" + providerCheckoutId + "/expire", ProviderHttp.pairs(), null);
        } catch (ProviderException e) {
            // Already completed/expired sessions cannot be expired again; the webhook reconciles.
        }
    }

    @Override
    public String createConnectedAccount(String idempotencyKey, String countryIso2, String businessType,
            String companyName, Map<String, String> metadata) {
        List<String[]> form = ProviderHttp.pairs();
        add(form, "type", config.accountType());
        add(form, "country", countryIso2);
        add(form, "capabilities[transfers][requested]", "true");
        if ("individual".equals(businessType) || "company".equals(businessType)) {
            add(form, "business_type", businessType);
            if ("company".equals(businessType) && companyName != null && !companyName.isBlank()) {
                add(form, "company[name]", companyName);
            }
        }
        metadata.forEach((k, v) -> add(form, "metadata[" + k + "]", v));
        return str(call("POST", "/v1/accounts", form, idempotencyKey).get("id"));
    }

    @Override
    public OnboardingLinkResult accountLink(String connectedAccountId, String returnUrl, String refreshUrl) {
        List<String[]> form = ProviderHttp.pairs();
        add(form, "account", connectedAccountId);
        add(form, "return_url", returnUrl);
        add(form, "refresh_url", refreshUrl);
        add(form, "type", "account_onboarding");
        Map<String, Object> link = call("POST", "/v1/account_links", form, null);
        Long expires = lng(link.get("expires_at"));
        return new OnboardingLinkResult(str(link.get("url")), expires == null ? null : Instant.ofEpochSecond(expires));
    }

    @Override
    public ConnectedAccountStatus retrieveConnectedAccount(String connectedAccountId) {
        return accountStatus(call("GET", "/v1/accounts/" + connectedAccountId, null, null));
    }

    public static ConnectedAccountStatus accountStatus(Map<String, Object> account) {
        Map<String, Object> requirements = obj(account.get("requirements"));
        List<String> due = arr(requirements.get("currently_due")).stream().map(String::valueOf).toList();
        String disabled = str(requirements.get("disabled_reason"));
        return new ConnectedAccountStatus(str(account.get("id")), str(account.get("country")),
                bool(account.get("charges_enabled")), bool(account.get("payouts_enabled")),
                bool(account.get("details_submitted")), due, disabled != null, disabled);
    }

    @Override
    public TransferResult transfer(String idempotencyKey, long amountMinor, String currency, String destination,
            String transferGroup, String sourceChargeId) {
        long amount;
        try {
            amount = toStripe(amountMinor, currency);
        } catch (IllegalArgumentException e) {
            return precisionFailure(); // definite: nothing was sent
        }
        List<String[]> form = ProviderHttp.pairs();
        add(form, "amount", amount);
        add(form, "currency", currency.toLowerCase());
        add(form, "destination", destination);
        add(form, "transfer_group", transferGroup);
        add(form, "source_transaction", sourceChargeId);
        try {
            Map<String, Object> transfer = call("POST", "/v1/transfers", form, idempotencyKey);
            return new TransferResult(str(transfer.get("id")), "SUCCEEDED", null);
        } catch (ProviderException e) {
            return new TransferResult(null, "FAILED", transferFailureCode(e));
        }
    }

    /** Legacy form: {@code amountMinor} is passed through unconverted. Diasporum calls the currency form. */
    @Override
    public RefundResult refund(String idempotencyKey, String paymentIntentId, long amountMinor, String reason) {
        return sendRefund(idempotencyKey, paymentIntentId, amountMinor, reason);
    }

    @Override
    public RefundResult refund(String idempotencyKey, String paymentIntentId, long amountMinor, String currency,
            String reason) {
        long amount;
        try {
            amount = toStripe(amountMinor, currency);
        } catch (IllegalArgumentException e) {
            return new RefundResult(null, "FAILED", StripeAmounts.PRECISION_NOT_SUPPORTED);
        }
        return sendRefund(idempotencyKey, paymentIntentId, amount, reason);
    }

    private RefundResult sendRefund(String idempotencyKey, String paymentIntentId, long amountMinor, String reason) {
        List<String[]> form = ProviderHttp.pairs();
        add(form, "payment_intent", paymentIntentId);
        add(form, "amount", amountMinor);
        add(form, "metadata[reason]", reason);
        try {
            Map<String, Object> refund = call("POST", "/v1/refunds", form, idempotencyKey);
            String status = str(refund.get("status"));
            return new RefundResult(str(refund.get("id")), "succeeded".equals(status) ? "SUCCEEDED"
                    : "failed".equals(status) || "canceled".equals(status) ? "FAILED" : "PENDING", null);
        } catch (ProviderException e) {
            // 409/429/5xx: Stripe may still execute it; the caller retries with the same key.
            return new RefundResult(null, "FAILED", transferFailureCode(e));
        } catch (ResponseStatusException e) {
            return new RefundResult(null, "FAILED", StripeErrors.UNCERTAIN); // transport error: unknown outcome
        }
    }

    /** Legacy form: {@code amountMinor} is passed through unconverted. Diasporum calls the currency form. */
    @Override
    public TransferResult reverseTransfer(String idempotencyKey, String transferId, long amountMinor) {
        return sendReversal(idempotencyKey, transferId, amountMinor);
    }

    @Override
    public TransferResult reverseTransfer(String idempotencyKey, String transferId, long amountMinor, String currency) {
        long amount;
        try {
            amount = toStripe(amountMinor, currency);
        } catch (IllegalArgumentException e) {
            return precisionFailure(); // definite: the seller share stays a receivable, netted later
        }
        return sendReversal(idempotencyKey, transferId, amount);
    }

    private TransferResult sendReversal(String idempotencyKey, String transferId, long amountMinor) {
        List<String[]> form = ProviderHttp.pairs();
        add(form, "amount", amountMinor);
        try {
            Map<String, Object> reversal = call("POST", "/v1/transfers/" + transferId + "/reversals", form, idempotencyKey);
            return new TransferResult(str(reversal.get("id")), "SUCCEEDED", null);
        } catch (ProviderException e) {
            return new TransferResult(null, "FAILED", transferFailureCode(e));
        } catch (ResponseStatusException e) {
            // Transport error: Stripe may have executed it; the caller resends with the same key.
            return new TransferResult(null, "FAILED", StripeErrors.UNCERTAIN);
        }
    }

    /**
     * Money-moving calls must not be declared failed when Stripe may still complete them.
     * 409 (idempotency key in use: the same request is executing), 429 (rate limited) and
     * any 5xx, with or without an error code, leave the outcome unknown; they are reported
     * as PROVIDER_UNCERTAIN so the caller retries with the same idempotency key instead of
     * releasing the reservation and paying again under a new key (PAY-P2-1).
     */
    public static String transferFailureCode(ProviderException e) {
        return StripeErrors.failureCode(e.status(), e.body());
    }

    @Override
    public WebhookEvent verifyWebhook(String payload, String signatureHeader) {
        StripeSignatures.verify(payload, signatureHeader, config.webhookSecrets(), java.time.Clock.systemUTC());
        Map<String, Object> event = ProviderHttp.parse(payload);
        Map<String, Object> data = obj(event.get("data"));
        return new WebhookEvent(str(event.get("id")), str(event.get("type")), str(event.get("account")),
                obj(data.get("object")), event);
    }

    public static byte[] hmac(String secret, String value) {
        return StripeSignatures.hmac(secret, value);
    }
}
