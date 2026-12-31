package com.diasporum.backend.moderation;

import java.util.UUID;

/**
 * Shared report intake. Callers authorize access to the target first.
 * Duplicate active reports map to HTTP 409.
 */
public interface ModerationApi {

    UUID report(UUID reporterUserId, String targetType, UUID targetId,
            UUID countryId, UUID communityId, String reason, String details);

    /**
     * Create one OPEN report from a validated command; duplicate active
     * reports map to HTTP 409.
     */
    UUID createReport(CreateReportCommand command);

    /**
     * True while {@code reporterUserId} has an OPEN report on the target: lets a caller
     * that files a report as a side effect of another action skip the duplicate instead
     * of failing its own transaction with HTTP 409.
     */
    boolean hasOpenReport(UUID reporterUserId, String targetType, UUID targetId);

    /**
     * True while the user has an active, unrevoked moderation MUTE/BAN covering
     * {@code scope} ({@code POSTING}, {@code CHAT}, {@code DIRECT_MESSAGES},
     * {@code VOICE}) — either for that scope or {@code ALL} — applied globally
     * or to {@code communityId}; a null {@code communityId} (no community
     * context, e.g. direct messages) fails closed and matches a restriction in
     * any community. The single read path for restrictions, so every
     * module enforces moderator decisions identically.
     */
    boolean isRestricted(UUID userId, String scope, UUID communityId);

    record CreateReportCommand(UUID reporterId, UUID countryId, UUID communityId,
            String targetType, UUID targetId, String reason, String details) {
    }
}
