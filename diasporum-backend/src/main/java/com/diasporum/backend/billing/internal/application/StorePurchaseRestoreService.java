package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.internal.application.BillingCheckoutService.CheckoutRequest;
import com.diasporum.backend.billing.internal.domain.BillingModels.SubscriptionView;
import com.diasporum.backend.billing.internal.infrastructure.integration.RevenueCatClient;
import com.diasporum.backend.billing.internal.infrastructure.integration.RevenueCatClient.Entitlement;
import com.diasporum.backend.billing.internal.infrastructure.integration.RevenueCatPaymentProvider;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingPurchaseRepository;
import com.diasporum.backend.billing.internal.infrastructure.persistence.CountryBillingRepository;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * "Restore purchases" for App Store / Google Play subscriptions bought through RevenueCat.
 *
 * <p>The app restores with the RevenueCat SDK first, then calls this. Nothing the app says is
 * taken: the backend asks RevenueCat's REST API (server-side secret key) whether the caller —
 * RevenueCat app user id = Diasporum user id — holds an active {@code premium} entitlement, and
 * only then makes the account reflect it:
 * <ol>
 *   <li>a store payment of the caller's still waiting to be confirmed is settled the usual way
 *       ({@link BillingPaymentConfirmationService#confirm});</li>
 *   <li>a live subscription already on the account needs nothing more;</li>
 *   <li>otherwise the store purchase is recorded as an order for the price whose id is the
 *       store product id (the convention the app's checkout uses) and confirmed the same way, so
 *       activation goes through the one provider-neutral path.</li>
 * </ol>
 */
@Service
public class StorePurchaseRestoreService {

    public static final String RESTORED = "RESTORED";
    public static final String NOTHING_TO_RESTORE = "NOTHING_TO_RESTORE";
    /** RevenueCat says active, but the account could not be updated yet (provider outage). */
    public static final String PENDING = "PENDING";

    private static final Logger log = LoggerFactory.getLogger(StorePurchaseRestoreService.class);
    private static final String PROVIDER_KEY = RevenueCatPaymentProvider.PROVIDER_KEY;

    private final RevenueCatClient revenueCat;
    private final BillingPurchaseRepository purchases;
    private final CountryBillingRepository config;
    private final IdentityApi identity;
    private final BillingCheckoutService checkout;
    private final BillingPaymentConfirmationService confirmations;
    private final BillingSubscriptionService subscriptions;

    public StorePurchaseRestoreService(RevenueCatClient revenueCat,
            BillingPurchaseRepository purchases, CountryBillingRepository config,
            IdentityApi identity, BillingCheckoutService checkout,
            BillingPaymentConfirmationService confirmations,
            BillingSubscriptionService subscriptions) {
        this.revenueCat = revenueCat;
        this.purchases = purchases;
        this.config = config;
        this.identity = identity;
        this.checkout = checkout;
        this.confirmations = confirmations;
        this.subscriptions = subscriptions;
    }

    /** The outcome, and the caller's subscription as it stands afterwards (null when none). */
    public record RestoreResult(String status, SubscriptionView subscription) {
    }

    public RestoreResult restore(UUID userId) {
        if (!revenueCat.configured()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "STORE_PURCHASES_UNAVAILABLE");
        }
        Optional<Entitlement> entitlement;
        try {
            entitlement = revenueCat.lookupSubscriber(userId.toString())
                    .flatMap(s -> RevenueCatClient.activeEntitlement(s,
                            RevenueCatPaymentProvider.ENTITLEMENT_ID));
        } catch (RevenueCatClient.UnavailableException e) {
            log.warn("Restore for {}: RevenueCat could not be asked: {}", userId, e.getMessage());
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "STORE_PURCHASES_UNAVAILABLE");
        }
        if (entitlement.isEmpty()) {
            return new RestoreResult(NOTHING_TO_RESTORE, current(userId));
        }

        // 1. A store purchase whose confirmation never ran (app closed, lost callback).
        settlePendingStorePayments(userId);
        Optional<SubscriptionView> live = subscriptions.currentSubscription(userId);
        if (live.isPresent()) {
            return restored(userId, live.get(), "ALREADY_ON_ACCOUNT");
        }

        // 2. Nothing on the account (bought on another account or device, or an early failed
        //    confirmation): record the purchase for the product's price and confirm it.
        Entitlement ent = entitlement.get();
        UUID priceId = priceIdOf(userId, ent.productIdentifier()).orElseThrow(() -> {
            log.warn("Restore for {}: store product {} matches no price", userId,
                    ent.productIdentifier());
            return new ResponseStatusException(HttpStatus.CONFLICT,
                    "STORE_PURCHASE_NOT_RECOGNISED");
        });
        var result = checkout.checkout(userId, new CheckoutRequest(null, null, priceId, null,
                null, null, null, PROVIDER_KEY, null, idempotencyKey(ent)));
        if (!"SUCCEEDED".equals(result.status())) {
            confirmations.confirm(result.paymentId());
        }
        live = subscriptions.currentSubscription(userId);
        return live.map(s -> restored(userId, s, "RECORDED_STORE_PURCHASE"))
                .orElseGet(() -> new RestoreResult(PENDING, null));
    }

    /** Newest first; stops once one of them made the account live. */
    private void settlePendingStorePayments(UUID userId) {
        var pending = purchases.pendingPaymentsOfUser(userId, PROVIDER_KEY);
        for (int i = pending.size() - 1; i >= 0; i--) {
            try {
                confirmations.confirm(pending.get(i));
            } catch (ResponseStatusException e) {
                log.warn("Restore for {}: payment {} not settled: {}", userId, pending.get(i),
                        e.getReason());
            }
            if (subscriptions.currentSubscription(userId).isPresent()) {
                return;
            }
        }
    }

    private RestoreResult restored(UUID userId, SubscriptionView subscription, String how) {
        purchases.audit(userId, "BILLING_STORE_PURCHASE_RESTORED", "BILLING_SUBSCRIPTION",
                subscription.id(), BillingSubscriptionService.json("providerKey", PROVIDER_KEY,
                        "outcome", how));
        return new RestoreResult(RESTORED, subscription);
    }

    private SubscriptionView current(UUID userId) {
        return subscriptions.currentSubscription(userId).orElse(null);
    }

    /**
     * A store product is named on its price, or is the price id itself (see the app's checkout).
     * Google Play may report {@code productId:basePlanId}; the part before the colon is the product.
     */
    private Optional<UUID> priceIdOf(UUID userId, String productIdentifier) {
        if (productIdentifier == null || productIdentifier.isBlank()) {
            return Optional.empty();
        }
        String product = productIdentifier.trim();
        UUID countryId = identity.profileSummary(userId).map(ProfileSummary::currentCountryId).orElse(null);
        Optional<UUID> named = config.priceIdByStoreProduct(product, countryId);
        if (named.isPresent()) {
            return named;
        }
        int colon = product.indexOf(':');
        if (colon >= 0) {
            product = product.substring(0, colon);
            named = config.priceIdByStoreProduct(product, countryId);
            if (named.isPresent()) {
                return named;
            }
        }
        try {
            return Optional.of(UUID.fromString(product));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }

    /** One order per store term: a second restore of the same term replays the first. */
    private static String idempotencyKey(Entitlement ent) {
        String key = "store-restore:" + ent.productIdentifier() + ":" + ent.purchaseDate();
        return key.length() > 200 ? key.substring(0, 200) : key;
    }
}
