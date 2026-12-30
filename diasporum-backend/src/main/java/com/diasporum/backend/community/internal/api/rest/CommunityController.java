package com.diasporum.backend.community.internal.api.rest;

import com.diasporum.backend.billing.BillingApi.ActionEligibility;
import com.diasporum.backend.community.CommunityApi.MembershipView;
import com.diasporum.backend.community.internal.application.CommunityAccessPolicyService;
import com.diasporum.backend.community.internal.application.CommunityAccessPolicyService.MyAccessView;
import com.diasporum.backend.community.internal.application.CommunityOverviewService;
import com.diasporum.backend.community.internal.application.CommunityPulseService;
import com.diasporum.backend.community.internal.application.CommunityPulseService.CommunityPulse;
import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.identity.IdentityApi;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Community membership + active-context endpoints. The actor is always the
 * JWT-resolved internal profile; path ids are targets only.
 * Catalogue browsing stays under {@code /api/v1/taxonomy/communities}.
 */
@RestController
@RequestMapping("/api/v1")
public class CommunityController {

    private static final int DEFAULT_PAGE_SIZE = 20;
    private static final int MAX_PAGE_SIZE = 100;

    private final IdentityApi identity;
    private final CommunityService service;
    private final CommunityAccessPolicyService accessPolicy;
    private final CommunityPulseService pulseService;
    private final CommunityOverviewService overviewService;

    public CommunityController(IdentityApi identity, CommunityService service,
            CommunityAccessPolicyService accessPolicy,
            CommunityPulseService pulseService, CommunityOverviewService overviewService) {
        this.identity = identity;
        this.service = service;
        this.accessPolicy = accessPolicy;
        this.pulseService = pulseService;
        this.overviewService = overviewService;
    }

    private UUID me(DiasporumUserPrincipal principal) {
        return identity.findByExternalId("https://accounts.google.com", principal.userId().toString())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "PROFILE_NOT_PROVISIONED"))
                .profileId();
    }

    private static int size(int s) {
        return s <= 0 ? DEFAULT_PAGE_SIZE : Math.min(s, MAX_PAGE_SIZE);
    }

    // ---- my context ----

    @GetMapping("/me/communities")
    public Map<String, Object> myCommunities(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return Map.of("items", service.membershipsOf(principal.userId()));
    }

    @GetMapping("/me/communities/available")
    public Map<String, Object> available(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        UUID me = principal.userId();
        return Map.of("items", service.availableCommunities(me));
    }

    @GetMapping("/me/communities/{communityId}")
    public MembershipView myMembership(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID communityId) {
        return service.membershipOf(principal.userId(), communityId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "MEMBERSHIP_NOT_FOUND"));
    }

    @GetMapping("/me/active-community")
    public Map<String, Object> active(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        var out = new java.util.HashMap<String, Object>();
        out.put("communityId", service.activeCommunityId(principal.userId()).orElse(null));
        return out;
    }

    @PutMapping("/me/active-community")
    public Map<String, Object> setActive(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestBody Map<String, Object> body) {
        var raw = body.get("communityId");
        UUID id = raw == null ? null : UUID.fromString(raw.toString());
        if (id != null) {
            // Only gate when membership already resolves ACTIVE; otherwise
            // defer to setActiveCommunity's own NOT_A_MEMBER/origin checks.
            service.membershipOf(principal.userId(), id)
                    .filter(m -> "ACTIVE".equals(m.status()))
                    .ifPresent(m -> accessPolicy.requireActivatable(principal.userId(),
                            accessPolicy.context(principal.userId(), id)));
        }
        service.setActiveCommunity(principal.userId(), id);
        return Map.of("communityId", id == null ? "" : id.toString());
    }

    @GetMapping("/communities/my-access")
    public MyAccessView myAccess(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return accessPolicy.myAccess(principal.userId());
    }

    @GetMapping("/me/community-actions/{actionKey}/eligibility")
    public ActionEligibility actionEligibility(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable String actionKey) {
        return accessPolicy.actionEligibility(principal.userId(), actionKey);
    }

    // ---- onboarding: preview + complete ----

    /** Returns the community the user will automatically join, derived from
     * their origin + current country. Does NOT create membership. */
    @GetMapping("/me/community-preview")
    public Map<String, Object> communityPreview(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        var p = service.communityPreview(principal.userId());
        return Map.of(
                "community", p.community(),
                "originCountry", p.originCountry(),
                "destinationCountry", p.destinationCountry());
    }

    /** Completes onboarding: creates the auto-assigned membership and sets
     * default + active community. Idempotent. */
    @PostMapping("/me/onboarding/complete")
    public Map<String, Object> completeOnboarding(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        var r = service.completeOnboarding(principal.userId());
        return Map.of(
                "membership", r.membership(),
                "community", r.community());
    }

    // ---- membership lifecycle ----

    @PostMapping("/communities/{communityId}/join")
    public MembershipView join(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID communityId) {
        return service.join(principal.userId(), communityId);
    }

    @GetMapping("/communities/{communityId}/membership")
    public MembershipView membership(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID communityId) {
        return service.membershipOf(principal.userId(), communityId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "MEMBERSHIP_NOT_FOUND"));
    }

    @DeleteMapping("/communities/{communityId}/membership")
    public void leave(@AuthenticationPrincipal DiasporumUserPrincipal principal, @PathVariable UUID communityId) {
        service.leave(principal.userId(), communityId);
    }

    // ---- cards and community page ----

    /** Size, countries and followed members (joined communities only) of up to 50 communities. */
    @GetMapping("/communities/overview")
    public Map<String, Object> overview(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam List<UUID> ids) {
        return Map.of("items", overviewService.overviews(principal.userId(), ids));
    }

    // ---- members ----

    /** Members in joining order or, with {@code q}, those matching a search. */
    @GetMapping("/communities/{communityId}/members")
    public Map<String, Object> members(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID communityId,
            @RequestParam(required = false) String q,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int s) {
        UUID me = principal.userId();
        if (q != null && !q.isBlank()) {
            var found = service.searchMembers(me, communityId, q, Math.max(0, page), size(s));
            return Map.of("items", profilesInOrder(found.userIds()), "total", found.total(),
                    "page", page, "size", size(s));
        }
        var members = service.members(me, communityId, page, size(s));
        var hidden = service.hiddenMembers(me, members);
        var visible = members.stream()
                .filter(m -> !hidden.contains(m.userId())).toList();
        return Map.of("items", profilesInOrder(
                        visible.stream().map(MembershipView::userId).toList()),
                "total", service.activeMemberCount(communityId),
                "page", page, "size", size(s));
    }

    /** profileSummaries does not keep the order it was asked in. */
    private List<IdentityApi.ProfileSummary> profilesInOrder(List<UUID> ids) {
        return identity.profileSummaries(ids).stream()
                .sorted(java.util.Comparator.comparingInt(p -> ids.indexOf(p.id())))
                .toList();
    }

    @GetMapping("/communities/{communityId}/members/{userId}")
    public MembershipView member(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID communityId, @PathVariable UUID userId) {
        // Asking about someone else is reading the member list one name at a time.
        if (!principal.userId().equals(userId)) {
            service.requireMemberList(principal.userId(), communityId);
        }
        return service.membershipOf(userId, communityId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "MEMBERSHIP_NOT_FOUND"));
    }

    /** Aggregated feed "pulse" card — members only (same gate as members()).
     *  {@code exclude} lists the ids the card is already showing, so a refresh
     *  suggests other members first. */
    @GetMapping("/communities/{communityId}/pulse")
    public CommunityPulse pulse(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID communityId,
            @RequestParam(required = false) java.util.Set<UUID> exclude) {
        return pulseService.pulse(principal.userId(), communityId,
                exclude == null ? java.util.Set.of() : exclude);
    }

    // ---- admin ----

    @DeleteMapping("/communities/{communityId}/members/{userId}")
    public void removeMember(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID communityId, @PathVariable UUID userId) {
        service.removeMember(principal.userId(), communityId, userId);
    }

    @PostMapping("/communities/{communityId}/members/{userId}/role")
    public MembershipView changeRole(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID communityId, @PathVariable UUID userId,
            @RequestBody Map<String, Object> body) {
        var role = body.get("role");
        if (role == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "ROLE_REQUIRED");
        }
        return service.changeRole(principal.userId(), communityId, userId, role.toString());
    }
}
