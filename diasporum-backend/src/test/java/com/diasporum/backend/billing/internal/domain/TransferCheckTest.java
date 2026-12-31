package com.diasporum.backend.billing.internal.domain;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.diasporum.backend.billing.internal.domain.TransferCheck.Expected;
import com.diasporum.backend.billing.internal.domain.TransferCheck.Receipt;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import org.junit.jupiter.api.Test;

/** A match settles money with nobody looking, so each case here is one way it must not. */
class TransferCheckTest {

    private static final Instant STARTED = Instant.parse("2026-12-30T10:00:00Z");
    private static final Expected DUE = new Expected(new BigDecimal("300.00"), "ETB", "Diasporum Trading PLC",
            "1000123456789", STARTED);

    private static String check(String name, String account, String amount, Instant at, String status) {
        return TransferCheck.compare(new Receipt("FT1", name, account, amount == null ? null : new BigDecimal(amount),
                at, status), DUE).status();
    }

    @Test
    void theExactAmountToOurAccountIsVerified() {
        Instant now = STARTED.plusSeconds(600);
        assertEquals("VERIFIED", check("DIASPORUM TRADING PLC", "1****6789", "300", now, null));
        assertEquals("VERIFIED", check("Diasporum Trading P.L.C.", null, "300.00", now, "Completed"));
        assertEquals("VERIFIED", check("Diasporum Trading", "1000123456789", "300.00", now, "SUCCESS"));
        // Paid just before opening the app.
        assertEquals("VERIFIED", check("Diasporum Trading PLC", null, "300", STARTED.minus(Duration.ofHours(3)), null));
    }

    @Test
    void anythingElseIsNot() {
        Instant now = STARTED.plusSeconds(600);
        assertEquals("MISMATCH", check("Diasporum Trading PLC", null, "30", now, null), "too little");
        assertEquals("MISMATCH", check("Diasporum Trading PLC", null, "3000", now, null), "too much");
        assertEquals("MISMATCH", check("Abebe Kebede", null, "300", now, null), "someone else's account");
        assertEquals("MISMATCH", check("Dias", null, "300", now, null), "a name that only begins like ours");
        assertEquals("MISMATCH", check("Diasporum Trading PLC", "1****1111", "300", now, null), "other account");
        assertEquals("MISMATCH", check("Diasporum Trading PLC", null, "300", now, "REVERSED"), "did not go through");
        assertEquals("MISMATCH", check("Diasporum Trading PLC", null, "300", STARTED.minus(Duration.ofDays(3)), null),
                "an old receipt");
    }

    @Test
    void whatCannotBeReadIsLeftToAnAdmin() {
        Instant now = STARTED.plusSeconds(600);
        assertEquals("UNCLEAR", check(null, "1****6789", "300", now, null));
        assertEquals("UNCLEAR", check("Diasporum Trading PLC", null, null, now, null));
        assertEquals("UNCLEAR", check("Diasporum Trading PLC", null, "300", null, null));
        assertEquals("UNCLEAR", check("Diasporum Trading PLC", "****", "300", now, null));
        assertEquals("UNCLEAR", TransferCheck.compare(new Receipt("FT1", "Diasporum Trading PLC", null,
                new BigDecimal("300"), now, null), new Expected(new BigDecimal("300"), "USD", "Diasporum Trading PLC",
                "1000123456789", STARTED)).status(), "receipts are in birr");
    }
}
