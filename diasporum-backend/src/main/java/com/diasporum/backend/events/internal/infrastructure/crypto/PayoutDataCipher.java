package com.diasporum.backend.events.internal.infrastructure.crypto;

import com.diasporum.backend.events.internal.application.ticketing.TicketingProperties;
import com.diasporum.backend.platform.crypto.FieldCipher;
import org.springframework.stereotype.Component;

/**
 * AES-256-GCM encryption at rest for organiser payout details (V31 §6d / V38).
 * Format: {@code "v1:" + base64(iv(12) || ciphertext+tag)}. The key comes only
 * from {@code PAYOUT_DATA_ENCRYPTION_KEY} (base64, 32 bytes). Without a key,
 * writes and reads fail closed (503 PAYOUT_ENCRYPTION_UNAVAILABLE). The algorithm
 * lives in {@link FieldCipher}, shared with the payments module's manual payout details.
 */
@Component
public class PayoutDataCipher {
    private final FieldCipher cipher;

    @org.springframework.beans.factory.annotation.Autowired
    public PayoutDataCipher(TicketingProperties properties) {
        this.cipher = FieldCipher.forKey(properties.payoutDataKey());
    }

    private PayoutDataCipher(FieldCipher cipher) {
        this.cipher = cipher;
    }

    /** Standalone instance (tests, tooling). */
    public static PayoutDataCipher forKey(String base64Key) {
        return new PayoutDataCipher(FieldCipher.forKey(base64Key));
    }

    public boolean available() {
        return cipher.available();
    }

    public String encrypt(String plaintext) {
        return cipher.encrypt(plaintext);
    }

    public String decrypt(String stored) {
        return cipher.decrypt(stored);
    }

    /** "****1234" (last four characters), or "****" when short/unavailable. */
    public static String mask(String plaintext) {
        return FieldCipher.mask(plaintext);
    }
}
