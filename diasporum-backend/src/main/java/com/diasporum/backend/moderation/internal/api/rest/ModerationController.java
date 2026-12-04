package com.diasporum.backend.moderation.internal.api.rest;

import com.diasporum.backend.moderation.internal.application.ModerationQueueService;
import com.diasporum.backend.moderation.internal.application.ModerationQueueService.ActionCommand;
import com.diasporum.backend.moderation.internal.application.ModerationQueueService.ReportView;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Report queue for platform admins (all) and community moderators (their community). */
@RestController
@RequestMapping("/api/v1/moderation")
public class ModerationController {

    private final ModerationQueueService queue;

    public ModerationController(ModerationQueueService queue) {
        this.queue = queue;
    }

    @GetMapping("/reports")
    public Map<String, List<ReportView>> reports(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) UUID communityId, @RequestParam(required = false) String status) {
        return Map.of("items", queue.queue(p.userId(), communityId, status));
    }

    @PostMapping("/reports/{reportId}/actions")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void act(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID reportId,
            @RequestBody ActionCommand body) {
        queue.act(p.userId(), reportId, body);
    }
}
