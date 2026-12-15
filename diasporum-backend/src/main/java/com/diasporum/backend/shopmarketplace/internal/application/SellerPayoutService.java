package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.FINANCE;
import static com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.PAYMENTS;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.forbidden;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.PaymentsApi.PayeeRef;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PayoutAccountView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PayoutMethodView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PayoutSettings;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.RegisterPayoutAccountRequest;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Seller payout settings. The seller's payout country is the seller's verified legal country
 * (marketplace_sellers.legal_country_id), never IP or profile residence. Available methods,
 * account eligibility and the default selection all come from the payments routing engine.
 *
 * <p>Payouts are automatic: released earnings are paid to the eligible destination by
 * the release job. Seller-initiated payout requests are deliberately not offered.
 */
@Service
public class SellerPayoutService {
    private final JdbcTemplate jdbc;
    private final SellerAccessPolicy policy;
    private final PaymentsApi payments;
    private final OrderLifecycleService lifecycle;

    public SellerPayoutService(ShopSupport support, SellerAccessPolicy policy, PaymentsApi payments,
            OrderLifecycleService lifecycle) {
        this.jdbc = support.jdbc();
        this.policy = policy;
        this.payments = payments;
        this.lifecycle = lifecycle;
    }

    private PayeeRef payee(UUID sellerId) {
        return new PayeeRef(PaymentsApi.PAYEE_MARKETPLACE_SELLER, sellerId, jdbc.queryForObject(
                "SELECT legal_country_id FROM marketplace_sellers WHERE id=?", UUID.class, sellerId));
    }

    private SellerAccessPolicy.Access read(UUID actor, UUID shopId) {
        SellerAccessPolicy.Access access = policy.requireShop(actor, shopId, null);
        if (!access.has(PAYMENTS) && !access.has(FINANCE)) {
            throw forbidden("SELLER_PERMISSION_REQUIRED");
        }
        return access;
    }

    public PayoutSettings settings(UUID actor, UUID shopId) {
        SellerAccessPolicy.Access access = read(actor, shopId);
        PayeeRef payee = payee(access.sellerId());
        Integer holdDays = jdbc.queryForObject("SELECT COALESCE((SELECT m.payout_hold_days FROM shops s "
                + "JOIN marketplace_country_settings m ON m.country_id=s.primary_market_country_id WHERE s.id=?),7)",
                Integer.class, shopId);
        return new PayoutSettings(
                payments.payoutMethods(payee.payoutCountryId()).stream().map(m -> new PayoutMethodView(
                        m.destinationType(), m.providerKey(), m.providerDisplayName(), m.currencyCode())).toList(),
                payments.payoutAccounts(payee).stream().filter(a -> !"REVOKED".equals(a.verificationStatus()))
                        .map(a -> new PayoutAccountView(a.id(), a.destinationType(), a.providerKey(),
                                a.providerDisplayName(), a.currencyCode(), a.displayLabel(), a.verificationStatus(),
                                a.onboardingStatus(), a.isDefault(), a.eligibleForPayout(), a.ineligibleReason(),
                                a.createdAt())).toList(),
                false, holdDays == null ? 7 : holdDays);
    }

    /** Bank / mobile-money destinations; connected accounts use the onboarding-link flow instead. */
    @Transactional
    public PayoutSettings register(UUID actor, UUID shopId, String destinationType, String providerKey,
            String currencyCode) {
        return register(actor, shopId, new RegisterPayoutAccountRequest(destinationType, providerKey, currencyCode));
    }

    /**
     * Bank / mobile-money destinations. On the manual rail (MANUAL_PAYOUT) the request carries the
     * details, which the payments module stores encrypted; the account then waits for a platform
     * admin to verify it. Other rails register through their provider's beneficiary flow.
     */
    @Transactional
    public PayoutSettings register(UUID actor, UUID shopId, RegisterPayoutAccountRequest in) {
        SellerAccessPolicy.Access access = policy.requireShop(actor, shopId, PAYMENTS);
        if (in == null || in.destinationType() == null || in.providerKey() == null || in.currencyCode() == null) {
            throw badRequest("PAYOUT_ACCOUNT_REQUEST_INCOMPLETE");
        }
        String provider = in.providerKey().trim().toUpperCase();
        if (PaymentsApi.MANUAL_PAYOUT_PROVIDER.equals(provider)) {
            payments.registerManualPayoutAccount(payee(access.sellerId()), new PaymentsApi.ManualPayoutDetails(
                    in.destinationType(), in.currencyCode(), in.bankName(), in.accountHolderName(), in.accountNumber(),
                    in.mobileMoneyNumber()), actor);
        } else {
            payments.registerExternalAccount(payee(access.sellerId()), in.destinationType().trim().toUpperCase(),
                    provider, in.currencyCode().trim().toUpperCase(), actor);
        }
        return settings(actor, shopId);
    }

    @Transactional
    public PayoutSettings setDefault(UUID actor, UUID shopId, UUID payoutAccountId) {
        SellerAccessPolicy.Access access = policy.requireShop(actor, shopId, PAYMENTS);
        payments.setDefaultPayoutAccount(payee(access.sellerId()), payoutAccountId, actor);
        lifecycle.retryBlockedPayouts();
        return settings(actor, shopId);
    }

    @Transactional
    public PayoutSettings remove(UUID actor, UUID shopId, UUID payoutAccountId) {
        SellerAccessPolicy.Access access = policy.requireShop(actor, shopId, PAYMENTS);
        payments.revokePayoutAccount(payee(access.sellerId()), payoutAccountId, "Removed by seller", actor);
        return settings(actor, shopId);
    }
}
