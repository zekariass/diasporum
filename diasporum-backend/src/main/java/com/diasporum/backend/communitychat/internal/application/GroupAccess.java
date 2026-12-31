package com.diasporum.backend.communitychat.internal.application;

import com.diasporum.backend.communitychat.internal.domain.GroupModels.MemberRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.RoomRow;
import com.diasporum.backend.communitychat.internal.infrastructure.persistence.GroupRepository;
import com.diasporum.backend.identity.IdentityApi;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * Who may see and change a group, and the API's error codes. Anyone who is not an ACTIVE
 * member of an active group gets {@code 404 GROUP_NOT_FOUND}, so a group's existence never
 * leaks.
 */
@Component
class GroupAccess {

    private final GroupRepository repo;
    private final IdentityApi identity;
    private final JdbcTemplate jdbc;

    GroupAccess(GroupRepository repo, IdentityApi identity, JdbcTemplate jdbc) {
        this.repo = repo;
        this.identity = identity;
        this.jdbc = jdbc;
    }

    /** Membership of an ACTIVE member in an active group. */
    record Seat(RoomRow room, MemberRow member) {
        boolean admin() {
            return member.admin();
        }
    }

    /** The caller's ACTIVE seat, read without locks. */
    Seat seat(UUID actor, UUID roomId) {
        RoomRow room = repo.room(roomId).filter(RoomRow::active).orElseThrow(GroupAccess::notFound);
        MemberRow m = repo.member(roomId, actor).filter(MemberRow::active)
                .orElseThrow(GroupAccess::notFound);
        return new Seat(room, m);
    }

    /** The caller's ACTIVE seat with the room row locked (seats, roles, settings). */
    Seat lockedSeat(UUID actor, UUID roomId) {
        RoomRow room = repo.lockRoom(roomId).orElseThrow(GroupAccess::notFound);
        MemberRow m = repo.member(roomId, actor).filter(MemberRow::active)
                .orElseThrow(GroupAccess::notFound);
        return new Seat(room, m);
    }

    void requireAdmin(Seat seat) {
        if (!seat.admin()) {
            throw forbidden("NOT_GROUP_ADMIN");
        }
    }

    void requireActiveAccount(UUID userId) {
        boolean active = identity.profileSummary(userId)
                .map(p -> "ACTIVE".equals(p.accountStatus())).orElse(false);
        if (!active) {
            throw forbidden("ACCOUNT_NOT_ACTIVE");
        }
    }

    /**
     * Serialises one user's quota checks (groups created, invites sent, groups joined) so
     * concurrent requests cannot overshoot a limit. Taken before any room lock.
     */
    void lockUser(UUID userId) {
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended("
                + "'diasporum.groups.' || ?::text, 0))", Object.class, userId);
    }

    static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "GROUP_NOT_FOUND");
    }

    static ResponseStatusException notFound(String code) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, code);
    }

    static ResponseStatusException bad(String code) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
    }

    static ResponseStatusException forbidden(String code) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, code);
    }

    static ResponseStatusException conflict(String code) {
        return new ResponseStatusException(HttpStatus.CONFLICT, code);
    }

    static ResponseStatusException tooMany(String code) {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, code);
    }
}
