package com.diasporum.backend.messaging.internal.api.rest;

import com.diasporum.backend.messaging.internal.api.rest.Requests.CreateConversationRequest;
import com.diasporum.backend.messaging.internal.api.rest.Requests.MarkReadRequest;
import com.diasporum.backend.messaging.internal.api.rest.Requests.MuteRequest;
import com.diasporum.backend.messaging.internal.application.ConversationMatchProjection;
import com.diasporum.backend.messaging.internal.application.MessagingService;
import com.diasporum.backend.messaging.internal.application.MessagingService.ConversationView;
import com.diasporum.backend.messaging.internal.application.MessagingService.CreateConversationCommand;
import com.diasporum.backend.messaging.internal.application.MessagingService.UnreadCountView;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import jakarta.validation.Valid;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Direct-conversation endpoints — actor is always resolved from the JWT;
 * participant/business ids in the body are re-validated server-side.
 */
@RestController
@RequestMapping("/api/v1/conversations")
public class DirectConversationController {

    private final MessagingService service;
    private final ConversationMatchProjection matches;

    public DirectConversationController(MessagingService service,
            ConversationMatchProjection matches) {
        this.service = service;
        this.matches = matches;
    }

    /** Create or reuse a conversation (GENERAL request/direct or context). */
    @PostMapping
    public ConversationResponse create(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @Valid @RequestBody CreateConversationRequest req) {
        ConversationView value = service.createConversation(principal.userId(),
                new CreateConversationCommand(req.contextType(), req.contextId(),
                        req.recipientUserId(), req.recipientBusinessAccountId(),
                        req.actingBusinessAccountId(), req.initialMessage(),
                        req.clientMessageId()));
        return ConversationResponse.from(value, matches.isMatched(value.id()));
    }

    /**
     * Inbox page — keyset cursor on (last activity, id).
     * {@code businessAccountId} scopes the list to that business's inbox;
     * requires messaging-capable membership (404 otherwise).
     * {@code mailbox} narrows the list to derived mailboxes (CSV — e.g.
     * {@code DATING} or {@code DIRECT,COMMUNITY}); {@code excludeMailbox}
     * drops mailboxes from the full inbox (e.g. {@code DATING} so dating
     * chats stay out of the main Messages tab). {@code section}
     * ({@code SOCIAL} or {@code MARKETPLACE}) narrows to one inbox tab; it
     * combines with the mailbox params.
     */
    @GetMapping
    public ConversationResponse.Page conversations(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "false") boolean archived,
            @RequestParam(required = false) UUID businessAccountId,
            @RequestParam(required = false) String mailbox,
            @RequestParam(required = false) String excludeMailbox,
            @RequestParam(required = false) String section) {
        var page = service.conversations(principal.userId(), cursor, size,
                archived, businessAccountId,
                MessagingService.MailboxFilter.of(mailbox, excludeMailbox,
                        section));
        var ids = page.items().stream().map(ConversationView::id).toList();
        var matched = matches.matchedFor(ids);
        return new ConversationResponse.Page(page.items().stream()
                .map(value -> ConversationResponse.from(value,
                        matched.getOrDefault(value.id(), false)))
                .toList(), page.nextCursor());
    }

    /**
     * Aggregate unread: unread messages + incoming pending requests.
     * {@code mailbox}/{@code excludeMailbox} scope the count to a mailbox —
     * per-section badges count their own mailboxes only; {@code section}
     * gives the per-tab (SOCIAL / MARKETPLACE) counts.
     */
    @GetMapping("/unread-count")
    public UnreadCountView unreadCount(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam(required = false) String mailbox,
            @RequestParam(required = false) String excludeMailbox,
            @RequestParam(required = false) String section) {
        return service.unreadCount(principal.userId(),
                MessagingService.MailboxFilter.of(mailbox, excludeMailbox,
                        section));
    }

    /** Conversation detail with both participant side identities. */
    @GetMapping("/{id}")
    public Map<String, Object> conversation(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID id) {
        var detail = service.conversationDetail(principal.userId(), id);
        var value = (ConversationView) detail.get("conversation");
        return ConversationResponse.detail(value, matches.isMatched(id),
                detail.get("participants"), detail.get("context"));
    }

    /** Advance the caller's read cursor (monotonic, clamped at last seq). */
    @PostMapping("/{id}/read")
    public Map<String, Object> markRead(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID id,
            @RequestBody(required = false) MarkReadRequest req) {
        return service.markRead(principal.userId(), id,
                req == null ? null : req.lastReadSeq());
    }

    @PostMapping("/{id}/archive")
    public void archive(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID id) {
        service.setArchived(principal.userId(), id, true);
    }

    @DeleteMapping("/{id}/archive")
    public void unarchive(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID id) {
        service.setArchived(principal.userId(), id, false);
    }

    /** Mute for {@code minutes} (POST), or clear the mute (DELETE). */
    @PostMapping("/{id}/mute")
    public void mute(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID id,
            @RequestBody(required = false) MuteRequest req) {
        service.setMuted(principal.userId(), id,
                req == null ? null : req.minutes());
    }

    @DeleteMapping("/{id}/mute")
    public void unmute(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID id) {
        service.setMuted(principal.userId(), id, null);
    }
}
