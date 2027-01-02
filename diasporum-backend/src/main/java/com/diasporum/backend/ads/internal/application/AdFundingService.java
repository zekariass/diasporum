package com.diasporum.backend.ads.internal.application;

import static com.diasporum.backend.ads.internal.application.AdAccess.bad;
import static com.diasporum.backend.ads.internal.application.AdAccess.conflict;

import com.diasporum.backend.ads.internal.domain.AdModels.BoostPackView;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignRow;
import com.diasporum.backend.ads.internal.domain.AdModels.DepositCheckoutView;
import com.diasporum.backend.ads.internal.domain.AdModels.DepositRequest;
import com.diasporum.backend.ads.internal.domain.AdModels.DepositView;
import com.diasporum.backend.ads.internal.domain.AdModels.FundingMethodView;
import com.diasporum.backend.ads.internal.domain.AdModels.FundingView;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository;
import com.diasporum.backend.billing.BillingPurchasesApi;
import com.diasporum.backend.billing.BillingPurchasesApi.OneTimePurchasePaidEvent;
import com.diasporum.backend.billing.BillingPurchasesApi.OneTimePurchaseRefundedEvent;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.Currency;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Advertiser self-serve funding ("Add funds"). The advertiser picks an amount and one of the
 * payment methods the Premium checkout offers in their billing country, or a pack of views from
 * the app store; billing runs the payment (hosted checkout, manual transfer or store purchase) and, once the server has
 * confirmed it, publishes {@link OneTimePurchasePaidEvent}. {@link #onPaid} turns that into a
 * DEPOSIT on the campaign's append-only ledger in the same transaction, keyed by the billing
 * order so it lands exactly once, and activates the campaign when it is now funded.
 *
 * <p>The admin deposit API ({@link AdReviewService#deposit}) stays for payments taken outside
 * the app. AUTO_FUND (local dev) needs neither.
 */
@Service
public class AdFundingService {

    private static final Logger log = LoggerFactory.getLogger(AdFundingService.class);

    /** Campaigns that may receive funds: approved and not finished. */
    static final Set<String> FUNDABLE = Set.of("PENDING_PAYMENT", "ACTIVE", "PAUSED", "BUDGET_EXHAUSTED");
    /** Shown on the provider's checkout page and the manual transfer instructions. */
    static final String DESCRIPTION = "Diasporum ad budget";

    private final AdsRepository repository;
    private final AdAccess access;
    private final BillingPurchasesApi purchases;
    private final AdBoostPackService boostPacks;

    public AdFundingService(AdsRepository repository, AdAccess access, BillingPurchasesApi purchases,
            AdBoostPackService boostPacks) {
        this.repository = repository;
        this.access = access;
        this.purchases = purchases;
        this.boostPacks = boostPacks;
    }

    /** What the caller can pay for this campaign now, and with which methods. */
    @Transactional(readOnly = true)
    public FundingView funding(UUID actor, UUID campaignId) {
        return funding(actor, campaignId, null);
    }

    /** {@code platform}: IOS, ANDROID or WEB as the client reports it. */
    @Transactional(readOnly = true)
    public FundingView funding(UUID actor, UUID campaignId, String platform) {
        CampaignRow row = access.requireOwnCampaign(actor, campaignId, false);
        long funded = repository.credits(campaignId);
        long due = amountDue(row, funded);
        boolean topUp = canTopUp(row, platform);
        String reason = notFundableReason(row, due, topUp);
        List<FundingMethodView> methods = List.of();
        List<BoostPackView> packs = List.of();
        String payWith = null;
        if (reason == null) {
            var pay = boostPacks.payWith(actor, row.currencyCode(), platform);
            packs = AdBoostPackService.STORE.equals(pay.route())
                    ? boostPacks.agreed(row, due).map(List::of).orElseGet(
                            () -> pay.packs().stream().filter(p -> fits(row, p, due)).toList())
                    : List.of();
            payWith = AdBoostPackService.STORE.equals(pay.route()) && packs.isEmpty() ? null : pay.route();
            methods = payWith == null ? List.of() : pay.options().stream()
                    .map(o -> new FundingMethodView(o.providerKey(), o.displayName(), o.methods(),
                            o.requiresManualVerification()))
                    .toList();
            if (methods.isEmpty()) reason = "AD_NO_PAYMENT_METHOD";
        }
        long min = topUp ? minTopUp(row) : "FLAT".equals(row.chargeModel()) ? due : Math.min(due, 1);
        long max = topUp ? maxTopUp(row, due) : due;
        return new FundingView(campaignId, row.status(), row.chargeModel(), row.currencyCode(), funded, due, min,
                max, reason == null, reason, methods, payWith, packs);
    }

    /** Packs are views at the campaign's CPM, and never more than its budget still needs. */
    private static boolean fits(CampaignRow row, BoostPackView pack, long due) {
        return "CPM".equals(row.chargeModel()) && row.bidAmountMinor() != null
                && AdBoostPackService.worthMinor(pack, row.bidAmountMinor()) <= due;
    }

    /**
     * On the website the advertiser chooses the amount when paying, so it may go above the planned
     * budget, which then grows with the payment (see {@link #onPaid}). Not for a fixed fee,
     * nor for boosts paid by a plan or a store pack: what those buy was agreed beforehand.
     */
    private static boolean canTopUp(CampaignRow row, String platform) {
        return platform != null && "WEB".equalsIgnoreCase(platform.trim()) && hasGrowingBudget(row);
    }

    private static boolean hasGrowingBudget(CampaignRow row) {
        return !"FLAT".equals(row.chargeModel()) && row.bidAmountMinor() != null && !row.freeBoost()
                && row.boostPackId() == null;
    }

    /** 1,000 views or 10 clicks: card providers refuse payments of a few pence. */
    private static long minTopUp(CampaignRow row) {
        return row.bidAmountMinor() * ("CPC".equals(row.chargeModel()) ? 10 : 1);
    }

    /** 10 million views or 100,000 clicks, against a slip of the hand. */
    private static long maxTopUp(CampaignRow row, long due) {
        return Math.max(due, row.bidAmountMinor() * ("CPC".equals(row.chargeModel()) ? 100_000 : 10_000));
    }

    /** Starts a deposit: creates the billing order and hands back what the app must do next. */
    @Transactional
    public DepositCheckoutView startDeposit(UUID actor, UUID campaignId, DepositRequest request) {
        return startDeposit(actor, campaignId, request, null);
    }

    @Transactional
    public DepositCheckoutView startDeposit(UUID actor, UUID campaignId, DepositRequest request, String platform) {
        if (request == null) throw bad("AD_DEPOSIT_AMOUNT_INVALID");
        String key = request.idempotencyKey() == null ? null : request.idempotencyKey().trim();
        if (key == null || key.isEmpty() || key.length() > 120) throw bad("IDEMPOTENCY_KEY_REQUIRED");
        // No row lock: the provider call below may be a slow HTTP request, and delivery locks the
        // campaign row. Two concurrent deposits can at worst overfund; the budget then grows.
        CampaignRow row = access.requireOwnCampaign(actor, campaignId, false);
        long due = amountDue(row, repository.credits(campaignId));
        boolean topUp = canTopUp(row, platform);
        String reason = notFundableReason(row, due, topUp);
        if (reason != null) throw conflict(reason);
        BoostPackView agreed = boostPacks.agreed(row, due).filter(p -> p.id().equals(request.packId())).orElse(null);
        BoostPackView pack = agreed != null || request.packId() == null ? agreed
                : boostPacks.require(request.packId());
        if (agreed == null && pack != null && !fits(row, pack, due)) throw bad("AD_DEPOSIT_AMOUNT_INVALID");
        long amount = agreed != null ? due : pack != null ? AdBoostPackService.worthMinor(pack, row.bidAmountMinor())
                : request.amountMinor() == null ? 0 : request.amountMinor();
        boolean flat = "FLAT".equals(row.chargeModel());
        if (amount < (topUp ? minTopUp(row) : 1) || amount > (topUp ? maxTopUp(row, due) : due)
                || (flat && amount != due)) {
            throw bad("AD_DEPOSIT_AMOUNT_INVALID");
        }
        BigDecimal major = toMajor(amount, row.currencyCode());
        var checkout = purchases.startOneTimePurchase(new BillingPurchasesApi.PurchaseCommand(actor,
                BillingPurchasesApi.PURPOSE_AD_DEPOSIT, campaignId, major, row.currencyCode(), DESCRIPTION,
                request.providerKey(), request.method(), request.payerPhone(),
                "ad-deposit:" + campaignId + ":" + key, platform, pack == null ? null : pack.storeProductId()));
        access.audit(actor, "AD_CAMPAIGN_DEPOSIT_STARTED", campaignId, Map.of("amountMinor", amount,
                "currency", row.currencyCode(), "providerKey", checkout.providerKey(),
                "billingOrderId", checkout.orderId()));
        return new DepositCheckoutView(checkout.orderId(), checkout.paymentId(), campaignId, amount,
                row.currencyCode(), checkout.providerKey(), checkout.status(), checkout.instructions(),
                checkout.details());
    }

    /** The caller's in-app deposits on campaigns they can still manage, newest first. */
    @Transactional(readOnly = true)
    public List<DepositView> deposits(UUID actor) {
        var names = new java.util.HashMap<UUID, String>();
        for (var c : repository.campaignsOf(actor, access.manageableBusinessIds(actor), null)) {
            names.put(c.id(), c.name());
        }
        return purchases.oneTimePurchases(actor, BillingPurchasesApi.PURPOSE_AD_DEPOSIT, 50).stream()
                .filter(p -> names.containsKey(p.referenceId()))
                .map(p -> new DepositView(p.orderId(), p.paymentId(), p.referenceId(), names.get(p.referenceId()),
                        toMinor(p.amount(), p.currencyCode()), p.currencyCode(), p.providerKey(),
                        p.requiresManualVerification(), depositStatus(p), p.proofRejectionReason(), p.createdAt(),
                        p.paidAt()))
                .toList();
    }

    /**
     * A billing order for an ad deposit was paid. Runs inside billing's settlement transaction:
     * the DEPOSIT and the payment commit together, and the ledger key (per billing order) keeps
     * a replay from crediting twice. Money that arrives for a campaign that has since ended is
     * still recorded; unspent funds are refunded by an admin as for any cancelled campaign.
     */
    @EventListener
    public void onPaid(OneTimePurchasePaidEvent event) {
        if (!BillingPurchasesApi.PURPOSE_AD_DEPOSIT.equals(event.purpose())) return;
        CampaignRow row = repository.campaign(event.referenceId(), true).orElseThrow(
                () -> new IllegalStateException("ad deposit for unknown campaign " + event.referenceId()));
        if (!row.currencyCode().equals(event.currencyCode())) {
            // Validated at checkout and immutable after approval; never credit another currency.
            throw new IllegalStateException("ad deposit currency " + event.currencyCode()
                    + " does not match campaign " + row.id());
        }
        long amount = toMinor(event.amount(), event.currencyCode());
        String reference = "In-app payment " + event.providerKey() + " DSP-"
                + event.paymentId().toString().substring(0, 8).toUpperCase(Locale.ROOT);
        if (repository.insertPaidDeposit(row.id(), amount, row.currencyCode(), reference, event.userId(),
                event.orderId(), event.paymentId()).isEmpty()) {
            return;
        }
        access.audit(event.userId(), "AD_CAMPAIGN_DEPOSIT_PAID", row.id(), Map.of("amountMinor", amount,
                "currency", row.currencyCode(), "billingOrderId", event.orderId()));
        if (hasGrowingBudget(row)) repository.raiseBudgetToCredits(row.id());
        // A slow payment must not eat the days of a boost that has not started.
        repository.restartUnseenBoost(row.id());
        CampaignRow fresh = repository.campaign(row.id(), false).orElseThrow();
        if (Set.of("PENDING_PAYMENT", "BUDGET_EXHAUSTED").contains(fresh.status()) && access.funded(fresh)
                && fresh.endsAt().isAfter(Instant.now())) {
            repository.context(event.userId(), "SYSTEM", "FUNDED");
            access.activateOrAwaitPayment(fresh);
        }
        log.info("ads: in-app deposit of {} {} credited to campaign {}", amount, row.currencyCode(), row.id());
    }

    /** The store gave the money back: the budget goes, and a running campaign stops until it is paid again. */
    @EventListener
    public void onRefunded(OneTimePurchaseRefundedEvent event) {
        if (!BillingPurchasesApi.PURPOSE_AD_DEPOSIT.equals(event.purpose())) return;
        CampaignRow row = repository.campaign(event.referenceId(), true).orElseThrow(
                () -> new IllegalStateException("ad refund for unknown campaign " + event.referenceId()));
        long amount = toMinor(event.amount(), event.currencyCode());
        if (!repository.reverseDeposit(row.id(), amount, row.currencyCode(), event.userId(), event.orderId(),
                event.paymentId())) {
            return;
        }
        access.audit(event.userId(), "AD_CAMPAIGN_DEPOSIT_REFUNDED", row.id(), Map.of("amountMinor", amount,
                "currency", row.currencyCode(), "billingOrderId", event.orderId()));
        if (Set.of("ACTIVE", "PAUSED").contains(row.status()) && !access.funded(row)) {
            repository.context(null, "SYSTEM", "DEPOSIT_REFUNDED");
            repository.setStatus(row.id(), "BUDGET_EXHAUSTED");
        }
    }

    // ------------------------------------------------------------------ helpers

    /** FLAT: the unpaid part of the fee. Prepaid: what the budget limit still needs. */
    static long amountDue(CampaignRow row, long funded) {
        long target = "FLAT".equals(row.chargeModel())
                ? (row.fixedFeeAmountMinor() == null ? 0 : row.fixedFeeAmountMinor())
                : (row.budgetLimitMinor() == null ? 0 : row.budgetLimitMinor());
        return Math.max(0, target - funded);
    }

    private static String notFundableReason(CampaignRow row, long due, boolean topUp) {
        if (!FUNDABLE.contains(row.status())) return "AD_CAMPAIGN_NOT_FUNDABLE";
        if (!row.endsAt().isAfter(Instant.now())) return "AD_SCHEDULE_ENDED";
        if (due <= 0 && !topUp) return "AD_CAMPAIGN_FULLY_FUNDED";
        if (fractionDigits(row.currencyCode()) < 0) return "AD_CURRENCY_NOT_PAYABLE";
        return null;
    }

    private static String depositStatus(BillingPurchasesApi.PurchaseView p) {
        if ("REFUNDED".equals(p.paymentStatus())) return "REFUNDED";
        if ("PAID".equals(p.orderStatus()) || "SUCCEEDED".equals(p.paymentStatus())) return "PAID";
        if ("FAILED".equals(p.paymentStatus()) || "CANCELED".equals(p.paymentStatus())) return "FAILED";
        if ("PENDING".equals(p.proofStatus())) return "AWAITING_VERIFICATION";
        if ("REJECTED".equals(p.proofStatus())) return "PROOF_REJECTED";
        return "AWAITING_PAYMENT";
    }

    /** Fraction digits of a currency billing can carry (numeric(12,2)), or -1 when it cannot. */
    static int fractionDigits(String currencyCode) {
        try {
            int digits = Currency.getInstance(currencyCode).getDefaultFractionDigits();
            return digits >= 0 && digits <= 2 ? digits : -1;
        } catch (IllegalArgumentException e) {
            return -1;
        }
    }

    static BigDecimal toMajor(long minor, String currencyCode) {
        int digits = fractionDigits(currencyCode);
        if (digits < 0) throw conflict("AD_CURRENCY_NOT_PAYABLE");
        return BigDecimal.valueOf(minor, digits);
    }

    static long toMinor(BigDecimal major, String currencyCode) {
        int digits = fractionDigits(currencyCode);
        if (digits < 0) throw new IllegalStateException("currency not payable: " + currencyCode);
        return major.movePointRight(digits).setScale(0, java.math.RoundingMode.UNNECESSARY).longValueExact();
    }
}
