package com.diasporum.backend.payments.stripe;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * Stripe webhook signature verification shared by every module: {@code Stripe-Signature:
 * t=<ts>,v1=<hmac>}, HMAC-SHA256 over {@code ts + "." + rawBody}, constant-time comparison and
 * a 300 s tolerance.
 *
 * <p>Every rejection is 400 WEBHOOK_SIGNATURE_INVALID (including a stale timestamp).
 *
 * <p>Several secrets may be configured for one endpoint (PAY-P2-6): Stripe signs platform events
 * and connected-account (Connect) events with the secrets of two different endpoints, and a
 * secret being rotated has to keep working until the new one is live. The payload is accepted
 * when any configured secret matches.
 */
public final class StripeSignatures {

    public static final long TOLERANCE_SECONDS = 300;

    private StripeSignatures() {
    }

    /** Throws 400 WEBHOOK_SIGNATURE_INVALID unless the payload is authentic and fresh. */
    public static void verify(String payload, String signatureHeader, List<String> secrets, Clock clock) {
        List<String> usable = secrets == null ? List.of()
                : secrets.stream().filter(Objects::nonNull).map(String::trim).filter(s -> !s.isEmpty()).toList();
        if (usable.isEmpty() || signatureHeader == null || payload == null) {
            throw invalid();
        }
        String timestamp = null;
        List<String> signatures = new ArrayList<>();
        for (String part : signatureHeader.split(",")) {
            String[] kv = part.trim().split("=", 2);
            if (kv.length == 2 && "t".equals(kv[0])) {
                timestamp = kv[1];
            } else if (kv.length == 2 && "v1".equals(kv[0])) {
                signatures.add(kv[1]);
            }
        }
        if (timestamp == null || signatures.isEmpty()) {
            throw invalid();
        }
        long ts;
        try {
            ts = Long.parseLong(timestamp);
        } catch (NumberFormatException e) {
            throw invalid();
        }
        if (Math.abs(clock.instant().getEpochSecond() - ts) > TOLERANCE_SECONDS) {
            throw invalid(); // replayed or badly delayed; no detail for the caller
        }
        String signed = timestamp + "." + payload;
        for (String secret : usable) {
            byte[] expected = hmac(secret, signed);
            for (String sig : signatures) {
                try {
                    if (MessageDigest.isEqual(expected, HexFormat.of().parseHex(sig))) {
                        return;
                    }
                } catch (IllegalArgumentException e) {
                    // not hex: cannot match
                }
            }
        }
        throw invalid();
    }

    /** A valid header for tests and local tooling. */
    public static String header(String secret, long timestamp, String payload) {
        return "t=" + timestamp + ",v1=" + HexFormat.of().formatHex(hmac(secret, timestamp + "." + payload));
    }

    public static byte[] hmac(String secret, String value) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return mac.doFinal(value.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "WEBHOOK_SIGNATURE_INVALID");
    }
}
