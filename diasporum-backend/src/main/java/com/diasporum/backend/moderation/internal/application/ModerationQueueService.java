package com.diasporum.backend.moderation.internal.application;

import com.diasporum.backend.moderation.ModerationTargetHandler;
import com.diasporum.backend.moderation.ModerationTargetHandler.Target;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/**
 * Report triage. Global platform admins see and act on every report; community moderators see the
 * reports filed in their community. Actions: dismiss, remove the content, mute or ban its author.
 * Bans and global restrictions are admin-only; a moderator's mute covers only that community.
 * Nobody may act on their own content, and platform admins cannot be restricted. Every action is
 * written to {@code moderation_actions} and closes all open reports on the same target.
 */
@Service
public class ModerationQueueService {

    private static final Set<String> ACTIONS = Set.of("DISMISS", "REMOVE_CONTENT", "MUTE", "BAN");
    private static final Set<String> STATUSES = Set.of("OPEN", "TRIAGED", "IN_REVIEW", "ACTIONED", "DISMISSED");
    private static final int MAX_MUTE_DAYS = 365;

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final Map<String, ModerationTargetHandler> handlers = new HashMap<>();
    private final List<ModerationTargetHandler> all;

    public ModerationQueueService(JdbcTemplate jdbc, ObjectMapper json, List<ModerationTargetHandler> handlers) {
        this.jdbc = jdbc;
        this.json = json;
        this.all = List.copyOf(handlers);
        handlers.forEach(h -> h.targetTypes().forEach(t -> this.handlers.put(t, h)));
    }

    public record ReportView(UUID id, UUID reporterId, UUID communityId, UUID countryId, String targetType,
            UUID targetId, String reason, String details, String status, Instant createdAt, UUID authorId,
            String excerpt, String contentStatus) {
    }

    public record ActionCommand(String action, String reason, Integer days) {
    }

    @Transactional(readOnly = true)
    public List<ReportView> queue(UUID actor, UUID communityId, String status) {
        if (!isAdmin(actor)) {
            if (communityId == null || !isModerator(actor, communityId)) {
                throw forbidden("MODERATOR_REQUIRED");
            }
        }
        String wanted = status == null ? "OPEN" : status.trim().toUpperCase(Locale.ROOT);
        if (!STATUSES.contains(wanted)) {
            throw bad("INVALID_REPORT_STATUS");
        }
        StringBuilder sql = new StringBuilder("SELECT id,reporter_id,community_id,country_id,target_type::text,"
                + "target_id,reason,details,status::text,created_at FROM reports WHERE status=?::report_status");
        List<Object> args = new ArrayList<>(List.of(wanted));
        if (communityId != null) {
            sql.append(" AND community_id=?");
            args.add(communityId);
        }
        sql.append(" ORDER BY created_at LIMIT 200");
        return jdbc.query(sql.toString(), (rs, i) -> {
            String type = rs.getString(5);
            UUID targetId = rs.getObject(6, UUID.class);
            Target t = describe(type, targetId);
            return new ReportView(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                    rs.getObject(3, UUID.class), rs.getObject(4, UUID.class), type, targetId, rs.getString(7),
                    rs.getString(8), rs.getString(9), rs.getTimestamp(10).toInstant(),
                    t == null ? null : t.authorId(), t == null ? null : t.excerpt(), t == null ? null : t.status());
        }, args.toArray());
    }

    @Transactional
    public void act(UUID actor, UUID reportId, ActionCommand command) {
        String action = command.action() == null ? "" : command.action().trim().toUpperCase(Locale.ROOT);
        if (!ACTIONS.contains(action)) {
            throw bad("INVALID_MODERATION_ACTION");
        }
        String reason = command.reason() == null ? "" : command.reason().trim();
        if (reason.isEmpty() || reason.length() > 2000) {
            throw bad("MODERATION_REASON_REQUIRED");
        }
        Object[] report = jdbc.query("SELECT target_type::text,target_id,community_id,status::text FROM reports"
                + " WHERE id=? FOR UPDATE", rs -> rs.next() ? new Object[] {rs.getString(1),
                        rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4)} : null, reportId);
        boolean admin = isAdmin(actor);
        UUID communityId = report == null ? null : (UUID) report[2];
        // Unknown ids and foreign reports look the same to anyone but an admin.
        if (!admin && (communityId == null || !isModerator(actor, communityId))) {
            throw forbidden("MODERATOR_REQUIRED");
        }
        if (report == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "REPORT_NOT_FOUND");
        }
        if ("ACTIONED".equals(report[3]) || "DISMISSED".equals(report[3])) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "REPORT_ALREADY_RESOLVED");
        }
        String type = (String) report[0];
        UUID targetId = (UUID) report[1];
        Target target = describe(type, targetId);
        UUID author = "USER".equals(type) ? targetId : target == null ? null : target.authorId();
        if (actor.equals(author)) {
            throw forbidden("CANNOT_MODERATE_OWN_CONTENT");
        }
        // A community moderator's authority is the community the content lives in, not the one
        // the reporter filed under.
        if (!admin && (target == null || !communityId.equals(target.communityId()))) {
            throw forbidden("MODERATOR_REQUIRED");
        }
        Instant endsAt = null;
        if ("REMOVE_CONTENT".equals(action)) {
            if (target == null) {
                throw bad("TARGET_NOT_REMOVABLE");
            }
            handlers.get(type).removeContent(type, targetId, reason);
        } else if ("MUTE".equals(action) || "BAN".equals(action)) {
            if (author == null) {
                throw bad("TARGET_HAS_NO_AUTHOR");
            }
            if (isAdmin(author)) {
                throw forbidden("CANNOT_RESTRICT_ADMIN");
            }
            if ("BAN".equals(action) && !admin) {
                throw forbidden("PLATFORM_ADMIN_REQUIRED");
            }
            Integer days = command.days();
            if ("MUTE".equals(action) && (days == null || days < 1 || days > MAX_MUTE_DAYS)) {
                throw bad("MUTE_DAYS_REQUIRED");
            }
            if (days != null && days >= 1) {
                endsAt = Instant.now().plus(days, ChronoUnit.DAYS);
            }
            jdbc.update("INSERT INTO user_mutes(user_id,muted_by,community_id,scope,action_type,reason,ends_at)"
                    + " VALUES(?,?,?,?,?,?,?)", author, actor, admin ? null : communityId,
                    "BAN".equals(action) ? "ALL" : "POSTING", action, reason,
                    endsAt == null ? null : Timestamp.from(endsAt));
        }
        if (!"DISMISS".equals(action)) {
            jdbc.update("INSERT INTO moderation_actions(moderator_id,target_user_id,community_id,target_type,"
                    + "target_id,action_type,reason,ends_at,starts_at,metadata) VALUES(?,?,?,?::report_target_type,?,"
                    + "?::moderation_action_type,?,?,now(),?::jsonb)", actor, author, communityId, type, targetId,
                    action, reason, endsAt == null ? null : Timestamp.from(endsAt),
                    json.writeValueAsString(Map.of("reportId", reportId.toString())));
        }
        jdbc.update("UPDATE reports SET status=?::report_status,assigned_to=?,resolved_at=now()"
                + " WHERE target_type=?::report_target_type AND target_id=?"
                + " AND status IN ('OPEN','TRIAGED','IN_REVIEW') AND (?::boolean OR community_id=?)",
                "DISMISS".equals(action) ? "DISMISSED" : "ACTIONED", actor, type, targetId, admin, communityId);
    }

    private Target describe(String type, UUID targetId) {
        ModerationTargetHandler h = handlers.get(type);
        return h == null ? null : h.describe(type, targetId).orElse(null);
    }

    private boolean isModerator(UUID actor, UUID communityId) {
        return all.stream().anyMatch(h -> h.isCommunityModerator(actor, communityId));
    }

    private boolean isAdmin(UUID actor) {
        return actor != null && Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM"
                + " global_user_roles WHERE user_id=? AND role_key='PLATFORM_ADMIN' AND scope_type='GLOBAL'"
                + " AND revoked_at IS NULL)", Boolean.class, actor));
    }

    private static ResponseStatusException bad(String code) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
    }

    private static ResponseStatusException forbidden(String code) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, code);
    }
}
