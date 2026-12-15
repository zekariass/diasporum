package com.diasporum.backend.events.internal.api.rest;

import com.diasporum.backend.events.internal.application.ticketing.OrganiserPayoutService;
import com.diasporum.backend.events.internal.application.ticketing.OrganiserPayoutService.PayoutView;
import com.diasporum.backend.events.internal.application.ticketing.PayoutAccountService;
import com.diasporum.backend.events.internal.application.ticketing.PayoutAccountService.AccountView;
import com.diasporum.backend.events.internal.application.ticketing.TicketFeeAdminService;
import com.diasporum.backend.events.internal.application.ticketing.TicketFeeAdminService.FeeRuleCommand;
import com.diasporum.backend.events.internal.application.ticketing.TicketFeeAdminService.FeeRuleView;
import com.diasporum.backend.events.internal.application.ticketing.TicketRefundService;
import com.diasporum.backend.events.internal.application.ticketing.TicketRefundService.ManualRefundView;
import com.diasporum.backend.events.internal.application.ticketing.TicketRefundService.RefundView;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Platform-admin ticketing operations: fee rules, payout queue, payout account verification,
 * override refunds.
 */
@RestController
@RequestMapping("/api/v1/admin/ticketing")
public class TicketingAdminController {

    private final OrganiserPayoutService payouts;
    private final PayoutAccountService accounts;
    private final TicketRefundService refunds;
    private final TicketFeeAdminService fees;

    public TicketingAdminController(OrganiserPayoutService payouts, PayoutAccountService accounts,
            TicketRefundService refunds, TicketFeeAdminService fees) {
        this.payouts = payouts;
        this.accounts = accounts;
        this.refunds = refunds;
        this.fees = fees;
    }

    /** {@code countryId == null} publishes the global rule; {@code eventCategoryId == null} covers all categories. */
    public record FeeRuleRequest(UUID countryId, UUID eventCategoryId,
            @NotNull @Min(0) @Max(5000) Integer commissionRateBps,
            @NotNull @PositiveOrZero Long fixedFeeMinor,
            @NotBlank @Size(min = 3, max = 3) String currencyCode,
            @NotBlank String feeModel,
            @Min(0) @Max(10000) Integer organiserSplitBps,
            @PositiveOrZero BigDecimal minPayoutAmount,
            @NotNull @Min(0) @Max(90) Integer payoutDelayDays) {
    }

    public record CompleteRequest(@NotBlank @Size(max = 200) String transferReference) {
    }

    public record ReasonRequest(@NotBlank @Size(max = 2000) String reason) {
    }

    public record VerifyRequest(@Size(max = 2000) String notes) {
    }

    public record OverrideRefundRequest(@NotNull UUID orderId, List<UUID> ticketIds,
            @NotBlank @Size(max = 2000) String reason) {
    }

    // fee rules
    @GetMapping("/fee-rules")
    public Map<String, List<FeeRuleView>> feeRules(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) UUID countryId,
            @RequestParam(defaultValue = "false") boolean includeInactive) {
        return Map.of("items", fees.list(p.userId(), countryId, includeInactive));
    }

    @PostMapping("/fee-rules")
    public ResponseEntity<FeeRuleView> publishFeeRule(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @Valid @RequestBody FeeRuleRequest body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(fees.publish(p.userId(),
                new FeeRuleCommand(body.countryId(), body.eventCategoryId(), body.commissionRateBps(),
                        body.fixedFeeMinor(), body.currencyCode(), body.feeModel(),
                        body.organiserSplitBps(), body.minPayoutAmount(), body.payoutDelayDays())));
    }

    @PostMapping("/fee-rules/{ruleId}/deactivate")
    public FeeRuleView deactivateFeeRule(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID ruleId) {
        return fees.deactivate(p.userId(), ruleId);
    }

    // payouts
    @GetMapping("/payouts")
    public Map<String, List<PayoutView>> queue(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String status) {
        return Map.of("items", payouts.adminQueue(p.userId(), status));
    }

    @PostMapping("/payouts/{payoutId}/approve")
    public PayoutView approve(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID payoutId) {
        return payouts.approve(p.userId(), payoutId);
    }

    @PostMapping("/payouts/{payoutId}/hold")
    public PayoutView hold(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID payoutId) {
        return payouts.hold(p.userId(), payoutId, true);
    }

    @PostMapping("/payouts/{payoutId}/release")
    public PayoutView release(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID payoutId) {
        return payouts.hold(p.userId(), payoutId, false);
    }

    @PostMapping("/payouts/{payoutId}/complete")
    public PayoutView complete(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID payoutId, @Valid @RequestBody CompleteRequest body) {
        return payouts.complete(p.userId(), payoutId, body.transferReference());
    }

    @PostMapping("/payouts/{payoutId}/reject")
    public PayoutView reject(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID payoutId, @Valid @RequestBody ReasonRequest body) {
        return payouts.reject(p.userId(), payoutId, body.reason(), false);
    }

    @PostMapping("/payouts/{payoutId}/fail")
    public PayoutView fail(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID payoutId, @Valid @RequestBody ReasonRequest body) {
        return payouts.reject(p.userId(), payoutId, body.reason(), true);
    }

    // payout accounts
    @GetMapping("/payout-accounts")
    public Map<String, List<AccountView>> accounts(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String status) {
        return Map.of("items", accounts.adminList(p.userId(), status));
    }

    @GetMapping("/payout-accounts/{accountId}")
    public AccountView account(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID accountId) {
        return accounts.adminView(p.userId(), accountId);
    }

    @PostMapping("/payout-accounts/{accountId}/verify")
    public AccountView verify(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID accountId, @Valid @RequestBody(required = false) VerifyRequest body) {
        return accounts.adminVerify(p.userId(), accountId, true, body == null ? null : body.notes());
    }

    @PostMapping("/payout-accounts/{accountId}/reject")
    public AccountView rejectAccount(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID accountId, @Valid @RequestBody(required = false) VerifyRequest body) {
        return accounts.adminVerify(p.userId(), accountId, false, body == null ? null : body.notes());
    }

    // refunds
    @GetMapping("/ticket-refunds/manual")
    public Map<String, List<ManualRefundView>> manualRefunds(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return Map.of("items", refunds.manualPayoutQueue(p.userId()));
    }

    /** The buyer was paid back outside the provider (no refund API, e.g. ArifPay); records the reference. */
    @PostMapping("/ticket-refunds/{refundId}/complete-manually")
    public RefundView completeManualRefund(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID refundId, @Valid @RequestBody CompleteRequest body) {
        return refunds.completeManually(p.userId(), refundId, body.transferReference());
    }

    @PostMapping("/ticket-refunds")
    public ResponseEntity<Map<String, List<RefundView>>> overrideRefund(
            @AuthenticationPrincipal DiasporumUserPrincipal p,
            @Valid @RequestBody OverrideRefundRequest body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("items",
                refunds.createByAdmin(p.userId(), body.orderId(), body.ticketIds(), body.reason())));
    }
}
