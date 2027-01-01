package com.diasporum.backend.ads.internal.api.rest;

import com.diasporum.backend.ads.internal.application.AdBoostService;
import com.diasporum.backend.ads.internal.application.AdCampaignService;
import com.diasporum.backend.ads.internal.application.AdFundingService;
import com.diasporum.backend.ads.internal.application.AdRateCardService;
import com.diasporum.backend.ads.internal.application.AdReportService;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostInput;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostOptions;
import com.diasporum.backend.ads.internal.domain.AdModels.CallToActionView;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignView;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeInput;
import com.diasporum.backend.ads.internal.domain.AdModels.CreativeView;
import com.diasporum.backend.ads.internal.domain.AdModels.DepositCheckoutView;
import com.diasporum.backend.ads.internal.domain.AdModels.DepositRequest;
import com.diasporum.backend.ads.internal.domain.AdModels.DepositView;
import com.diasporum.backend.ads.internal.domain.AdModels.FundingView;
import com.diasporum.backend.ads.internal.domain.AdModels.LedgerEntryView;
import com.diasporum.backend.ads.internal.domain.AdModels.MetricRow;
import com.diasporum.backend.ads.internal.domain.AdModels.PlacementView;
import com.diasporum.backend.ads.internal.domain.AdModels.PricingOfferView;
import com.diasporum.backend.platform.ClientPlatform;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Advertiser campaign management for individual users and business-account managers. */
@RestController
@RequestMapping("/api/v1/ads")
public class AdvertiserAdsController {
    private final AdCampaignService campaigns;
    private final AdRateCardService rateCards;
    private final AdBoostService boosts;
    private final AdFundingService funding;
    private final AdReportService reports;

    public AdvertiserAdsController(AdCampaignService campaigns, AdRateCardService rateCards,
            AdBoostService boosts, AdFundingService funding, AdReportService reports) {
        this.reports = reports;
        this.campaigns = campaigns;
        this.rateCards = rateCards;
        this.boosts = boosts;
        this.funding = funding;
    }

    /** Audiences, price and the free allowance for boosting one of the caller's posts. */
    @GetMapping("/boosts/options")
    public BoostOptions boostOptions(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam UUID postId,
            @RequestHeader(name = ClientPlatform.HEADER, required = false) String platform) {
        return boosts.options(p.userId(), postId, platform);
    }

    @PostMapping("/boosts")
    public ResponseEntity<CampaignView> boost(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody BoostInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(boosts.boost(p.userId(), body));
    }

    /** Views and clicks per day across the caller's campaigns, or those of a business account they manage. */
    @GetMapping("/reports/daily")
    public AdReportService.AdDailyReport dailyReport(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) UUID businessAccountId,
            @RequestParam(defaultValue = "30") int days, @RequestParam(required = false) String timezone) {
        return reports.daily(p.userId(), businessAccountId, days, timezone);
    }

    @GetMapping("/placements")
    public Map<String, List<PlacementView>> placements() {
        return Map.of("items", campaigns.placements());
    }

    /** The platform's pricing offer for the caller's market — drives the campaign editor. */
    @GetMapping("/pricing")
    public PricingOfferView pricing(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return rateCards.offer(p.userId());
    }

    @GetMapping("/call-to-actions")
    public Map<String, List<CallToActionView>> callToActions() {
        return Map.of("items", campaigns.callToActions());
    }

    @GetMapping("/campaigns")
    public Map<String, List<CampaignView>> list(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String status) {
        return Map.of("items", campaigns.list(p.userId(), status));
    }

    @PostMapping("/campaigns")
    public ResponseEntity<CampaignView> create(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody CampaignInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(campaigns.create(p.userId(), body));
    }

    @GetMapping("/campaigns/{id}")
    public CampaignView get(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id) {
        return campaigns.get(p.userId(), id);
    }

    @PutMapping("/campaigns/{id}")
    public CampaignView update(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestBody CampaignInput body) {
        return campaigns.update(p.userId(), id, body);
    }

    @DeleteMapping("/campaigns/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id) {
        campaigns.delete(p.userId(), id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/campaigns/{id}/submit")
    public CampaignView submit(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id) {
        return campaigns.submit(p.userId(), id);
    }

    @PostMapping("/campaigns/{id}/withdraw")
    public CampaignView withdraw(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id) {
        return campaigns.withdraw(p.userId(), id);
    }

    @PostMapping("/campaigns/{id}/pause")
    public CampaignView pause(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id) {
        return campaigns.pause(p.userId(), id);
    }

    @PostMapping("/campaigns/{id}/resume")
    public CampaignView resume(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id) {
        return campaigns.resume(p.userId(), id);
    }

    @PostMapping("/campaigns/{id}/cancel")
    public CampaignView cancel(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id) {
        return campaigns.cancel(p.userId(), id);
    }

    @GetMapping("/campaigns/{id}/metrics")
    public Map<String, List<MetricRow>> metrics(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return Map.of("items", campaigns.metrics(p.userId(), id, from, to));
    }

    @GetMapping("/campaigns/{id}/ledger")
    public Map<String, List<LedgerEntryView>> ledger(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id) {
        return Map.of("items", campaigns.ledger(p.userId(), id));
    }

    /** What the caller can pay for the campaign in the app now, and with which methods. */
    @GetMapping("/campaigns/{id}/funding")
    public FundingView funding(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestHeader(name = ClientPlatform.HEADER, required = false) String platform) {
        return funding.funding(p.userId(), id, platform);
    }

    /**
     * Starts an in-app deposit ("Add funds"). The deposit reaches the ledger only once the
     * payment is confirmed server-side: through {@code POST /me/billing/payments/{paymentId}/confirm}
     * after a hosted checkout or store purchase, or the transfer reference sent to
     * {@code POST /me/billing/payments/{paymentId}/proofs}.
     */
    @PostMapping("/campaigns/{id}/deposits")
    public ResponseEntity<DepositCheckoutView> deposit(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody DepositRequest body,
            @RequestHeader(name = ClientPlatform.HEADER, required = false) String platform) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(funding.startDeposit(p.userId(), id, body, platform));
    }

    /** The caller's in-app deposits and their payment state. */
    @GetMapping("/deposits")
    public Map<String, List<DepositView>> deposits(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return Map.of("items", funding.deposits(p.userId()));
    }

    @PostMapping("/campaigns/{id}/creatives")
    public ResponseEntity<CreativeView> addCreative(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody CreativeInput body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(campaigns.addCreative(p.userId(), id, body));
    }

    @PutMapping("/creatives/{id}")
    public CreativeView updateCreative(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestBody CreativeInput body) {
        return campaigns.updateCreative(p.userId(), id, body);
    }

    @PostMapping("/creatives/{id}/archive")
    public ResponseEntity<Void> archiveCreative(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id) {
        campaigns.archiveCreative(p.userId(), id);
        return ResponseEntity.noContent().build();
    }
}
