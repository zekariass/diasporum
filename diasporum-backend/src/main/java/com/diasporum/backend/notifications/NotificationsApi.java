package com.diasporum.backend.notifications;

import java.util.UUID;

/** Public durable in-app notification boundary for consumer modules. */
public interface NotificationsApi {

    /** Creates a deduplicated notification from a consumer-module command. */
    void create(NotificationCommand command);

    /** Creates a deduplicated notification and its existing outbox work atomically. */
    void notify(UUID recipientUserId, String type, String title, String body,
            String targetType, UUID targetId, String dedupeKey);

    /**
     * A dating like. Eligibility, compatibility and block checks run against the
     * real {@code likerUserId}, but the stored and delivered target is
     * {@code likerHandle} — the recipient's pseudonym for the liker — so the
     * notification never reveals who liked them before a match.
     */
    void notifyMatchmakingLike(UUID recipientUserId, UUID likerUserId, UUID likerHandle,
            String title, String body, String dedupeKey);

    /**
     * Social notification caused by {@code actorUserId} (follow, comment,
     * reaction, message). Never created for oneself or across a block in
     * either direction, and later hidden from the inbox if a block appears.
     */
    void notifyFrom(UUID actorUserId, UUID recipientUserId, String type, String title,
            String body, String targetType, UUID targetId, String dedupeKey);

    /**
     * Marks every unread notification of {@code recipientUserId} that points
     * at {@code targetType}/{@code targetId} as read — e.g. messaging clears a
     * conversation's DM notifications once the recipient has read the thread.
     */
    void markTargetRead(UUID recipientUserId, String targetType, UUID targetId);

    /**
     * Deactivates every active push device of {@code userId} (sign-out
     * everywhere), so no install keeps receiving that account's pushes.
     */
    void deactivateAllDevices(UUID userId);

    record NotificationCommand(UUID recipientUserId, String type, String title,
            String body, String targetType, UUID targetId, String dedupeKey) {
    }
}
