package com.diasporum.backend.ads.internal.api.rest;

import com.diasporum.backend.ads.AdsApi;
import com.diasporum.backend.ads.internal.application.AdDeliveryService;
import com.diasporum.backend.ads.internal.application.AdNetworkFillService;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Client-facing delivery: sponsored slots for a placement, impression/click
 * reporting and the viewer's personalised-ads preference.
 */
@RestController
public class AdDeliveryController {
    private final AdDeliveryService delivery;

    public AdDeliveryController(AdDeliveryService delivery) {
        this.delivery = delivery;
    }

    public record PreferencesRequest(boolean interestTargeting) {
    }

    /**
     * {@code items} are members' ads. {@code networkFill}, present only when some of the
     * requested slots may be filled by an ad network, says which network and how many;
     * app versions that predate it ignore the field.
     */
    @GetMapping("/api/v1/ads/serve")
    public Map<String, Object> serve(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam String placement, @RequestParam(required = false) UUID communityId,
            @RequestParam(defaultValue = "1") int limit) {
        AdDeliveryService.Serve serve = delivery.serve(p.userId(), placement, communityId, limit);
        if (serve.networkSlots() == 0) return Map.of("items", serve.items());
        return Map.of("items", serve.items(), "networkFill",
                Map.of("provider", AdNetworkFillService.PROVIDER, "slots", serve.networkSlots()));
    }

    @PostMapping("/api/v1/ads/impressions")
    public Map<String, Boolean> impression(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody AdsApi.DeliveryRef body) {
        // Whether the event was billed is not disclosed to clients.
        return Map.of("counted", delivery.recordImpression(p.userId(), body).counted());
    }

    @PostMapping("/api/v1/ads/clicks")
    public Map<String, Boolean> click(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody AdsApi.DeliveryRef body) {
        return Map.of("counted", delivery.recordClick(p.userId(), body).counted());
    }

    @GetMapping("/api/v1/me/ad-preferences")
    public Map<String, Boolean> preferences(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return Map.of("interestTargeting", delivery.interestTargetingOptIn(p.userId()));
    }

    @PutMapping("/api/v1/me/ad-preferences")
    public Map<String, Boolean> setPreferences(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody PreferencesRequest body) {
        return Map.of("interestTargeting", delivery.setInterestTargetingOptIn(p.userId(), body.interestTargeting()));
    }
}
