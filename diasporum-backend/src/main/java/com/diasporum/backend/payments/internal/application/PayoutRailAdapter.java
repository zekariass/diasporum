package com.diasporum.backend.payments.internal.application;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * Port for payout rails other than same-provider connected-account transfers (bank and
 * mobile-money beneficiaries: Flutterwave, Chapa, Paystack, Stripe Global Payouts, ...).
 *
 * <p>No implementation ships today: the provider research (docs/shop-payments/
 * provider-capability-matrix.md) found no such route that is both documented and commercially
 * confirmed for Diasporum's operating entity. An adapter must only be added together with a
 * verified capability row, an approved provider account and an approved settlement funding route.
 * Adapters must use provider idempotency (header or unique reference), classify failures as
 * definite vs uncertain, query provider status before any retry, and never log account details.
 */
public interface PayoutRailAdapter {

    String providerKey();

    /** Used while beneficiary onboarding is not implemented for an adapter that only supports payouts. */
    default ResponseStatusException beneficiaryRegistrationUnavailable() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "PAYOUT_METHOD_NOT_IMPLEMENTED");
    }
}
