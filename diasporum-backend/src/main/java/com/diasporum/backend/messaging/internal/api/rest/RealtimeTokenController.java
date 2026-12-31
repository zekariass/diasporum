package com.diasporum.backend.messaging.internal.api.rest;

import com.diasporum.backend.messaging.internal.realtime.RealtimeTokenService;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Realtime connection endpoint: returns a short-lived Centrifugo connection
 * token that subscribes the caller to their own {@code user:{id}} channel.
 * No request parameters: clients can never choose channels.
 */
@RestController
@RequestMapping("/api/v1/realtime")
public class RealtimeTokenController {

    private final RealtimeTokenService service;

    public RealtimeTokenController(RealtimeTokenService service) {
        this.service = service;
    }

    /**
     * {@code {"token": "<JWT>", "url": "<websocket url>", "expiresAt": "<ISO-8601>"}};
     * the client SDK calls this again to refresh before {@code expiresAt}.
     */
    @PostMapping("/token")
    public Map<String, Object> token(
            @AuthenticationPrincipal DiasporumUserPrincipal principal) {
        var t = service.connectionToken(principal.userId());
        return Map.of("token", t.token(), "url", t.url(),
                "expiresAt", t.expiresAt().toString());
    }
}
