package com.diasporum.backend.communitychat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.diasporum.backend.communitychat.internal.application.GroupMessageService;
import com.diasporum.backend.communitychat.internal.application.GroupService;
import com.diasporum.backend.communitychat.internal.application.GroupTypingService;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.CreateGroupCommand;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.SendCommand;
import com.diasporum.backend.messaging.RealtimeApi;
import com.diasporum.backend.messaging.RecordingRealtimeGateway;
import com.diasporum.backend.messaging.RecordingRealtimeGateway.Delivery;
import com.diasporum.backend.messaging.internal.realtime.OutboxDispatcher;
import com.diasporum.backend.messaging.internal.realtime.RealtimeGateway;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Group realtime: outbox rows (aggregate CHAT_ROOM resolved by the communitychat audience
 * provider, aggregate USER to one person) delivered by the real {@link OutboxDispatcher}, and
 * ephemeral typing through {@link RealtimeApi}. The gateway is a
 * {@link RecordingRealtimeGateway}; each test dispatches by hand.
 */
@SpringBootTest
@Testcontainers
@TestPropertySource(properties = {
        "diasporum.realtime.enabled=true",
        "diasporum.realtime.api-key=test-api-key",
        "diasporum.realtime.client-url=wss://rt.test/connection/websocket",
        "diasporum.realtime.token-hmac-secret=integration-test-hmac-secret-0123456789abcdef",
        "diasporum.messaging.outbox.poll-interval=PT1H"})
class GroupChatRealtimeIntegrationTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @Autowired GroupService groups;
    @Autowired GroupMessageService messages;
    @Autowired GroupTypingService typing;
    @Autowired RealtimeApi realtimeApi;
    @Autowired OutboxDispatcher dispatcher;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;

    @TestBean RealtimeGateway realtime;

    static RealtimeGateway realtime() {
        return new RecordingRealtimeGateway();
    }

    private RecordingRealtimeGateway rt;
    private GroupChatTestSupport fx;
    private UUID admin, member, invitee, removed, outsider;
    private UUID group;

    @BeforeEach
    void setUp() {
        rt = (RecordingRealtimeGateway) realtime;
        rt.reset();
        rt.setUsable(true);
        fx = new GroupChatTestSupport(ctx, jdbc);
        fx.clean();
        admin = fx.user("rt-admin");
        member = fx.user("rt-member");
        invitee = fx.user("rt-invitee");
        removed = fx.user("rt-removed");
        outsider = fx.user("rt-outsider");
        fx.follow(member, admin);
        fx.follow(removed, admin);
        group = groups.create(admin, new CreateGroupCommand("Live", null, null, null,
                List.of(member, invitee, removed))).group().id();
        groups.removeMember(admin, group, removed);
        drain();
        rt.reset();
        rt.setUsable(true);
    }

    /** Dispatches until the outbox is empty. */
    private void drain() {
        for (int i = 0; i < 20; i++) {
            dispatcher.dispatch();
            Integer left = jdbc.queryForObject("SELECT count(*) FROM outbox_events"
                    + " WHERE destination IN ('REALTIME','ABLY') AND published_at IS NULL",
                    Integer.class);
            if (left == null || left == 0) {
                return;
            }
        }
    }

    private Set<UUID> receivers(String type) {
        return rt.deliveries().stream().filter(d -> d.eventType().equals(type))
                .map(d -> UUID.fromString(d.channel().substring("user:".length())))
                .collect(Collectors.toSet());
    }

    private List<Delivery> of(String type) {
        return rt.deliveries().stream().filter(d -> d.eventType().equals(type)).toList();
    }

    @Test
    void messageCreatedReachesActiveMembersOnly() {
        var m = messages.send(member, group, new SendCommand("hello", "rt-1", null, null));
        assertEquals("GROUP_MESSAGE_CREATED", jdbc.queryForObject("SELECT event_type FROM outbox_events"
                + " WHERE aggregate_type='CHAT_ROOM' AND aggregate_id=? AND published_at IS NULL",
                String.class, group));
        drain();
        assertEquals(Set.of(admin, member), receivers("GROUP_MESSAGE_CREATED"));
        Delivery d = of("GROUP_MESSAGE_CREATED").get(0);
        assertTrue(d.broadcast());
        assertEquals(group.toString(), d.data().get("groupId"));
        assertEquals(m.id().toString(), d.data().get("messageId"));
        assertEquals(m.sequenceNo(), ((Number) d.data().get("sequenceNo")).longValue());
        assertEquals(member.toString(), d.data().get("senderId"));
        assertEquals(m.createdAt().toString(), d.data().get("createdAt"));
        assertEquals("GROUP_MESSAGE_CREATED", d.data().get("type"));
        assertTrue(d.data().containsKey("eventId"));

        messages.delete(member, group, m.id());
        messages.markRead(admin, group, null);
        drain();
        assertEquals(Set.of(admin, member), receivers("GROUP_MESSAGE_DELETED"));
        assertEquals(Map.of("groupId", group.toString(), "messageId", m.id().toString()),
                withoutEnvelope(of("GROUP_MESSAGE_DELETED").get(0).data()));
        assertEquals(Set.of(admin, member), receivers("GROUP_READ"));
        assertEquals(admin.toString(), of("GROUP_READ").get(0).data().get("readerId"));
    }

    @Test
    void inviteAndMembershipEventsGoToThePersonConcerned() {
        // setUp: the invite and the removal.
        jdbc.update("DELETE FROM outbox_events");
        UUID late = fx.user("rt-late");
        groups.addMembers(admin, group, List.of(late));
        drain();
        assertEquals(Set.of(late), receivers("GROUP_INVITE_CREATED"));
        assertEquals(Map.of("groupId", group.toString()),
                withoutEnvelope(of("GROUP_INVITE_CREATED").get(0).data()));
        assertEquals(Set.of(admin, member), receivers("GROUP_UPDATED"));

        rt.reset();
        rt.setUsable(true);
        groups.removeMember(admin, group, member);
        drain();
        assertEquals(Set.of(member), receivers("GROUP_MEMBERSHIP_CHANGED"));
        assertEquals("REMOVED", of("GROUP_MEMBERSHIP_CHANGED").get(0).data().get("status"));
        // The removed person hears nothing more from the room.
        assertEquals(Set.of(admin), receivers("GROUP_UPDATED"));
        messages.send(admin, group, new SendCommand("after", null, null, null));
        rt.reset();
        rt.setUsable(true);
        drain();
        assertEquals(Set.of(admin), receivers("GROUP_MESSAGE_CREATED"));

        rt.reset();
        rt.setUsable(true);
        groups.acceptInvite(invitee, group);
        drain();
        assertEquals(Set.of(invitee), receivers("GROUP_MEMBERSHIP_CHANGED"));
        assertEquals("ACTIVE", of("GROUP_MEMBERSHIP_CHANGED").get(0).data().get("status"));
        assertEquals(Set.of(admin, invitee), receivers("GROUP_MESSAGE_CREATED"));
    }

    @Test
    void anEventQueuedBeforeARemovalIsNotDeliveredToTheRemovedMember() {
        messages.send(admin, group, new SendCommand("queued", null, null, null));
        groups.removeMember(admin, group, member);
        drain();
        assertEquals(Set.of(admin), receivers("GROUP_MESSAGE_CREATED"));
        assertEquals(Set.of(member), receivers("GROUP_MEMBERSHIP_CHANGED"));
        assertTrue(rt.deliveries().stream().noneMatch(d ->
                d.channel().equals(RealtimeGateway.userChannel(invitee))
                        || d.channel().equals(RealtimeGateway.userChannel(removed))
                        || d.channel().equals(RealtimeGateway.userChannel(outsider))));
    }

    @Test
    void typingIsEphemeralAndGoesToOtherActiveMembers() {
        UUID third = fx.user("rt-third");
        fx.follow(third, admin);
        groups.addMembers(admin, group, List.of(third));
        jdbc.update("DELETE FROM outbox_events");
        rt.reset();
        rt.setUsable(true);

        typing.typing(member, group, true);
        assertEquals(Set.of(admin, third), receivers("GROUP_TYPING_STARTED"));
        Delivery d = of("GROUP_TYPING_STARTED").get(0);
        assertEquals(Map.of("type", "GROUP_TYPING_STARTED", "groupId", group.toString(),
                "userId", member.toString()), d.data());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM outbox_events", Integer.class));

        // Rate-limited per user and group.
        typing.typing(member, group, true);
        assertEquals(2, of("GROUP_TYPING_STARTED").size());
        typing.typing(member, group, false);
        assertEquals(Set.of(admin, third), receivers("GROUP_TYPING_STOPPED"));

        var notMember = GroupChatTestSupport.fails(() -> typing.typing(removed, group, true));
        assertEquals("GROUP_NOT_FOUND", notMember.getReason());
        GroupChatTestSupport.fails(() -> typing.typing(invitee, group, true));

        // Best effort: a broken transport never reaches the caller.
        rt.failWith(new IllegalStateException("down"));
        typing.typing(admin, group, true);
        realtimeApi.publishEphemeral(List.of(member), "GROUP_TYPING_STARTED", Map.of());
        rt.failWith(null);
        rt.setUsable(false);
        realtimeApi.publishEphemeral(List.of(member), "GROUP_TYPING_STARTED", Map.of());
        assertEquals(2, of("GROUP_TYPING_STARTED").size());
    }

    @Test
    void groupRemovedByModerationTellsEveryMember() {
        var handler = ctx.getBeansOfType(com.diasporum.backend.moderation.ModerationTargetHandler.class)
                .values().stream().filter(h -> h.targetTypes().contains("CHAT_ROOM")).findFirst()
                .orElseThrow();
        handler.removeContent("CHAT_ROOM", group, "Abuse");
        drain();
        assertEquals(Set.of(admin, member, invitee), receivers("GROUP_MEMBERSHIP_CHANGED"));
        assertTrue(of("GROUP_MEMBERSHIP_CHANGED").stream()
                .allMatch(d -> "REMOVED".equals(d.data().get("status"))));
    }

    private static Map<String, Object> withoutEnvelope(Map<String, Object> data) {
        var out = new java.util.HashMap<>(data);
        out.remove("eventId");
        out.remove("type");
        return out;
    }
}
