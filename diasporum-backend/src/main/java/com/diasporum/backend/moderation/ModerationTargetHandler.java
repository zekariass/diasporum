package com.diasporum.backend.moderation;

import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Implemented by modules that own reportable content, so the moderation queue can show and act on
 * it without depending on them.
 */
public interface ModerationTargetHandler {

    /** {@code report_target_type} values this handler owns. */
    Set<String> targetTypes();

    Optional<Target> describe(String targetType, UUID targetId);

    /** Whether {@code actor} holds moderation authority in the community. */
    boolean isCommunityModerator(UUID actor, UUID communityId);

    /** Takes the content down (idempotent) and tells its author. */
    void removeContent(String targetType, UUID targetId, String reason);

    record Target(UUID authorId, UUID communityId, UUID countryId, String excerpt, String status) {
    }
}
