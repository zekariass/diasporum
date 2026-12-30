package com.diasporum.backend.billing.internal.api.rest;

import com.diasporum.backend.billing.internal.application.PlanCatalogService;
import com.diasporum.backend.billing.internal.application.PlanCatalogService.BusinessPlanView;
import com.diasporum.backend.billing.internal.application.PlanCatalogService.MemberBenefits;
import com.diasporum.backend.billing.internal.application.PlanCatalogService.PlanView;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Plan contents: configuration for platform admins, and the member's own benefits. */
@RestController
public class PlanCatalogController {

    private static final String ADMIN = "/api/v1/admin/billing";

    private final PlanCatalogService service;

    public PlanCatalogController(PlanCatalogService service) {
        this.service = service;
    }

    public record PlanUpdate(String displayName, String description, Boolean onSale) {
    }

    public record FeatureUpdate(boolean enabled, Long quantityLimit, String resetPeriod,
            Map<String, Object> settings) {
    }

    public record BusinessPlanUpdate(String planKey, Instant endsAt) {
    }

    @GetMapping("/api/v1/me/billing/benefits")
    public MemberBenefits benefits(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return service.memberBenefits(principal.userId());
    }

    @GetMapping(ADMIN + "/plans")
    public List<PlanView> plans(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return service.plans(principal.userId());
    }

    @PutMapping(ADMIN + "/plans/{planKey}")
    public PlanView updatePlan(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable String planKey, @RequestBody PlanUpdate body) {
        return service.updatePlan(principal.userId(), planKey, body.displayName(), body.description(),
                body.onSale());
    }

    @PutMapping(ADMIN + "/plans/{planKey}/features/{featureKey}")
    public PlanView updateFeature(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable String planKey, @PathVariable String featureKey, @RequestBody FeatureUpdate body) {
        return service.updateFeature(principal.userId(), planKey, featureKey, body.enabled(),
                body.quantityLimit(), body.resetPeriod(), body.settings());
    }

    @GetMapping(ADMIN + "/business-accounts")
    public List<BusinessPlanView> businesses(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam(required = false) String q) {
        return service.businesses(principal.userId(), q);
    }

    @PutMapping(ADMIN + "/business-accounts/{id}/plan")
    public BusinessPlanView setBusinessPlan(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID id, @RequestBody BusinessPlanUpdate body) {
        return service.setBusinessPlan(principal.userId(), id, body.planKey(), body.endsAt());
    }
}
