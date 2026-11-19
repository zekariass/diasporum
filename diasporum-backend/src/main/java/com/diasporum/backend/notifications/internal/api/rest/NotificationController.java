package com.diasporum.backend.notifications.internal.api.rest;

import com.diasporum.backend.notifications.internal.application.NotificationInboxService;
import com.diasporum.backend.notifications.internal.application.NotificationInboxService.NotificationPage;
import com.diasporum.backend.notifications.internal.application.NotificationInboxService.UnreadCount;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The authenticated user's own in-app notification inbox. */
@RestController
@RequestMapping("/api/v1/notifications")
public class NotificationController {

    private final NotificationInboxService inbox;

    public NotificationController(NotificationInboxService inbox) {
        this.inbox = inbox;
    }

    /** Newest first; keyset {@code cursor}; {@code unreadOnly} filters to unread. */
    @GetMapping
    public NotificationPage list(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "false") boolean unreadOnly) {
        return inbox.inbox(principal.userId(), cursor, size, unreadOnly);
    }

    @GetMapping("/unread-count")
    public UnreadCount unreadCount(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return inbox.unreadCount(principal.userId());
    }

    @PostMapping("/{id}/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void markRead(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID id) {
        inbox.markRead(principal.userId(), id);
    }

    @PostMapping("/read-all")
    public Map<String, Object> markAllRead(
            @AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return Map.of("updated", inbox.markAllRead(principal.userId()));
    }
}
