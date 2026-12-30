package com.diasporum.backend.shopmarketplace.internal.application;

import java.time.Instant;
import java.util.List;

/**
 * Reads a payment provider's own statement of money movements (Stripe: balance transactions) so
 * reconciliation can compare it with Diasporum's records. One adapter per provider that has a
 * statement API; a provider without one (ArifPay, the manual payout rail) simply has no adapter and
 * is reported as "statement not supported" instead of failing the run.
 */
public interface ProviderStatementAdapter {

    /** Line types: what the movement is, normalised across providers. */
    String PAYMENT = "PAYMENT";
    String REFUND = "REFUND";
    String TRANSFER = "TRANSFER";
    String TRANSFER_REVERSAL = "TRANSFER_REVERSAL";
    String PAYOUT = "PAYOUT";
    String DISPUTE = "DISPUTE";
    String FEE = "FEE";
    String OTHER = "OTHER";

    /** Must match {@code payment_providers.provider_key}. */
    String providerKey();

    /** Configured in this environment (credentials present). */
    boolean available();

    /**
     * Every statement line created in {@code [from, to)}, following the provider's pagination.
     * {@code complete} is false when the window held more lines than the adapter will read in one
     * run; the caller must then not report records as missing at the provider.
     */
    Statement statement(Instant from, Instant to);

    record Statement(List<StatementLine> lines, boolean complete) {
    }

    /**
     * One movement on the provider's statement.
     *
     * @param providerTransactionId the statement line's id (Stripe {@code txn_...})
     * @param type one of the constants above
     * @param rawType the provider's own type, for display
     * @param sourceId the object that moved the money (charge, refund, transfer id): what Diasporum's
     *     records store as their provider reference
     * @param amountMinor signed amount in ISO 4217 minor units of {@code currency}, as charged,
     *     refunded or transferred (before fees and before any conversion into the balance currency)
     * @param currency ISO 4217 code, upper case
     * @param chargeId for refunds and disputes, the charge they belong to
     * @param paymentIntentId for payments and refunds, the payment intent they belong to
     * @param marketplace whether the provider marks this line as marketplace money (Stripe: the
     *     charge carries a {@code transfer_group}, or it is a Connect transfer). Lines that are not,
     *     on an account shared with ticketing or subscriptions, are not reported as missing records.
     */
    record StatementLine(String providerTransactionId, String type, String rawType, String sourceId,
            long amountMinor, String currency, Instant createdAt, String chargeId, String paymentIntentId,
            boolean marketplace) {
    }
}
