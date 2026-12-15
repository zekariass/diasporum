package com.diasporum.backend.platform.crypto;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * AES-256-GCM encryption at rest for sensitive fields such as payout bank and mobile-money
 * details. Format: {@code "v1:" + base64(iv(12) || ciphertext+tag)}. The key is base64 and 32 bytes,
 * and comes from {@code PAYOUT_DATA_ENCRYPTION_KEY}. Without a key, writes and reads fail closed with
 * 503 {@code PAYOUT_ENCRYPTION_UNAVAILABLE}.
 *
 * <p>Shared by the events module (organiser payout details, V38) and the payments module (manual
 * seller payout details, V90), so both use one key and one format. Plaintext is never logged.
 */
public final class FieldCipher {
    public static final String PREFIX = "v1:";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final SecretKey key;

    private FieldCipher(SecretKey key) {
        this.key = key;
    }

    /** A cipher for a base64 32-byte key; a blank key gives an unavailable cipher. */
    public static FieldCipher forKey(String base64Key) {
        if (base64Key == null || base64Key.isBlank()) {
            return new FieldCipher(null);
        }
        byte[] raw = Base64.getDecoder().decode(base64Key.trim());
        if (raw.length != 32) {
            throw new IllegalStateException("PAYOUT_DATA_ENCRYPTION_KEY must be 32 bytes (base64)");
        }
        return new FieldCipher(new SecretKeySpec(raw, "AES"));
    }

    public boolean available() {
        return key != null;
    }

    public String encrypt(String plaintext) {
        if (plaintext == null) {
            return null;
        }
        requireKey();
        try {
            byte[] iv = new byte[IV_BYTES];
            RANDOM.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            byte[] ct = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            return PREFIX + Base64.getEncoder().encodeToString(
                    ByteBuffer.allocate(iv.length + ct.length).put(iv).put(ct).array());
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("field encryption failed", e);
        }
    }

    public String decrypt(String stored) {
        if (stored == null) {
            return null;
        }
        if (!stored.startsWith(PREFIX)) {
            throw new IllegalStateException("unencrypted field value");
        }
        requireKey();
        try {
            byte[] all = Base64.getDecoder().decode(stored.substring(PREFIX.length()));
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, all, 0, IV_BYTES));
            return new String(cipher.doFinal(all, IV_BYTES, all.length - IV_BYTES), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            throw new IllegalStateException("field decryption failed", e);
        }
    }

    /** "****1234" (last four characters, whitespace ignored), or "****" when short. */
    public static String mask(String plaintext) {
        if (plaintext == null) {
            return null;
        }
        String compact = plaintext.replaceAll("\\s", "");
        return compact.length() <= 4 ? "****" : "****" + compact.substring(compact.length() - 4);
    }

    private void requireKey() {
        if (key == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PAYOUT_ENCRYPTION_UNAVAILABLE");
        }
    }
}
