package com.diasporum.backend.communitychat;

import com.diasporum.backend.identity.IdentityTestSupport;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Assertions;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Fixtures shared by the group chat integration tests. */
final class GroupChatTestSupport {

    static final String ISSUER = "http://localhost:8081/realms/diasporum";

    private final ApplicationContext ctx;
    private final JdbcTemplate jdbc;

    GroupChatTestSupport(ApplicationContext ctx, JdbcTemplate jdbc) {
        this.ctx = ctx;
        this.jdbc = jdbc;
    }

    /** Empties every table the group tests write, then the people. */
    void clean() {
        for (String sql : List.of(
                "DELETE FROM chat_group_invite_blocks",
                "DELETE FROM chat_rooms WHERE room_type='GROUP'",
                "DELETE FROM notifications", "DELETE FROM reports", "DELETE FROM outbox_events",
                "DELETE FROM direct_messages", "DELETE FROM message_requests",
                "DELETE FROM direct_conversations", "DELETE FROM user_follows",
                "DELETE FROM user_blocks", "DELETE FROM user_mutes",
                "DELETE FROM user_privacy_settings", "DELETE FROM external_identities",
                "DELETE FROM profiles")) {
            jdbc.update(sql);
        }
        jdbc.update("UPDATE users SET account_status='ACTIVE'");
    }

    UUID user(String sub) {
        UUID id = IdentityTestSupport.provision(ctx, ISSUER, sub);
        jdbc.update("INSERT INTO user_privacy_settings(user_id) VALUES(?) ON CONFLICT DO NOTHING", id);
        return id;
    }

    void follow(UUID follower, UUID followed) {
        jdbc.update("INSERT INTO user_follows(follower_user_id,followed_user_id) VALUES(?,?)"
                + " ON CONFLICT DO NOTHING", follower, followed);
    }

    void block(UUID blocker, UUID blocked) {
        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?)", blocker,
                blocked);
    }

    void dmPrivacy(UUID user, String permission, boolean requests) {
        jdbc.update("UPDATE user_privacy_settings SET dm_permission=?,allow_message_requests=?"
                + " WHERE user_id=?", permission, requests, user);
    }

    void groupAddByFollowing(UUID user, boolean allowed) {
        jdbc.update("UPDATE user_privacy_settings SET allow_group_add_by_following=? WHERE user_id=?",
                allowed, user);
    }

    List<String> notificationTypes(UUID recipient) {
        return jdbc.queryForList("SELECT type::text FROM notifications WHERE recipient_user_id=?"
                + " ORDER BY created_at, type", String.class, recipient);
    }

    String status(UUID roomId, UUID userId) {
        return jdbc.query("SELECT status FROM chat_room_members WHERE room_id=? AND user_id=?",
                rs -> rs.next() ? rs.getString(1) : null, roomId, userId);
    }

    static ResponseStatusException fails(Runnable call) {
        return Assertions.assertThrows(ResponseStatusException.class, call::run);
    }

    static void assertCode(int status, String code, Runnable call) {
        ResponseStatusException e = fails(call);
        Assertions.assertEquals(code, e.getReason(), () -> "status " + e.getStatusCode());
        Assertions.assertEquals(status, e.getStatusCode().value(), () -> "code " + e.getReason());
    }
}
