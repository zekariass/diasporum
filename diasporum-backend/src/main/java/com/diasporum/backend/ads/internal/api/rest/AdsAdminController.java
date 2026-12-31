package com.diasporum.backend.ads.internal.api.rest;

import com.diasporum.backend.ads.internal.application.AdBoostPackService;
import com.diasporum.backend.ads.internal.application.AdNetworkFillService;
import com.diasporum.backend.ads.internal.application.AdRateCardService;
import com.diasporum.backend.ads.internal.application.AdReviewService;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostPackInput;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostPackView;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignView;
import com.diasporum.backend.ads.internal.domain.AdModels.LedgerEntryView;
import com.diasporum.backend.ads.internal.domain.AdModels.RateCardInput;
import com.diasporum.backend.ads.internal.domain.AdModels.RateCardUpdate;
import com.diasporum.backend.ads.internal.domain.AdModels.RateCardView;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Platform-admin ad review and funding. PLATFORM_ADMIN is checked in the service; mutations are audited. */
@RestController
@RequestMapping("/api/v1/admin/ads")
public class AdsAdminController {
    private final AdReviewService review;
    private final AdRateCardService rateCards;
    private final AdNetworkFillService networkFill;
    private final AdBoostPackService boostPacks;

    public AdsAdminController(AdReviewService review, AdRateCardService rateCards,
            AdNetworkFillService networkFill, AdBoostPackService boostPacks) {
        this.review = review;
        this.rateCards = rateCards;
        this.networkFill = networkFill;
        this.boostPacks = boostPacks;
    }

    public record NetworkFillRequest(boolean enabled) {
    }

    /** Whether empty feed ad slots may show Google ads (global switch, off by default). */
    @GetMapping("/network-fill")
    public AdNetworkFillService.Setting networkFill(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return networkFill.setting(p.userId());
    }

    @PutMapping("/network-fill")
    public AdNetworkFillService.Setting setNetworkFill(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody NetworkFillRequest body) {
        return networkFill.set(p.userId(), body.enabled());
    }

    public record ReasonRequest(String reason) {
    }

    public record DepositRequest(long amountMinor, String reference, String idempotencyKey) {
    }

    public record AdjustmentRequest(long amountMinor, String reason, String idempotencyKey) {
    }

    @GetMapping("/review-queue")
    public Map<String, List<CampaignView>> queue(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return Map.of("items", review.reviewQueue(p.userId()));
    }

    @GetMapping("/campaigns/{id}")
    public CampaignView campaign(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id) {
        return review.campaign(p.userId(), id);
    }

    @GetMapping("/campaigns/{id}/ledger")
    public Map<String, List<LedgerEntryView>> ledger(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id) {
        return Map.of("items", review.ledger(p.userId(), id));
    }

    @PostMapping("/campaigns/{id}/approve")
    public CampaignView approve(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id) {
        return review.approve(p.userId(), id);
    }

    @PostMapping("/campaigns/{id}/reject")
    public CampaignView reject(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestBody ReasonRequest body) {
        return review.reject(p.userId(), id, body.reason());
    }

    @PostMapping("/campaigns/{id}/deposits")
    public CampaignView deposit(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestBody DepositRequest body) {
        return review.deposit(p.userId(), id, body.amountMinor(), body.reference(), body.idempotencyKey());
    }

    @PostMapping("/campaigns/{id}/adjustments")
    public CampaignView adjust(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestBody AdjustmentRequest body) {
        return review.adjust(p.userId(), id, body.amountMinor(), body.reason(), body.idempotencyKey());
    }

    @PostMapping("/creatives/{id}/approve")
    public ResponseEntity<Void> approveCreative(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id) {
        review.reviewCreative(p.userId(), id, true, null);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/creatives/{id}/reject")
    public ResponseEntity<Void> rejectCreative(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody ReasonRequest body) {
        review.reviewCreative(p.userId(), id, false, body.reason());
        return ResponseEntity.noContent().build();
    }

    // ------------------------------------------------------------------ rate cards

    @GetMapping("/rate-cards")
    public Map<String, List<RateCardView>> rateCards(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return Map.of("items", rateCards.list(p.userId()));
    }

    @PostMapping("/rate-cards")
    public ResponseEntity<RateCardView> createRateCard(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody RateCardInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(rateCards.create(p.userId(), body));
    }

    @PutMapping("/rate-cards/{id}")
    public RateCardView updateRateCard(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody RateCardUpdate body) {
        return rateCards.update(p.userId(), id, body);
    }

    @DeleteMapping("/rate-cards/{id}")
    public ResponseEntity<Void> deleteRateCard(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id) {
        rateCards.delete(p.userId(), id);
        return ResponseEntity.noContent().build();
    }

    // ------------------------------------------------------------------ boost packs

    @GetMapping("/boost-packs")
    public Map<String, List<BoostPackView>> boostPacks(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return Map.of("items", boostPacks.list(p.userId()));
    }

    @PostMapping("/boost-packs")
    public ResponseEntity<BoostPackView> createBoostPack(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody BoostPackInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(boostPacks.save(p.userId(), null, body));
    }

    @PutMapping("/boost-packs/{id}")
    public BoostPackView updateBoostPack(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody BoostPackInput body) {
        return boostPacks.save(p.userId(), id, body);
    }

    @DeleteMapping("/boost-packs/{id}")
    public ResponseEntity<Void> deleteBoostPack(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id) {
        boostPacks.delete(p.userId(), id);
        return ResponseEntity.noContent().build();
    }
}
