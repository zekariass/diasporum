package com.diasporum.backend.billing.internal.infrastructure.integration;

import com.diasporum.backend.billing.internal.domain.BillingModels.BillingPaymentView;
import com.diasporum.backend.billing.internal.domain.BillingModels.CheckoutCommand;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Manual transfer: the customer pays into a platform account and submits the
 * reference from the receipt ({@code billing_payment_proofs}), which
 * {@code ManualTransferService} looks up or a platform admin verifies. The key
 * is older than the name.
 *
 * <p>Account details are read from {@code payment_providers.config} keyed by
 * country ISO2, so adding a country means configuring an account rather than
 * changing code. A country without configured details fails closed: a customer
 * is never told to transfer money to an unspecified account.
 */
@Component
public class ManualPaymentProvider implements PaymentProvider {

    public static final String PROVIDER_KEY = "BANK_TRANSFER";

    @Override
    public String providerKey() {
        return PROVIDER_KEY;
    }

    @Override
    public boolean available(Map<String, Object> providerConfig) {
        return providerConfig != null && providerConfig.get("accounts") instanceof Map<?, ?> all
                && all.keySet().stream().anyMatch(iso2 -> !accounts(providerConfig, String.valueOf(iso2)).isEmpty());
    }

    @Override
    public boolean available(Map<String, Object> providerConfig, String countryIso2) {
        return !accounts(providerConfig, countryIso2).isEmpty();
    }

    @Override
    public PaymentInitiation initiate(CheckoutCommand command) {
        List<TransferAccount> accounts = accounts(command.providerConfig(), command.countryIso2());
        if (accounts.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "PAYMENT_PROVIDER_NOT_CONFIGURED");
        }
        var details = new LinkedHashMap<String, Object>(accounts.getFirst().details());
        details.put("accounts", accounts.stream().map(TransferAccount::details).toList());
        // The reference the customer should quote, and that staff match the proof against.
        details.put("paymentReference", reference(command.paymentId()));
        details.put("amount", command.amount().toPlainString());
        details.put("currency", command.currencyCode());
        String instructions = accounts.getFirst().instructions() != null ? accounts.getFirst().instructions()
                : "Transfer the exact amount, then enter the reference from your receipt.";
        return new PaymentInitiation(PROVIDER_KEY, "PENDING", instructions, Map.copyOf(details));
    }

    @Override
    public PaymentConfirmation confirm(WebhookContext event) {
        // Manual payments are confirmed by their payment proof.
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "MANUAL_PAYMENT_REQUIRES_VERIFICATION");
    }

    @Override
    public RefundResult refund(BillingPaymentView payment, BigDecimal amount) {
        // The platform cannot reverse a bank transfer; finance refunds out of band.
        return new RefundResult(false, null, "UNSUPPORTED",
                "Manual transfers are refunded out of band and recorded manually.");
    }

    /** Stable per-payment reference, short enough for a bank narrative field. */
    public static String reference(UUID paymentId) {
        return "DSP-" + paymentId.toString().substring(0, 8).toUpperCase();
    }

    /**
     * An account members pay into. {@code bank} is a {@code TransferBank} key when its receipts
     * can be checked automatically, or null.
     */
    public record TransferAccount(String bank, String bankName, String accountName, String accountNumber,
            String instructions) {

        public Map<String, Object> details() {
            var details = new LinkedHashMap<String, Object>();
            put(details, "bank", bank);
            put(details, "bankName", bankName);
            put(details, "accountName", accountName);
            put(details, "accountNumber", accountNumber);
            return details;
        }

        private static void put(Map<String, Object> details, String key, String value) {
            if (value != null) details.put(key, value);
        }
    }

    /** A country's receiving accounts: {@code config.accounts.<ISO2>}, one object or a list of them. */
    public static List<TransferAccount> accounts(Map<String, Object> providerConfig, String countryIso2) {
        Object all = providerConfig == null ? null : providerConfig.get("accounts");
        Object own = all instanceof Map<?, ?> map ? map.get(countryIso2) : null;
        List<?> entries = own instanceof List<?> list ? list : own == null ? List.of() : List.of(own);
        var accounts = new ArrayList<TransferAccount>();
        for (Object entry : entries) {
            if (entry instanceof Map<?, ?> a && text(a, "accountNumber") != null) {
                accounts.add(new TransferAccount(text(a, "bank"), text(a, "bankName"), text(a, "accountName"),
                        text(a, "accountNumber"), text(a, "instructions")));
            }
        }
        return List.copyOf(accounts);
    }

    private static String text(Map<?, ?> map, String key) {
        Object value = map.get(key);
        return value == null || value.toString().isBlank() ? null : value.toString().trim();
    }
}
