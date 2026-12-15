package com.diasporum.backend.payments.stripe;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class StripeAmountsTest {

    @Test
    void twoDecimalCurrenciesPassThrough() {
        assertEquals(2, StripeAmounts.stripeExponent("usd"));
        assertEquals(1, StripeAmounts.quantum("USD", 2));
        assertEquals(4599, StripeAmounts.toStripe(4599, "USD", 2));
        assertEquals(4599, StripeAmounts.fromStripe(4599, "USD", 2));
        assertEquals(12345, StripeAmounts.toStripe(12345, "ETB", 2));
    }

    @Test
    void zeroDecimalCurrenciesWhereIsoAgreesPassThrough() {
        assertEquals(0, StripeAmounts.stripeExponent("JPY"));
        assertEquals(500, StripeAmounts.toStripe(500, "JPY", 0));
        assertEquals(500, StripeAmounts.fromStripe(500, "JPY", 0));
        assertEquals(1500, StripeAmounts.toStripe(1500, "XOF", 0));
    }

    @Test
    void malagasyAriaryIsZeroDecimalOnStripeButTwoDecimalInIso() {
        assertEquals(100, StripeAmounts.quantum("MGA", 2));
        assertEquals(25, StripeAmounts.toStripe(2500, "MGA", 2));
        assertEquals(2500, StripeAmounts.fromStripe(25, "MGA", 2));
        assertFalse(StripeAmounts.representable(2550, "MGA", 2));
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> StripeAmounts.toStripe(2550, "MGA", 2));
        assertTrue(e.getMessage().startsWith(StripeAmounts.PRECISION_NOT_SUPPORTED));
        assertEquals(2500, StripeAmounts.quantizeDown(2550, "MGA", 2));
        assertEquals(2600, StripeAmounts.quantizeUp(2550, "MGA", 2));
    }

    @Test
    void threeDecimalCurrenciesOnlyTakeAmountsEndingInZero() {
        assertEquals(3, StripeAmounts.stripeExponent("KWD"));
        assertEquals(10, StripeAmounts.quantum("KWD", 3));
        assertEquals(10, StripeAmounts.quantum("BHD", 3));
        assertEquals(10, StripeAmounts.quantum("OMR", 3));
        assertEquals(10, StripeAmounts.quantum("JOD", 3));
        assertEquals(10, StripeAmounts.quantum("TND", 3));
        assertEquals(1230, StripeAmounts.toStripe(1230, "KWD", 3));
        assertThrows(IllegalArgumentException.class, () -> StripeAmounts.toStripe(1235, "KWD", 3));
        assertEquals(1230, StripeAmounts.quantizeDown(1239, "KWD", 3));
        assertEquals(1240, StripeAmounts.quantizeUp(1231, "KWD", 3));
        assertEquals(1240, StripeAmounts.quantizeUp(1240, "KWD", 3));
        assertEquals(1230, StripeAmounts.fromStripe(1230, "KWD", 3));
    }

    @Test
    void aThreeDecimalCurrencyStoredWithTwoIsoDigitsIsScaledUp() {
        assertEquals(1, StripeAmounts.quantum("KWD", 2));
        assertEquals(12340, StripeAmounts.toStripe(1234, "KWD", 2));
        assertEquals(1234, StripeAmounts.fromStripe(12340, "KWD", 2));
    }

    @Test
    void icelandicKronaIsSentWithTwoZeroDecimals() {
        assertEquals(2, StripeAmounts.stripeExponent("ISK"));
        assertEquals(1, StripeAmounts.quantum("ISK", 0));
        assertEquals(150000, StripeAmounts.toStripe(1500, "ISK", 0));
        assertEquals(1500, StripeAmounts.fromStripe(150000, "ISK", 0));
        assertEquals(1501, StripeAmounts.fromStripe(150050, "ISK", 0)); // rounded half up
    }

    @Test
    void ugandanShillingIsSentWithTwoZeroDecimals() {
        // Stripe's own example: to charge 5 UGX, send 500.
        assertEquals(500, StripeAmounts.toStripe(5, "UGX", 0));
        assertEquals(2, StripeAmounts.stripeExponent("UGX"));
        assertEquals(1, StripeAmounts.quantum("UGX", 0));
        assertEquals(5_000_000, StripeAmounts.toStripe(50_000, "ugx", 0));
        assertEquals(50_000, StripeAmounts.fromStripe(5_000_000, "UGX", 0));
    }

    @Test
    void negativeAndZeroAmountsKeepTheirSign() {
        assertEquals(0, StripeAmounts.toStripe(0, "MGA", 2));
        assertEquals(-1240, StripeAmounts.quantizeDown(-1231, "KWD", 3));
        assertEquals(-25, StripeAmounts.toStripe(-2500, "MGA", 2));
    }
}
