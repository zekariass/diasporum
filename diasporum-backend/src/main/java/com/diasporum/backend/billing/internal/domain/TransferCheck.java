package com.diasporum.backend.billing.internal.domain;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.Set;

/**
 * Decides whether a bank receipt pays for a manual transfer. It settles money without a person
 * looking, so everything must agree; whatever does not, or cannot be read, is left to an admin.
 */
public final class TransferCheck {

    public static final String VERIFIED = "VERIFIED";
    /** The bank knows no such receipt (yet): a wrong reference, or a transfer still on its way. */
    public static final String NOT_FOUND = "NOT_FOUND";
    /** The receipt is for something else: another amount, receiver or time, or it did not go through. */
    public static final String MISMATCH = "MISMATCH";
    /** The receipt was found, but not everything needed is on it. */
    public static final String UNCLEAR = "UNCLEAR";
    /** The receipt already paid for something else. */
    public static final String REFERENCE_USED = "REFERENCE_USED";
    /** The checking service could not be asked. */
    public static final String UNAVAILABLE = "UNAVAILABLE";

    private static final Set<String> DONE = Set.of("COMPLETED", "COMPLETE", "SUCCESS", "SUCCESSFUL", "SUCCEEDED");
    /** Members may pay before they start the payment in the app; receipts carry no time zone either. */
    private static final Duration EARLIEST = Duration.ofHours(24);
    private static final int MIN_ACCOUNT_DIGITS = 4;
    /** Phone numbers are written with and without a country code. */
    private static final int MAX_ACCOUNT_DIGITS = 9;
    /** Some receipts cut long names off. */
    private static final int MIN_NAME_PREFIX = 12;

    private TransferCheck() {
    }

    /** What a receipt says; null for whatever it does not. */
    public record Receipt(String reference, String receiverName, String receiverAccount, BigDecimal amount,
            Instant paidAt, String status) {
    }

    public record Expected(BigDecimal amount, String currencyCode, String receiverName, String receiverAccount,
            Instant startedAt) {
    }

    /** {@code detail} is for admins. */
    public record Verdict(String status, String detail) {
        public boolean verified() {
            return VERIFIED.equals(status);
        }
    }

    public static Verdict compare(Receipt receipt, Expected expected) {
        if (receipt.status() != null && !DONE.contains(receipt.status().trim().toUpperCase(Locale.ROOT))) {
            return new Verdict(MISMATCH, "The receipt's status is " + receipt.status() + ".");
        }
        if (receipt.amount() != null && receipt.amount().compareTo(expected.amount()) != 0) {
            return new Verdict(MISMATCH, "The receipt is for " + receipt.amount().toPlainString() + ", but "
                    + expected.amount().toPlainString() + " " + expected.currencyCode() + " is due.");
        }
        if (receipt.receiverName() != null && !sameName(receipt.receiverName(), expected.receiverName())) {
            return new Verdict(MISMATCH, "The money went to " + receipt.receiverName() + ".");
        }
        Boolean account = sameAccount(receipt.receiverAccount(), expected.receiverAccount());
        if (Boolean.FALSE.equals(account)) {
            return new Verdict(MISMATCH, "The money went to account " + receipt.receiverAccount() + ".");
        }
        if (receipt.paidAt() != null && receipt.paidAt().isBefore(expected.startedAt().minus(EARLIEST))) {
            return new Verdict(MISMATCH, "The transfer was made on " + receipt.paidAt() + ", before this payment was started.");
        }
        if (!"ETB".equals(expected.currencyCode()) || receipt.reference() == null || receipt.amount() == null
                || receipt.receiverName() == null || receipt.paidAt() == null
                || receipt.receiverAccount() != null && account == null) {
            return new Verdict(UNCLEAR, "The receipt was found, but not all of it could be read.");
        }
        return new Verdict(VERIFIED, null);
    }

    private static boolean sameName(String onReceipt, String ours) {
        String a = letters(onReceipt);
        String b = letters(ours);
        return !b.isEmpty() && (a.equals(b) || a.length() >= MIN_NAME_PREFIX && b.startsWith(a));
    }

    private static String letters(String name) {
        return name == null ? "" : name.toUpperCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]", "");
    }

    /** Compares the last digits a receipt shows (it may mask the rest); null when it shows too few. */
    private static Boolean sameAccount(String onReceipt, String ours) {
        if (onReceipt == null) return null;
        String shown = onReceipt.replaceAll("[\\s-]", "").replaceAll("^.*\\D", "");
        String digits = ours == null ? "" : ours.replaceAll("\\D", "");
        int n = Math.min(MAX_ACCOUNT_DIGITS, Math.min(shown.length(), digits.length()));
        if (n < MIN_ACCOUNT_DIGITS) return null;
        return shown.substring(shown.length() - n).equals(digits.substring(digits.length() - n));
    }
}
