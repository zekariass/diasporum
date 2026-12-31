package com.diasporum.backend.communitychat.internal.application;

import static com.diasporum.backend.communitychat.internal.application.GroupAccess.bad;
import static com.diasporum.backend.communitychat.internal.application.GroupAccess.conflict;
import static com.diasporum.backend.communitychat.internal.application.GroupAccess.forbidden;
import static com.diasporum.backend.communitychat.internal.application.GroupAccess.notFound;
import static com.diasporum.backend.communitychat.internal.application.GroupAccess.tooMany;

import com.diasporum.backend.communitychat.internal.application.GroupAccess.Seat;
import com.diasporum.backend.communitychat.internal.domain.GroupModels;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupMessage;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.InsertedMessage;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MemberRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MemberState;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MessagePage;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MessageRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.NotificationLevel;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Person;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.RoomRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.SeenView;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.SendCommand;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Status;
import com.diasporum.backend.communitychat.internal.infrastructure.persistence.GroupRepository;
import com.diasporum.backend.moderation.ModerationApi;
import com.diasporum.backend.notifications.NotificationsApi;
import com.diasporum.backend.social.SocialApi;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Group messages: history from the member's join point, sending (idempotent on
 * {@code clientMessageId}), deleting, read cursors and "seen by" (design §1 Messages).
 */
@Service
public class GroupMessageService {

    static final int DEFAULT_PAGE = 30;
    static final int MAX_PAGE = 50;
    static final int MAX_CLIENT_ID = 200;
    /** Text messages one user may send across groups per minute. */
    static final int SENDS_PER_MINUTE = 30;

    private final GroupRepository repo;
    private final GroupAccess access;
    private final GroupEvents events;
    private final GroupViews views;
    private final GroupPeople people;
    private final NotificationsApi notifications;
    private final ModerationApi moderation;
    private final SocialApi social;

    public GroupMessageService(GroupRepository repo, GroupAccess access, GroupEvents events,
            GroupViews views, GroupPeople people, NotificationsApi notifications,
            ModerationApi moderation, SocialApi social) {
        this.repo = repo;
        this.access = access;
        this.events = events;
        this.views = views;
        this.people = people;
        this.notifications = notifications;
        this.moderation = moderation;
        this.social = social;
    }

    /** Newest first, never from before the caller joined. */
    @Transactional(readOnly = true)
    public MessagePage messages(UUID actor, UUID roomId, Long beforeSeq, Integer limit) {
        Seat seat = access.seat(actor, roomId);
        int size = limit == null ? DEFAULT_PAGE : Math.max(1, Math.min(MAX_PAGE, limit));
        List<MessageRow> rows = repo.page(roomId, seat.member().visibleFromSeq(), beforeSeq,
                size + 1);
        boolean more = rows.size() > size;
        return new MessagePage(views.messages(actor, seat.member(),
                more ? rows.subList(0, size) : rows), more);
    }

    @Transactional
    public GroupMessage send(UUID actor, UUID roomId, SendCommand cmd) {
        access.requireActiveAccount(actor);
        Seat seat = access.seat(actor, roomId);
        if (seat.room().adminsOnlySend() && !seat.admin()) {
            throw forbidden("ADMINS_ONLY_SEND");
        }
        String text = cmd.body() == null ? "" : cmd.body().strip();
        if (text.isEmpty()) {
            throw bad("INVALID_MESSAGE_BODY");
        }
        if (GroupService.chars(text) > GroupModels.MAX_BODY) {
            throw bad("MESSAGE_TOO_LONG");
        }
        String clientId = cmd.clientMessageId() == null || cmd.clientMessageId().isBlank()
                ? null : cmd.clientMessageId().strip();
        if (clientId != null && clientId.length() > MAX_CLIENT_ID) {
            throw bad("INVALID_CLIENT_MESSAGE_ID");
        }
        // One sender at a time: the replay check below cannot race a duplicate insert.
        access.lockUser(actor);
        if (clientId != null) {
            var prior = repo.messageByClientId(actor, clientId);
            if (prior.isPresent()) {
                if (!prior.get().roomId().equals(roomId)) {
                    throw conflict("MESSAGE_CONFLICT");
                }
                return views.message(actor, seat.member(), prior.get());
            }
        }
        if (repo.textMessagesSentLastMinute(actor) >= SENDS_PER_MINUTE) {
            throw tooMany("MESSAGE_SEND_RATE_LIMIT");
        }
        MessageRow replyTo = null;
        if (cmd.replyToMessageId() != null) {
            replyTo = repo.message(roomId, cmd.replyToMessageId())
                    .filter(m -> !m.system() && !m.deleted())
                    .filter(m -> m.sequenceNo() > seat.member().visibleFromSeq())
                    .orElseThrow(() -> bad("REPLY_TARGET_INVALID"));
        }
        List<UUID> mentioned = mentionable(actor, roomId, cmd.mentionedUserIds());
        InsertedMessage m;
        try {
            m = repo.insertMessage(roomId, actor, clientId, text, "TEXT",
                    replyTo == null ? null : replyTo.id(), null);
        } catch (DuplicateKeyException e) {
            throw conflict("MESSAGE_CONFLICT");
        } catch (DataIntegrityViolationException e) {
            String reason = String.valueOf(e.getMostSpecificCause().getMessage());
            if (reason.contains("muted or banned")) {
                throw forbidden("CHAT_MUTED");
            }
            if (reason.contains("missing or inactive")) {
                throw GroupAccess.notFound();
            }
            throw forbidden("MESSAGE_REJECTED");
        }
        for (UUID user : mentioned) {
            repo.insertMention(m.id(), user);
        }
        repo.advanceCursor(roomId, actor, m.sequenceNo());
        events.messageCreated(roomId, m, actor);
        notifyMembers(seat.room(), actor, m, text, Set.copyOf(mentioned),
                replyTo == null ? null : replyTo.senderId());
        return views.message(actor, seat.member(), new MessageRow(m.id(), roomId, actor, clientId,
                m.sequenceNo(), text, "TEXT", replyTo == null ? null : replyTo.id(), null,
                m.createdAt(), null));
    }

    /**
     * Mentions kept: ACTIVE members other than the sender, and nobody blocked with the
     * sender either way. Everyone else is dropped without an error.
     */
    private List<UUID> mentionable(UUID actor, UUID roomId, List<UUID> requested) {
        if (requested == null || requested.isEmpty()) {
            return List.of();
        }
        List<UUID> ids = requested.stream().filter(Objects::nonNull)
                .filter(id -> !id.equals(actor)).distinct().limit(GroupModels.MAX_SEATS).toList();
        Map<UUID, MemberRow> members = repo.membersOf(roomId, ids);
        List<UUID> active = ids.stream()
                .filter(id -> members.containsKey(id) && members.get(id).active()).toList();
        Set<UUID> blocked = social.blockedWith(actor, active);
        return active.stream().filter(id -> !blocked.contains(id)).toList();
    }

    /**
     * Pushes by notification level: ALL gets every message (coalesced per unread stretch,
     * like DMs), MENTIONS only @mentions and replies to their messages, OFF nothing. An
     * @mention or reply is a GROUP_MENTION at either level. A blocked pair never notifies
     * each other (enforced by the notifications module).
     */
    private void notifyMembers(RoomRow room, UUID actor, InsertedMessage m, String text,
            Set<UUID> mentioned, UUID repliedTo) {
        List<MemberRow> recipients = repo.members(room.id(), Status.ACTIVE).stream()
                .filter(r -> !r.userId().equals(actor)).toList();
        if (recipients.isEmpty()) {
            return;
        }
        Map<UUID, MemberState> states = repo.states(room.id(),
                recipients.stream().map(MemberRow::userId).toList());
        String body = people.name(actor) + ": " + GroupViews.preview(text);
        for (MemberRow r : recipients) {
            MemberState state = states.get(r.userId());
            NotificationLevel level = state == null ? NotificationLevel.ALL : state.level();
            if (level == NotificationLevel.OFF) {
                continue;
            }
            boolean forYou = mentioned.contains(r.userId()) || r.userId().equals(repliedTo);
            if (forYou) {
                notifications.notifyFrom(actor, r.userId(), "GROUP_MENTION", room.name(), body,
                        GroupService.TARGET, room.id(), "group-mention:" + m.id() + ":" + r.userId());
            } else if (level == NotificationLevel.ALL) {
                long read = Math.max(state == null ? 0 : state.lastReadSeq(), r.visibleFromSeq());
                notifications.notifyFrom(actor, r.userId(), "GROUP_MESSAGE", room.name(), body,
                        GroupService.TARGET, room.id(),
                        "group:" + room.id() + ":" + r.userId() + ":" + read);
            }
        }
    }

    /** Your own messages, or any message when you're an admin. Soft delete. */
    @Transactional
    public void delete(UUID actor, UUID roomId, UUID messageId) {
        Seat seat = access.seat(actor, roomId);
        MessageRow row = visibleMessage(seat, messageId);
        if (row.system()) {
            throw bad("MESSAGE_NOT_DELETABLE");
        }
        if (row.deleted()) {
            return;
        }
        if (!row.senderId().equals(actor) && !seat.admin()) {
            throw forbidden("NOT_GROUP_ADMIN");
        }
        if (repo.softDelete(messageId)) {
            events.messageDeleted(roomId, messageId);
        }
    }

    /**
     * Moves the caller's cursor forward to {@code lastReadSeq} (latest when null) and clears
     * the group's notifications. Never moves it back.
     */
    @Transactional
    public void markRead(UUID actor, UUID roomId, Long lastReadSeq) {
        access.seat(actor, roomId);
        long last = repo.lastMessageSeq(roomId);
        long target = lastReadSeq == null ? last : Math.max(0, Math.min(lastReadSeq, last));
        if (repo.advanceCursor(roomId, actor, target)) {
            events.read(roomId, actor, target);
        }
        notifications.markTargetRead(actor, GroupService.TARGET, roomId);
    }

    /**
     * Who has read a message: active members other than its sender who could see it, split
     * by whether their cursor reached it. Names only.
     */
    @Transactional(readOnly = true)
    public SeenView seen(UUID actor, UUID roomId, UUID messageId) {
        Seat seat = access.seat(actor, roomId);
        MessageRow row = visibleMessage(seat, messageId);
        List<MemberRow> audience = repo.members(roomId, Status.ACTIVE).stream()
                .filter(m -> !m.userId().equals(row.senderId()))
                .filter(m -> m.visibleFromSeq() < row.sequenceNo())
                .sorted(java.util.Comparator.comparing(MemberRow::joinedAt)
                        .thenComparing(MemberRow::userId))
                .toList();
        List<UUID> ids = audience.stream().map(MemberRow::userId).toList();
        Map<UUID, MemberState> states = repo.states(roomId, ids);
        Map<UUID, Person> who = people.resolve(ids);
        List<Person> seenBy = new ArrayList<>();
        List<Person> notSeen = new ArrayList<>();
        for (UUID id : ids) {
            MemberState s = states.get(id);
            (s != null && s.lastReadSeq() >= row.sequenceNo() ? seenBy : notSeen).add(who.get(id));
        }
        return new SeenView(seenBy, notSeen);
    }

    /** Members may report a message they can see. */
    @Transactional
    public UUID report(UUID actor, UUID roomId, UUID messageId, String reason, String details) {
        Seat seat = access.seat(actor, roomId);
        MessageRow row = visibleMessage(seat, messageId);
        if (row.system()) {
            throw bad("MESSAGE_NOT_REPORTABLE");
        }
        return moderation.report(actor, "CHAT_MESSAGE", messageId, null, null,
                reason == null ? null : reason.trim().toUpperCase(java.util.Locale.ROOT), details);
    }

    private MessageRow visibleMessage(Seat seat, UUID messageId) {
        return repo.message(seat.room().id(), messageId)
                .filter(m -> m.sequenceNo() > seat.member().visibleFromSeq())
                .orElseThrow(() -> notFound("MESSAGE_NOT_FOUND"));
    }
}
