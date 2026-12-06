package com.diasporum.backend.messaging.internal.api.rest;

import com.diasporum.backend.messaging.internal.application.MessagingService.ConversationView;
import com.diasporum.backend.messaging.internal.application.MessagingService.ParticipantView;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * REST projection with the badge derived from the linked match lifecycle.
 *
 * <p>{@code section} (SOCIAL | MARKETPLACE) and {@code marketplaceKind}
 * (SHOP | EVENT | BUSINESS | SERVICE | PROPERTY | VEHICLE | JOB | SPARE_BAG;
 * null for SOCIAL) classify the conversation for the inbox tabs;
 * {@code contextTitle}/{@code contextSubtitle} name the product, event,
 * business, order or post it is about when the list endpoint resolved it. All
 * four are additive - older clients ignore them.
 */
public record ConversationResponse(UUID id, String contextType, UUID contextId,
        String status, boolean matched, ParticipantView self, ParticipantView other,
        long lastMessageSeq, Instant lastMessageAt, String lastMessagePreview,
        long unreadCount, Instant archivedAt, Instant mutedUntil,
        UUID pendingRequestId, String pendingRequestDirection, Instant createdAt,
        String section, String marketplaceKind, String contextTitle,
        String contextSubtitle) {

    static ConversationResponse from(ConversationView value, boolean matched) {
        return new ConversationResponse(value.id(), value.contextType(), value.contextId(),
                value.status(), matched, value.self(), value.other(), value.lastMessageSeq(),
                value.lastMessageAt(), value.lastMessagePreview(), value.unreadCount(),
                value.archivedAt(), value.mutedUntil(), value.pendingRequestId(),
                value.pendingRequestDirection(), value.createdAt(), value.section(),
                value.marketplaceKind(), value.contextTitle(), value.contextSubtitle());
    }

    record Page(List<ConversationResponse> items, String nextCursor) {
    }

    static Map<String, Object> detail(ConversationView value, boolean matched,
            Object participants, Object context) {
        var out = new java.util.LinkedHashMap<String, Object>();
        out.put("conversation", from(value, matched));
        out.put("participants", participants);
        if (context != null) {
            out.put("context", context);
        }
        return out;
    }
}
