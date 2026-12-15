package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.stripe.StripeAmounts;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * The smallest amount (in the currency's ISO minor units) that the card provider can charge,
 * refund or transfer. Most currencies use 1. A three-decimal currency (BHD, JOD, KWD, OMR, TND)
 * uses 10, because Stripe takes those amounts only in whole hundredths. A currency that Stripe
 * charges without decimals while ISO gives it some (MGA) uses 100.
 *
 * <p>Seller-entered money (prices, shipping rates, fixed discounts) is checked when it is saved, so
 * that whatever a buyer is charged can be sent to the provider as it is. Prices that are already
 * stored are checked again when a quote is made. The rule is the Stripe one because Stripe is the
 * only card provider. A provider with coarser rules would need its own quantum
 * ({@link PaymentProvider#amountQuantum(String)}).
 */
@Component
public class AmountPrecision {
    private final PaymentsApi payments;

    public AmountPrecision(PaymentsApi payments) {
        this.payments = payments;
    }

    /** The provider quantum for {@code currency}, in ISO minor units (at least 1). */
    public long quantum(String currency) {
        if (currency == null || currency.isBlank()) {
            return 1;
        }
        String code = currency.trim().toUpperCase();
        int isoExponent;
        try {
            isoExponent = payments.currencyMinorUnit(code);
        } catch (ResponseStatusException unknownCurrency) {
            return 1; // an unknown currency is refused by the caller's own currency check
        }
        return StripeAmounts.quantum(code, isoExponent);
    }

    public boolean representable(long amountMinor, String currency) {
        return amountMinor % quantum(currency) == 0;
    }

    /** Rounds down to a chargeable amount. */
    public long down(long amountMinor, String currency) {
        long q = quantum(currency);
        return amountMinor - Math.floorMod(amountMinor, q);
    }

    /** Refuses (400 {@code AMOUNT_PRECISION_NOT_SUPPORTED}) an amount the provider cannot charge. */
    public void require(long amountMinor, String currency) {
        if (!representable(amountMinor, currency)) {
            throw badRequest(StripeAmounts.PRECISION_NOT_SUPPORTED);
        }
    }
}
