package com.diasporum.backend.communitychat.internal.application;

import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupDetail;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupMember;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupMessage;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupSummary;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.LastMessage;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MemberRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MemberState;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MessageRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.NotificationLevel;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Person;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.ReplyPreview;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Role;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.RoomRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Status;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.SummaryRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.SystemEventView;
import com.diasporum.backend.communitychat.internal.infrastructure.persistence.GroupRepository;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

/** Builds the REST shapes of design §4 from rows, resolving every person in one lookup. */
@Component
class GroupViews {

    static final int PREVIEW = 140;

    private final GroupRepository repo;
    private final GroupPeople people;
    private final GroupEvents events;

    GroupViews(GroupRepository repo, GroupPeople people, GroupEvents events) {
        this.repo = repo;
        this.people = people;
        this.events = events;
    }

    // =================== detail ===================

    /** The group as {@code viewer} (an ACTIVE member) sees it. */
    GroupDetail detail(UUID viewer, UUID roomId) {
        RoomRow room = repo.room(roomId).orElseThrow(GroupAccess::notFound);
        List<MemberRow> rows = new ArrayList<>(repo.members(roomId, Status.ACTIVE, Status.INVITED));
        rows.sort(Comparator.comparing((MemberRow m) -> m.status() == Status.ACTIVE ? 0 : 1)
                .thenComparing(m -> m.status() == Status.ACTIVE && m.role() == Role.ADMIN ? 0 : 1)
                .thenComparing(m -> m.status() == Status.ACTIVE ? m.joinedAt() : m.invitedAt(),
                        Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(MemberRow::userId));
        MemberRow me = rows.stream().filter(m -> m.userId().equals(viewer) && m.active())
                .findFirst().orElseThrow(GroupAccess::notFound);
        Set<UUID> ids = new HashSet<>();
        ids.add(room.createdBy());
        for (MemberRow m : rows) {
            ids.add(m.userId());
            ids.add(m.addedBy());
            ids.add(m.invitedBy());
        }
        Map<UUID, Person> who = people.resolve(ids);
        MemberState state = repo.states(roomId, List.of(viewer)).get(viewer);
        List<GroupMember> members = rows.stream().map(m -> new GroupMember(who.get(m.userId()),
                m.role().name(), m.status().name(), who.get(m.addedBy()), who.get(m.invitedBy()),
                m.active() ? m.joinedAt() : null)).toList();
        int memberCount = (int) rows.stream().filter(MemberRow::active).count();
        return new GroupDetail(room.id(), room.name(), room.description(), room.createdAt(),
                who.get(room.createdBy()), room.membersCanAdd(), room.adminsOnlySend(),
                me.role().name(),
                (state == null ? NotificationLevel.ALL : state.level()).name(),
                state == null ? 0 : state.lastReadSeq(), memberCount, room.lastMessageSeq(),
                members);
    }

    // =================== messages ===================

    GroupMessage message(UUID viewer, MemberRow me, MessageRow row) {
        return messages(viewer, me, List.of(row)).get(0);
    }

    /** {@code rows} as {@code me} sees them; order is kept. */
    List<GroupMessage> messages(UUID viewer, MemberRow me, List<MessageRow> rows) {
        if (rows.isEmpty()) {
            return List.of();
        }
        Map<UUID, List<UUID>> mentions = repo.mentions(rows.stream().map(MessageRow::id).toList());
        Map<UUID, MessageRow> replies = repo.messages(rows.stream()
                .map(MessageRow::replyToMessageId).filter(Objects::nonNull).toList());
        Set<UUID> ids = new HashSet<>();
        List<Map<String, Object>> parsed = new ArrayList<>(rows.size());
        for (MessageRow r : rows) {
            Map<String, Object> event = r.system() ? events.parse(r.systemEvent()) : null;
            parsed.add(event);
            if (event != null) {
                ids.add(GroupEvents.id(event.get("actorId")));
                ids.addAll(GroupEvents.ids(event.get("targetIds")));
            } else {
                ids.add(r.senderId());
                ids.addAll(mentions.getOrDefault(r.id(), List.of()));
            }
        }
        replies.values().forEach(r -> ids.add(r.senderId()));
        Map<UUID, Person> who = people.resolve(ids);
        List<GroupMessage> out = new ArrayList<>(rows.size());
        for (int i = 0; i < rows.size(); i++) {
            MessageRow r = rows.get(i);
            Map<String, Object> event = parsed.get(i);
            ReplyPreview reply = null;
            if (r.replyToMessageId() != null) {
                MessageRow target = replies.get(r.replyToMessageId());
                if (target != null) {
                    boolean visible = target.sequenceNo() > me.visibleFromSeq();
                    reply = new ReplyPreview(target.id(), nameOf(who, target.senderId()),
                            visible && !target.deleted() ? preview(target.body()) : null,
                            target.deleted());
                }
            }
            List<Person> mentioned = r.deleted() || r.system() ? List.of()
                    : mentions.getOrDefault(r.id(), List.of()).stream().map(who::get).toList();
            out.add(new GroupMessage(r.id(), r.roomId(), r.sequenceNo(), r.system() ? "SYSTEM" : "TEXT",
                    r.system() ? null : who.get(r.senderId()),
                    r.system() || r.deleted() ? null : r.body(), r.deleted(), reply, mentioned,
                    event == null ? null : systemEvent(event, who), r.createdAt(),
                    viewer.equals(r.senderId()) ? r.clientMessageId() : null));
        }
        return out;
    }

    // =================== summaries ===================

    List<GroupSummary> summaries(List<SummaryRow> rows) {
        Set<UUID> ids = new HashSet<>();
        List<Map<String, Object>> parsed = new ArrayList<>(rows.size());
        for (SummaryRow r : rows) {
            ids.addAll(r.avatarIds());
            MessageRow last = r.lastMessage();
            Map<String, Object> event = last != null && last.system()
                    ? events.parse(last.systemEvent()) : null;
            parsed.add(event);
            if (event != null) {
                ids.add(GroupEvents.id(event.get("actorId")));
                ids.addAll(GroupEvents.ids(event.get("targetIds")));
            } else if (last != null) {
                ids.add(last.senderId());
            }
        }
        Map<UUID, Person> who = people.resolve(ids);
        List<GroupSummary> out = new ArrayList<>(rows.size());
        for (int i = 0; i < rows.size(); i++) {
            SummaryRow r = rows.get(i);
            MessageRow m = r.lastMessage();
            LastMessage last = null;
            Instant activity = r.joinedAt();
            if (m != null) {
                Map<String, Object> event = parsed.get(i);
                SystemEventView view = event == null ? null : systemEvent(event, who);
                String preview = m.deleted() ? null
                        : view != null ? systemText(view) : preview(m.body());
                last = new LastMessage(m.sequenceNo(), m.system() ? null : m.senderId(),
                        m.system() ? null : nameOf(who, m.senderId()), preview,
                        m.system() ? "SYSTEM" : "TEXT", view, m.deleted(), m.createdAt());
                activity = m.createdAt();
            }
            out.add(new GroupSummary(r.id(), r.name(), r.memberCount(), r.role().name(),
                    r.level().name(), r.unreadCount(), r.unreadMentionCount(), last, activity,
                    r.avatarIds().stream().map(who::get).toList(), r.adminsOnlySend(),
                    r.membersCanAdd()));
        }
        return out;
    }

    // =================== helpers ===================

    SystemEventView systemEvent(Map<String, Object> event, Map<UUID, Person> who) {
        UUID actor = GroupEvents.id(event.get("actorId"));
        Object name = event.get("name");
        return new SystemEventView(String.valueOf(event.get("kind")),
                actor == null ? null : who.get(actor),
                GroupEvents.ids(event.get("targetIds")).stream().map(who::get).toList(),
                name == null ? null : String.valueOf(name));
    }

    /**
     * English fallback for a system line in previews. The app renders its own
     * (translated) text from {@code systemEvent}.
     */
    static String systemText(SystemEventView e) {
        String actor = e.actor() == null ? null : e.actor().displayName();
        String targets = e.targets().stream().map(Person::displayName)
                .collect(Collectors.joining(", "));
        return switch (e.kind()) {
            case "CREATED" -> actor + " created the group";
            case "ADDED" -> actor + " added " + targets;
            case "JOINED" -> actor + " joined";
            case "LEFT" -> actor + " left";
            case "REMOVED" -> actor + " removed " + targets;
            case "RENAMED" -> actor + " renamed the group to " + e.name();
            case "ADMIN_GRANTED" -> actor == null ? targets + " is now an admin"
                    : actor + " made " + targets + " an admin";
            case "ADMIN_REVOKED" -> actor + " removed " + targets + " as admin";
            case "SETTINGS_CHANGED" -> actor + " changed the group settings";
            default -> "";
        };
    }

    static String preview(String body) {
        if (body == null) {
            return null;
        }
        return body.length() > PREVIEW ? body.substring(0, PREVIEW) + "…" : body;
    }

    private static String nameOf(Map<UUID, Person> who, UUID id) {
        Person p = id == null ? null : who.get(id);
        return p == null ? null : p.displayName();
    }
}
