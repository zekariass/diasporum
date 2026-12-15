package com.diasporum.backend.shopmarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.shopmarketplace.internal.application.AmountPrecision;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Save-time amount precision: what a seller enters must be chargeable by the card provider as it is. */
class AmountPrecisionTest {

    private final AmountPrecision precision = precision();

    private static AmountPrecision precision() {
        PaymentsApi payments = mock(PaymentsApi.class);
        Map<String, Integer> iso = Map.of("USD", 2, "ETB", 2, "KWD", 3, "JPY", 0, "MGA", 2, "ISK", 0);
        when(payments.currencyMinorUnit(anyString())).thenAnswer(inv -> {
            Integer digits = iso.get((String) inv.getArgument(0));
            if (digits == null) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "CURRENCY_NOT_SUPPORTED");
            }
            return digits;
        });
        return new AmountPrecision(payments);
    }

    @Test
    void ordinaryCurrenciesTakeAnyMinorAmount() {
        assertEquals(1, precision.quantum("USD"));
        assertEquals(1, precision.quantum("ETB"));
        assertEquals(1, precision.quantum("JPY"));
        assertEquals(1, precision.quantum("ISK")); // Stripe sends ISK x100, every whole krona works
        assertTrue(precision.representable(1999, "usd"));
    }

    @Test
    void threeDecimalCurrenciesNeedWholeTensOfTheMinorUnit() {
        assertEquals(10, precision.quantum("KWD"));
        assertTrue(precision.representable(12_340, "KWD"));
        assertFalse(precision.representable(12_345, "KWD"));
        assertEquals(12_340, precision.down(12_345, "KWD"));
        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> precision.require(5, "KWD"));
        assertEquals(HttpStatus.BAD_REQUEST, e.getStatusCode());
        assertEquals("AMOUNT_PRECISION_NOT_SUPPORTED", e.getReason());
    }

    @Test
    void aCurrencyStripeChargesWithoutDecimalsNeedsWholeUnits() {
        assertEquals(100, precision.quantum("MGA"));
        assertEquals(500, precision.down(599, "MGA"));
    }

    @Test
    void anUnknownCurrencyIsLeftToTheCallersOwnCheck() {
        assertEquals(1, precision.quantum("XXX"));
        assertEquals(1, precision.quantum(null));
    }
}
