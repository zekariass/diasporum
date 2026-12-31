package com.diasporum.backend.payments;

import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Public API of the payments module: provider capabilities, buyer collection routing, seller
 * payout routing and payee payout accounts. Feature modules (shop marketplace now; billing and
 * events later) depend only on this interface — never on {@code payments.internal.*}.
 *
 * <p>Collection and payout are separate decisions. A collection option is only offered when the
 * whole funds flow is possible: the collecting provider account can collect for this buyer, every
 * payee has a verified payout destination on a route funded from that account (an ACTIVE
 * settlement funding route), and every cross-border payee country has an approved corridor.
 * Nothing here moves money; adapters in the feature modules do, using what this API resolved.
 */
public interface PaymentsApi {

    String PAYEE_MARKETPLACE_SELLER = "MARKETPLACE_SELLER";

    /**
     * The manual payout rail: finance staff pay the payee outside Diasporum (bank transfer or
     * mobile-money send from the platform treasury) and mark each payout paid or failed.
     */
    String MANUAL_PAYOUT_PROVIDER = "MANUAL_PAYOUT";

    // ------------------------------------------------------------------ reference data

    /** ISO 4217 minor-unit digits; throws {@code CURRENCY_NOT_SUPPORTED} for unknown/inactive codes. */
    int currencyMinorUnit(String currencyCode);

    /**
     * Whether a provider may be offered at all right now: active and not operationally
     * suspended. The payments module owns this state for every module (DB-A-2): suspending a
     * provider in the payments console removes it from shop, billing and ticket checkouts alike.
     */
    boolean providerOperational(String providerKey);

    /** Whether a provider was operationally suspended in the payments console (its kill switch). */
    boolean providerSuspended(String providerKey);

    /** Whether the provider is registered in {@code payment_providers} at all (active or not). */
    boolean providerRegistered(String providerKey);

    /**
     * The provider's adapter configuration (a JSON object, e.g. manual bank-transfer account
     * details per country), as set in the payments console. Empty when the provider is unknown.
     * Only the payments module writes provider rows (DB-A-2); feature modules read them here.
     */
    java.util.Optional<String> providerConfig(String providerKey);

    /**
     * Replaces the receiving accounts ({@code config.accounts.<ISO2>}, a JSON array) a provider
     * shows payers of one country. Audited without the account numbers. The caller checks that
     * {@code actor} may do this.
     */
    void setProviderAccounts(UUID actor, String providerKey, String countryIso2, String accountsJson);

    // ------------------------------------------------------------------ collection

    /**
     * @param payees the parties that must be paid from this collection (one per seller); each
     *     carries the payout country used for corridor checks
     * @param executableProviders provider keys the calling module has a working adapter for
     */
    CollectionEligibility collectionOptions(CollectionContext context, Set<String> executableProviders);

    record CollectionContext(UUID marketCountryId, UUID buyerCountryId, String currencyCode, long amountMinor,
            List<PayeeRef> payees) {
    }

    record PayeeRef(String payeeType, UUID payeeId, UUID payoutCountryId) {
    }

    /** One selectable buyer payment method. {@code optionKey} is opaque and stable for the session. */
    record CollectionOption(String optionKey, String paymentMethod, String providerKey, UUID providerAccountId,
            UUID collectionRouteId, int priority) {
    }

    /**
     * {@code blockingReasons} is non-empty whenever {@code options} is empty, with machine codes
     * such as CROSS_BORDER_CORRIDOR_NOT_APPROVED, NO_COLLECTION_ROUTE, PAYEE_PAYOUT_NOT_AVAILABLE.
     */
    record CollectionEligibility(List<CollectionOption> options, List<String> blockingReasons) {
    }

    // ------------------------------------------------------------------ payout

    /**
     * Picks the payee's eligible payout destination for money collected on
     * {@code collectionAccountId}. Eligibility always wins over the payee's preference: the
     * default account is only preferred among eligible ones.
     */
    PayoutResolution resolvePayout(PayeeRef payee, UUID collectionAccountId, String currencyCode, long amountMinor);

    record PayoutResolution(boolean resolved, String blockedReason, UUID payeePayoutAccountId, String destinationType,
            String providerKey, UUID providerAccountId, UUID payoutRouteId, UUID fundingRouteId,
            String fundingMechanism, String providerReference, UUID sellerPaymentAccountId) {

        public static PayoutResolution blocked(String reason) {
            return new PayoutResolution(false, reason, null, null, null, null, null, null, null, null, null);
        }

        /** Same-provider balance transfer to a connected account (e.g. Stripe Connect transfer). */
        public boolean isConnectedAccountTransfer() {
            return resolved && "CONNECTED_ACCOUNT".equals(destinationType)
                    && "SAME_PROVIDER_BALANCE".equals(fundingMechanism);
        }

        /** Paid by finance staff outside Diasporum to the payee's registered bank / mobile-money details. */
        public boolean isManualPayout() {
            return resolved && MANUAL_PAYOUT_PROVIDER.equals(providerKey);
        }
    }

    /**
     * The sellers among {@code sellerIds} that can be paid in {@code currencyCode} (null = in any
     * currency): a VERIFIED, unexpired payout account whose provider is live, on an active payout
     * route for its country, destination type and currency with an active provider account and the
     * route's payout capabilities enabled. One query for any number of sellers, local tables only
     * (no provider call), so discovery can use it per page. It does not check settlement funding or
     * corridors, which depend on how a particular checkout is collected; checkout still re-checks
     * the complete funds flow.
     */
    java.util.Set<UUID> payableSellers(java.util.Collection<UUID> sellerIds, String currencyCode);

    /**
     * Whether the platform can settle {@code currencyCode} without FX: an active provider account
     * lists it among its settlement currencies, or has not declared any (legacy, unchecked). True
     * when there is no active account at all (nothing to check against yet; activating a collection
     * route is then refused by the database instead).
     */
    boolean currencySettleable(String currencyCode);

    /** Payout methods a payee in this country could register (active route + enabled capability + adapter). */
    List<PayoutMethodOption> payoutMethods(UUID payeeCountryId);

    record PayoutMethodOption(String destinationType, String providerKey, String providerDisplayName,
            String currencyCode, boolean adapterImplemented) {
    }

    // ------------------------------------------------------------------ payee payout accounts

    List<PayoutAccountView> payoutAccounts(PayeeRef payee);

    /** Registers (or returns) the payout account mirroring a provider connected account. */
    UUID upsertConnectedAccount(PayeeRef payee, String providerKey, UUID sellerPaymentAccountId,
            String providerReference, UUID destinationCountryId, UUID actorUserId);

    /** Mirrors verified provider state of a connected account (signed webhook or status pull). */
    void syncConnectedAccount(UUID sellerPaymentAccountId, boolean payoutsEnabled, boolean detailsSubmitted,
            boolean rejected, boolean restricted);

    /**
     * Bank / mobile-money destinations go through the provider's beneficiary API. Throws
     * {@code PAYOUT_METHOD_NOT_AVAILABLE} if no active route exists for the payee country and
     * {@code PAYOUT_METHOD_NOT_IMPLEMENTED} if Diasporum has no adapter for the provider.
     */
    UUID registerExternalAccount(PayeeRef payee, String destinationType, String providerKey, String currencyCode,
            UUID actorUserId);

    /**
     * Registers bank / mobile-money details for the manual payout rail, in the payee's payout
     * country. The account starts PENDING_VERIFICATION; it is used for payouts only once a platform
     * admin has checked the details and set it VERIFIED. Numbers are stored encrypted and only
     * masked values are ever returned. Errors: PAYOUT_METHOD_NOT_AVAILABLE (no live manual route for
     * the country, destination type and currency), PAYOUT_DESTINATION_TYPE_INVALID,
     * ACCOUNT_HOLDER_NAME_REQUIRED, BANK_NAME_REQUIRED, ACCOUNT_NUMBER_INVALID,
     * MOBILE_MONEY_NUMBER_INVALID, PAYOUT_ACCOUNT_LIMIT_REACHED, PAYOUT_ENCRYPTION_UNAVAILABLE (503).
     */
    UUID registerManualPayoutAccount(PayeeRef payee, ManualPayoutDetails details, UUID actorUserId);

    /** Seller-entered details for the manual rail. {@code mobileMoneyNumber} is optional for BANK_ACCOUNT. */
    record ManualPayoutDetails(String destinationType, String currencyCode, String bankName, String accountHolderName,
            String accountNumber, String mobileMoneyNumber) {
        @Override
        public String toString() {
            return "ManualPayoutDetails[" + destinationType + "," + currencyCode + "]"; // never print numbers
        }
    }

    /**
     * Marks a payout account REJECTED (no longer default), e.g. after finance staff found its bank
     * details wrong when a manual payout failed. Admin-set states are not overwritten by provider sync.
     */
    void rejectPayoutAccount(UUID payoutAccountId, String reason, UUID actorUserId);

    /** Only a VERIFIED account with an eligible route can become the default. */
    void setDefaultPayoutAccount(PayeeRef payee, UUID payoutAccountId, UUID actorUserId);

    void revokePayoutAccount(PayeeRef payee, UUID payoutAccountId, String reason, UUID actorUserId);

    /**
     * Erasure of a payee whose account holder has been erased (the caller decides that the payee is
     * settled). Every payout account of the payee is revoked and made non-default; bank /
     * mobile-money details of manual accounts are deleted and their masked label cleared. An
     * account that still has a payout or transfer in flight is left untouched so the money can
     * still be paid; call again once it has settled. Provider references of connected accounts and
     * the audit trail are kept (needed to reverse transfers and to reconcile). Idempotent.
     *
     * @return the number of accounts kept because a payout was still in flight (0 = fully erased)
     */
    int erasePayeePayoutData(PayeeRef payee);

    record PayoutAccountView(UUID id, String destinationType, String providerKey, String providerDisplayName,
            UUID destinationCountryId, String currencyCode, String displayLabel, String verificationStatus,
            String onboardingStatus, boolean isDefault, boolean eligibleForPayout, String ineligibleReason,
            Instant createdAt, Instant updatedAt) {
    }
}
