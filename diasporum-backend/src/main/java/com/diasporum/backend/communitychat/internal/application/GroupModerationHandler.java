package com.diasporum.backend.communitychat.internal.application;

import com.diasporum.backend.communitychat.internal.domain.GroupModels.MemberRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Status;
import com.diasporum.backend.communitychat.internal.infrastructure.persistence.GroupRepository;
import com.diasporum.backend.moderation.ModerationTargetHandler;
import com.diasporum.backend.notifications.NotificationsApi;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Lets the moderation queue show and take down groups ({@code CHAT_ROOM}) and chat messages
 * ({@code CHAT_MESSAGE}). Groups have no community, so their reports are for platform admins
 * only. Removing a group closes it for everyone; removing a message soft-deletes it.
 */
@Component
class GroupModerationHandler implements ModerationTargetHandler {

    private static final String ROOM = "CHAT_ROOM";
    private static final String MESSAGE = "CHAT_MESSAGE";

    private final JdbcTemplate jdbc;
    private final GroupRepository repo;
    private final GroupEvents events;
    private final NotificationsApi notifications;

    GroupModerationHandler(JdbcTemplate jdbc, GroupRepository repo, GroupEvents events,
            NotificationsApi notifications) {
        this.jdbc = jdbc;
        this.repo = repo;
        this.events = events;
        this.notifications = notifications;
    }

    @Override
    public Set<String> targetTypes() {
        return Set.of(ROOM, MESSAGE);
    }

    @Override
    public Optional<Target> describe(String targetType, UUID targetId) {
        if (ROOM.equals(targetType)) {
            return jdbc.query("SELECT created_by,community_id,left(name||coalesce(' — '||description,''),200),"
                    + "CASE WHEN is_active THEN 'ACTIVE' ELSE 'REMOVED' END FROM chat_rooms WHERE id=?",
                    (rs, i) -> new Target(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), null,
                            rs.getString(3), rs.getString(4)), targetId).stream().findFirst();
        }
        return jdbc.query("SELECT m.sender_id,r.community_id,left(coalesce(m.body,''),200),"
                + "CASE WHEN m.deleted_at IS NULL THEN m.status::text"
                + " WHEN m.status='REMOVED' THEN 'REMOVED' ELSE 'DELETED' END"
                + " FROM chat_messages m JOIN chat_rooms r ON r.id=m.room_id WHERE m.id=?",
                (rs, i) -> new Target(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), null,
                        rs.getString(3), rs.getString(4)), targetId).stream().findFirst();
    }

    /** Stage 1 groups have no community moderators. */
    @Override
    public boolean isCommunityModerator(UUID actor, UUID communityId) {
        return false;
    }

    @Override
    @Transactional
    public void removeContent(String targetType, UUID targetId, String reason) {
        if (ROOM.equals(targetType)) {
            removeRoom(targetId, reason);
        } else {
            removeMessage(targetId, reason);
        }
    }

    private void removeRoom(UUID roomId, String reason) {
        var room = repo.lockRoom(roomId);
        if (room.isEmpty()) {
            return;
        }
        var members = repo.members(roomId, Status.ACTIVE, Status.INVITED);
        repo.cancelPendingInvites(roomId);
        repo.deactivateRoom(roomId);
        for (MemberRow m : members) {
            events.membershipChanged(roomId, m.userId(), Status.REMOVED);
        }
        UUID creator = room.get().createdBy();
        if (creator != null) {
            notifications.notify(creator, "MODERATION", "Your group was removed", reason, ROOM,
                    roomId, "moderation-removed:" + roomId);
        }
    }

    private void removeMessage(UUID messageId, String reason) {
        var message = repo.message(messageId);
        Optional<UUID> sender = repo.removeMessage(messageId);
        if (message.isEmpty() || sender.isEmpty()) {
            return;
        }
        if (!message.get().deleted()) {
            events.messageDeleted(message.get().roomId(), messageId);
        }
        notifications.notify(sender.get(), "MODERATION", "Your message was removed", reason,
                MESSAGE, messageId, "moderation-removed:" + messageId);
    }
}
