package com.diasporum.backend.messaging;

import java.util.UUID;

/**
 * Public API of the messaging module: create/reuse direct conversations (incl.
 * context types) and query participant access. Other modules call this
 * interface only — never messaging internals or tables.
 *
 * <p>Methods are added as use cases land; consumers depend on this
 * interface so implementations stay swappable and internals encapsulated.
 */
public interface MessagingApi {

    /**
     * Creates or reuses the canonical GENERAL conversation between two
     * personal users and forces it to ACCEPTED. For internal module flows
     * where mutual consent has already been established — privacy/message-request evaluation is
     * deliberately bypassed by the caller's own policy. Reuses an existing
     * conversation including a previously REQUESTED/DECLINED one.
     */
    UUID ensureAcceptedGeneralConversation(UUID userAId, UUID userBId);

    /**
     * Creates or returns the dating thread of a match. It is separate from any
     * personal thread of the same two members, and shows them to each other only
     * as {@link MatchIdentityProvider} allows.
     */
    UUID ensureMatchConversation(UUID userAId, UUID userBId, UUID matchId);

    /** Returns the dating thread of a match, if one exists. */
    java.util.Optional<UUID> conversationIdForMatch(UUID matchId);

    /**
     * Creates or reuses the conversation for {@code contextType}/{@code contextId}
     * between the acting endpoint and the recipient endpoint. The acting
     * endpoint is {@code actorUserId} personally, or
     * {@code actingBusinessAccountId} when the user acts as an authorized
     * active member of that business. Exactly one of
     * {@code recipientUserId}/{@code recipientBusinessAccountId} identifies
     * the other side; for {@code COMMUNITY_HELP_POST} both may be null — the
     * post author is resolved from the feed module.
     *
     * <p>Context conversations start ACCEPTED (schema invariant). The same
     * participant/context uniqueness applies: repeated opens reuse the
     * thread, different resources get separate threads.
     */
    UUID ensureContextConversation(UUID actorUserId,
            UUID actingBusinessAccountId, String contextType, UUID contextId,
            UUID recipientUserId, UUID recipientBusinessAccountId);

    /**
     * Whether {@code viewerUserId} currently belongs to a participant side of
     * the conversation — personally, or as an active accepted member of a
     * participating Business Account. Re-evaluated on every call, so business
     * membership changes take effect immediately.
     */
    boolean canAccess(UUID viewerUserId, UUID conversationId);

    /**
     * Counts context conversations started since {@code since} for a resource
     * (e.g. {@code BUSINESS_PROFILE} inquiries for business performance
     * metrics). Read-only aggregate — no message contents are exposed.
     */
    long countContextConversations(String contextType, UUID contextId,
            java.time.Instant since);

    /**
     * Context conversations started in [{@code from}, {@code to}) about any of {@code contextIds},
     * per calendar day of {@code zone}; days without one are left out. Read-only aggregate.
     */
    java.util.Map<java.time.LocalDate, Long> countContextConversationsByDay(String contextType,
            java.util.Collection<UUID> contextIds, java.time.Instant from, java.time.Instant to,
            java.time.ZoneId zone);

    /**
     * Whether personal user {@code actorUserId} could reach personal user
     * {@code targetUserId} by direct message today, under the target's DM privacy
     * ({@code dm_permission} / {@code allow_message_requests}): straight into a thread
     * ({@code directAllowed}) or as a message request ({@code requestAllowed}). Privacy
     * only: blocks, account status and moderation restrictions are the caller's checks.
     */
    DmReach dmReach(UUID actorUserId, UUID targetUserId);

    /**
     * Personal users {@code userId} has an accepted personal conversation with, most
     * recent activity first, at most {@code limit}. Dating chats and business sides are
     * left out, and so is anyone blocked with {@code userId} in either direction.
     */
    java.util.List<UUID> recentConversationPartnerIds(UUID userId, int limit);

    record DmReach(boolean directAllowed, boolean requestAllowed) {
    }

    /**
     * Domain event: a direct message was sent (published once per new message, synchronously
     * inside the sending transaction; dating chats are never published). The sender is
     * {@code senderUserId} personally, or the acting staff member of
     * {@code senderBusinessAccountId}; the recipient side is a personal user, or a Business
     * Account ({@code recipientBusinessAccountId} non-null) represented by
     * {@code recipientUserId}. Metadata only: never the message body.
     */
    record DirectMessageSentEvent(UUID conversationId, UUID messageId, UUID senderUserId,
            UUID senderBusinessAccountId, UUID recipientUserId, UUID recipientBusinessAccountId,
            String contextType, UUID contextId) {
    }
}
