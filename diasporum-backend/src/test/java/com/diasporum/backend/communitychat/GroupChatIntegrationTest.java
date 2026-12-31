package com.diasporum.backend.communitychat;

import static com.diasporum.backend.communitychat.GroupChatTestSupport.assertCode;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.communitychat.internal.application.GroupMessageService;
import com.diasporum.backend.communitychat.internal.application.GroupService;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.CreateGroupCommand;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.CreateResult;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupCandidate;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupMember;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.GroupMessage;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Person;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.SendCommand;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.UpdateGroupCommand;
import com.diasporum.backend.moderation.ModerationTargetHandler;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Private group chats against a migrated PostGIS database: who may be added (addMode),
 * creating, invites, history, roles, limits, messages, read cursors and notification levels
 * (docs/design/group-chats.md). Realtime fan-out is {@link GroupChatRealtimeIntegrationTest}.
 */
@SpringBootTest
@Testcontainers
@AutoConfigureMockMvc
class GroupChatIntegrationTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @Autowired GroupService groups;
    @Autowired GroupMessageService messages;
    @Autowired List<ModerationTargetHandler> handlers;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private GroupChatTestSupport fx;
    /** u1 owns the groups; u2 follows u1; u3 is a stranger with default privacy. */
    private UUID u1, u2, u3;

    @BeforeEach
    void setUp() {
        fx = new GroupChatTestSupport(ctx, jdbc);
        fx.clean();
        u1 = fx.user("g1");
        u2 = fx.user("g2");
        u3 = fx.user("g3");
        fx.follow(u2, u1);
    }

    private CreateResult create(UUID owner, String name, UUID... members) {
        return groups.create(owner, new CreateGroupCommand(name, null, null, null, List.of(members)));
    }

    private GroupMessage send(UUID sender, UUID group, String body) {
        return messages.send(sender, group, new SendCommand(body, UUID.randomUUID().toString(), null,
                null));
    }

    private Map<UUID, GroupCandidate> candidates(UUID actor, UUID groupId) {
        return groups.candidates(actor, null, groupId, null).stream()
                .collect(Collectors.toMap(c -> c.person().userId(), c -> c));
    }

    private static List<UUID> ids(List<Person> people) {
        return people.stream().map(Person::userId).toList();
    }

    private UsernamePasswordAuthenticationToken auth(UUID id) {
        return new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(id,
                UUID.randomUUID(), "t@t.com", List.of()), null, List.of());
    }

    // =================== addMode ===================

    @Test
    void addModeFollowsPrivacyAndBlocks() {
        UUID none = fx.user("g-none");
        UUID toggledOff = fx.user("g-off");
        UUID blocker = fx.user("g-blocker");
        UUID blocked = fx.user("g-blocked");
        // u1's pool: u2 follows u1; u1 follows the others.
        for (UUID u : List.of(u3, none, toggledOff, blocker, blocked)) {
            fx.follow(u1, u);
        }
        fx.dmPrivacy(none, "NONE", false);
        fx.follow(toggledOff, u1);
        fx.groupAddByFollowing(toggledOff, false);
        fx.follow(blocker, u1);
        fx.block(blocker, u1);
        fx.block(u1, blocked);

        var c = candidates(u1, null);
        assertEquals("DIRECT", c.get(u2).addMode());
        assertEquals("FOLLOWS_YOU", c.get(u2).reason());
        assertEquals("INVITE", c.get(u3).addMode());
        assertEquals("NEEDS_INVITE", c.get(u3).reason());
        assertEquals("NOT_ALLOWED", c.get(none).addMode());
        assertEquals("NOT_ACCEPTING", c.get(none).reason());
        assertEquals("INVITE", c.get(toggledOff).addMode());
        // A block in either direction is never listed, so it is never revealed.
        assertFalse(c.containsKey(blocker));
        assertFalse(c.containsKey(blocked));
        assertFalse(c.containsKey(u1));

        assertCode(403, "GROUP_MEMBER_NOT_ADDABLE", () -> create(u1, "Blocked", blocker));
        assertCode(403, "GROUP_MEMBER_NOT_ADDABLE", () -> create(u1, "Blocked", blocked));
        assertCode(403, "GROUP_MEMBER_NOT_ADDABLE", () -> create(u1, "Closed", none));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM chat_rooms WHERE room_type='GROUP'",
                Integer.class));

        var r = create(u1, "Mixed", toggledOff);
        assertEquals(List.of(), r.added());
        assertEquals(List.of(toggledOff), r.invited());

        // A blocked pair already in a group stays out of the "add people" list too.
        UUID g = create(u1, "Family", u2).group().id();
        var forGroup = candidates(u1, g);
        assertEquals("ALREADY_MEMBER", forGroup.get(u2).reason());
        assertEquals("NOT_ALLOWED", forGroup.get(u2).addMode());
        groups.addMembers(u1, g, List.of(u3));
        assertEquals("INVITE_PENDING", candidates(u1, g).get(u3).reason());
    }

    @Test
    void candidatesFilterByNameAndIncludeRecentDmPartners() {
        UUID dm = fx.user("g-dm-partner");
        jdbc.update("INSERT INTO direct_conversations(participant_a_id,participant_b_id,status,"
                + "created_by) VALUES(least(?::uuid,?::uuid),greatest(?::uuid,?::uuid),'ACCEPTED',?)",
                u1, dm, u1, dm, u1);
        var all = candidates(u1, null);
        assertTrue(all.containsKey(dm));
        assertEquals("INVITE", all.get(dm).addMode());
        var named = groups.candidates(u1, "G2", null, 5);
        assertEquals(List.of(u2), named.stream().map(c -> c.person().userId()).toList());
        assertEquals("g2", named.get(0).person().displayName());
    }

    // =================== create ===================

    @Test
    void createWithMixedMembers() {
        UUID closed = fx.user("g-closed");
        fx.dmPrivacy(closed, "NONE", false);
        var r = groups.create(u1, new CreateGroupCommand("  Leeds Parents  ", "School tips", null, null,
                List.of(u2, u3, closed, u1)));
        assertEquals(List.of(u2), r.added());
        assertEquals(List.of(u3), r.invited());
        var g = r.group();
        assertEquals("Leeds Parents", g.name());
        assertEquals("School tips", g.description());
        assertEquals("ADMIN", g.myRole());
        assertEquals(2, g.memberCount());
        assertTrue(g.membersCanAdd());
        assertFalse(g.adminsOnlySend());
        assertEquals(u1, g.createdBy().userId());
        assertEquals(List.of(u1, u2, u3), g.members().stream().map(m -> m.person().userId()).toList());
        GroupMember invited = g.members().get(2);
        assertEquals("INVITED", invited.status());
        assertEquals(u1, invited.invitedBy().userId());
        assertNull(invited.joinedAt());
        assertEquals(u1, g.members().get(1).addedBy().userId());
        assertEquals("ADMIN", g.members().get(0).role());
        assertNull(fx.status(g.id(), closed));

        assertEquals(List.of("GROUP_ADDED"), fx.notificationTypes(u2));
        assertEquals(List.of("GROUP_INVITE"), fx.notificationTypes(u3));
        assertEquals("CHAT_ROOM", jdbc.queryForObject("SELECT target_type FROM notifications"
                + " WHERE recipient_user_id=?", String.class, u3));

        // The directly added member sees the group from its start; the invitee sees nothing.
        var history = messages.messages(u2, g.id(), null, null).items();
        assertEquals(List.of("ADDED", "CREATED"), history.stream()
                .map(m -> m.systemEvent().kind()).toList());
        assertEquals(List.of(u2), ids(history.get(0).systemEvent().targets()));
        assertEquals(u1, history.get(0).systemEvent().actor().userId());
        assertNull(history.get(0).sender());
        assertNull(history.get(0).body());
        assertCode(404, "GROUP_NOT_FOUND", () -> groups.detail(u3, g.id()));
        assertCode(404, "GROUP_NOT_FOUND", () -> messages.messages(u3, g.id(), null, null));
        assertCode(400, "GROUP_NAME_INVALID", () -> create(u1, "   "));
        assertCode(400, "GROUP_NAME_INVALID", () -> create(u1, "x".repeat(61)));

        var invites = groups.invites(u3);
        assertEquals(1, invites.size());
        assertEquals(g.id(), invites.get(0).groupId());
        assertEquals(2, invites.get(0).memberCount());
        assertEquals(u1, invites.get(0).invitedBy().userId());
        assertEquals(List.of(), invites.get(0).knownMembers());
        fx.follow(u3, u2);
        assertEquals(List.of(u2), ids(groups.invites(u3).get(0).knownMembers()));
    }

    @Test
    void restApiShapes() throws Exception {
        String created = mvc.perform(post("/api/v1/groups").with(authentication(auth(u1)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Rest\",\"memberIds\":[\"" + u2 + "\",\"" + u3 + "\"]}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.group.name").value("Rest"))
                .andExpect(jsonPath("$.group.members[0].person.displayName").value("g1"))
                .andExpect(jsonPath("$.group.members[0].person.avatarUrl").isEmpty())
                .andExpect(jsonPath("$.added[0]").value(u2.toString()))
                .andExpect(jsonPath("$.invited[0]").value(u3.toString()))
                .andReturn().getResponse().getContentAsString();
        UUID g = UUID.fromString(com.jayway.jsonpath.JsonPath.read(created, "$.group.id"));
        mvc.perform(post("/api/v1/groups/" + g + "/messages").with(authentication(auth(u2)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"hi @g1\",\"clientMessageId\":\"c-1\",\"mentionedUserIds\":[\""
                                + u1 + "\"]}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.type").value("TEXT"))
                .andExpect(jsonPath("$.groupId").value(g.toString()))
                .andExpect(jsonPath("$.sender.userId").value(u2.toString()))
                .andExpect(jsonPath("$.mentions[0].userId").value(u1.toString()))
                .andExpect(jsonPath("$.clientMessageId").value("c-1"))
                .andExpect(jsonPath("$.deleted").value(false));
        mvc.perform(get("/api/v1/groups").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(g.toString()))
                .andExpect(jsonPath("$[0].unreadCount").value(1))
                .andExpect(jsonPath("$[0].unreadMentionCount").value(1))
                .andExpect(jsonPath("$[0].lastMessage.type").value("TEXT"))
                .andExpect(jsonPath("$[0].lastMessage.senderName").value("g2"))
                .andExpect(jsonPath("$[0].lastMessage.preview").value("hi @g1"))
                .andExpect(jsonPath("$[0].avatarPeople[0].userId").value(u2.toString()))
                .andExpect(jsonPath("$[0].notificationLevel").value("ALL"))
                .andExpect(jsonPath("$[0].myRole").value("ADMIN"));
        mvc.perform(get("/api/v1/groups/" + g + "/messages?limit=1").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hasMore").value(true))
                .andExpect(jsonPath("$.items[0].body").value("hi @g1"))
                .andExpect(jsonPath("$.items[0].clientMessageId").isEmpty());
        mvc.perform(get("/api/v1/groups/invites").with(authentication(auth(u3))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].groupId").value(g.toString()))
                .andExpect(jsonPath("$[0].invitedBy.userId").value(u1.toString()));
        mvc.perform(get("/api/v1/groups/" + g).with(authentication(auth(u3))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("GROUP_NOT_FOUND"));
        mvc.perform(post("/api/v1/groups/" + g + "/invite/decline").with(authentication(auth(u3))))
                .andExpect(status().isNoContent());
        mvc.perform(post("/api/v1/groups/" + g + "/read").with(authentication(auth(u1)))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"lastReadSeq\":3}"))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/groups/candidates?q=g2").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].person.userId").value(u2.toString()))
                .andExpect(jsonPath("$[0].addMode").value("DIRECT"))
                .andExpect(jsonPath("$[0].reason").value("FOLLOWS_YOU"));
        mvc.perform(get("/api/v1/groups/candidates?q=g2&groupId=" + g).with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].addMode").value("NOT_ALLOWED"))
                .andExpect(jsonPath("$[0].reason").value("ALREADY_MEMBER"));
        mvc.perform(post("/api/v1/groups/" + g + "/report").with(authentication(auth(u2)))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"spam\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").isNotEmpty());
        mvc.perform(get("/api/v1/groups")).andExpect(status().isUnauthorized());
    }

    // =================== invites ===================

    @Test
    void inviteAcceptDeclineAndReport() {
        UUID u4 = fx.user("g4");
        UUID u5 = fx.user("g5");
        var r = create(u1, "Invites", u2, u3, u4, u5);
        UUID g = r.group().id();
        assertEquals(List.of(u3, u4, u5), r.invited());
        int inviterNotifications = fx.notificationTypes(u1).size();

        var joined = groups.acceptInvite(u3, g);
        assertEquals("MEMBER", joined.myRole());
        assertEquals(3, joined.memberCount());
        assertEquals("ACTIVE", fx.status(g, u3));
        var u3History = messages.messages(u3, g, null, null).items();
        assertEquals(List.of("JOINED"), u3History.stream().map(m -> m.systemEvent().kind()).toList());
        assertEquals(u3, u3History.get(0).systemEvent().actor().userId());
        assertCode(404, "INVITE_NOT_FOUND", () -> groups.acceptInvite(u3, g));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM notifications WHERE recipient_user_id=?"
                + " AND NOT is_read", Integer.class, u3));

        groups.declineInvite(u4, g, false, null, null);
        assertEquals("DECLINED", fx.status(g, u4));
        assertEquals(List.of(), groups.invites(u4));
        assertCode(404, "INVITE_NOT_FOUND", () -> groups.declineInvite(u4, g, false, null, null));
        // 30 days before the same group may invite them again.
        assertCode(403, "GROUP_MEMBER_NOT_ADDABLE", () -> groups.addMembers(u1, g, List.of(u4)));
        jdbc.update("UPDATE chat_room_members SET responded_at=now()-interval '31 days'"
                + " WHERE room_id=? AND user_id=?", g, u4);
        assertEquals(List.of(u4), groups.addMembers(u1, g, List.of(u4)).invited());

        groups.declineInvite(u5, g, true, "harassment", "Unwanted");
        assertEquals("DECLINED", fx.status(g, u5));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM chat_group_invite_blocks"
                + " WHERE user_id=? AND blocked_inviter_id=?", Integer.class, u5, u1));
        var report = jdbc.queryForMap("SELECT reporter_id,target_type::text AS t,reason,details"
                + " FROM reports WHERE target_id=?", g);
        assertEquals(u5, report.get("reporter_id"));
        assertEquals("CHAT_ROOM", report.get("t"));
        assertEquals("HARASSMENT", report.get("reason"));
        // The inviter can't invite them to any group again.
        UUID other = create(u1, "Other", u2).group().id();
        assertCode(403, "GROUP_MEMBER_NOT_ADDABLE", () -> groups.addMembers(u1, other, List.of(u5)));
        assertEquals("NOT_ALLOWED", candidates(u1, null).getOrDefault(u5,
                new GroupCandidate(null, "NOT_ALLOWED", null)).addMode());
        // Nobody tells the inviter.
        assertEquals(inviterNotifications, fx.notificationTypes(u1).size());

        // A second report-and-decline of the same group skips the duplicate report.
        jdbc.update("UPDATE chat_room_members SET responded_at=now()-interval '31 days'"
                + " WHERE room_id=? AND user_id=?", g, u5);
        jdbc.update("DELETE FROM chat_group_invite_blocks");
        groups.addMembers(u2, g, List.of(u5));
        groups.declineInvite(u5, g, true, null, null);
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM reports WHERE target_id=?",
                Integer.class, g));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM chat_group_invite_blocks"
                + " WHERE user_id=? AND blocked_inviter_id=?", Integer.class, u5, u2));
    }

    // =================== history ===================

    @Test
    void memberWhoJoinedLaterSeesOnlyLaterMessages() {
        UUID g = create(u1, "History", u2).group().id();
        GroupMessage before = send(u1, g, "before you came");
        UUID late = fx.user("g-late");
        fx.follow(late, u2);
        assertEquals(List.of(late), groups.addMembers(u2, g, List.of(late)).added());
        GroupMessage after = send(u2, g, "welcome");

        var seen = messages.messages(late, g, null, null).items();
        assertEquals(List.of(after.id()), seen.stream().filter(m -> m.type().equals("TEXT"))
                .map(GroupMessage::id).toList());
        assertEquals("ADDED", seen.get(1).systemEvent().kind());
        assertEquals(u2, seen.get(1).systemEvent().actor().userId());
        assertCode(400, "REPLY_TARGET_INVALID", () -> messages.send(late, g,
                new SendCommand("re", null, before.id(), null)));
        assertCode(404, "MESSAGE_NOT_FOUND", () -> messages.seen(late, g, before.id()));

        // A reply to an older message shows who wrote it but not what it said.
        GroupMessage reply = messages.send(u1, g, new SendCommand("as I said", null, before.id(), null));
        var replyAsLate = messages.messages(late, g, null, 1).items().get(0);
        assertEquals(reply.id(), replyAsLate.id());
        assertEquals("g1", replyAsLate.replyTo().senderName());
        assertNull(replyAsLate.replyTo().preview());
        assertEquals("before you came", messages.messages(u2, g, null, 1).items().get(0).replyTo()
                .preview());
        var summary = groups.groups(late).get(0);
        assertEquals(2, summary.unreadCount());
        assertEquals("as I said", summary.lastMessage().preview());
    }

    // =================== roles and settings ===================

    @Test
    void adminsOnlySendAndSettings() {
        UUID g = create(u1, "Announcements", u2).group().id();
        assertCode(403, "NOT_GROUP_ADMIN", () -> groups.update(u2, g,
                new UpdateGroupCommand("Mine", null, null, null)));
        var d = groups.update(u1, g, new UpdateGroupCommand("News", "Only news", false, true));
        assertEquals("News", d.name());
        assertTrue(d.adminsOnlySend());
        assertFalse(d.membersCanAdd());
        assertCode(403, "ADMINS_ONLY_SEND", () -> send(u2, g, "can I?"));
        assertEquals("TEXT", send(u1, g, "only me").type());
        assertCode(403, "NOT_GROUP_ADMIN", () -> groups.addMembers(u2, g, List.of(u3)));
        var kinds = messages.messages(u2, g, null, null).items().stream()
                .filter(m -> m.systemEvent() != null).map(m -> m.systemEvent().kind()).toList();
        assertEquals(List.of("SETTINGS_CHANGED", "RENAMED", "ADDED", "CREATED"), kinds);
        assertEquals("News", messages.messages(u2, g, null, null).items().stream()
                .filter(m -> m.systemEvent() != null && m.systemEvent().kind().equals("RENAMED"))
                .findFirst().orElseThrow().systemEvent().name());
        assertCode(400, "GROUP_DESCRIPTION_TOO_LONG", () -> groups.update(u1, g,
                new UpdateGroupCommand(null, "d".repeat(301), null, null)));
        assertNull(groups.update(u1, g, new UpdateGroupCommand(null, "", null, null)).description());

        groups.setRole(u1, g, u2, "ADMIN");
        assertEquals("TEXT", send(u2, g, "now I can").type());
    }

    @Test
    void lastAdminRulesAndLeaving() {
        UUID u4 = fx.user("g4");
        fx.follow(u3, u1);
        UUID g = create(u1, "Roles", u2, u3, u4).group().id();
        assertEquals("INVITED", fx.status(g, u4));
        assertCode(409, "LAST_ADMIN", () -> groups.setRole(u1, g, u1, "MEMBER"));
        assertCode(403, "NOT_GROUP_ADMIN", () -> groups.setRole(u2, g, u3, "ADMIN"));
        assertCode(400, "INVALID_ROLE", () -> groups.setRole(u1, g, u2, "OWNER"));

        // The last admin leaves: the longest-standing active member takes over.
        jdbc.update("UPDATE chat_room_members SET joined_at=now()-interval '1 hour'"
                + " WHERE room_id=? AND user_id=?", g, u3);
        groups.leave(u1, g);
        assertEquals("LEFT", fx.status(g, u1));
        assertCode(404, "GROUP_NOT_FOUND", () -> groups.detail(u1, g));
        var d = groups.detail(u3, g);
        assertEquals("ADMIN", d.myRole());
        var last = messages.messages(u3, g, null, 2).items();
        assertEquals("ADMIN_GRANTED", last.get(0).systemEvent().kind());
        assertNull(last.get(0).systemEvent().actor());
        assertEquals(List.of(u3), ids(last.get(0).systemEvent().targets()));
        assertEquals("LEFT", last.get(1).systemEvent().kind());

        // Promote, then step down while another admin remains.
        groups.setRole(u3, g, u2, "ADMIN");
        assertEquals("MEMBER", groups.setRole(u3, g, u3, "MEMBER").myRole());
        assertCode(409, "LAST_ADMIN", () -> groups.setRole(u2, g, u2, "MEMBER"));

        // The last member out closes the group and withdraws its invites.
        groups.leave(u3, g);
        groups.leave(u2, g);
        assertFalse(jdbc.queryForObject("SELECT is_active FROM chat_rooms WHERE id=?", Boolean.class, g));
        assertEquals("REMOVED", fx.status(g, u4));
        assertEquals(List.of(), groups.invites(u4));
        assertEquals(List.of(), groups.groups(u2));
        assertCode(404, "GROUP_NOT_FOUND", () -> groups.leave(u2, g));
    }

    @Test
    void removedMemberLosesAccess() {
        UUID u4 = fx.user("g4");
        fx.follow(u3, u1);
        UUID g = create(u1, "Remove", u2, u3, u4).group().id();
        GroupMessage m = send(u2, g, "hello");
        assertCode(403, "NOT_GROUP_ADMIN", () -> groups.removeMember(u3, g, u2));
        groups.removeMember(u1, g, u2);
        assertEquals("REMOVED", fx.status(g, u2));
        assertCode(404, "GROUP_NOT_FOUND", () -> groups.detail(u2, g));
        assertCode(404, "GROUP_NOT_FOUND", () -> messages.messages(u2, g, null, null));
        assertCode(404, "GROUP_NOT_FOUND", () -> send(u2, g, "still here?"));
        assertEquals(List.of(), groups.groups(u2));
        var removed = messages.messages(u1, g, null, 1).items().get(0).systemEvent();
        assertEquals("REMOVED", removed.kind());
        assertEquals(List.of(u2), ids(removed.targets()));
        assertCode(404, "MEMBER_NOT_FOUND", () -> groups.removeMember(u1, g, u2));
        assertEquals(m.id(), messages.messages(u3, g, null, null).items().stream()
                .filter(x -> "TEXT".equals(x.type())).findFirst().orElseThrow().id());

        // An invite can be cancelled by an admin or by whoever sent it.
        assertCode(403, "NOT_GROUP_ADMIN", () -> groups.removeMember(u3, g, u4));
        groups.removeMember(u1, g, u4);
        assertEquals("REMOVED", fx.status(g, u4));
        assertEquals(List.of(), groups.invites(u4));
    }

    // =================== limits ===================

    @Test
    void fiftyPeoplePerGroupUnderALock() throws Exception {
        List<UUID> f = new ArrayList<>();
        for (int i = 0; i < 50; i++) {
            UUID follower = fx.user("g-f" + i);
            fx.follow(follower, u1);
            f.add(follower);
        }
        // f0 is a member who may add f49 straight away too.
        fx.follow(f.get(49), f.get(0));
        assertCode(409, "GROUP_FULL", () -> groups.create(u1, new CreateGroupCommand("Too big", null,
                null, null, f)));
        UUID g = groups.create(u1, new CreateGroupCommand("Big", null, null, null,
                f.subList(0, 47))).group().id();
        assertEquals(48, groups.detail(u1, g).memberCount());
        assertCode(409, "GROUP_FULL", () -> groups.addMembers(u1, g, List.of(f.get(47), f.get(48),
                f.get(49))));

        // Two people add at once (different users, so only the room lock orders them).
        assertEquals(List.of("ok", "ok"), race(g, f.get(47), f.get(0), f.get(49)));
        assertEquals(50, groups.detail(u1, g).memberCount());

        groups.removeMember(u1, g, f.get(47));
        groups.removeMember(u1, g, f.get(49));
        groups.addMembers(u1, g, List.of(f.get(48)));
        assertEquals(List.of("GROUP_FULL", "ok"), race(g, f.get(47), f.get(0), f.get(49)));
        assertEquals(50, jdbc.queryForObject("SELECT count(*) FROM chat_room_members WHERE room_id=?"
                + " AND status IN ('ACTIVE','INVITED')", Integer.class, g));
    }

    /** u1 adds {@code first} while {@code otherActor} adds {@code second}, concurrently. */
    private List<String> race(UUID g, UUID first, UUID otherActor, UUID second) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<String>> results = new ArrayList<>();
        for (UUID[] job : List.of(new UUID[]{u1, first}, new UUID[]{otherActor, second})) {
            Callable<String> add = () -> {
                go.await();
                try {
                    groups.addMembers(job[0], g, List.of(job[1]));
                    return "ok";
                } catch (ResponseStatusException e) {
                    return e.getReason();
                }
            };
            results.add(pool.submit(add));
        }
        go.countDown();
        List<String> outcomes = new ArrayList<>();
        for (Future<String> r : results) {
            outcomes.add(r.get(30, TimeUnit.SECONDS));
        }
        pool.shutdown();
        return outcomes.stream().sorted().toList();
    }

    @Test
    void dailyAndMembershipLimits() {
        for (int i = 0; i < 10; i++) {
            create(u1, "Group " + i);
        }
        assertCode(429, "GROUP_CREATE_LIMIT", () -> create(u1, "Eleventh"));
        jdbc.update("UPDATE chat_rooms SET created_at=now()-interval '2 days' WHERE created_by=?", u1);
        UUID g = create(u1, "Tomorrow").group().id();

        // 50 invites a day per inviter.
        for (int i = 0; i < 50; i++) {
            UUID filler = fx.user("g-inv" + i);
            jdbc.update("INSERT INTO chat_room_members(room_id,user_id,status,invited_by,invited_at,"
                    + "responded_at) VALUES(?,?,'DECLINED',?,now(),now()-interval '40 days')", g, filler, u1);
        }
        assertCode(429, "GROUP_INVITE_LIMIT", () -> groups.addMembers(u1, g, List.of(u3)));
        // Direct adds are not invites.
        assertEquals(List.of(u2), groups.addMembers(u1, g, List.of(u2)).added());
        jdbc.update("UPDATE chat_room_members SET invited_at=now()-interval '2 days' WHERE invited_by=?", u1);
        assertEquals(List.of(u3), groups.addMembers(u1, g, List.of(u3)).invited());

        // At most 200 active groups per person.
        UUID other = fx.user("g-other");
        jdbc.update("WITH r AS (INSERT INTO chat_rooms(room_type,community_id,name,created_by)"
                + " SELECT 'GROUP',NULL,'bulk '||n,? FROM generate_series(1,200) n RETURNING id)"
                + " INSERT INTO chat_room_members(room_id,user_id,role,status,joined_at)"
                + " SELECT id,?,'MEMBER','ACTIVE',now() FROM r", other, u3);
        assertCode(429, "GROUP_MEMBERSHIP_LIMIT", () -> groups.acceptInvite(u3, g));
        assertCode(429, "GROUP_MEMBERSHIP_LIMIT", () -> create(u3, "One more"));
        assertEquals(200, groups.groups(u3).size());
    }

    // =================== messages ===================

    @Test
    void sendingRepliesMentionsAndDeleting() {
        fx.follow(u3, u1);
        UUID outsider = fx.user("g-outsider");
        UUID g = create(u1, "Chat", u2, u3).group().id();
        UUID otherGroup = create(u1, "Elsewhere", u2).group().id();

        var first = messages.send(u2, g, new SendCommand("  hello  ", "client-1", null, null));
        assertEquals("hello", first.body());
        var replay = messages.send(u2, g, new SendCommand("hello again?", "client-1", null, null));
        assertEquals(first.id(), replay.id());
        assertEquals("hello", replay.body());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM chat_messages WHERE client_message_id"
                + "='client-1'", Integer.class));
        assertCode(409, "MESSAGE_CONFLICT", () -> messages.send(u2, otherGroup,
                new SendCommand("same id", "client-1", null, null)));
        assertCode(400, "MESSAGE_TOO_LONG", () -> send(u2, g, "x".repeat(10_001)));
        assertCode(400, "INVALID_MESSAGE_BODY", () -> send(u2, g, "   "));

        var elsewhere = send(u1, otherGroup, "other room");
        assertCode(400, "REPLY_TARGET_INVALID", () -> messages.send(u2, g,
                new SendCommand("cross", null, elsewhere.id(), null)));
        var reply = messages.send(u3, g, new SendCommand("@g2 @g1 @outsider hi", null, first.id(),
                List.of(u2, u1, outsider, u3)));
        assertEquals(first.id(), reply.replyTo().messageId());
        assertEquals("hello", reply.replyTo().preview());
        assertEquals("g2", reply.replyTo().senderName());
        assertEquals(java.util.Set.of(u2, u1), java.util.Set.copyOf(ids(reply.mentions())));

        // Your own messages, or anyone's as an admin.
        assertCode(403, "NOT_GROUP_ADMIN", () -> messages.delete(u3, g, first.id()));
        messages.delete(u2, g, first.id());
        messages.delete(u2, g, first.id());
        messages.delete(u1, g, reply.id());
        var items = messages.messages(u3, g, null, 2).items();
        assertEquals(reply.id(), items.get(0).id());
        assertTrue(items.get(0).deleted());
        assertNull(items.get(0).body());
        assertEquals(List.of(), items.get(0).mentions());
        assertTrue(items.get(1).deleted());
        assertNull(items.get(1).body());
        assertTrue(messages.messages(u3, g, null, 1).items().get(0).replyTo().deleted());
        var system = messages.messages(u3, g, null, null).items().stream()
                .filter(m -> "SYSTEM".equals(m.type())).findFirst().orElseThrow();
        assertCode(400, "MESSAGE_NOT_DELETABLE", () -> messages.delete(u1, g, system.id()));
        var summary = groups.groups(u1).stream().filter(s -> s.id().equals(g)).findFirst().orElseThrow();
        assertTrue(summary.lastMessage().deleted());
        assertNull(summary.lastMessage().preview());
    }

    @Test
    void chatMutedMemberCannotSendButCanLeave() {
        UUID g = create(u1, "Muted", u2).group().id();
        UUID admin = fx.user("g-admin");
        // A global chat mute needs an authorised platform-moderation session.
        jdbc.execute((java.sql.Connection c) -> {
            try (var st = c.createStatement()) {
                st.execute("SET app.platform_moderator='true'");
                st.execute("INSERT INTO user_mutes(user_id,muted_by,scope,reason) VALUES('" + u2 + "','"
                        + admin + "','CHAT','spam')");
                st.execute("RESET app.platform_moderator");
            }
            return null;
        });
        assertCode(403, "CHAT_MUTED", () -> send(u2, g, "spam"));
        groups.leave(u2, g);
        assertEquals("LEFT", fx.status(g, u2));
    }

    @Test
    void readCursorAndSeenBy() {
        fx.follow(u3, u1);
        UUID g = create(u1, "Seen", u2, u3).group().id();
        var m1 = send(u1, g, "one");
        var m2 = send(u1, g, "two");
        assertEquals(m2.sequenceNo(), groups.detail(u1, g).myLastReadSeq());
        var before = groups.groups(u2).get(0);
        assertEquals(2, before.unreadCount());

        messages.markRead(u2, g, m1.sequenceNo());
        assertEquals(1, groups.groups(u2).get(0).unreadCount());
        var seen = messages.seen(u1, g, m1.id());
        assertEquals(List.of(u2), ids(seen.seenBy()));
        assertEquals(List.of(u3), ids(seen.notSeen()));
        assertEquals(List.of(), ids(messages.seen(u1, g, m2.id()).seenBy()));
        // The cursor never moves back, and can't pass the last message.
        messages.markRead(u2, g, 0L);
        assertEquals(m1.sequenceNo(), groups.detail(u2, g).myLastReadSeq());
        messages.markRead(u2, g, 999L);
        long last = groups.detail(u2, g).lastMessageSeq();
        assertEquals(last, groups.detail(u2, g).myLastReadSeq());
        assertEquals(0, groups.groups(u2).get(0).unreadCount());
        assertEquals(List.of(u2), ids(messages.seen(u1, g, m2.id()).seenBy()));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM notifications WHERE recipient_user_id=?"
                + " AND target_id=? AND NOT is_read", Integer.class, u2, g));
    }

    @Test
    void notificationLevelsDecideWhichPushesAreCreated() {
        UUID u4 = fx.user("g4");
        UUID u5 = fx.user("g5");
        for (UUID u : List.of(u3, u4, u5)) {
            fx.follow(u, u1);
        }
        UUID g = create(u1, "Levels", u2, u3, u4, u5).group().id();
        jdbc.update("DELETE FROM notifications");
        groups.setNotificationLevel(u3, g, "mentions");
        groups.setNotificationLevel(u4, g, "OFF");
        assertCode(400, "INVALID_NOTIFICATION_LEVEL", () -> groups.setNotificationLevel(u4, g, "LOUD"));
        assertEquals("MENTIONS", groups.detail(u3, g).notificationLevel());
        fx.block(u5, u1);

        send(u1, g, "plain");
        assertEquals(List.of("GROUP_MESSAGE"), fx.notificationTypes(u2));
        assertEquals(List.of(), fx.notificationTypes(u3));
        assertEquals(List.of(), fx.notificationTypes(u4));
        assertEquals(List.of(), fx.notificationTypes(u5));
        var push = jdbc.queryForMap("SELECT title,body,target_type,target_id FROM notifications"
                + " WHERE recipient_user_id=?", u2);
        assertEquals("Levels", push.get("title"));
        assertEquals("g1: plain", push.get("body"));
        assertEquals("CHAT_ROOM", push.get("target_type"));
        assertEquals(g, push.get("target_id"));
        // ALL coalesces until the group is read.
        send(u1, g, "plain again");
        assertEquals(List.of("GROUP_MESSAGE"), fx.notificationTypes(u2));

        messages.send(u1, g, new SendCommand("@all", null, null, List.of(u2, u3, u4, u5)));
        assertEquals(List.of("GROUP_MENTION"), fx.notificationTypes(u3));
        assertEquals(List.of(), fx.notificationTypes(u4));
        assertEquals(List.of(), fx.notificationTypes(u5));
        assertTrue(fx.notificationTypes(u2).contains("GROUP_MENTION"));
        assertEquals(1, groups.groups(u4).get(0).unreadMentionCount());

        // A reply to your message counts as a mention.
        var mine = send(u3, g, "my question");
        messages.send(u2, g, new SendCommand("answer", null, mine.id(), null));
        assertEquals(List.of("GROUP_MENTION", "GROUP_MENTION"), fx.notificationTypes(u3));
        assertEquals("OFF", groups.groups(u4).get(0).notificationLevel());
        assertTrue(groups.groups(u4).get(0).unreadCount() > 0);
    }

    // =================== moderation ===================

    @Test
    void moderationHandlerDescribesAndRemoves() {
        ModerationTargetHandler h = handlers.stream()
                .filter(x -> x.targetTypes().contains("CHAT_ROOM")).findFirst().orElseThrow();
        assertTrue(h.targetTypes().contains("CHAT_MESSAGE"));
        UUID g = groups.create(u1, new CreateGroupCommand("Reported", "Bad things", null, null,
                List.of(u2))).group().id();
        var m = send(u2, g, "offensive words");

        var room = h.describe("CHAT_ROOM", g).orElseThrow();
        assertEquals(u1, room.authorId());
        assertNull(room.communityId());
        assertEquals("Reported — Bad things", room.excerpt());
        assertEquals("ACTIVE", room.status());
        var msg = h.describe("CHAT_MESSAGE", m.id()).orElseThrow();
        assertEquals(u2, msg.authorId());
        assertEquals("offensive words", msg.excerpt());
        assertEquals("PUBLISHED", msg.status());
        assertFalse(h.isCommunityModerator(u1, UUID.randomUUID()));

        UUID reportId = messages.report(u1, g, m.id(), "hate", null);
        assertNotNull(reportId);
        assertEquals("CHAT_MESSAGE", jdbc.queryForObject("SELECT target_type::text FROM reports WHERE id=?",
                String.class, reportId));
        assertCode(409, "REPORT_DUPLICATE", () -> messages.report(u1, g, m.id(), "HATE", null));

        h.removeContent("CHAT_MESSAGE", m.id(), "Hate speech");
        assertEquals("REMOVED", h.describe("CHAT_MESSAGE", m.id()).orElseThrow().status());
        assertTrue(messages.messages(u1, g, null, 1).items().get(0).deleted());
        assertTrue(fx.notificationTypes(u2).contains("MODERATION"));

        h.removeContent("CHAT_ROOM", g, "Abusive group");
        h.removeContent("CHAT_ROOM", g, "Abusive group");
        assertEquals("REMOVED", h.describe("CHAT_ROOM", g).orElseThrow().status());
        assertEquals(List.of(), groups.groups(u2));
        assertCode(404, "GROUP_NOT_FOUND", () -> groups.detail(u1, g));
        assertTrue(fx.notificationTypes(u1).contains("MODERATION"));
    }

    @Test
    void erasedAccountLeavesItsGroups() {
        UUID g = create(u1, "Erase", u2, u3).group().id();
        send(u1, g, "bye soon");
        ctx.publishEvent(new com.diasporum.backend.identity.IdentityApi.AccountErasedEvent(u3));
        assertEquals("DECLINED", fx.status(g, u3));
        ctx.publishEvent(new com.diasporum.backend.identity.IdentityApi.AccountErasedEvent(u1));
        assertEquals("LEFT", fx.status(g, u1));
        assertEquals("ADMIN", groups.detail(u2, g).myRole());
        assertTrue(messages.messages(u2, g, null, null).items().stream()
                .filter(x -> "TEXT".equals(x.type())).allMatch(GroupMessage::deleted));
    }
}
