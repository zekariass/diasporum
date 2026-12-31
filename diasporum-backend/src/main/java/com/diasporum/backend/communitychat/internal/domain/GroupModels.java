package com.diasporum.backend.communitychat.internal.domain;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Group chat records: the REST shapes of docs/design/group-chats.md §4 (JSON, camelCase)
 * and the rows the persistence layer reads.
 */
public final class GroupModels {

    private GroupModels() {
    }

    // =================== limits and vocabularies ===================

    public static final int MAX_SEATS = 50;
    public static final int MAX_GROUPS_CREATED_PER_DAY = 10;
    public static final int MAX_INVITES_PER_DAY = 50;
    public static final int MAX_ACTIVE_GROUPS = 200;
    public static final int MAX_NAME = 60;
    public static final int MAX_DESCRIPTION = 300;
    public static final int MAX_BODY = 10_000;
    public static final int DECLINE_COOLDOWN_DAYS = 30;

    public enum Role { ADMIN, MEMBER }

    public enum Status { INVITED, ACTIVE, LEFT, REMOVED, DECLINED }

    public enum NotificationLevel { ALL, MENTIONS, OFF }

    public enum AddMode { DIRECT, INVITE, NOT_ALLOWED }

    /** Why a candidate has its {@link AddMode}. */
    public enum AddReason { FOLLOWS_YOU, NEEDS_INVITE, NOT_ACCEPTING, ALREADY_MEMBER, INVITE_PENDING }

    /** {@code chat_messages.system_event.kind}. */
    public enum SystemKind {
        CREATED, ADDED, JOINED, LEFT, REMOVED, RENAMED, ADMIN_GRANTED, ADMIN_REVOKED,
        SETTINGS_CHANGED
    }

    // =================== REST shapes ===================

    /** A user as groups show them. */
    public record Person(UUID userId, String displayName, String avatarUrl) {
    }

    public record LastMessage(long sequenceNo, UUID senderId, String senderName, String preview,
            String type, SystemEventView systemEvent, boolean deleted, Instant createdAt) {
    }

    public record GroupSummary(UUID id, String name, int memberCount, String myRole,
            String notificationLevel, long unreadCount, long unreadMentionCount,
            LastMessage lastMessage, Instant lastActivityAt, List<Person> avatarPeople,
            boolean adminsOnlySend, boolean membersCanAdd) {
    }

    public record GroupInvite(UUID groupId, String name, String description, int memberCount,
            Person invitedBy, List<Person> knownMembers, Instant invitedAt) {
    }

    public record GroupCandidate(Person person, String addMode, String reason) {
    }

    public record GroupMember(Person person, String role, String status, Person addedBy,
            Person invitedBy, Instant joinedAt) {
    }

    public record GroupDetail(UUID id, String name, String description, Instant createdAt,
            Person createdBy, boolean membersCanAdd, boolean adminsOnlySend, String myRole,
            String notificationLevel, long myLastReadSeq, int memberCount, long lastMessageSeq,
            List<GroupMember> members) {
    }

    /**
     * {@code name} is set on RENAMED only: the name the group was given then.
     */
    public record SystemEventView(String kind, Person actor, List<Person> targets, String name) {
    }

    /**
     * {@code preview} is null when the replied-to message is from before the viewer joined.
     */
    public record ReplyPreview(UUID messageId, String senderName, String preview, boolean deleted) {
    }

    public record GroupMessage(UUID id, UUID groupId, long sequenceNo, String type, Person sender,
            String body, boolean deleted, ReplyPreview replyTo, List<Person> mentions,
            SystemEventView systemEvent, Instant createdAt, String clientMessageId) {
    }

    public record MessagePage(List<GroupMessage> items, boolean hasMore) {
    }

    public record AddResult(List<UUID> added, List<UUID> invited) {
    }

    public record CreateResult(GroupDetail group, List<UUID> added, List<UUID> invited) {
    }

    public record SeenView(List<Person> seenBy, List<Person> notSeen) {
    }

    // =================== commands ===================

    public record CreateGroupCommand(String name, String description, Boolean membersCanAdd,
            Boolean adminsOnlySend, List<UUID> memberIds) {
    }

    public record UpdateGroupCommand(String name, String description, Boolean membersCanAdd,
            Boolean adminsOnlySend) {
    }

    public record SendCommand(String body, String clientMessageId, UUID replyToMessageId,
            List<UUID> mentionedUserIds) {
    }

    // =================== rows ===================

    public record RoomRow(UUID id, String name, String description, UUID createdBy,
            boolean membersCanAdd, boolean adminsOnlySend, long lastMessageSeq, Instant createdAt,
            boolean active) {
    }

    public record MemberRow(UUID roomId, UUID userId, Role role, Status status, UUID invitedBy,
            UUID addedBy, long visibleFromSeq, Instant invitedAt, Instant joinedAt,
            Instant respondedAt) {

        public boolean active() {
            return status == Status.ACTIVE;
        }

        public boolean admin() {
            return status == Status.ACTIVE && role == Role.ADMIN;
        }
    }

    /** Read state of one member: cursor and notification level. */
    public record MemberState(UUID userId, long lastReadSeq, NotificationLevel level) {
    }

    public record MessageRow(UUID id, UUID roomId, UUID senderId, String clientMessageId,
            long sequenceNo, String body, String type, UUID replyToMessageId, String systemEvent,
            Instant createdAt, Instant deletedAt) {

        public boolean system() {
            return "SYSTEM".equals(type);
        }

        public boolean deleted() {
            return deletedAt != null;
        }
    }

    public record InsertedMessage(UUID id, long sequenceNo, Instant createdAt) {
    }

    /** One row of the caller's group list before people are resolved. */
    public record SummaryRow(UUID id, String name, boolean membersCanAdd, boolean adminsOnlySend,
            Role role, NotificationLevel level, Instant joinedAt, int memberCount,
            long unreadCount, long unreadMentionCount, MessageRow lastMessage,
            List<UUID> avatarIds) {
    }

    public record InviteRow(UUID roomId, String name, String description, UUID invitedBy,
            Instant invitedAt, int memberCount) {
    }
}
