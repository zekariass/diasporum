package com.diasporum.backend.ads.internal.api.rest;

import com.diasporum.backend.ads.internal.application.AdReviewService;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignView;
import com.diasporum.backend.ads.internal.domain.AdModels.LedgerEntryView;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Platform-admin ad review and funding. PLATFORM_ADMIN is checked in the service; mutations are audited. */
@RestController
@RequestMapping("/api/v1/admin/ads")
public class AdsAdminController {
    private final AdReviewService review;

    public AdsAdminController(AdReviewService review) {
        this.review = review;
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
}
