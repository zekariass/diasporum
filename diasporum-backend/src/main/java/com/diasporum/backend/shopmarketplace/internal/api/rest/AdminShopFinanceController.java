package com.diasporum.backend.shopmarketplace.internal.api.rest;

import com.diasporum.backend.security.DiasporumUserPrincipal;
import com.diasporum.backend.shopmarketplace.internal.application.ManualPayoutSettlementService;
import com.diasporum.backend.shopmarketplace.internal.application.ManualRefundService;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceFinanceAdminService;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceFinanceAdminService.AdjustmentInput;
import com.diasporum.backend.shopmarketplace.internal.application.MarketplaceFinanceAdminService.PayoutPolicy;
import java.time.Instant;
import java.util.List;
import java.util.Map;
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

/** Platform-admin marketplace finance operations (PLATFORM_ADMIN only; all actions audited). */
@RestController
@RequestMapping("/api/v1/admin/shop/finance")
public class AdminShopFinanceController {
    private final MarketplaceFinanceAdminService finance;
    private final ManualPayoutSettlementService manualPayouts;
    private final ManualRefundService manualRefunds;

    public AdminShopFinanceController(MarketplaceFinanceAdminService finance,
            ManualPayoutSettlementService manualPayouts, ManualRefundService manualRefunds) {
        this.finance = finance;
        this.manualPayouts = manualPayouts;
        this.manualRefunds = manualRefunds;
    }

    /** Refunds the collecting provider cannot send (ArifPay), waiting for finance staff to send them. */
    @GetMapping("/manual-refunds")
    public List<Map<String, Object>> manualRefunds(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return manualRefunds.awaiting(p.userId());
    }

    @PostMapping("/manual-refunds/{refundId}/paid")
    public Map<String, Object> manualRefundPaid(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID refundId, @RequestBody ManualPaidBody body) {
        return manualRefunds.markPaid(p.userId(), refundId, body.reference(), body.note());
    }

    public record ManualPaidBody(String reference, String note) {
    }

    public record ManualFailedBody(String reason, Boolean rejectAccount) {
    }

    /** Payouts on the manual rail waiting for finance staff to pay them. */
    @GetMapping("/manual-payouts")
    public List<Map<String, Object>> manualPayouts(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return manualPayouts.awaiting(p.userId());
    }

    @PostMapping("/manual-payouts/{payoutId}/paid")
    public Map<String, Object> manualPayoutPaid(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID payoutId, @RequestBody ManualPaidBody body) {
        return manualPayouts.markPaid(p.userId(), payoutId, body.reference(), body.note());
    }

    @PostMapping("/manual-payouts/{payoutId}/failed")
    public Map<String, Object> manualPayoutFailed(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID payoutId, @RequestBody ManualFailedBody body) {
        return manualPayouts.markFailed(p.userId(), payoutId, body.reason(), Boolean.TRUE.equals(body.rejectAccount()));
    }

    public record ReasonBody(String reason) {
    }

    /** {@code providerStatements}: also compare provider statements (default true when omitted). */
    public record WindowBody(Instant from, Instant to, Boolean providerStatements) {
    }

    @PutMapping("/markets/{countryId}/payout-policy")
    public Map<String, Object> payoutPolicy(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID countryId, @RequestBody PayoutPolicy body) {
        return finance.updatePayoutPolicy(p.userId(), countryId, body);
    }

    @GetMapping("/failures")
    public Map<String, Object> failures(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return finance.failures(p.userId());
    }

    @PostMapping("/transfers/{transferId}/requeue")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void requeue(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID transferId) {
        finance.requeueTransfer(p.userId(), transferId);
    }

    @PostMapping("/seller-orders/{sellerOrderId}/release")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void release(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID sellerOrderId,
            @RequestBody ReasonBody body) {
        finance.releaseEarly(p.userId(), sellerOrderId, body.reason());
    }

    @PostMapping("/sellers/{sellerId}/adjustments")
    public Map<String, Object> adjust(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID sellerId,
            @RequestBody AdjustmentInput body) {
        return finance.adjust(p.userId(), sellerId, body);
    }

    @PostMapping("/reconciliation/runs")
    public Map<String, Object> reconcile(@AuthenticationPrincipal DiasporumUserPrincipal p, @RequestBody WindowBody body) {
        return finance.reconcile(p.userId(), body.from(), body.to(),
                body.providerStatements() == null || body.providerStatements());
    }

    @GetMapping("/reconciliation/runs")
    public List<Map<String, Object>> runs(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return finance.reconciliationRuns(p.userId());
    }

    @GetMapping("/reconciliation/runs/{runId}/items")
    public List<Map<String, Object>> items(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID runId,
            @RequestParam(defaultValue = "true") boolean exceptionsOnly) {
        return finance.reconciliationItems(p.userId(), runId, exceptionsOnly);
    }

    @PostMapping("/reconciliation/items/{itemId}/resolve")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resolve(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID itemId,
            @RequestBody ReasonBody body) {
        finance.resolveReconciliationItem(p.userId(), itemId, body.reason());
    }
}
