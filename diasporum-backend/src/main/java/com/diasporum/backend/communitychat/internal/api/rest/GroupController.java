package com.diasporum.backend.communitychat.internal.api.rest;

import com.diasporum.backend.communitychat.internal.application.GroupMessageService;
import com.diasporum.backend.communitychat.internal.application.GroupService;
import com.diasporum.backend.communitychat.internal.application.GroupTypingService;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.AddResult;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.CreateGroupCommand;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.CreateResult;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupCandidate;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupDetail;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupInvite;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupMessage;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupSummary;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MessagePage;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.SeenView;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.SendCommand;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.UpdateGroupCommand;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Private group chats (docs/design/group-chats.md §4). HTTP only: rules live in the services. */
@RestController
@RequestMapping("/api/v1/groups")
public class GroupController {

    private final GroupService groups;
    private final GroupMessageService messages;
    private final GroupTypingService typing;

    public GroupController(GroupService groups, GroupMessageService messages,
            GroupTypingService typing) {
        this.groups = groups;
        this.messages = messages;
        this.typing = typing;
    }

    public record CreateGroupRequest(String name, String description, Boolean membersCanAdd,
            Boolean adminsOnlySend, List<UUID> memberIds) {
    }

    public record UpdateGroupRequest(String name, String description, Boolean membersCanAdd,
            Boolean adminsOnlySend) {
    }

    public record AddMembersRequest(List<UUID> userIds) {
    }

    public record RoleRequest(String role) {
    }

    /** {@code reason} is a report reason code (SPAM when absent); used with {@code report}. */
    public record DeclineRequest(Boolean report, String reason, String details) {
    }

    public record NotificationLevelRequest(String level) {
    }

    public record SendMessageRequest(String body, String clientMessageId, UUID replyToMessageId,
            List<UUID> mentionedUserIds) {
    }

    public record ReadRequest(Long lastReadSeq) {
    }

    public record TypingRequest(boolean typing) {
    }

    public record ReportRequest(String reason, String details) {
    }

    // =================== lists ===================

    @GetMapping
    public List<GroupSummary> list(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return groups.groups(p.userId());
    }

    @GetMapping("/invites")
    public List<GroupInvite> invites(@AuthenticationPrincipal DiasporumUserPrincipal p) {
        return groups.invites(p.userId());
    }

    @GetMapping("/candidates")
    public List<GroupCandidate> candidates(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestParam(required = false) String q, @RequestParam(required = false) UUID groupId,
            @RequestParam(required = false) Integer limit) {
        return groups.candidates(p.userId(), q, groupId, limit);
    }

    // =================== the group ===================

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CreateResult create(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @RequestBody CreateGroupRequest body) {
        return groups.create(p.userId(), new CreateGroupCommand(body.name(), body.description(),
                body.membersCanAdd(), body.adminsOnlySend(), body.memberIds()));
    }

    @GetMapping("/{id}")
    public GroupDetail detail(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id) {
        return groups.detail(p.userId(), id);
    }

    @PatchMapping("/{id}")
    public GroupDetail update(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody UpdateGroupRequest body) {
        return groups.update(p.userId(), id, new UpdateGroupCommand(body.name(), body.description(),
                body.membersCanAdd(), body.adminsOnlySend()));
    }

    @PostMapping("/{id}/members")
    public AddResult addMembers(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody AddMembersRequest body) {
        return groups.addMembers(p.userId(), id, body.userIds());
    }

    @DeleteMapping("/{id}/members/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removeMember(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @PathVariable UUID userId) {
        groups.removeMember(p.userId(), id, userId);
    }

    @PutMapping("/{id}/members/{userId}/role")
    public GroupDetail setRole(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @PathVariable UUID userId, @RequestBody RoleRequest body) {
        return groups.setRole(p.userId(), id, userId, body.role());
    }

    @PostMapping("/{id}/leave")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void leave(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id) {
        groups.leave(p.userId(), id);
    }

    @PostMapping("/{id}/invite/accept")
    public GroupDetail accept(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id) {
        return groups.acceptInvite(p.userId(), id);
    }

    @PostMapping("/{id}/invite/decline")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void decline(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestBody(required = false) DeclineRequest body) {
        boolean report = body != null && Boolean.TRUE.equals(body.report());
        groups.declineInvite(p.userId(), id, report, body == null ? null : body.reason(),
                body == null ? null : body.details());
    }

    @PutMapping("/{id}/notifications")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void notificationLevel(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody NotificationLevelRequest body) {
        groups.setNotificationLevel(p.userId(), id, body.level());
    }

    @PostMapping("/{id}/report")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, UUID> report(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody ReportRequest body) {
        return Map.of("id", groups.reportGroup(p.userId(), id, body.reason(), body.details()));
    }

    // =================== messages ===================

    @GetMapping("/{id}/messages")
    public MessagePage messages(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestParam(required = false) Long beforeSeq,
            @RequestParam(required = false) Integer limit) {
        return messages.messages(p.userId(), id, beforeSeq, limit);
    }

    @PostMapping("/{id}/messages")
    @ResponseStatus(HttpStatus.CREATED)
    public GroupMessage send(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @RequestBody SendMessageRequest body) {
        return messages.send(p.userId(), id, new SendCommand(body.body(), body.clientMessageId(),
                body.replyToMessageId(), body.mentionedUserIds()));
    }

    @DeleteMapping("/{id}/messages/{messageId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteMessage(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @PathVariable UUID messageId) {
        messages.delete(p.userId(), id, messageId);
    }

    @GetMapping("/{id}/messages/{messageId}/seen")
    public SeenView seen(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @PathVariable UUID messageId) {
        return messages.seen(p.userId(), id, messageId);
    }

    @PostMapping("/{id}/messages/{messageId}/report")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, UUID> reportMessage(@AuthenticationPrincipal DiasporumUserPrincipal p,
            @PathVariable UUID id, @PathVariable UUID messageId, @RequestBody ReportRequest body) {
        return Map.of("id", messages.report(p.userId(), id, messageId, body.reason(),
                body.details()));
    }

    @PostMapping("/{id}/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void read(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestBody(required = false) ReadRequest body) {
        messages.markRead(p.userId(), id, body == null ? null : body.lastReadSeq());
    }

    @PostMapping("/{id}/typing")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void typing(@AuthenticationPrincipal DiasporumUserPrincipal p, @PathVariable UUID id,
            @RequestBody TypingRequest body) {
        typing.typing(p.userId(), id, body.typing());
    }
}
