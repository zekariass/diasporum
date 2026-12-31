package com.diasporum.backend.billing.internal.infrastructure.integration;

import com.diasporum.backend.billing.internal.domain.TransferBank;
import com.diasporum.backend.billing.internal.domain.TransferCheck.Receipt;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Looks up the receipt of a bank or wallet transfer at veritas.et
 * (<a href="https://veritas.et/docs/verification">docs</a>). Each bank's answer has its own shape
 * and may report a failure with HTTP 200, so fields are read by any of their known names and
 * whatever is missing stays null for {@code TransferCheck} to judge. Every call costs a credit.
 */
@Component
public class VeritasClient {

    private static final ZoneId ADDIS_ABABA = ZoneId.of("Africa/Addis_Ababa");
    private static final List<DateTimeFormatter> LOCAL_TIMES = List.of(
            DateTimeFormatter.ISO_LOCAL_DATE_TIME,
            DateTimeFormatter.ofPattern("dd-MM-yyyy HH:mm:ss"),
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm[:ss]"),
            DateTimeFormatter.ofPattern("yyyy/MM/dd HH:mm[:ss]"));

    private final String apiKey;
    private final String baseUrl;
    private final ObjectMapper json;
    private final HttpClient http;

    @Autowired
    public VeritasClient(@Value("${diasporum.billing.veritas.api-key:}") String apiKey,
            @Value("${diasporum.billing.veritas.base-url:https://verifyapi.leulzenebe.pro}") String baseUrl,
            ObjectMapper json) {
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.baseUrl = baseUrl == null ? "" : baseUrl.trim().replaceAll("/+$", "");
        this.json = json;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    }

    public boolean configured() {
        return !apiKey.isEmpty() && !baseUrl.isEmpty();
    }

    /**
     * The receipt, or empty when the bank does not know it.
     *
     * @param payerDetail last digits of an account, or a phone number, for the banks that need one
     * @throws UnavailableException when the service could not be asked or refused to answer
     */
    public Optional<Receipt> receipt(TransferBank bank, String reference, String payerDetail) {
        HttpResponse<String> response;
        try {
            response = http.send(HttpRequest.newBuilder(URI.create(baseUrl + path(bank)))
                    .timeout(Duration.ofSeconds(15))
                    .header("x-api-key", apiKey)
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(
                            json.writeValueAsString(body(bank, reference, payerDetail))))
                    .build(), HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new UnavailableException(e.getClass().getSimpleName());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new UnavailableException("interrupted");
        }
        int status = response.statusCode();
        if (status == 400 || status == 404 || status == 422) return Optional.empty();
        if (status / 100 != 2) throw new UnavailableException("HTTP " + status);
        return read(response.body());
    }

    Optional<Receipt> read(String body) {
        JsonNode node;
        try {
            node = json.readTree(body);
        } catch (RuntimeException e) {
            throw new UnavailableException("unreadable answer");
        }
        for (int depth = 0; depth < 3; depth++) {
            if (node == null || !node.isObject()) return Optional.empty();
            JsonNode success = node.get("success");
            if (success != null && success.isBoolean() && !success.asBoolean()) return Optional.empty();
            JsonNode inner = node.get("data");
            if (inner == null || !inner.isObject()) break;
            node = inner;
        }
        Receipt receipt = new Receipt(
                text(node, "reference", "receiptNo", "transactionReference", "receiptNumber", "transactionId"),
                text(node, "receiver", "creditedPartyName", "receiverName"),
                text(node, "receiverAccount", "creditedPartyAccountNo", "creditAccount"),
                amount(text(node, "settledAmount", "transactionAmount", "amount", "paidAmount")),
                time(text(node, "date", "paymentDate", "transactionDate")),
                text(node, "transactionStatus"));
        return receipt.reference() == null && receipt.amount() == null ? Optional.empty() : Optional.of(receipt);
    }

    private static String path(TransferBank bank) {
        return switch (bank) {
            case CBE -> "/verify-cbe";
            case TELEBIRR -> "/verify-telebirr";
            case CBE_BIRR -> "/verify-cbebirr";
            case DASHEN -> "/verify-dashen";
            case ABYSSINIA -> "/verify-abyssinia";
            case MPESA -> "/verify-mpesa";
        };
    }

    private static Map<String, String> body(TransferBank bank, String reference, String payerDetail) {
        Map<String, String> body = new LinkedHashMap<>();
        body.put(bank == TransferBank.CBE_BIRR ? "receiptNumber" : "reference", reference);
        if (payerDetail != null) {
            switch (bank) {
                case CBE -> body.put("accountSuffix", payerDetail);
                case ABYSSINIA -> body.put("suffix", payerDetail);
                case CBE_BIRR -> body.put("phoneNumber", payerDetail);
                default -> { }
            }
        }
        // The service's two references disagree on the name for M-Pesa.
        if (bank == TransferBank.MPESA) body.put("receiptNumber", reference);
        return body;
    }

    private static String text(JsonNode node, String... names) {
        for (String name : names) {
            JsonNode v = node.get(name);
            if (v != null && v.isValueNode() && !v.isNull() && !v.asString().isBlank()) return v.asString().trim();
        }
        return null;
    }

    /** "1,500.00 Birr" and 1500 alike. */
    private static BigDecimal amount(String text) {
        if (text == null) return null;
        String number = text.replace(",", "").replaceAll("(?i)\\s*(birr|etb|br)\\.?\\s*", "").trim();
        try {
            return new BigDecimal(number);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static Instant time(String text) {
        if (text == null) return null;
        try {
            return Instant.parse(text);
        } catch (DateTimeParseException e) {
            // A time without a zone is Ethiopian time.
        }
        for (DateTimeFormatter format : LOCAL_TIMES) {
            try {
                return LocalDateTime.parse(text, format.withLocale(Locale.ENGLISH)).atZone(ADDIS_ABABA).toInstant();
            } catch (DateTimeParseException e) {
                // Not this one.
            }
        }
        try {
            return LocalDate.parse(text).plusDays(1).atStartOfDay(ADDIS_ABABA).toInstant();
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    public static final class UnavailableException extends RuntimeException {
        public UnavailableException(String message) {
            super(message);
        }
    }
}
