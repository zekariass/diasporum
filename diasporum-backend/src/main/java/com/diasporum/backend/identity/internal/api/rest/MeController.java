package com.diasporum.backend.identity.internal.api.rest;

import com.diasporum.backend.identity.IdentityApi;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * /me endpoint — returns the current authenticated user's profile.
 * Uses IdentityApi.profileSummary — profiles.id == users.id, so no separate lookup needed.
 */
@RestController
@RequestMapping("/api/v1")
public class MeController {

    private final IdentityApi identity;
    private final com.diasporum.backend.identity.internal.application.AccountDeletionService deletion;

    public MeController(IdentityApi identity,
            com.diasporum.backend.identity.internal.application.AccountDeletionService deletion) {
        this.identity = identity;
        this.deletion = deletion;
    }

    public record AccountDeletionRequest(String confirmation) {}

    /**
     * Requests permanent deletion. Every session is signed out immediately; the account is
     * erased after the grace period unless its owner signs in again before then.
     */
    @org.springframework.web.bind.annotation.PostMapping("/me/account-deletion")
    public ResponseEntity<com.diasporum.backend.identity.internal.application.AccountDeletionService.DeletionRequested>
            requestDeletion(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @org.springframework.web.bind.annotation.RequestBody AccountDeletionRequest body) {
        return ResponseEntity.accepted().body(deletion.request(principal.userId(),
                body == null ? null : body.confirmation()));
    }

    @GetMapping("/me")
    public ResponseEntity<MeResponse> me(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return identity.profileSummary(principal.userId())
            .map(p -> ResponseEntity.ok(new MeResponse(p.id(), p.displayName(),
                    p.accountStatus(), p.profileCompleted())))
            .orElse(ResponseEntity.notFound().build());
    }

    public record MeResponse(java.util.UUID id, String displayName,
            String accountStatus, boolean profileCompleted) {}
}
