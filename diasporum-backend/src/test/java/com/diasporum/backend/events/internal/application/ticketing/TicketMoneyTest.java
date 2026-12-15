package com.diasporum.backend.events.internal.application.ticketing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

/** Currency exponents the ticket money maths has to get right for real diaspora markets. */
class TicketMoneyTest {

    @Test
    void zeroDecimalCurrenciesCarryNoCentsAndConvertToWholeMinorUnits() {
        assertEquals(0, TicketMoney.digits("JPY"));
        assertEquals(0, TicketMoney.digits("UGX"));
        assertEquals(0, TicketMoney.digits("RWF"));
        assertEquals(new BigDecimal("1500.00"), TicketMoney.round(new BigDecimal("1499.60"), "UGX"));
        assertEquals(1500L, TicketMoney.toMinor(new BigDecimal("1500.00"), "UGX"));
        assertEquals(new BigDecimal("1500.00"), TicketMoney.fromMinor(1500, "UGX"));
        assertFalse(TicketMoney.representable(new BigDecimal("10.50"), "JPY"));
        assertTrue(TicketMoney.representable(new BigDecimal("10.00"), "JPY"));
    }

    @Test
    void twoDecimalCurrenciesUseCents() {
        for (String c : new String[]{"USD", "EUR", "GBP", "CAD", "AUD", "ETB", "KES", "SAR", "AED"}) {
            assertEquals(2, TicketMoney.digits(c), c);
        }
        assertEquals(4550L, TicketMoney.toMinor(new BigDecimal("45.50"), "ETB"));
        assertEquals(new BigDecimal("0.50"), TicketMoney.fromMinor(50, "EUR"));
    }

    @Test
    void threeDecimalCurrenciesAreStoredToTheColumnsTwoDecimalsButSentWithTheirOwnExponent() {
        assertEquals(3, TicketMoney.digits("KWD"));
        assertEquals(2, TicketMoney.scale("KWD"));
        assertEquals(new BigDecimal("12.35"), TicketMoney.round(new BigDecimal("12.345"), "KWD"));
        assertEquals(12350L, TicketMoney.toMinor(new BigDecimal("12.35"), "KWD"));
    }

    @Test
    void unknownCodesAreRejectedNotGuessed() {
        var ex = assertThrows(ResponseStatusException.class, () -> TicketMoney.digits("XXQ"));
        assertEquals("CURRENCY_INVALID", ex.getReason());
        assertThrows(ResponseStatusException.class, () -> TicketMoney.digits("eur "));
    }
}
