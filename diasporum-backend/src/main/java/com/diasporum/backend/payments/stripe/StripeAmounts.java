package com.diasporum.backend.payments.stripe;

import java.util.Set;

/**
 * Converts between Diasporum amounts (ISO 4217 minor units, {@code currencies.minor_unit}) and the
 * integer {@code amount} Stripe expects or returns. Every amount sent to or read from Stripe goes
 * through this class (checkout line items, refunds, transfers, transfer reversals, sweeps, webhook
 * amounts). Source: https://docs.stripe.com/currencies (zero-decimal, three-decimal and special
 * cases), checked 2026-12.
 *
 * <ul>
 *   <li>Zero-decimal (Stripe exponent 0): BIF, CLP, DJF, GNF, JPY, KMF, KRW, MGA, PYG, RWF, VND,
 *       VUV, XAF, XOF, XPF. MGA is the one where ISO disagrees (ISO exponent 2): Diasporum's minor
 *       units are divided by 100, so only whole ariary can be sent.</li>
 *   <li>Three-decimal (Stripe exponent 3): BHD, JOD, KWD, OMR, TND. Stripe only accepts amounts whose
 *       last digit is 0, so the smallest step Diasporum can charge, refund or transfer is 10 minor
 *       units; prices, shipping rates and fixed discounts must be multiples of 10.</li>
 *   <li>ISK and UGX: ISO exponent 0, but Stripe represents them with two decimals that must be 00
 *       ("to charge 5 UGX, provide an amount value of 500"), so whole krónur and shillings are
 *       multiplied by 100. They must not be in {@link #ZERO_DECIMAL}.</li>
 *   <li>Everything else: Stripe exponent 2. A currency whose ISO exponent differs from 2 and is not
 *       listed above is converted by the exponent difference, and refused when that is not exact.</li>
 *   <li>HUF and TWD are two-decimal for charges, but Stripe payouts to a bank must be whole units.
 *       Diasporum never creates Stripe payouts (sellers' Connect accounts pay out on Stripe's own
 *       schedule), so this does not affect any call Diasporum makes.</li>
 * </ul>
 */
public final class StripeAmounts {
    /** Error code when an amount cannot be represented exactly in a currency's Stripe precision. */
    public static final String PRECISION_NOT_SUPPORTED = "AMOUNT_PRECISION_NOT_SUPPORTED";

    public static final Set<String> ZERO_DECIMAL = Set.of("BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA",
            "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF");
    public static final Set<String> THREE_DECIMAL = Set.of("BHD", "JOD", "KWD", "OMR", "TND");

    private StripeAmounts() {
    }

    private static String code(String currency) {
        return currency == null ? "" : currency.trim().toUpperCase();
    }

    /** Digits after the decimal point in the amounts Stripe takes and returns for this currency. */
    public static int stripeExponent(String currency) {
        String c = code(currency);
        if (ZERO_DECIMAL.contains(c)) {
            return 0;
        }
        return THREE_DECIMAL.contains(c) ? 3 : 2;
    }

    /**
     * The smallest step, in ISO minor units, that Stripe can represent for this currency: 10 for
     * three-decimal currencies (last digit must be 0), 10^(iso-stripe) when Stripe has fewer decimals
     * than ISO (MGA: 100), otherwise 1.
     */
    public static long quantum(String currency, int isoExponent) {
        int stripe = stripeExponent(currency);
        long quantum = stripe < isoExponent ? pow10(isoExponent - stripe) : 1;
        if (THREE_DECIMAL.contains(code(currency))) {
            // The Stripe amount must end in 0, i.e. be a multiple of 10 in Stripe units.
            long stripeStep = 10;
            long isoStep = stripe >= isoExponent ? Math.max(1, stripeStep / pow10(stripe - isoExponent)) : stripeStep;
            quantum = Math.max(quantum, isoStep);
        }
        return quantum;
    }

    /** Whether {@code isoMinor} can be sent to Stripe exactly. */
    public static boolean representable(long isoMinor, String currency, int isoExponent) {
        return isoMinor % quantum(currency, isoExponent) == 0;
    }

    /** The largest amount not above {@code isoMinor} that Stripe can represent (for transfers and sweeps). */
    public static long quantizeDown(long isoMinor, String currency, int isoExponent) {
        long q = quantum(currency, isoExponent);
        return isoMinor - Math.floorMod(isoMinor, q);
    }

    /** The smallest amount not below {@code isoMinor} that Stripe can represent. */
    public static long quantizeUp(long isoMinor, String currency, int isoExponent) {
        long down = quantizeDown(isoMinor, currency, isoExponent);
        return down == isoMinor ? down : down + quantum(currency, isoExponent);
    }

    /**
     * ISO minor units to the Stripe {@code amount}. Throws {@link IllegalArgumentException} with
     * {@link #PRECISION_NOT_SUPPORTED} when the amount is not representable; callers validate at save
     * time and quantize transfers, so this is a last line of defence, never a rounding.
     */
    public static long toStripe(long isoMinor, String currency, int isoExponent) {
        if (!representable(isoMinor, currency, isoExponent)) {
            throw new IllegalArgumentException(PRECISION_NOT_SUPPORTED + ":" + code(currency) + ":" + isoMinor);
        }
        int stripe = stripeExponent(currency);
        return stripe >= isoExponent ? Math.multiplyExact(isoMinor, pow10(stripe - isoExponent))
                : isoMinor / pow10(isoExponent - stripe);
    }

    /**
     * A Stripe {@code amount} to ISO minor units. Stripe only returns amounts in its own precision,
     * which is always exact in ISO units except where Stripe keeps more decimals than ISO (ISK, UGX): there
     * the amount is rounded half up to the nearest ISO unit (Stripe requires those decimals to be 00).
     */
    public static long fromStripe(long stripeAmount, String currency, int isoExponent) {
        int stripe = stripeExponent(currency);
        if (stripe <= isoExponent) {
            return Math.multiplyExact(stripeAmount, pow10(isoExponent - stripe));
        }
        long factor = pow10(stripe - isoExponent);
        return Math.floorDiv(stripeAmount + factor / 2, factor);
    }

    private static long pow10(int n) {
        long r = 1;
        for (int i = 0; i < n; i++) {
            r *= 10;
        }
        return r;
    }
}
