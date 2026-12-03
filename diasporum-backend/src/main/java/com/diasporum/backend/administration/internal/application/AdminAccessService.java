package com.diasporum.backend.administration.internal.application;

import com.diasporum.backend.identity.IdentityApi;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Admin-console access probe. Admin clients call it before rendering any console page; every
 * {@code /api/v1/admin/**} handler still enforces its own role check, so this is a UX gate,
 * not the authority.
 */
@Service
public class AdminAccessService {

    private static final String ACTIVE_GLOBAL_ROLES = "SELECT role_key FROM global_user_roles"
            + " WHERE user_id=? AND scope_type='GLOBAL' AND revoked_at IS NULL ORDER BY role_key";

    private final JdbcTemplate jdbc;
    private final IdentityApi identity;

    public AdminAccessService(JdbcTemplate jdbc, IdentityApi identity) {
        this.jdbc = jdbc;
        this.identity = identity;
    }

    /** The console identity of a platform admin; displayName is null until onboarding completes. */
    public record AdminAccessView(UUID userId, String email, String displayName, List<String> roles) {
    }

    @Transactional(readOnly = true)
    public AdminAccessView access(UUID actor, String email) {
        List<String> roles = jdbc.queryForList(ACTIVE_GLOBAL_ROLES, String.class, actor);
        if (!roles.contains("PLATFORM_ADMIN")) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "PLATFORM_ADMIN_REQUIRED");
        }
        String displayName = identity.profileSummary(actor).map(IdentityApi.ProfileSummary::displayName)
                .orElse(null);
        return new AdminAccessView(actor, email, displayName, roles);
    }
}
