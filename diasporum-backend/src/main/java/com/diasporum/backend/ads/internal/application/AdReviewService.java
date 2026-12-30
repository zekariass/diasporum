package com.diasporum.backend.ads.internal.application;

import static com.diasporum.backend.ads.internal.application.AdAccess.bad;
import static com.diasporum.backend.ads.internal.application.AdAccess.conflict;
import static com.diasporum.backend.ads.internal.application.AdAccess.notFound;

import com.diasporum.backend.ads.internal.domain.AdModels.CampaignRow;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignView;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeRow;
import com.diasporum.backend.ads.internal.domain.AdModels.LedgerEntryView;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import com.diasporum.backend.feed.FeedApi;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Platform-admin review and funding. Every decision is audited; funding entries are
 * idempotent per caller-supplied key and never edit existing ledger rows.
 */
@Service
public class AdReviewService {

    private static final Set<String> FUNDABLE = Set.of("PENDING_PAYMENT", "ACTIVE", "PAUSED", "BUDGET_EXHAUSTED");

    private final AdsRepository repository;
    private final AdAccess access;
    private final AdAssetUrls urls;
    private final FeedApi feed;
    private final AdPlanFunding planFunding;

    public AdReviewService(AdsRepository repository, AdAccess access, AdAssetUrls urls, FeedApi feed,
            AdPlanFunding planFunding) {
        this.repository = repository;
        this.access = access;
        this.urls = urls;
        this.feed = feed;
        this.planFunding = planFunding;
    }

    public List<CampaignView> reviewQueue(UUID admin) {
        access.requireAdmin(admin);
        return repository.reviewQueue().stream().map(urls::withUrls).toList();
    }

    public CampaignView campaign(UUID admin, UUID id) {
        access.requireAdmin(admin);
        return urls.withUrls(repository.campaignView(id).orElseThrow(() -> notFound("AD_CAMPAIGN_NOT_FOUND")));
    }

    public List<LedgerEntryView> ledger(UUID admin, UUID id) {
        access.requireAdmin(admin);
        return repository.ledger(id);
    }

    /** Approves the campaign and its pending creatives; ACTIVE when funded, else PENDING_PAYMENT. */
    @Transactional
    public CampaignView approve(UUID admin, UUID id) {
        access.requireAdmin(admin);
        CampaignRow row = lock(id);
        if (!"PENDING_REVIEW".equals(row.status())) throw conflict("AD_CAMPAIGN_NOT_PENDING_REVIEW");
        repository.context(admin, "ADMIN", "APPROVED");
        repository.markReviewed(id, admin, null);
        repository.reviewPendingCreatives(id, "APPROVED", admin, null);
        repository.approvedCreativeFeedPostIds(id).forEach(feed::publishSponsoredPost);
        String status = access.activateOrAwaitPayment(planFunding.fund(admin, row));
        access.audit(admin, "AD_CAMPAIGN_APPROVED", id, Map.of("status", status));
        return urls.withUrls(repository.campaignView(id).orElseThrow());
    }

    @Transactional
    public CampaignView reject(UUID admin, UUID id, String reason) {
        access.requireAdmin(admin);
        String why = reason(reason);
        CampaignRow row = lock(id);
        if (!"PENDING_REVIEW".equals(row.status())) throw conflict("AD_CAMPAIGN_NOT_PENDING_REVIEW");
        repository.context(admin, "ADMIN", why);
        repository.markReviewed(id, admin, why);
        repository.setStatus(id, "REJECTED");
        repository.reviewPendingCreatives(id, "REJECTED", admin, why);
        planFunding.release(admin, row);
        access.audit(admin, "AD_CAMPAIGN_REJECTED", id, Map.of("reason", why));
        return urls.withUrls(repository.campaignView(id).orElseThrow());
    }

    /** Reviews one creative added or edited on an already-approved campaign. */
    @Transactional
    public void reviewCreative(UUID admin, UUID creativeId, boolean approve, String reason) {
        access.requireAdmin(admin);
        CreativeRow creative = repository.creative(creativeId, true)
                .orElseThrow(() -> notFound("AD_CREATIVE_NOT_FOUND"));
        if (!"PENDING_REVIEW".equals(creative.status())) throw conflict("AD_CREATIVE_NOT_PENDING_REVIEW");
        CampaignRow row = lock(creative.campaignId());
        if ("PENDING_REVIEW".equals(row.status())) throw conflict("AD_REVIEW_WITH_CAMPAIGN");
        String why = approve ? null : reason(reason);
        repository.reviewCreative(creativeId, approve ? "APPROVED" : "REJECTED", admin, why);
        if (approve && creative.feedPostId() != null) {
            feed.publishSponsoredPost(creative.feedPostId());
        }
        access.audit(admin, approve ? "AD_CREATIVE_APPROVED" : "AD_CREATIVE_REJECTED", row.id(),
                why == null ? Map.of("creativeId", creativeId) : Map.of("creativeId", creativeId, "reason", why));
    }

    /**
     * Records funds confirmed by the payment process (manual transfer or billing order).
     * A replayed key returns without a second entry; reusing a key for different
     * values is refused.
     */
    @Transactional
    public CampaignView deposit(UUID admin, UUID id, long amountMinor, String reference, String idempotencyKey) {
        access.requireAdmin(admin);
        if (amountMinor <= 0) throw bad("AD_DEPOSIT_AMOUNT_INVALID");
        if (reference == null || reference.isBlank() || reference.length() > 150) {
            throw bad("AD_PAYMENT_REFERENCE_REQUIRED");
        }
        String key = key(idempotencyKey);
        CampaignRow row = lock(id);
        if (!FUNDABLE.contains(row.status())) throw conflict("AD_CAMPAIGN_NOT_FUNDABLE");
        if (replayed(key, id, "DEPOSIT", amountMinor)) return urls.withUrls(repository.campaignView(id).orElseThrow());
        repository.insertLedger(id, "DEPOSIT", amountMinor, row.currencyCode(), reference.trim(), null, admin,
                "ad-deposit:" + key);
        access.audit(admin, "AD_CAMPAIGN_DEPOSIT", id, Map.of("amountMinor", amountMinor,
                "currency", row.currencyCode(), "reference", reference.trim()));
        resumeIfNowFunded(admin, row);
        return urls.withUrls(repository.campaignView(id).orElseThrow());
    }

    /** Signed correction (e.g. invalid-traffic credit). Requires a reason; never edits history. */
    @Transactional
    public CampaignView adjust(UUID admin, UUID id, long amountMinor, String reason, String idempotencyKey) {
        access.requireAdmin(admin);
        if (amountMinor == 0) throw bad("AD_ADJUSTMENT_AMOUNT_INVALID");
        String why = reason(reason);
        String key = key(idempotencyKey);
        CampaignRow row = lock(id);
        if (replayed(key, id, "ADJUSTMENT", amountMinor)) return urls.withUrls(repository.campaignView(id).orElseThrow());
        repository.insertLedger(id, "ADJUSTMENT", amountMinor, row.currencyCode(), null, why, admin,
                "ad-adjustment:" + key);
        access.audit(admin, "AD_CAMPAIGN_ADJUSTMENT", id, Map.of("amountMinor", amountMinor, "reason", why));
        if (FUNDABLE.contains(row.status())) resumeIfNowFunded(admin, row);
        return urls.withUrls(repository.campaignView(id).orElseThrow());
    }

    private void resumeIfNowFunded(UUID admin, CampaignRow row) {
        CampaignRow fresh = repository.campaign(row.id(), false).orElseThrow();
        if (!Set.of("PENDING_PAYMENT", "BUDGET_EXHAUSTED").contains(fresh.status()) || !access.funded(fresh)) return;
        repository.context(admin, "ADMIN", "FUNDED");
        access.activateOrAwaitPayment(fresh);
    }

    private boolean replayed(String key, UUID campaignId, String type, long amount) {
        String prefix = "DEPOSIT".equals(type) ? "ad-deposit:" : "ad-adjustment:";
        return repository.ledgerByKey(prefix + key).map(existing -> {
            if (!existing.campaignId().equals(campaignId) || !existing.entryType().equals(type)
                    || existing.amountMinor() != amount) {
                throw conflict("IDEMPOTENCY_KEY_REUSED");
            }
            return true;
        }).orElse(false);
    }

    private CampaignRow lock(UUID id) {
        return repository.campaign(id, true).orElseThrow(() -> notFound("AD_CAMPAIGN_NOT_FOUND"));
    }

    private static String reason(String reason) {
        if (reason == null || reason.trim().length() < 10 || reason.length() > 2000) throw bad("AD_REASON_REQUIRED");
        return reason.trim();
    }

    private static String key(String idempotencyKey) {
        if (idempotencyKey == null || idempotencyKey.isBlank() || idempotencyKey.length() > 120) {
            throw bad("IDEMPOTENCY_KEY_REQUIRED");
        }
        return idempotencyKey.trim();
    }
}
