package com.diasporum.backend.communitychat.internal.application;

import com.diasporum.backend.communitychat.internal.application.GroupAccess.Seat;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MemberRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Status;
import com.diasporum.backend.communitychat.internal.infrastructure.persistence.GroupRepository;
import com.diasporum.backend.messaging.RealtimeApi;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Ephemeral typing lines (GROUP_TYPING_STARTED / GROUP_TYPING_STOPPED {groupId, userId}) to
 * the group's other active members, straight through {@link RealtimeApi}: never stored or
 * replayed. Each user may send one of each per group every {@link #WINDOW}; extra calls are
 * dropped silently. Someone who may not send (admins-only groups) doesn't announce typing.
 */
@Service
public class GroupTypingService {

    static final Duration WINDOW = Duration.ofSeconds(2);
    private static final int MAX_TRACKED = 10_000;

    private final GroupAccess access;
    private final GroupRepository repo;
    private final RealtimeApi realtime;
    private final Map<String, Instant> lastSent = new ConcurrentHashMap<>();
    private Clock clock = Clock.systemUTC();

    public GroupTypingService(GroupAccess access, GroupRepository repo, RealtimeApi realtime) {
        this.access = access;
        this.repo = repo;
        this.realtime = realtime;
    }

    /** Tests move time forward. */
    void useClock(Clock clock) {
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public void typing(UUID actor, UUID roomId, boolean typing) {
        Seat seat = access.seat(actor, roomId);
        if (seat.room().adminsOnlySend() && !seat.admin()) {
            return;
        }
        if (!allow(actor + ":" + roomId + ":" + typing)) {
            return;
        }
        List<UUID> others = repo.members(roomId, Status.ACTIVE).stream().map(MemberRow::userId)
                .filter(id -> !id.equals(actor)).toList();
        realtime.publishEphemeral(others, typing ? "GROUP_TYPING_STARTED" : "GROUP_TYPING_STOPPED",
                Map.of("groupId", roomId.toString(), "userId", actor.toString()));
    }

    private boolean allow(String key) {
        Instant now = clock.instant();
        if (lastSent.size() > MAX_TRACKED) {
            lastSent.values().removeIf(t -> t.isBefore(now.minus(WINDOW)));
        }
        boolean[] allowed = {false};
        lastSent.compute(key, (k, previous) -> {
            if (previous == null || !previous.plus(WINDOW).isAfter(now)) {
                allowed[0] = true;
                return now;
            }
            return previous;
        });
        return allowed[0];
    }
}
