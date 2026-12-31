package com.diasporum.backend.billing.internal.domain;

import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;

/** Banks and wallets whose receipts can be looked up automatically for a manual transfer. */
public enum TransferBank {
    CBE("Commercial Bank of Ethiopia", 8),
    TELEBIRR("telebirr", 0),
    CBE_BIRR("CBE Birr", 0),
    DASHEN("Dashen Bank", 0),
    ABYSSINIA("Bank of Abyssinia", 5),
    MPESA("M-Pesa", 0);

    /** FT, the year and day, and five letters or digits. */
    private static final Pattern CBE_REFERENCE = Pattern.compile("(?<![A-Z0-9])FT\\d{5}[A-Z0-9]{5}");

    private final String displayName;
    private final int accountDigits;

    TransferBank(String displayName, int accountDigits) {
        this.displayName = displayName;
        this.accountDigits = accountDigits;
    }

    public String displayName() {
        return displayName;
    }

    /** How many last digits of an account the bank needs to find a receipt; 0 when none. */
    public int accountDigits() {
        return accountDigits;
    }

    public boolean needsPhone() {
        return this == CBE_BIRR;
    }

    /**
     * The bank's own reference in what a member entered. CBE receipts are shared as a link with the
     * payer's account digits behind the reference, so the same receipt can be written several ways.
     */
    public String receiptReference(String entered) {
        String text = entered.trim().toUpperCase(Locale.ROOT);
        if (this == CBE) {
            var found = CBE_REFERENCE.matcher(text);
            if (found.find()) return found.group();
        }
        return text;
    }

    /** Empty for a bank that is not on the list: an admin checks those transfers. */
    public static Optional<TransferBank> of(String key) {
        if (key == null) return Optional.empty();
        try {
            return Optional.of(valueOf(key.trim().toUpperCase(Locale.ROOT)));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }
}
