package com.diasporum.backend.communitychat.internal.application;

import static com.diasporum.backend.communitychat.internal.application.GroupAccess.bad;
import static com.diasporum.backend.communitychat.internal.application.GroupAccess.conflict;
import static com.diasporum.backend.communitychat.internal.application.GroupAccess.forbidden;
import static com.diasporum.backend.communitychat.internal.application.GroupAccess.notFound;
import static com.diasporum.backend.communitychat.internal.application.GroupAccess.tooMany;

import com.diasporum.backend.communitychat.internal.application.GroupAccess.Seat;
import com.diasporum.backend.communitychat.internal.application.GroupAddPolicy.Decision;
import com.diasporum.backend.communitychat.internal.domain.GroupModels;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.AddMode;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.AddReason;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.AddResult;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.CreateGroupCommand;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.CreateResult;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupCandidate;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupDetail;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupInvite;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupSummary;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.InviteRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MemberRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.NotificationLevel;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Person;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Role;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.RoomRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Status;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.SystemKind;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.UpdateGroupCommand;
import com.diasporum.backend.communitychat.internal.infrastructure.persistence.GroupRepository;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.messaging.MessagingApi;
import com.diasporum.backend.moderation.ModerationApi;
import com.diasporum.backend.notifications.NotificationsApi;
import com.diasporum.backend.social.SocialApi;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Private group chats, stage 1 (docs/design/group-chats.md): creating groups, settings,
 * membership, invites and the lists the app shows. Messages are {@link GroupMessageService}.
 *
 * <p>Every change that depends on the member count or on roles runs under a row lock on the
 * room; per-user quotas run under a per-user advisory lock taken first. Each change writes
 * its system line and realtime outbox rows in the same transaction.
 */
@Service
public class GroupService {

    static final String TARGET = "CHAT_ROOM";
    private static final int CANDIDATE_POOL = 1000;
    private static final int MAX_CANDIDATES = 50;

    private final GroupRepository repo;
    private final GroupAccess access;
    private final GroupAddPolicy policy;
    private final GroupEvents events;
    private final GroupViews views;
    private final GroupPeople people;
    private final NotificationsApi notifications;
    private final ModerationApi moderation;
    private final SocialApi social;
    private final MessagingApi messaging;
    private final IdentityApi identity;

    public GroupService(GroupRepository repo, GroupAccess access, GroupAddPolicy policy,
            GroupEvents events, GroupViews views, GroupPeople people,
            NotificationsApi notifications, ModerationApi moderation, SocialApi social,
            MessagingApi messaging, IdentityApi identity) {
        this.repo = repo;
        this.access = access;
        this.policy = policy;
        this.events = events;
        this.views = views;
        this.people = people;
        this.notifications = notifications;
        this.moderation = moderation;
        this.social = social;
        this.messaging = messaging;
        this.identity = identity;
    }

    // =================== lists ===================

    /** My ACTIVE groups, newest activity first. */
    @Transactional(readOnly = true)
    public List<GroupSummary> groups(UUID actor) {
        return views.summaries(repo.summaries(actor, GroupModels.MAX_ACTIVE_GROUPS));
    }

    /** My pending invites, newest first; an inviter blocked either way is left out. */
    @Transactional(readOnly = true)
    public List<GroupInvite> invites(UUID actor) {
        List<InviteRow> rows = repo.invites(actor);
        if (rows.isEmpty()) {
            return List.of();
        }
        Set<UUID> blocked = social.blockedWith(actor, rows.stream().map(InviteRow::invitedBy)
                .filter(Objects::nonNull).toList());
        rows = rows.stream().filter(r -> r.invitedBy() == null || !blocked.contains(r.invitedBy()))
                .toList();
        Set<UUID> following = new HashSet<>(social.followingIds(actor, CANDIDATE_POOL));
        Map<UUID, List<UUID>> known = new java.util.HashMap<>();
        Set<UUID> ids = new HashSet<>();
        for (InviteRow r : rows) {
            List<UUID> members = repo.members(r.roomId(), Status.ACTIVE).stream()
                    .sorted(Comparator.comparing(MemberRow::joinedAt))
                    .map(MemberRow::userId).filter(following::contains).limit(3).toList();
            known.put(r.roomId(), members);
            ids.addAll(members);
            ids.add(r.invitedBy());
        }
        Map<UUID, Person> who = people.resolve(ids);
        return rows.stream().map(r -> new GroupInvite(r.roomId(), r.name(), r.description(),
                r.memberCount(), who.get(r.invitedBy()),
                known.get(r.roomId()).stream().map(who::get).toList(), r.invitedAt())).toList();
    }

    /**
     * People {@code actor} might add: those they follow, their followers and their recent DM
     * partners, filtered by name. Blocked users (either way) and inactive accounts are never
     * listed. With {@code groupId}, members and pending invitees of that group are labelled.
     */
    @Transactional(readOnly = true)
    public List<GroupCandidate> candidates(UUID actor, String q, UUID groupId, Integer limit) {
        int max = limit == null ? MAX_CANDIDATES : Math.max(1, Math.min(MAX_CANDIDATES, limit));
        if (groupId != null) {
            access.seat(actor, groupId);
        }
        Set<UUID> pool = new LinkedHashSet<>();
        pool.addAll(messaging.recentConversationPartnerIds(actor, 200));
        pool.addAll(social.followingIds(actor, CANDIDATE_POOL));
        pool.addAll(social.followerIds(actor, CANDIDATE_POOL));
        pool.remove(actor);
        if (pool.isEmpty()) {
            return List.of();
        }
        pool.removeAll(social.blockedWith(actor, pool));
        String needle = q == null ? "" : q.trim().toLowerCase(Locale.ROOT);
        List<IdentityApi.ProfileSummary> matches = identity.profileSummaries(List.copyOf(pool))
                .stream()
                .filter(p -> "ACTIVE".equals(p.accountStatus()))
                .filter(p -> needle.isEmpty() || contains(p.displayName(), needle)
                        || contains(p.username(), needle))
                .sorted(Comparator.comparing((IdentityApi.ProfileSummary p) ->
                        GroupPeople.name(p).toLowerCase(Locale.ROOT)).thenComparing(p -> p.id()))
                .limit(max).toList();
        List<UUID> ids = matches.stream().map(IdentityApi.ProfileSummary::id).toList();
        Map<UUID, Decision> decisions = policy.decide(actor, ids, groupId);
        Map<UUID, Person> who = people.resolve(ids);
        return ids.stream().map(id -> new GroupCandidate(who.get(id),
                decisions.get(id).mode().name(), decisions.get(id).reason().name())).toList();
    }

    @Transactional(readOnly = true)
    public GroupDetail detail(UUID actor, UUID roomId) {
        access.seat(actor, roomId);
        return views.detail(actor, roomId);
    }

    // =================== create and settings ===================

    @Transactional
    public CreateResult create(UUID actor, CreateGroupCommand cmd) {
        access.requireActiveAccount(actor);
        String name = cleanName(cmd.name());
        String description = cleanDescription(cmd.description());
        List<UUID> invitees = cmd.memberIds() == null ? List.of() : cmd.memberIds().stream()
                .filter(Objects::nonNull).filter(id -> !id.equals(actor)).distinct().toList();
        if (invitees.size() + 1 > GroupModels.MAX_SEATS) {
            throw conflict("GROUP_FULL");
        }
        access.lockUser(actor);
        if (repo.groupsCreatedToday(actor) >= GroupModels.MAX_GROUPS_CREATED_PER_DAY) {
            throw tooMany("GROUP_CREATE_LIMIT");
        }
        if (repo.activeGroupCount(actor) >= GroupModels.MAX_ACTIVE_GROUPS) {
            throw tooMany("GROUP_MEMBERSHIP_LIMIT");
        }
        UUID roomId = repo.insertRoom(name, description, actor,
                cmd.membersCanAdd() == null || cmd.membersCanAdd(),
                cmd.adminsOnlySend() != null && cmd.adminsOnlySend());
        repo.upsertActive(roomId, actor, Role.ADMIN, null, null, 0);
        repo.startCursor(roomId, actor, 0);
        RoomRow room = repo.lockRoom(roomId).orElseThrow();
        events.system(roomId, actor, SystemKind.CREATED, actor, List.of(), null);
        AddResult added = addPeople(actor, room, invitees, true);
        events.membershipChanged(roomId, actor, Status.ACTIVE);
        return new CreateResult(views.detail(actor, roomId), added.added(), added.invited());
    }

    /** Admins rename the group, edit its description and change its settings. */
    @Transactional
    public GroupDetail update(UUID actor, UUID roomId, UpdateGroupCommand cmd) {
        Seat seat = access.lockedSeat(actor, roomId);
        access.requireAdmin(seat);
        RoomRow room = seat.room();
        String name = cmd.name() == null ? room.name() : cleanName(cmd.name());
        String description = cmd.description() == null ? room.description()
                : cleanDescription(cmd.description());
        boolean membersCanAdd = cmd.membersCanAdd() == null ? room.membersCanAdd()
                : cmd.membersCanAdd();
        boolean adminsOnlySend = cmd.adminsOnlySend() == null ? room.adminsOnlySend()
                : cmd.adminsOnlySend();
        boolean renamed = !name.equals(room.name());
        boolean settings = !Objects.equals(description, room.description())
                || membersCanAdd != room.membersCanAdd() || adminsOnlySend != room.adminsOnlySend();
        if (renamed || settings) {
            repo.updateRoom(roomId, name, description, membersCanAdd, adminsOnlySend);
            if (renamed) {
                events.system(roomId, actor, SystemKind.RENAMED, actor, List.of(), name);
            }
            if (settings) {
                events.system(roomId, actor, SystemKind.SETTINGS_CHANGED, actor, List.of(), null);
            }
            events.updated(roomId);
        }
        return views.detail(actor, roomId);
    }

    // =================== members ===================

    /** Adds people (admins, or anyone while {@code members_can_add} is on). */
    @Transactional
    public AddResult addMembers(UUID actor, UUID roomId, List<UUID> userIds) {
        access.requireActiveAccount(actor);
        access.lockUser(actor);
        Seat seat = access.lockedSeat(actor, roomId);
        if (!seat.admin() && !seat.room().membersCanAdd()) {
            throw forbidden("NOT_GROUP_ADMIN");
        }
        List<UUID> ids = userIds == null ? List.of() : userIds.stream().filter(Objects::nonNull)
                .filter(id -> !id.equals(actor)).distinct().toList();
        AddResult result = addPeople(actor, seat.room(), ids, false);
        if (!result.added().isEmpty() || !result.invited().isEmpty()) {
            events.updated(roomId);
        }
        return result;
    }

    /**
     * Every target goes through {@link GroupAddPolicy}: DIRECT joins now, INVITE gets an
     * invite, anything else is skipped. Throws when none of the people named could be added
     * or invited (and none were already there), or when the group would pass 50 people.
     */
    private AddResult addPeople(UUID actor, RoomRow room, List<UUID> ids, boolean atCreation) {
        if (ids.isEmpty()) {
            return new AddResult(List.of(), List.of());
        }
        Map<UUID, Decision> decisions = policy.decide(actor, ids, room.id());
        Map<UUID, Integer> groupsOf = repo.activeGroupCounts(ids);
        List<UUID> direct = new ArrayList<>();
        List<UUID> invite = new ArrayList<>();
        int alreadyThere = 0;
        for (UUID id : ids) {
            Decision d = decisions.get(id);
            if (d.mode() == AddMode.DIRECT
                    && groupsOf.getOrDefault(id, 0) < GroupModels.MAX_ACTIVE_GROUPS) {
                direct.add(id);
            } else if (d.mode() == AddMode.INVITE) {
                invite.add(id);
            } else if (d.reason() == AddReason.ALREADY_MEMBER || d.reason() == AddReason.INVITE_PENDING) {
                alreadyThere++;
            }
        }
        if (direct.isEmpty() && invite.isEmpty()) {
            if (alreadyThere == 0) {
                throw forbidden("GROUP_MEMBER_NOT_ADDABLE");
            }
            return new AddResult(List.of(), List.of());
        }
        if (repo.seatsTaken(room.id()) + direct.size() + invite.size() > GroupModels.MAX_SEATS) {
            throw conflict("GROUP_FULL");
        }
        if (!invite.isEmpty()
                && repo.invitesSentToday(actor) + invite.size() > GroupModels.MAX_INVITES_PER_DAY) {
            throw tooMany("GROUP_INVITE_LIMIT");
        }
        String actorName = people.name(actor);
        if (!direct.isEmpty()) {
            // People added while the group is created see it from the start.
            long visibleFrom = atCreation ? 0 : repo.lastMessageSeq(room.id());
            for (UUID id : direct) {
                repo.upsertActive(room.id(), id, Role.MEMBER, null, actor, visibleFrom);
                repo.startCursor(room.id(), id, visibleFrom);
            }
            events.system(room.id(), actor, SystemKind.ADDED, actor, direct, null);
            for (UUID id : direct) {
                events.membershipChanged(room.id(), id, Status.ACTIVE);
                notifications.notifyFrom(actor, id, "GROUP_ADDED", room.name(),
                        actorName + " added you to the group", TARGET, room.id(),
                        "group-added:" + room.id() + ":" + id + ":" + UUID.randomUUID());
            }
        }
        for (UUID id : invite) {
            repo.upsertInvited(room.id(), id, actor);
            events.inviteCreated(room.id(), id);
            notifications.notifyFrom(actor, id, "GROUP_INVITE", room.name(),
                    actorName + " invited you to join", TARGET, room.id(),
                    "group-invite:" + room.id() + ":" + id + ":" + UUID.randomUUID());
        }
        return new AddResult(List.copyOf(direct), List.copyOf(invite));
    }

    /**
     * Removes an ACTIVE member (admins) or cancels a pending invite (admins, or whoever sent
     * it). Removing yourself is leaving.
     */
    @Transactional
    public void removeMember(UUID actor, UUID roomId, UUID userId) {
        Seat seat = access.lockedSeat(actor, roomId);
        if (actor.equals(userId)) {
            leaveLocked(seat);
            return;
        }
        MemberRow target = repo.member(roomId, userId)
                .filter(m -> m.status() == Status.ACTIVE || m.status() == Status.INVITED)
                .orElseThrow(() -> notFound("MEMBER_NOT_FOUND"));
        if (target.active()) {
            access.requireAdmin(seat);
            repo.endMembership(roomId, userId, Status.REMOVED);
            events.system(roomId, actor, SystemKind.REMOVED, actor, List.of(userId), null);
        } else {
            if (!seat.admin() && !actor.equals(target.invitedBy())) {
                throw forbidden("NOT_GROUP_ADMIN");
            }
            repo.endMembership(roomId, userId, Status.REMOVED);
        }
        events.membershipChanged(roomId, userId, Status.REMOVED);
        events.updated(roomId);
        notifications.markTargetRead(userId, TARGET, roomId);
    }

    /** Makes a member an admin or a member. The last admin can't step down. */
    @Transactional
    public GroupDetail setRole(UUID actor, UUID roomId, UUID userId, String roleName) {
        Seat seat = access.lockedSeat(actor, roomId);
        access.requireAdmin(seat);
        Role role = parse(Role.class, roleName, "INVALID_ROLE");
        MemberRow target = repo.member(roomId, userId).filter(MemberRow::active)
                .orElseThrow(() -> notFound("MEMBER_NOT_FOUND"));
        if (target.role() != role) {
            if (role == Role.MEMBER && repo.members(roomId, Status.ACTIVE).stream()
                    .filter(MemberRow::admin).count() <= 1) {
                throw conflict("LAST_ADMIN");
            }
            repo.setRole(roomId, userId, role);
            events.system(roomId, actor, role == Role.ADMIN ? SystemKind.ADMIN_GRANTED
                    : SystemKind.ADMIN_REVOKED, actor, List.of(userId), null);
            events.updated(roomId);
        }
        return views.detail(actor, roomId);
    }

    @Transactional
    public void leave(UUID actor, UUID roomId) {
        leaveLocked(access.lockedSeat(actor, roomId));
    }

    /**
     * The last admin leaving hands the role to the longest-standing active member; the last
     * member leaving closes the group and withdraws its pending invites.
     */
    private void leaveLocked(Seat seat) {
        UUID roomId = seat.room().id();
        UUID me = seat.member().userId();
        List<MemberRow> others = repo.members(roomId, Status.ACTIVE).stream()
                .filter(m -> !m.userId().equals(me)).toList();
        if (others.isEmpty()) {
            repo.endMembership(roomId, me, Status.LEFT);
            List<UUID> withdrawn = repo.cancelPendingInvites(roomId);
            repo.deactivateRoom(roomId);
            events.membershipChanged(roomId, me, Status.LEFT);
            for (UUID invitee : withdrawn) {
                events.membershipChanged(roomId, invitee, Status.REMOVED);
                notifications.markTargetRead(invitee, TARGET, roomId);
            }
        } else {
            events.system(roomId, me, SystemKind.LEFT, me, List.of(), null);
            repo.endMembership(roomId, me, Status.LEFT);
            if (seat.admin() && others.stream().noneMatch(MemberRow::admin)) {
                UUID heir = repo.longestStandingActive(roomId).orElseThrow();
                repo.setRole(roomId, heir, Role.ADMIN);
                events.system(roomId, me, SystemKind.ADMIN_GRANTED, null, List.of(heir), null);
            }
            events.membershipChanged(roomId, me, Status.LEFT);
            events.updated(roomId);
        }
        notifications.markTargetRead(me, TARGET, roomId);
    }

    // =================== invites ===================

    @Transactional
    public GroupDetail acceptInvite(UUID actor, UUID roomId) {
        access.requireActiveAccount(actor);
        access.lockUser(actor);
        RoomRow room = repo.lockRoom(roomId).orElseThrow(() -> notFound("INVITE_NOT_FOUND"));
        repo.member(roomId, actor).filter(m -> m.status() == Status.INVITED)
                .orElseThrow(() -> notFound("INVITE_NOT_FOUND"));
        if (repo.activeGroupCount(actor) >= GroupModels.MAX_ACTIVE_GROUPS) {
            throw tooMany("GROUP_MEMBERSHIP_LIMIT");
        }
        long visibleFrom = room.lastMessageSeq();
        repo.accept(roomId, actor, visibleFrom);
        repo.startCursor(roomId, actor, visibleFrom);
        events.system(roomId, actor, SystemKind.JOINED, actor, List.of(), null);
        events.membershipChanged(roomId, actor, Status.ACTIVE);
        events.updated(roomId);
        notifications.markTargetRead(actor, TARGET, roomId);
        return views.detail(actor, roomId);
    }

    /**
     * Declines an invite. The inviter is never told: no notification and no realtime event.
     * With {@code report} the invitee also stops getting group invites from the inviter and
     * files a moderation report on the group ({@code reason} is a report reason code,
     * SPAM when absent).
     */
    @Transactional
    public void declineInvite(UUID actor, UUID roomId, boolean report, String reason,
            String details) {
        repo.lockRoom(roomId).orElseThrow(() -> notFound("INVITE_NOT_FOUND"));
        MemberRow invite = repo.member(roomId, actor).filter(m -> m.status() == Status.INVITED)
                .orElseThrow(() -> notFound("INVITE_NOT_FOUND"));
        repo.decline(roomId, actor);
        notifications.markTargetRead(actor, TARGET, roomId);
        if (report) {
            if (invite.invitedBy() != null && !invite.invitedBy().equals(actor)) {
                repo.blockInvitesFrom(actor, invite.invitedBy());
            }
            fileReport(actor, roomId, reason == null || reason.isBlank() ? "SPAM" : reason, details);
        }
    }

    // =================== my settings and reports ===================

    @Transactional
    public void setNotificationLevel(UUID actor, UUID roomId, String level) {
        access.seat(actor, roomId);
        repo.setNotificationLevel(roomId, actor,
                parse(NotificationLevel.class, level, "INVALID_NOTIFICATION_LEVEL"));
    }

    /** Members and invitees may report a group. */
    @Transactional
    public UUID reportGroup(UUID actor, UUID roomId, String reason, String details) {
        repo.room(roomId).filter(RoomRow::active).orElseThrow(GroupAccess::notFound);
        repo.member(roomId, actor)
                .filter(m -> m.status() == Status.ACTIVE || m.status() == Status.INVITED)
                .orElseThrow(GroupAccess::notFound);
        return moderation.report(actor, TARGET, roomId, null, null, upper(reason), details);
    }

    private void fileReport(UUID actor, UUID roomId, String reason, String details) {
        if (!moderation.hasOpenReport(actor, TARGET, roomId)) {
            moderation.report(actor, TARGET, roomId, null, null, upper(reason), details);
        }
    }

    // =================== account erasure ===================

    /** An erased account leaves its groups and declines its invites; its messages go. */
    @Transactional
    public void eraseMember(UUID userId) {
        for (MemberRow m : repo.openMembershipsOf(userId)) {
            if (m.status() == Status.INVITED) {
                repo.decline(m.roomId(), userId);
            } else {
                repo.lockRoom(m.roomId()).ifPresent(room -> leaveLocked(new Seat(room, m)));
            }
        }
        repo.softDeleteAllBy(userId);
        repo.forgetInviteBlocksOf(userId);
    }

    // =================== helpers ===================

    static String cleanName(String raw) {
        String name = raw == null ? "" : raw.strip();
        if (name.isEmpty() || chars(name) > GroupModels.MAX_NAME) {
            throw bad("GROUP_NAME_INVALID");
        }
        return name;
    }

    static String cleanDescription(String raw) {
        String description = raw == null ? "" : raw.strip();
        if (chars(description) > GroupModels.MAX_DESCRIPTION) {
            throw bad("GROUP_DESCRIPTION_TOO_LONG");
        }
        return description.isEmpty() ? null : description;
    }

    /** Characters as PostgreSQL's {@code char_length} counts them (code points). */
    static int chars(String value) {
        return value.codePointCount(0, value.length());
    }

    private static <E extends Enum<E>> E parse(Class<E> type, String value, String code) {
        try {
            return Enum.valueOf(type, value == null ? "" : value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw bad(code);
        }
    }

    private static String upper(String value) {
        return value == null ? null : value.trim().toUpperCase(Locale.ROOT);
    }

    private static boolean contains(String value, String needle) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(needle);
    }
}
