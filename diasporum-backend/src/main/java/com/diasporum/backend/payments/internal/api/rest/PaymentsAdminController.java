package com.diasporum.backend.payments.internal.api.rest;

import com.diasporum.backend.payments.internal.application.PaymentsAdminService;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService.CapabilityInput;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService.CollectionRouteInput;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService.PayoutRouteInput;
import com.diasporum.backend.payments.internal.application.PaymentsAdminService.ProviderAccountInput;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Platform-admin payments configuration. Every handler checks PLATFORM_ADMIN in the service and
 * every mutation is audited. Activation endpoints are separate from create endpoints so that a
 * route, corridor or account always exists (inactive) before it is approved and switched on.
 */
@RestController
@RequestMapping("/api/v1/admin/payments")
public class PaymentsAdminController {
    private final PaymentsAdminService admin;

    public PaymentsAdminController(PaymentsAdminService admin) {
        this.admin = admin;
    }

    public record ActiveRequest(boolean active, String reason) {
    }

    public record SettlementCurrenciesRequest(List<String> currencies) {
    }

    public record ApprovalRequest(String complianceReference) {
    }

    public record StatusRequest(String status, String reason) {
    }

    public record ProviderUpdate(Boolean active, String operationalStatus, String note, Map<String, Object> config) {
    }

    public record CorridorRequest(UUID marketCountryId, UUID payeeCountryId, String transactionCurrency,
            String settlementCurrency, String notes) {
    }

    public record FundingRouteRequest(UUID collectionAccountId, UUID payoutAccountId, String currencyCode,
            String fundingMechanism, String notes) {
    }

    // providers & capabilities
    @GetMapping("/providers")
    public List<Map<String, Object>> providers(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return admin.providers(p.userId());
    }

    @PutMapping("/providers/{providerKey}")
    public Map<String, Object> updateProvider(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable String providerKey, @RequestBody ProviderUpdate body) {
        return admin.updateProvider(p.userId(), providerKey, body.active(), body.operationalStatus(), body.note(),
                body.config());
    }

    @GetMapping("/capabilities")
    public List<Map<String, Object>> capabilities(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String providerKey, @RequestParam(required = false) UUID countryId) {
        return admin.capabilities(p.userId(), providerKey, countryId);
    }

    @PutMapping("/capabilities")
    public Map<String, Object> upsertCapability(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody CapabilityInput body) {
        return admin.upsertCapability(p.userId(), body);
    }

    @PostMapping("/capabilities/{id}/enabled")
    public Map<String, Object> enableCapability(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestBody ActiveRequest body) {
        return admin.setCapabilityEnabled(p.userId(), id, body.active(), body.reason());
    }

    @GetMapping("/capabilities/{id}/history")
    public List<Map<String, Object>> capabilityHistory(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id) {
        return admin.capabilityHistory(p.userId(), id);
    }

    // provider accounts
    @GetMapping("/provider-accounts")
    public List<Map<String, Object>> providerAccounts(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return admin.providerAccounts(p.userId());
    }

    @PostMapping("/provider-accounts")
    public Map<String, Object> createProviderAccount(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody ProviderAccountInput body) {
        return admin.createProviderAccount(p.userId(), body);
    }

    @PostMapping("/provider-accounts/{id}/approve")
    public Map<String, Object> approveProviderAccount(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody ApprovalRequest body) {
        return admin.approveProviderAccount(p.userId(), id, body.complianceReference());
    }

    @PostMapping("/provider-accounts/{id}/settlement-currencies")
    public Map<String, Object> providerAccountSettlementCurrencies(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody SettlementCurrenciesRequest body) {
        return admin.setSettlementCurrencies(p.userId(), id, body.currencies());
    }

    @PostMapping("/provider-accounts/{id}/status")
    public Map<String, Object> providerAccountStatus(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody StatusRequest body) {
        return admin.setProviderAccountStatus(p.userId(), id, body.status(), body.reason());
    }

    // routes
    @GetMapping("/collection-routes")
    public List<Map<String, Object>> collectionRoutes(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) UUID marketCountryId) {
        return admin.collectionRoutes(p.userId(), marketCountryId);
    }

    @PostMapping("/collection-routes")
    public Map<String, Object> createCollectionRoute(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody CollectionRouteInput body) {
        return admin.createCollectionRoute(p.userId(), body);
    }

    @PostMapping("/collection-routes/{id}/active")
    public Map<String, Object> collectionRouteActive(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody ActiveRequest body) {
        return admin.setCollectionRouteActive(p.userId(), id, body.active(), body.reason());
    }

    @GetMapping("/payout-routes")
    public List<Map<String, Object>> payoutRoutes(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) UUID payeeCountryId) {
        return admin.payoutRoutes(p.userId(), payeeCountryId);
    }

    @PostMapping("/payout-routes")
    public Map<String, Object> createPayoutRoute(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody PayoutRouteInput body) {
        return admin.createPayoutRoute(p.userId(), body);
    }

    @PostMapping("/payout-routes/{id}/active")
    public Map<String, Object> payoutRouteActive(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody ActiveRequest body) {
        return admin.setPayoutRouteActive(p.userId(), id, body.active(), body.reason());
    }

    // corridors & settlement funding
    @GetMapping("/corridors")
    public List<Map<String, Object>> corridors(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return admin.corridors(p.userId());
    }

    @PostMapping("/corridors")
    public Map<String, Object> createCorridor(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody CorridorRequest body) {
        return admin.createCorridor(p.userId(), body.marketCountryId(), body.payeeCountryId(), body.transactionCurrency(),
                body.settlementCurrency(), body.notes());
    }

    @PostMapping("/corridors/{id}/approve")
    public Map<String, Object> approveCorridor(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestBody ApprovalRequest body) {
        return admin.approveCorridor(p.userId(), id, body.complianceReference());
    }

    @PostMapping("/corridors/{id}/active")
    public Map<String, Object> corridorActive(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestBody ActiveRequest body) {
        return admin.setCorridorActive(p.userId(), id, body.active());
    }

    @GetMapping("/funding-routes")
    public List<Map<String, Object>> fundingRoutes(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return admin.fundingRoutes(p.userId());
    }

    @PostMapping("/funding-routes")
    public Map<String, Object> createFundingRoute(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody FundingRouteRequest body) {
        return admin.createFundingRoute(p.userId(), body.collectionAccountId(), body.payoutAccountId(),
                body.currencyCode(), body.fundingMechanism(), body.notes());
    }

    @PostMapping("/funding-routes/{id}/approve")
    public Map<String, Object> approveFundingRoute(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody ApprovalRequest body) {
        return admin.approveFundingRoute(p.userId(), id, body.complianceReference());
    }

    @PostMapping("/funding-routes/{id}/active")
    public Map<String, Object> fundingRouteActive(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody ActiveRequest body) {
        return admin.setFundingRouteActive(p.userId(), id, body.active());
    }

    // payee payout accounts & payouts
    @GetMapping("/payee-accounts")
    public List<Map<String, Object>> payeeAccounts(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String status) {
        return admin.payeeAccounts(p.userId(), status);
    }

    @GetMapping("/payee-accounts/{id}/events")
    public List<Map<String, Object>> payeeAccountEvents(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id) {
        return admin.payeeAccountEvents(p.userId(), id);
    }

    @PostMapping("/payee-accounts/{id}/status")
    public Map<String, Object> payeeAccountStatus(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody StatusRequest body) {
        return admin.setPayeeAccountStatus(p.userId(), id, body.status(), body.reason());
    }

    /** Manual-rail bank / mobile-money details in clear (audited; never shown to sellers). */
    @GetMapping("/payee-accounts/{id}/manual-details")
    public Map<String, Object> manualPayoutDetails(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id) {
        return admin.manualPayoutDetails(p.userId(), id);
    }

    @GetMapping("/payouts")
    public List<Map<String, Object>> payouts(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String status) {
        return admin.payouts(p.userId(), status);
    }
}
