package com.diasporum.backend.billing.internal.domain;

import java.util.Locale;
import java.util.Optional;

/** Banks and wallets whose receipts can be looked up automatically for a manual transfer. */
public enum TransferBank {
    CBE("Commercial Bank of Ethiopia", 8),
    TELEBIRR("telebirr", 0),
    CBE_BIRR("CBE Birr", 0),
    DASHEN("Dashen Bank", 0),
    ABYSSINIA("Bank of Abyssinia", 5),
    MPESA("M-Pesa", 0);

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
