package com.diasporum.backend.billing.internal.api.rest;

import com.diasporum.backend.billing.internal.application.StorePurchaseRestoreService;
import com.diasporum.backend.billing.internal.application.StorePurchaseRestoreService.RestoreResult;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** App Store / Google Play purchases (through RevenueCat) for the authenticated caller. */
@RestController
@RequestMapping("/api/v1/me/billing/store-purchases")
public class BillingStorePurchaseController {

    private final StorePurchaseRestoreService restores;

    public BillingStorePurchaseController(StorePurchaseRestoreService restores) {
        this.restores = restores;
    }

    /**
     * "Restore purchases": after the app restored with the store, the backend asks RevenueCat
     * for the caller's entitlement and brings the account in line. Answers {@code RESTORED},
     * {@code NOTHING_TO_RESTORE} or {@code PENDING}, with the subscription as it now stands.
     */
    @PostMapping("/restore")
    public RestoreResult restore(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return restores.restore(principal.userId());
    }
}
