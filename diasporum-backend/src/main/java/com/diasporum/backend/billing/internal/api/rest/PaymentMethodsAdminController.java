package com.diasporum.backend.billing.internal.api.rest;

import com.diasporum.backend.billing.internal.application.PaymentMethodsAdminService;
import com.diasporum.backend.billing.internal.application.PaymentMethodsAdminService.AccountView;
import com.diasporum.backend.billing.internal.application.PaymentMethodsAdminService.CountryView;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.List;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Which payment methods members get for Premium and ad funds, by country and app platform. */
@RestController
@RequestMapping("/api/v1/admin/billing/payment-methods")
public class PaymentMethodsAdminController {

    private final PaymentMethodsAdminService service;

    public PaymentMethodsAdminController(PaymentMethodsAdminService service) {
        this.service = service;
    }

    public record PlatformsRequest(List<String> platforms) {
    }

    public record AccountsRequest(List<AccountView> accounts) {
    }

    @GetMapping
    public PaymentMethodsAdminService.View view(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return service.view(principal.userId());
    }

    @PutMapping("/{countryId}/platforms")
    public CountryView setPlatforms(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID countryId, @RequestBody PlatformsRequest request) {
        return service.setPlatforms(principal.userId(), countryId, request.platforms());
    }

    @PutMapping("/{countryId}/accounts")
    public CountryView setAccounts(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID countryId, @RequestBody AccountsRequest request) {
        return service.setAccounts(principal.userId(), countryId, request.accounts());
    }
}
