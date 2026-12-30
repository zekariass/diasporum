package com.diasporum.backend.ads.internal.application;

import com.diasporum.backend.ads.internal.domain.AdModels.CampaignRow;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository;
import com.diasporum.backend.billing.BillingApi;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * Campaigns paid for by a plan: a member's free boost (the whole budget) and a business
 * account's monthly ad credit (as many views as are left). The money side is an ADJUSTMENT
 * on the campaign ledger, so delivery, pausing and exhaustion work as for any other campaign.
 */
@Component
public class AdPlanFunding {

    static final String BUSINESS_CREDIT = "BUSINESS_AD_CREDIT";

    private final AdsRepository repository;
    private final BillingApi billing;

    public AdPlanFunding(AdsRepository repository, BillingApi billing) {
        this.repository = repository;
        this.billing = billing;
    }

    /** Called on approval, before activation; returns the campaign as it now stands. */
    CampaignRow fund(UUID actor, CampaignRow c) {
        if (c.freeBoost()) {
            // The wait for review must not eat into the days the member was promised.
            repository.restartSchedule(c.id());
            credit(actor, c, c.budgetLimitMinor(), "Free boost included in the member's plan");
        } else if (c.businessAccountId() != null && "CPM".equals(c.chargeModel())) {
            useBusinessCredit(actor, c);
        }
        return repository.campaign(c.id(), false).orElseThrow();
    }

    private void useBusinessCredit(UUID actor, CampaignRow c) {
        var preview = billing.preview(null, c.businessAccountId(), BUSINESS_CREDIT, "AD_CAMPAIGN", c.id(), 1);
        long unpaid = c.budgetLimitMinor() - repository.credits(c.id());
        if (!preview.allowed() || unpaid <= 0) return;
        Long left = preview.availableCredits() == null ? preview.remainingFreeQuota() : preview.availableCredits();
        long views = Math.ceilDiv(unpaid * 1000, c.bidAmountMinor());
        if (left != null) views = Math.min(views, left);
        long value = Math.min(unpaid, views * c.bidAmountMinor() / 1000);
        if (value <= 0) return;
        var usage = billing.consume(new BillingApi.ConsumptionCommand(null, c.businessAccountId(), BUSINESS_CREDIT,
                views, "AD_CAMPAIGN", c.id(), "ad-credit:" + c.id()));
        repository.setBenefit(c.id(), BUSINESS_CREDIT, usage.usageRecordId());
        credit(actor, c, value, "Ad credit included in the business plan");
    }

    /** Gives an unused benefit back when the campaign ends without ever being shown. */
    void release(UUID actor, CampaignRow c) {
        if (c.benefitUsageId() == null || c.totalImpressions() > 0) return;
        billing.reverseUsage(c.benefitUsageId(), actor, "Campaign ended before it was shown");
        repository.setBenefit(c.id(), c.benefitFeatureKey(), null);
        repository.ledgerByKey(key(c)).ifPresent(credit -> repository.insertLedger(c.id(), "ADJUSTMENT",
                -credit.amountMinor(), c.currencyCode(), null, "Plan benefit returned unused", actor,
                key(c) + ":returned"));
    }

    private void credit(UUID actor, CampaignRow c, long amountMinor, String reason) {
        repository.insertLedger(c.id(), "ADJUSTMENT", amountMinor, c.currencyCode(), null, reason, actor, key(c));
    }

    private static String key(CampaignRow c) {
        return "ad-benefit:" + c.id();
    }
}
