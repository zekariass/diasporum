package com.diasporum.backend.community.internal.api.rest;

import com.diasporum.backend.community.internal.application.CommunityHomeService;
import com.diasporum.backend.community.internal.application.CommunityHomeService.MovePreview;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The member's home community: moving it, and waiting for one to open. */
@RestController
@RequestMapping("/api/v1/me")
public class CommunityHomeController {

    private final CommunityHomeService homes;

    public CommunityHomeController(CommunityHomeService homes) {
        this.homes = homes;
    }

    /** What saving these countries would do; omitted ones stay as they are. */
    @GetMapping("/community-move")
    public MovePreview previewMove(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam(required = false) UUID originCountryId,
            @RequestParam(required = false) UUID currentCountryId) {
        return homes.previewMove(principal.userId(), originCountryId, currentCountryId);
    }

    public record StartBody(List<UUID> communityIds, boolean notifyMe) {}

    /** Onboarding for a pair of countries that has no community yet. */
    @PostMapping("/onboarding/read-only")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void startWithoutHome(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestBody StartBody body) {
        homes.startWithoutHome(principal.userId(), body.communityIds(), body.notifyMe());
    }

    @GetMapping("/community-waitlist")
    public Map<String, Object> waitlist(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return Map.of("waiting", homes.isWaiting(principal.userId()));
    }

    @PutMapping("/community-waitlist")
    public Map<String, Object> joinWaitlist(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        homes.joinWaitlist(principal.userId());
        return Map.of("waiting", true);
    }

    @DeleteMapping("/community-waitlist")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void leaveWaitlist(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        homes.leaveWaitlist(principal.userId());
    }
}
