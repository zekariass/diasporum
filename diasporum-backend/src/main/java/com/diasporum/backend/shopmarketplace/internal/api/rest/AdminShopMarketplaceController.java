package com.diasporum.backend.shopmarketplace.internal.api.rest;

import com.diasporum.backend.security.DiasporumUserPrincipal;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService.CommissionRuleInput;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService.CommissionRuleView;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService.MarketSetting;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService.MarketUpdate;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService.PendingProduct;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService.PendingReview;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService.PendingSeller;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceAdminService.PendingShop;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Page;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.BuyerCaseView;
import com.diasporum.backend.shopmarketplace.internal.application.BuyerCaseService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Scoped marketplace administration: seller/shop/product/review moderation (PLATFORM_ADMIN or
 * PLATFORM_MODERATOR, global or for the target's country) and market settings and commission
 * rules (writes require a global PLATFORM_ADMIN).
 */
@RestController
@RequestMapping("/api/v1/admin/shop")
public class AdminShopMarketplaceController {
    private final MarketplaceAdminService admin;
    private final BuyerCaseService cases;

    public AdminShopMarketplaceController(MarketplaceAdminService admin, BuyerCaseService cases) {
        this.admin = admin;
        this.cases = cases;
    }

    /** Open buyer cases, oldest first, scoped to the moderator's markets. */
    @GetMapping("/cases/open")
    public Page<BuyerCaseView> openCases(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer size) {
        return cases.openCases(p.userId(), cursor, size);
    }

    /** {@code outcome}: REFUND (optional {@code amountMinor}, default all remaining) or DECLINE (note required). */
    public record CaseResolutionBody(@NotBlank String outcome, @Positive Long amountMinor,
            @Size(max = 2000) String note) {
    }

    @PostMapping("/cases/{caseId}/resolution")
    public BuyerCaseView resolveCase(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID caseId,
            @Valid @RequestBody CaseResolutionBody body) {
        return cases.resolve(p.userId(), caseId, body.outcome(), body.amountMinor(), body.note());
    }

    @GetMapping("/markets")
    public List<MarketSetting> markets(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return admin.markets(p.userId());
    }

    @PutMapping("/markets/{countryId}")
    public MarketSetting updateMarket(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID countryId, @RequestBody MarketUpdate body) {
        return admin.updateMarket(p.userId(), countryId, body);
    }

    @GetMapping("/shops/pending")
    public Page<PendingShop> pendingShops(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer size) {
        return admin.pendingShops(p.userId(), cursor, size);
    }

    public record ModerationBody(@NotBlank String action, @NotBlank @Size(max = 1000) String reason) {
    }

    @PostMapping("/shops/{shopId}/moderation")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void moderateShop(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID shopId, @Valid @RequestBody ModerationBody body) {
        admin.moderateShop(p.userId(), shopId, body.action(), body.reason());
    }

    @GetMapping("/sellers/pending")
    public Page<PendingSeller> pendingSellers(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer size) {
        return admin.pendingSellers(p.userId(), cursor, size);
    }

    @PostMapping("/sellers/{sellerId}/moderation")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void moderateSeller(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID sellerId, @Valid @RequestBody ModerationBody body) {
        admin.moderateSeller(p.userId(), sellerId, body.action(), body.reason());
    }

    @GetMapping("/products/pending")
    public Page<PendingProduct> pendingProducts(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer size) {
        return admin.pendingProducts(p.userId(), cursor, size);
    }

    /** {@code action}: APPROVE | REJECT | REMOVE (takedown). */
    @PostMapping("/products/{productId}/moderation")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void moderateProduct(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID productId, @Valid @RequestBody ModerationBody body) {
        admin.moderateProduct(p.userId(), productId, body.action(), body.reason());
    }

    /** {@code type}: PRODUCT (default) | SHOP. */
    @GetMapping("/reviews/pending")
    public Page<PendingReview> pendingReviews(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String type,
            @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer size) {
        return admin.pendingReviews(p.userId(), type, cursor, size);
    }

    /** {@code type}: PRODUCT | SHOP; {@code action}: APPROVE | REJECT | HIDE | REMOVE. */
    @PostMapping("/reviews/{type}/{reviewId}/moderation")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void moderateReview(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable String type,
            @PathVariable UUID reviewId, @Valid @RequestBody ModerationBody body) {
        admin.moderateReview(p.userId(), type, reviewId, body.action(), body.reason());
    }

    @GetMapping("/commission-rules")
    public List<CommissionRuleView> commissionRules(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) UUID shopId,
            @RequestParam(required = false) UUID categoryId) {
        return admin.commissionRules(p.userId(), shopId, categoryId);
    }

    @PostMapping("/commission-rules")
    public CommissionRuleView createCommissionRule(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody CommissionRuleInput body) {
        return admin.createCommissionRule(p.userId(), body);
    }

    @PostMapping("/commission-rules/{ruleId}/deactivate")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deactivateRule(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID ruleId) {
        admin.deactivateCommissionRule(p.userId(), ruleId);
    }
}
