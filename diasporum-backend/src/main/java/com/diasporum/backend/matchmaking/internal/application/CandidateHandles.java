package com.diasporum.backend.matchmaking.internal.application;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Per-viewer pseudonyms for dating candidates (2026-12 review, finding DAT-01).
 *
 * <p>Dating lets members hide their name and blur photos until a match, but
 * discovery used to return the candidate's platform user id, which unlocks the
 * real name, avatar and posts through the social and feed endpoints. Every
 * candidate id leaving the matchmaking API is therefore replaced by a handle:
 * a UUID-shaped value that only this viewer's matchmaking requests can turn back
 * into the user id. The same viewer always gets the same handle for the same
 * candidate (so swipes, reports and blocks work), different viewers get
 * different handles, and a handle means nothing to any other endpoint.
 *
 * <p>Construction: a 128-bit block cipher (AES) over the user id, tweaked per
 * viewer — {@code handle = AES_k(target XOR T(viewer))} — which is a
 * permutation, so it maps UUIDs to UUIDs and is exactly reversible.
 */
@Component
public class CandidateHandles {

    /** Value used only by the local profile; DevShortcutGuard rejects it elsewhere. */
    public static final String LOCAL_DEV_SECRET = "local-dev-matchmaking-handle-secret";

    private final SecretKeySpec cipherKey;
    private final SecretKeySpec tweakKey;

    public CandidateHandles(@Value("${diasporum.matchmaking.handle-secret:}") String secret) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalStateException("diasporum.matchmaking.handle-secret must be set "
                    + "(DIASPORUM_MATCHMAKING_HANDLE_SECRET)");
        }
        byte[] master = secret.getBytes(StandardCharsets.UTF_8);
        this.cipherKey = new SecretKeySpec(slice16(hmac(master, "matchmaking-handle-cipher-v1")), "AES");
        this.tweakKey = new SecretKeySpec(hmac(master, "matchmaking-handle-tweak-v1"), "HmacSHA256");
    }

    /** The handle {@code viewer} sees for {@code target}. */
    public UUID toHandle(UUID viewer, UUID target) {
        if (target == null) return null;
        byte[] block = xor(bytes(target), tweak(viewer));
        return uuid(crypt(Cipher.ENCRYPT_MODE, block));
    }

    /**
     * The user id behind a handle {@code viewer} received. A handle issued to
     * someone else, or any other UUID, decodes to an unrelated random id that
     * matches no user.
     */
    public UUID fromHandle(UUID viewer, UUID handle) {
        if (handle == null) return null;
        byte[] block = crypt(Cipher.DECRYPT_MODE, bytes(handle));
        return uuid(xor(block, tweak(viewer)));
    }

    private byte[] tweak(UUID viewer) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(tweakKey);
            return slice16(mac.doFinal(bytes(viewer)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private byte[] crypt(int mode, byte[] block) {
        try {
            Cipher cipher = Cipher.getInstance("AES/ECB/NoPadding");
            cipher.init(mode, cipherKey);
            return cipher.doFinal(block);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] hmac(byte[] key, String label) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(label.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] slice16(byte[] in) {
        byte[] out = new byte[16];
        System.arraycopy(in, 0, out, 0, 16);
        return out;
    }

    private static byte[] xor(byte[] a, byte[] b) {
        byte[] out = new byte[16];
        for (int i = 0; i < 16; i++) out[i] = (byte) (a[i] ^ b[i]);
        return out;
    }

    private static byte[] bytes(UUID id) {
        return ByteBuffer.allocate(16).putLong(id.getMostSignificantBits())
                .putLong(id.getLeastSignificantBits()).array();
    }

    private static UUID uuid(byte[] b) {
        ByteBuffer buf = ByteBuffer.wrap(b);
        return new UUID(buf.getLong(), buf.getLong());
    }
}
