package com.diasporum.backend.matchmaking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.billing.BillingApi;
import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.matchmaking.internal.application.CancelLikeService;
import com.diasporum.backend.matchmaking.internal.application.DiscoveryService;
import com.diasporum.backend.matchmaking.internal.application.MatchService;
import com.diasporum.backend.matchmaking.internal.application.MatchmakingPhotoService;
import com.diasporum.backend.matchmaking.internal.application.MatchmakingProfileService;
import com.diasporum.backend.matchmaking.internal.application.PhotoRevealService;
import com.diasporum.backend.matchmaking.internal.application.PreferenceService;
import com.diasporum.backend.matchmaking.internal.application.RecordSwipeService;
import com.diasporum.backend.matchmaking.internal.application.RewindSwipeService;
import com.diasporum.backend.matchmaking.internal.application.UnmatchService;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PreferenceCommand;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfileCommand;
import com.diasporum.backend.media.internal.infrastructure.integration.storage.StorageClient;
import com.diasporum.backend.messaging.MessagingApi;
import com.diasporum.backend.messaging.internal.application.ConversationMatchProjection;
import com.diasporum.backend.messaging.internal.application.MessagingService;
import com.diasporum.backend.notifications.NotificationsApi;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import com.diasporum.backend.social.SocialApi;
import java.sql.Date;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Matchmaking workflows on the real migrated PostgreSQL/PostGIS schema. */
@SpringBootTest
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class MatchmakingModuleIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @TestConfiguration
    static class FakeStorage {
        @Bean
        @Primary
        StorageClient storageClient() {
            var metas = new ConcurrentHashMap<String, StorageClient.ObjectMeta>();
            var bytes = new ConcurrentHashMap<String, byte[]>();
            return new StorageClient() {
                public String presignPut(String k, String ct, java.time.Duration t) {
                    metas.put(k, new StorageClient.ObjectMeta(1024, ct));
                    return "https://r2.test/put/" + k;
                }
                public String presignGet(String k, java.time.Duration t) {
                    return "https://r2.test/get/" + k;
                }
                public java.util.Optional<StorageClient.ObjectMeta> head(String k) {
                    return java.util.Optional.ofNullable(metas.get(k));
                }
                public java.util.Optional<byte[]> get(String k) {
                    return java.util.Optional.ofNullable(bytes.get(k));
                }
                public void put(String k, byte[] data, String contentType) {
                    bytes.put(k, data);
                    metas.put(k, new StorageClient.ObjectMeta(data.length, contentType));
                }
                public void delete(String k) {
                    metas.remove(k);
                    bytes.remove(k);
                }
            };
        }
    }

    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired StorageClient storage;
    @Autowired MatchmakingProfileService profiles;
    @Autowired MatchmakingPhotoService photoService;
    @Autowired PreferenceService preferences;
    @Autowired DiscoveryService discovery;
    @Autowired RecordSwipeService swipes;
    @Autowired CancelLikeService cancelLikes;
    @Autowired RewindSwipeService rewinds;
    @Autowired com.diasporum.backend.matchmaking.internal.application.DeferCandidateService deferrals;
    @Autowired com.diasporum.backend.matchmaking.internal.application.PremiumDatingService premium;
    @Autowired MatchService matches;
    @Autowired PhotoRevealService reveals;
    @Autowired com.diasporum.backend.matchmaking.internal.application.CandidateHandles handles;
    @Autowired UnmatchService unmatches;
    @Autowired MessagingService messagingService;
    @Autowired ConversationMatchProjection matchProjection;
    @Autowired CommunityService communityService;
    @MockitoSpyBean SocialApi social;
    @MockitoSpyBean MessagingApi messaging;
    @MockitoSpyBean BillingApi billing;
    @MockitoSpyBean NotificationsApi notifications;

    private UUID u1, u2, u3;

    @BeforeEach
    void clean() {
        for (String table : new String[]{"direct_messages", "message_requests",
                "direct_conversations", "notifications", "outbox_events",
                "billing_usage_records", "billing_entitlement_grants", "billing_subscriptions",
                "matchmaking_swipe_history", "matchmaking_swipes", "matchmaking_deferrals",
                "matchmaking_matches",
                "friendships", "user_follows", "user_blocks", "user_mutes",
                "matchmaking_profiles", "user_privacy_settings", "external_identities", "profiles"}) {
            jdbc.update("DELETE FROM " + table);
        }
        jdbc.update("DELETE FROM billing_plan_entitlements WHERE feature_id IN"
                + " (SELECT id FROM billing_features WHERE feature_key='MATCHMAKING_INTERACT'"
                + " OR feature_key LIKE 'EXTENDED_%')");
        jdbc.update("INSERT INTO billing_plan_entitlements(plan_id,feature_id,enabled,"
                + "quantity_limit,reset_period) SELECT p.id,f.id,true,NULL,'MONTH'"
                + " FROM billing_plans p,billing_features f WHERE p.plan_key='FREE'"
                + " AND f.feature_key='MATCHMAKING_INTERACT'");
        u1 = user("mm1");
        u2 = user("mm2");
        u3 = user("mm3");
        // Module-gated calls (requireActiveModule) need an active community:
        // onboard all three into the seeded ET→DE community — current country
        // equals the destination, so they get DEFAULT access with all modules.
        UUID origin = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='ET'",
                UUID.class);
        UUID dest = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='DE'",
                UUID.class);
        for (UUID u : new UUID[]{u1, u2, u3}) {
            jdbc.update("UPDATE profiles SET origin_country_id=?,"
                    + " current_country_id=? WHERE id=?", origin, dest, u);
            communityService.completeOnboarding(u);
        }
    }

    private UUID user(String subject) {
        UUID id = IdentityTestSupport.provision(ctx, ISSUER, subject);
        jdbc.update("UPDATE profiles SET date_of_birth=?,age_eligibility_confirmed_at=now()"
                + " WHERE id=?", Date.valueOf(LocalDate.of(1990, 1, 1)), id);
        jdbc.update("INSERT INTO user_privacy_settings(user_id,allow_matchmaking_discovery)"
                + " VALUES(?,true) ON CONFLICT(user_id) DO UPDATE SET"
                + " allow_matchmaking_discovery=true", id);
        return id;
    }

    private void activate(UUID userId, String gender) {
        profiles.save(userId, profile(gender, "DRAFT"));
        seedPhoto(userId);
        preferences.replace(userId, preference());
        profiles.save(userId, profile(gender, "ACTIVE"));
    }

    /** READY photo in the gallery. Hidden from others unless the member reveals it. */
    private UUID seedPhoto(UUID userId) {
        UUID media = UUID.randomUUID();
        String key = "mm-test/" + media + ".png";
        try {
            storage.put(key, testPng(), "image/png");
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,"
                + "purpose,mime_type,status,size_bytes,detected_mime_type,uploaded_at)"
                + " VALUES(?,?,'test-bucket',?,'MATCHMAKING_PROFILE_PHOTO','image/png',"
                + "'READY',?,'image/png',now())", media, userId, key, 64 * 64);
        photoService.add(userId, media);
        return media;
    }

    private static ProfileCommand profile(String gender, String status) {
        return profile(gender, null, null, null, status);
    }

    private static ProfileCommand profile(String gender, String avatarKey, Boolean photosPublic,
            Boolean showRealName, String status) {
        return new ProfileCommand(gender, null, null, null, null, null, null, null,
                false, "UNSURE", "NO", "NO", "MODERATE", 170, null, false,
                "NOT_IMPORTANT", false, "Nick " + gender.charAt(0), avatarKey, null, photosPublic,
                showRealName, null, status);
    }

    private static byte[] testPng() throws Exception {
        var image = new java.awt.image.BufferedImage(64, 64,
                java.awt.image.BufferedImage.TYPE_INT_RGB);
        for (int x = 0; x < 64; x++) {
            for (int y = 0; y < 64; y++) {
                image.setRGB(x, y, (x * y) % 256 << 16 | (x + y) % 256);
            }
        }
        var out = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(image, "png", out);
        return out.toByteArray();
    }

    private static PreferenceCommand preference() {
        return new PreferenceCommand(18, 110, null, false, "ANY", "ANY",
                List.of(), List.of(), List.of());
    }

    private int count(String table) {
        Integer value = jdbc.queryForObject("SELECT count(*) FROM " + table, Integer.class);
        return value == null ? 0 : value;
    }

    private static UsernamePasswordAuthenticationToken auth(UUID userId) {
        return new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(userId,
                UUID.randomUUID(), userId + "@test.com", List.of()), null, List.of());
    }

    @Test
    void profileLifecycleRequiresAdultOptInAndPreferences() {
        profiles.save(u1, profile("FEMALE", "DRAFT"));
        assertThrows(ResponseStatusException.class,
                () -> profiles.save(u1, profile("FEMALE", "ACTIVE")));
        preferences.replace(u1, preference());
        // A photo is optional: the avatar stands in for it.
        profiles.save(u1, profile("FEMALE", "ACTIVE"));
        assertEquals("ACTIVE", profiles.profile(u1).status());
        profiles.save(u1, profile("FEMALE", "PAUSED"));
        assertFalse(discoveryEligible(u1));
        profiles.delete(u1);
        assertEquals("DELETED", profiles.profile(u1).status());

        jdbc.update("UPDATE profiles SET date_of_birth=? WHERE id=?",
                Date.valueOf(LocalDate.now().minusYears(17)), u2);
        assertThrows(ResponseStatusException.class, () -> profiles.save(u2, profile("MALE", "DRAFT")));
        assertThrows(ResponseStatusException.class, () -> preferences.replace(u2, preference()));
        assertThrows(ResponseStatusException.class,
                () -> profiles.save(u2, profile("MALE", "ACTIVE")));
    }

    private boolean discoveryEligible(UUID userId) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT matchmaking_user_is_eligible(?)", Boolean.class, userId));
    }

    @Test
    void reciprocalDiscoveryAndSafeRestProjection() throws Exception {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        activate(u3, "FEMALE");
        // Automatic opposite-gender discovery — u1 only ever sees MALE profiles.
        var all = discovery.discover(u1, null, null, null, 20).items();
        assertEquals(1, all.size());
        assertEquals(u2, all.get(0).userId());
        var page = discovery.discover(u1, null, null, null, 1);
        assertEquals(1, page.items().size());
        assertNull(page.nextCursor());

        preferences.replace(u1, preference());
        var compatible = discovery.discover(u1, null, null, null, 1);
        assertEquals(1, compatible.items().size());
        assertEquals(u2, compatible.items().get(0).userId());

        mvc.perform(get("/api/v1/matchmaking/discover").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                // The wire id is u1's handle for u2, never u2's user id.
                .andExpect(jsonPath("$.items[0].userId").value(handles.toHandle(u1, u2).toString()))
                .andExpect(jsonPath("$.items[0].dateOfBirth").doesNotExist())
                .andExpect(jsonPath("$.items[0].addressId").doesNotExist())
                .andExpect(jsonPath("$.items[0].photoMediaId").doesNotExist())
                .andExpect(jsonPath("$.items[0].photos").isArray());
    }

    private String chatPhoto(UUID viewer, UUID conversation) {
        return messagingService.conversations(viewer, null, 20, false).items().stream()
                .filter(c -> c.id().equals(conversation)).findFirst().orElseThrow()
                .other().avatarUrl();
    }

    private static void assertCode(String code, org.junit.jupiter.api.function.Executable call) {
        assertEquals(code, assertThrows(ResponseStatusException.class, call).getReason());
    }

    private String revealState(UUID viewer, UUID matchId) {
        return matches.detail(viewer, matchId).reveal().state();
    }

    private void endRevealLock(UUID matchId) {
        jdbc.update("UPDATE matchmaking_photo_reveals SET locked_until=now()-interval '1 minute'"
                + " WHERE match_id=?", matchId);
    }

    @Test
    void avatarAndNicknameStandInForPhotosAndNameUntilTheMemberOptsIn() throws Exception {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        jdbc.update("UPDATE profiles SET display_name='Real Name' WHERE id=?", u1);

        // Nothing chosen: a platform avatar is assigned and everything stays private.
        var card = discovery.profile(u2, u1);
        assertNotNull(card.avatarKey());
        assertEquals("Nick F", card.displayName());
        assertFalse(card.nameRevealed());
        assertNull(card.photoUrl());
        assertTrue(card.photos().isEmpty());
        assertTrue(card.hasHiddenPhotos());

        profiles.save(u1, profile("FEMALE", "braids", null, null, "ACTIVE"));
        assertEquals("braids", discovery.profile(u2, u1).avatarKey());
        assertCode("INVALID_MATCHMAKING_AVATAR",
                () -> profiles.save(u1, profile("FEMALE", "no-such-avatar", null, null, "ACTIVE")));

        // Public reveal shows the gallery to everyone; the name is a separate choice.
        profiles.save(u1, profile("FEMALE", null, true, null, "ACTIVE"));
        card = discovery.profile(u2, u1);
        assertEquals("braids", card.avatarKey(), "a missing field keeps the stored value");
        assertNotNull(card.photoUrl());
        assertEquals(1, card.photos().size());
        assertFalse(card.hasHiddenPhotos());
        assertEquals("Nick F", card.displayName());
        profiles.save(u1, profile("FEMALE", null, null, true, "ACTIVE"));
        assertEquals("Real Name", discovery.profile(u2, u1).displayName());

        // Artwork needs no session; unknown keys do not reach the file system.
        mvc.perform(get("/api/v1/matchmaking/avatars/braids.png"))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.IMAGE_PNG));
        mvc.perform(get("/api/v1/matchmaking/avatars/nope.png")).andExpect(status().isNotFound());
        for (String key : jdbc.queryForList("SELECT avatar_key FROM matchmaking_avatars", String.class)) {
            mvc.perform(get("/api/v1/matchmaking/avatars/{key}.png", key)).andExpect(status().isOk());
        }
    }

    @Test
    void publicRevealNeedsAPhotoAndEndsWithTheLastOne() {
        profiles.save(u1, profile("FEMALE", "DRAFT"));
        assertCode("MATCHMAKING_PHOTO_REQUIRED",
                () -> profiles.save(u1, profile("FEMALE", null, true, null, "DRAFT")));
        seedPhoto(u1);
        assertTrue(profiles.save(u1, profile("FEMALE", null, true, null, "DRAFT")).photosPublic());
        photoService.delete(u1, photoService.photos(u1).photos().getFirst().id());
        // A photo added later must not become public without a new decision.
        assertFalse(profiles.profile(u1).photosPublic());
    }

    @Test
    void matchRevealIsMutualLockedAndReversibleOnlyAfterTheLock() throws Exception {
        UUID matchId = matchPair();
        // Matching alone reveals neither photos nor names.
        var before = matches.detail(u1, matchId);
        assertNull(before.other().photoUrl());
        assertEquals("Nick M", before.other().displayName());
        assertEquals("NONE", before.reveal().state());
        assertTrue(before.reveal().canRequest());
        assertEquals(24 * 3600, before.reveal().lockSeconds());

        reveals.request(u1, matchId);
        reveals.request(u1, matchId); // a retry changes nothing
        assertEquals("REQUEST_SENT", revealState(u1, matchId));
        assertEquals("REQUEST_RECEIVED", revealState(u2, matchId));
        assertNull(matches.detail(u1, matchId).other().photoUrl(), "asking reveals nothing");
        assertNull(matches.detail(u2, matchId).other().photoUrl());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM notifications WHERE"
                + " recipient_user_id=? AND type='MATCHMAKING_REVEAL_REQUEST'", Integer.class, u2));
        assertCode("MATCHMAKING_REVEAL_NOT_REQUESTED", () -> reveals.accept(u1, matchId));

        mvc.perform(post("/api/v1/matchmaking/matches/{id}/reveal/accept", matchId)
                        .with(authentication(auth(u2))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reveal.state").value("REVEALED"))
                .andExpect(jsonPath("$.reveal.canHide").value(false))
                .andExpect(jsonPath("$.other.userId").value(handles.toHandle(u2, u1).toString()))
                .andExpect(jsonPath("$.other.photoUrl").isNotEmpty());
        assertNotNull(matches.detail(u1, matchId).other().photoUrl());
        assertEquals("Nick M", matches.detail(u1, matchId).other().displayName(),
                "photos do not bring the name with them");
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM notifications WHERE"
                + " recipient_user_id=? AND type='MATCHMAKING_REVEAL_ACCEPTED'", Integer.class, u1));

        // Neither member can take it back within the lock.
        assertCode("MATCHMAKING_REVEAL_LOCKED", () -> reveals.hide(u1, matchId));
        assertCode("MATCHMAKING_REVEAL_LOCKED", () -> reveals.hide(u2, matchId));

        endRevealLock(matchId);
        assertTrue(matches.detail(u2, matchId).reveal().canHide());
        reveals.hide(u2, matchId);
        assertNull(matches.detail(u1, matchId).other().photoUrl());
        assertNull(matches.detail(u2, matchId).other().photoUrl());
        // The member it was hidden from waits; the one who hid may offer again.
        assertEquals("COOLDOWN", matches.detail(u1, matchId).reveal().blockedBy());
        assertNotNull(matches.detail(u1, matchId).reveal().nextRequestAt());
        assertCode("MATCHMAKING_REVEAL_COOLDOWN", () -> reveals.request(u1, matchId));
        reveals.request(u2, matchId);
        reveals.request(u1, matchId); // both asked: that is an agreement
        assertEquals("REVEALED", revealState(u2, matchId));
    }

    @Test
    void matchRevealRequestCanBeDeclinedCancelledAndNeedsPhotosOnBothSides() {
        UUID matchId = matchPair();
        reveals.request(u1, matchId);
        reveals.cancel(u1, matchId);
        assertEquals("NONE", revealState(u2, matchId));
        reveals.request(u1, matchId); // cancelling costs nothing
        reveals.decline(u2, matchId);
        assertCode("MATCHMAKING_REVEAL_COOLDOWN", () -> reveals.request(u1, matchId));
        assertTrue(matches.detail(u2, matchId).reveal().canRequest());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM notifications WHERE"
                + " type::text LIKE 'MATCHMAKING_REVEAL%' AND recipient_user_id=?", Integer.class, u1),
                "a refusal is not announced");

        photoService.delete(u2, photoService.photos(u2).photos().getFirst().id());
        assertEquals("OWN_PHOTO_REQUIRED", matches.detail(u2, matchId).reveal().blockedBy());
        assertCode("MATCHMAKING_PHOTO_REQUIRED", () -> reveals.request(u2, matchId));
        jdbc.update("UPDATE matchmaking_photo_reveals SET cooldown_until=now()-interval '1 minute'"
                + " WHERE match_id=?", matchId);
        reveals.request(u1, matchId);
        assertCode("MATCHMAKING_PHOTO_REQUIRED", () -> reveals.accept(u2, matchId));
        seedPhoto(u2);
        reveals.accept(u2, matchId);
        assertEquals("REVEALED", revealState(u1, matchId));

        assertCode("MATCHMAKING_MATCH_NOT_FOUND", () -> reveals.request(u3, matchId));
    }

    @Test
    void matchRevealIsUnnecessaryWhilePhotosArePublicAndEndsWithTheMatch() {
        UUID matchId = matchPair();
        profiles.save(u2, profile("MALE", null, true, null, "ACTIVE"));
        var fromPrivateSide = matches.detail(u1, matchId);
        assertNotNull(fromPrivateSide.other().photoUrl());
        assertEquals("PHOTOS_ALREADY_VISIBLE", fromPrivateSide.reveal().blockedBy());
        assertCode("MATCHMAKING_PHOTOS_ALREADY_VISIBLE", () -> reveals.request(u1, matchId));

        // u1 is still private, so u2 may ask.
        reveals.request(u2, matchId);
        reveals.accept(u1, matchId);
        assertNotNull(matches.detail(u2, matchId).other().photoUrl());

        // The lock binds hiding, never leaving: unmatching ends the reveal at once.
        unmatches.unmatch(u1, matchId, null);
        assertNull(matches.detail(u2, matchId).reveal());
        assertNull(matches.detail(u2, matchId).other().photoUrl());
        assertCode("MATCHMAKING_MATCH_NOT_ACTIVE", () -> reveals.hide(u1, matchId));
    }

    @Test
    void matchChatKeepsTheNicknameAndStaysApartFromAPersonalThread() throws Exception {
        jdbc.update("UPDATE profiles SET display_name='Real Name' WHERE id=?", u2);
        UUID personal = messaging.ensureAcceptedGeneralConversation(u1, u2);
        messagingService.sendMessage(u2, personal, "hello neighbour", null, null);

        UUID matchId = matchPair();
        UUID chat = matches.detail(u1, matchId).conversationId();
        assertNotEquals(personal, chat);
        messagingService.sendMessage(u2, chat, "hello match", null, null);

        String handle = handles.toHandle(u1, u2).toString();
        for (String path : List.of("", "/" + chat, "/" + chat + "/messages")) {
            String body = mvc.perform(get("/api/v1/conversations" + path)
                            .param("mailbox", "DATING").with(authentication(auth(u1))))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
            assertTrue(body.contains(handle), path);
            assertTrue(body.contains("Nick M"), path);
            assertFalse(body.contains(u2.toString()), path);
            assertFalse(body.contains("Real Name"), path);
        }
        assertEquals("Nick M", jdbc.queryForObject("SELECT title FROM notifications WHERE"
                + " type='DM_MESSAGE' AND recipient_user_id=? AND target_id=?", String.class, u1, chat));

        // The photo appears in the chat only once both agreed.
        assertNull(chatPhoto(u1, chat));
        reveals.request(u1, matchId);
        reveals.accept(u2, matchId);
        assertNotNull(chatPhoto(u1, chat));

        // Unmatching closes the dating thread and leaves the personal one alone.
        unmatches.unmatch(u2, matchId, null);
        assertThrows(ResponseStatusException.class,
                () -> messagingService.sendMessage(u1, chat, "still there?", null, null));
        messagingService.sendMessage(u1, personal, "hi", null, null);
    }

    @Test
    void videosJoinTheGalleryWithinLimitsAndNeverBecomePrimary() {
        profiles.save(u1, profile("FEMALE", "DRAFT"));
        UUID clip = video(u1, 12_000);
        photoService.add(u1, clip);
        var only = photoService.photos(u1).photos().getFirst();
        assertEquals("VIDEO", only.kind());
        assertFalse(only.isPrimary());
        assertCode("MATCHMAKING_PRIMARY_MUST_BE_PHOTO", () -> photoService.setPrimary(u1, only.id()));
        // A video alone has no still to show, so it does not count as a photo.
        assertCode("MATCHMAKING_PHOTO_REQUIRED",
                () -> profiles.save(u1, profile("FEMALE", null, true, null, "DRAFT")));

        UUID tooLong = video(u1, 31_000);
        assertCode("MATCHMAKING_VIDEO_TOO_LONG", () -> photoService.add(u1, tooLong));
        photoService.add(u1, video(u1, 30_000));
        UUID third = video(u1, 5_000);
        assertCode("MATCHMAKING_VIDEO_LIMIT_REACHED", () -> photoService.add(u1, third));

        seedPhoto(u1);
        seedPhoto(u1);
        var gallery = photoService.photos(u1);
        assertEquals(4, gallery.photos().size());
        var primary = gallery.photos().stream().filter(p -> p.isPrimary()).findFirst().orElseThrow();
        assertEquals("PHOTO", primary.kind());
        // Losing the primary promotes the next photo, not an earlier video.
        assertEquals("PHOTO", photoService.delete(u1, primary.id()).photos().stream()
                .filter(p -> p.isPrimary()).findFirst().orElseThrow().kind());
    }

    private UUID video(UUID owner, long durationMs) {
        UUID media = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,"
                + "mime_type,status,duration_ms,uploaded_at) VALUES(?,?,'test-bucket',?,"
                + "'MATCHMAKING_PROFILE_VIDEO','video/mp4','READY',?,now())",
                media, owner, "mm-test/" + media + ".mp4", durationMs);
        return media;
    }

    @Test
    void discoveryFiltersByCountryAndCommunityAndOffersOnlyRelatedOnes() throws Exception {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        activate(u3, "MALE");
        UUID germany = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='DE'", UUID.class);
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('Italy','IT','ITA')"
                + " ON CONFLICT(iso2) DO NOTHING");
        UUID italy = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='IT'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('Matchmaking ET in IT','mm-et-in-it',"
                + "(SELECT id FROM countries WHERE iso2='ET'),?) ON CONFLICT(slug) DO NOTHING", italy);
        UUID home = communityService.activeCommunityId(u1).orElseThrow();
        UUID italian = jdbc.queryForObject("SELECT id FROM communities WHERE slug='mm-et-in-it'",
                UUID.class);

        assertEquals("NOT_JOINED", communityState(italian));
        assertEquals("DATING", communityState(home));
        assertCode("NOT_A_MEMBER", () -> discovery.discover(u1, null, italian, null, 20));
        communityService.join(u1, italian);
        communityService.join(u3, italian);
        assertEquals("JOINED", communityState(italian));
        assertCode("MATCHMAKING_COMMUNITY_NOT_SELECTED",
                () -> discovery.discover(u1, null, italian, null, 20));

        var both = new PreferenceCommand(18, 110, null, false, "ANY", "ANY",
                List.of(), List.of(), List.of(home, italian));
        preferences.replace(u1, both);
        preferences.replace(u3, both);
        assertEquals("DATING", communityState(italian));
        assertEquals(2, discovery.discover(u1, null, null, null, 20).items().size());
        var inItalian = discovery.discover(u1, null, italian, null, 20).items();
        assertEquals(List.of(u3), inItalian.stream().map(p -> p.userId()).toList());
        assertEquals("Matchmaking ET in IT", inItalian.getFirst().communityName());

        // Country is where the member lives, whichever community they share.
        jdbc.update("UPDATE profiles SET current_country_id=? WHERE id=?", italy, u3);
        assertEquals(List.of(u3), discovery.discover(u1, italy, null, null, 20).items().stream()
                .map(p -> p.userId()).toList());
        assertEquals(List.of(u2), discovery.discover(u1, germany, null, null, 20).items().stream()
                .map(p -> p.userId()).toList());
        assertTrue(discovery.discover(u1, germany, italian, null, 20).items().isEmpty());

        var countries = discovery.options(u1).countries();
        assertEquals(germany, countries.getFirst().id());
        assertTrue(countries.getFirst().home());
        assertTrue(countries.stream().anyMatch(c -> c.id().equals(italy)));
        mvc.perform(get("/api/v1/matchmaking/discover").param("countryId", italy.toString())
                        .param("communityId", italian.toString()).with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1));

        // Paging works and its cursor does not carry anyone's user id.
        var first = discovery.discover(u1, null, null, null, 1);
        var second = discovery.discover(u1, null, null, first.nextCursor(), 1);
        assertNotEquals(first.items().getFirst().userId(), second.items().getFirst().userId());
        assertNull(second.nextCursor());
        assertNotEquals(first.items().getFirst().userId().toString(), first.nextCursor());
    }

    private String communityState(UUID community) {
        return discovery.options(u1).communities().stream().filter(c -> c.id().equals(community))
                .findFirst().orElseThrow().state();
    }

    // ---------------- "Not for now" (V100 deferrals) ----------------

    /** u1 (FEMALE) plus four MALE candidates, returned in discovery (user id) order. */
    private List<UUID> fourCandidates() {
        UUID origin = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='ET'", UUID.class);
        UUID dest = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='DE'", UUID.class);
        var extra = new java.util.ArrayList<UUID>();
        for (String subject : new String[]{"mm-defer-a", "mm-defer-b"}) {
            UUID id = user(subject);
            jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=? WHERE id=?",
                    origin, dest, id);
            communityService.completeOnboarding(id);
            extra.add(id);
        }
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        activate(u3, "MALE");
        extra.forEach(id -> activate(id, "MALE"));
        // PostgreSQL's uuid order (unsigned), which is not java.util.UUID's.
        var ordered = walkDiscovery(20);
        assertEquals(java.util.Set.of(u2, u3, extra.get(0), extra.get(1)),
                java.util.Set.copyOf(ordered));
        assertEquals(4, ordered.size());
        return ordered;
    }

    /** Every candidate u1 sees, following cursors page by page. */
    private List<UUID> walkDiscovery(int pageSize) {
        var seen = new java.util.ArrayList<UUID>();
        String cursor = null;
        do {
            var page = discovery.discover(u1, null, null, cursor, pageSize);
            page.items().forEach(p -> seen.add(p.userId()));
            cursor = page.nextCursor();
        } while (cursor != null);
        return seen;
    }

    private int deferralCount(UUID viewer) {
        return jdbc.queryForObject("SELECT count(*) FROM matchmaking_deferrals"
                + " WHERE viewer_user_id=?", Integer.class, viewer);
    }

    @Test
    void notForNowCandidatesComeBackAfterEveryoneNotYetSeenAcrossPages() {
        var c = fourCandidates();

        deferrals.defer(u1, c.get(0));
        deferrals.defer(u1, c.get(1));
        var expected = List.of(c.get(2), c.get(3), c.get(0), c.get(1));
        assertEquals(expected, walkDiscovery(20));
        // Paging crosses from the unseen to the deferred phase at any page size.
        assertEquals(expected, walkDiscovery(1));
        assertEquals(expected, walkDiscovery(3));
        var first = discovery.discover(u1, null, null, null, 3);
        assertEquals(expected.subList(0, 3), first.items().stream().map(p -> p.userId()).toList());
        // The deferred-phase cursor carries the handle, never the user id.
        String decoded = new String(java.util.Base64.getUrlDecoder().decode(first.nextCursor()),
                java.nio.charset.StandardCharsets.UTF_8);
        assertTrue(decoded.startsWith("D|"));
        assertFalse(decoded.contains(c.get(0).toString()));

        // Deferring again moves the candidate to the back.
        deferrals.defer(u1, c.get(0));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM matchmaking_deferrals"
                + " WHERE viewer_user_id=? AND target_user_id=?", Integer.class, u1, c.get(0)));
        assertEquals(List.of(c.get(2), c.get(3), c.get(1), c.get(0)), walkDiscovery(1));

        // Deferred candidates keep every other exclusion.
        matches.block(u1, c.get(1));
        assertEquals(List.of(c.get(2), c.get(3), c.get(0)), walkDiscovery(2));
        // A deferral is not a decision: nothing enters the swipe history.
        assertEquals(0, count("matchmaking_swipe_history"));
    }

    @Test
    void likeOrPassReplacesNotForNowAndOldCursorsStillResume() {
        var c = fourCandidates();
        deferrals.defer(u1, c.get(0));
        deferrals.defer(u1, c.get(1));
        assertEquals(2, deferralCount(u1));

        swipes.record(u1, c.get(1), "LIKE");
        swipes.record(u1, c.get(0), "PASS");
        assertEquals(0, deferralCount(u1));
        assertEquals(List.of(c.get(2), c.get(3)), walkDiscovery(1));
        // A decided candidate cannot be put aside again.
        assertCode("MATCHMAKING_SWIPE_CONFLICT", () -> deferrals.defer(u1, c.get(0)));
        assertCode("MATCHMAKING_SWIPE_CONFLICT", () -> deferrals.defer(u1, c.get(1)));
        // Rewinding the pass brings the candidate back as unseen, not deferred.
        rewinds.rewind(u1);
        assertEquals(List.of(c.get(0), c.get(2), c.get(3)), walkDiscovery(2));

        // A cursor issued before deferrals existed (plain handle) resumes in the first phase.
        deferrals.defer(u1, c.get(2));
        String legacy = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(
                handles.toHandle(u1, c.get(0)).toString()
                        .getBytes(java.nio.charset.StandardCharsets.UTF_8));
        assertEquals(List.of(c.get(3), c.get(2)), discovery.discover(u1, null, null, legacy, 20)
                .items().stream().map(p -> p.userId()).toList());
        assertCode("INVALID_CURSOR", () -> discovery.discover(u1, null, null, "RHxub3Q", 20));

        // Erasing either profile removes the deferral.
        profiles.delete(c.get(2));
        assertEquals(0, deferralCount(u1));
    }

    @Test
    void notForNowEndpointUsesHandlesAndSwipeAccessRules() throws Exception {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        activate(u3, "FEMALE");
        String body = "{\"targetUserId\":\"%s\"}";
        mvc.perform(post("/api/v1/matchmaking/deferrals").with(authentication(auth(u1)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body.formatted(handles.toHandle(u1, u2))))
                .andExpect(status().isNoContent());
        assertEquals(u2, jdbc.queryForObject("SELECT target_user_id FROM matchmaking_deferrals"
                + " WHERE viewer_user_id=?", UUID.class, u1));
        // Discovery still lists the deferred candidate (at the end).
        mvc.perform(get("/api/v1/matchmaking/discover").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].userId").value(handles.toHandle(u1, u2).toString()));

        // Not yourself.
        mvc.perform(post("/api/v1/matchmaking/deferrals").with(authentication(auth(u1)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body.formatted(handles.toHandle(u1, u1))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_MATCHMAKING_DEFERRAL"));
        // The raw user id is not a handle.
        mvc.perform(post("/api/v1/matchmaking/deferrals").with(authentication(auth(u1)))
                        .contentType(MediaType.APPLICATION_JSON).content(body.formatted(u2)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("MATCHMAKING_PROFILE_NOT_FOUND"));
        // Incompatible candidates cannot be probed.
        mvc.perform(post("/api/v1/matchmaking/deferrals").with(authentication(auth(u1)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body.formatted(handles.toHandle(u1, u3))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("MATCHMAKING_PROFILES_INCOMPATIBLE"));
        // Swiping eligibility applies: no active profile, no deferral.
        profiles.save(u3, profile("FEMALE", "PAUSED"));
        mvc.perform(post("/api/v1/matchmaking/deferrals").with(authentication(auth(u3)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body.formatted(handles.toHandle(u3, u2))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("MATCHMAKING_NOT_ELIGIBLE"));
        mvc.perform(post("/api/v1/matchmaking/deferrals").contentType(MediaType.APPLICATION_JSON)
                        .content(body.formatted(handles.toHandle(u1, u2))))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/matchmaking/deferrals").with(authentication(auth(u1)))
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest());
        assertEquals(1, deferralCount(u1));
        assertEquals(0, deferralCount(u3));
    }

    @Test
    void photoGalleryManagementEnforcesLimitPrimaryAndOwnership() throws Exception {
        profiles.save(u1, profile("FEMALE", "DRAFT"));
        var ids = new java.util.ArrayList<UUID>();
        for (int i = 0; i < 6; i++) {
            ids.add(seedPhoto(u1));
        }
        var view = photoService.photos(u1);
        assertEquals(6, view.photos().size());
        assertEquals(6, view.maxPhotos());
        assertTrue(view.photos().get(0).isPrimary());

        // The configured limit is enforced server-side.
        UUID extra = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,"
                + "purpose,mime_type,status,uploaded_at) VALUES(?,?,'test-bucket',?,"
                + "'MATCHMAKING_PROFILE_PHOTO','image/png','READY',now())",
                extra, u1, "mm-test/" + extra);
        assertThrows(ResponseStatusException.class, () -> photoService.add(u1, extra));

        // Foreign media is rejected, even when owned by another active member.
        profiles.save(u2, profile("MALE", "DRAFT"));
        assertThrows(ResponseStatusException.class, () -> photoService.add(u2, ids.get(0)));

        // Duplicate attachments to the same profile are rejected.
        photoService.delete(u1, view.photos().get(0).id());
        assertThrows(ResponseStatusException.class, () -> photoService.add(u1, ids.get(1)));

        // Deleting the primary promotes the next photo in sort order.
        var afterDelete = photoService.photos(u1);
        assertTrue(afterDelete.photos().get(0).isPrimary());
        assertEquals(ids.get(1), afterDelete.photos().get(0).mediaId());

        // Primary selection and deterministic reorder.
        UUID targetId = afterDelete.photos().get(3).id();
        var reprioritized = photoService.setPrimary(u1, targetId);
        assertEquals(1, reprioritized.photos().stream().filter(p -> p.isPrimary()).count());
        var reorderedIds = reprioritized.photos().stream()
                .map(p -> p.id()).toList().reversed();
        var reordered = photoService.reorder(u1, reorderedIds);
        assertEquals(reorderedIds, reordered.photos().stream().map(p -> p.id()).toList());
        assertTrue(reordered.photos().stream().filter(p -> p.isPrimary())
                .findFirst().orElseThrow().id().equals(targetId));

        // The owner view returns presigned original URLs only for READY media.
        assertTrue(photoService.photos(u1).photos().stream()
                .allMatch(p -> p.url() != null && p.url().startsWith("https://r2.test/get/")));
    }

    @Test
    void cancelLikeAndLatestOnlyRewindAppendHistory() {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        activate(u3, "MALE");
        swipes.record(u1, u2, "LIKE");
        assertEquals("WITHDRAWN", cancelLikes.cancel(u1, u2).status());
        assertEquals(2, count("matchmaking_swipe_history"));
        assertThrows(ResponseStatusException.class, () -> rewinds.rewind(u1));

        swipes.record(u1, u3, "PASS");
        assertEquals("REWOUND", rewinds.rewind(u1).status());
        assertEquals(4, count("matchmaking_swipe_history"));
        assertEquals("REWOUND", jdbc.queryForObject("SELECT status::text FROM matchmaking_swipes"
                + " WHERE swiper_user_id=? AND target_user_id=?", String.class, u1, u3));
        assertThrows(ResponseStatusException.class, () -> rewinds.rewind(u1));
    }

    @Test
    void mutualMatchCreatesOnlyConversationAndUnmatchClosesItWithoutLosingHistory() {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        assertFalse(swipes.record(u1, u2, "LIKE").matched());
        var result = swipes.record(u2, u1, "LIKE");
        assertTrue(result.matched());
        assertNotNull(result.conversationId());
        assertEquals(1, count("matchmaking_matches"));
        assertEquals(0, count("friendships"));
        assertEquals(0, count("user_follows"));
        assertEquals(1, count("direct_conversations"));
        assertEquals(2, count("billing_usage_records"));
        assertEquals(4, count("notifications"));
        assertFalse(social.isFriend(u1, u2));
        assertTrue(matchProjection.isMatched(result.conversationId()));

        messagingService.sendMessage(u1, result.conversationId(), "Hello before unmatch", null, null);
        jdbc.update("INSERT INTO user_follows(follower_user_id,followed_user_id) VALUES(?,?)", u1, u2);
        profiles.save(u1, profile("FEMALE", "PAUSED"));
        assertEquals(1, matches.matches(u1, null, 20).items().size());
        var detail = unmatches.unmatch(u1, result.matchId(), null);
        assertEquals("UNMATCHED", detail.status());
        assertFalse(social.isFriend(u1, u2));
        assertFalse(matchProjection.isMatched(result.conversationId()));
        assertEquals("CLOSED", jdbc.queryForObject("SELECT status::text FROM direct_conversations"
                + " WHERE id=?", String.class, result.conversationId()));
        assertThrows(ResponseStatusException.class, () -> messagingService.sendMessage(
                u1, result.conversationId(), "Should not send", null, null));
        assertEquals(1, count("direct_messages"));
        assertEquals(1, count("user_follows"));
        assertNull(detail.conversationId());
        assertTrue(matches.matches(u1, null, 20).items().isEmpty());
        int outbox = count("outbox_events");
        unmatches.unmatch(u2, result.matchId(), null);
        assertEquals(outbox, count("outbox_events"));
        assertThrows(ResponseStatusException.class, () -> swipes.record(u1, u2, "LIKE"));
    }

    @Test
    void concurrentOppositeLikesConvergeWithoutDuplicateSideEffects() throws Exception {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        var pool = Executors.newFixedThreadPool(2);
        var latch = new CountDownLatch(1);
        var first = pool.submit(() -> { latch.await(); return swipes.record(u1, u2, "LIKE"); });
        var second = pool.submit(() -> { latch.await(); return swipes.record(u2, u1, "LIKE"); });
        latch.countDown();
        assertTrue(first.get().matched() || second.get().matched());
        pool.shutdown();
        assertEquals(1, count("matchmaking_matches"));
        assertEquals(0, count("friendships"));
        assertEquals(1, count("direct_conversations"));
        assertEquals(2, count("billing_usage_records"));
        assertEquals(4, count("notifications"));
    }

    @Test
    void matchIntegrationFailureRollsBackSecondSwipeAndAllMatchSideEffects() {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        swipes.record(u1, u2, "LIKE");
        org.mockito.Mockito.doThrow(new IllegalStateException("forced-notification-failure"))
                .when(notifications).create(org.mockito.ArgumentMatchers.argThat(
                        command -> "MATCHMAKING_MATCH".equals(command.type())));
        assertThrows(IllegalStateException.class, () -> swipes.record(u2, u1, "LIKE"));
        assertEquals(0, count("matchmaking_matches"));
        assertEquals(0, count("friendships"));
        assertEquals(0, count("direct_conversations"));
        assertEquals(1, count("billing_usage_records"));
        assertEquals(1, count("matchmaking_swipes"));
        assertEquals(1, count("notifications"));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM outbox_events"
                + " WHERE event_type='MATCHMAKING_MATCHED'", Integer.class));
    }

    @Test
    void configuredQuotaDeniesWithoutRecordingSwipe() {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        jdbc.update("UPDATE billing_plan_entitlements SET quantity_limit=0"
                + " WHERE feature_id IN (SELECT id FROM billing_features"
                + " WHERE feature_key='MATCHMAKING_INTERACT')");
        assertThrows(ResponseStatusException.class, () -> swipes.record(u1, u2, "PASS"));
        assertEquals(0, count("matchmaking_swipes"));
        assertEquals(0, count("matchmaking_swipe_history"));
        assertEquals(0, count("billing_usage_records"));
    }

    @Test
    void referenceDataIsOwnerSafeAndMatchReportsUseSharedQueue() throws Exception {
        UUID country = UUID.randomUUID();
        UUID address = UUID.randomUUID();
        jdbc.update("INSERT INTO countries(id,name,iso2,iso3) VALUES(?,?,?,?)",
                country, "Reference Testland", "ZZ", "ZZZ");
        jdbc.update("INSERT INTO addresses(id,country_id,city,latitude,longitude,owner_user_id,"
                + "visibility) VALUES(?,?,?,?,?,?,'PRIVATE')",
                address, country, "Private City", 9.01, 38.75, u1);

        mvc.perform(get("/api/v1/matchmaking/reference-data").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.genders[0].id").exists())
                .andExpect(jsonPath("$.addresses[0].id").value(address.toString()))
                .andExpect(jsonPath("$.addresses[0].label").value("Private City"))
                .andExpect(jsonPath("$.addresses[0].countryId").value(country.toString()))
                .andExpect(jsonPath("$.addresses[0].latitude").doesNotExist())
                .andExpect(jsonPath("$.addresses[0].longitude").doesNotExist());
        mvc.perform(get("/api/v1/matchmaking/reference-data").with(authentication(auth(u2))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.addresses").isEmpty());

        activate(u1, "FEMALE");
        activate(u2, "MALE");
        swipes.record(u1, u2, "LIKE");
        UUID matchId = swipes.record(u2, u1, "LIKE").matchId();
        mvc.perform(post("/api/v1/matchmaking/matches/{matchId}/report", matchId)
                        .with(authentication(auth(u1))).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"harassment\",\"details\":\"Unsafe behavior\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").exists());
        mvc.perform(post("/api/v1/matchmaking/matches/{matchId}/report", matchId)
                        .with(authentication(auth(u1))).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"HARASSMENT\"}"))
                .andExpect(status().isConflict());
        mvc.perform(post("/api/v1/matchmaking/matches/{matchId}/report", matchId)
                        .with(authentication(auth(u3))).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"SPAM\"}"))
                .andExpect(status().isNotFound());
        assertEquals("MATCHMAKING_MATCH", jdbc.queryForObject("SELECT target_type::text"
                + " FROM reports WHERE target_id=?", String.class, matchId));
    }

    @Test
    void eligibilityEndpointResolvesEveryEntryState() throws Exception {
        // No profile → NO_PROFILE; client shows the Dating intro screen
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.eligible").value(false))
                .andExpect(jsonPath("$.reason").value("NO_PROFILE"))
                .andExpect(jsonPath("$.profileStatus").isEmpty());

        // Draft → PROFILE_INCOMPLETE; client continues setup
        profiles.save(u1, profile("FEMALE", "DRAFT"));
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reason").value("PROFILE_INCOMPLETE"))
                .andExpect(jsonPath("$.profileStatus").value("DRAFT"));

        // Active + adult + opt-in + preferences → ELIGIBLE
        activate(u1, "FEMALE");
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.eligible").value(true))
                .andExpect(jsonPath("$.reason").value("ELIGIBLE"))
                .andExpect(jsonPath("$.hasPreferences").value(true))
                .andExpect(jsonPath("$.adult").value(true))
                .andExpect(jsonPath("$.discoveryOptIn").value(true));

        // Opt-in off → DISCOVERY_OPT_IN_REQUIRED despite the ACTIVE profile
        jdbc.update("UPDATE user_privacy_settings SET allow_matchmaking_discovery=false"
                + " WHERE user_id=?", u1);
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.eligible").value(false))
                .andExpect(jsonPath("$.reason").value("DISCOVERY_OPT_IN_REQUIRED"));
        jdbc.update("UPDATE user_privacy_settings SET allow_matchmaking_discovery=true"
                + " WHERE user_id=?", u1);

        // Paused → PROFILE_PAUSED; suspended → PROFILE_SUSPENDED; both ineligible
        profiles.save(u1, profile("FEMALE", "PAUSED"));
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reason").value("PROFILE_PAUSED"));
        jdbc.update("UPDATE matchmaking_profiles SET status='SUSPENDED',"
                + "suspension_reason='MODERATION' WHERE user_id=?", u1);
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reason").value("PROFILE_SUSPENDED"));

        // Underage → NOT_ADULT even for a completed draft
        jdbc.update("UPDATE profiles SET date_of_birth=? WHERE id=?",
                Date.valueOf(LocalDate.now().minusYears(17)), u2);
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(u2))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reason").value("NOT_ADULT"))
                .andExpect(jsonPath("$.adult").value(false));
    }

    @Test
    void savingBirthDateStampsAdultEligibilityConfirmation() throws Exception {
        // Provisioned user with no DOB — eligibility must route them to the
        // DOB collection form (DOB_REQUIRED), never the adults restriction.
        UUID dob = IdentityTestSupport.provision(ctx, ISSUER, "mm-dob");
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(dob))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reason").value("DOB_REQUIRED"))
                .andExpect(jsonPath("$.hasDateOfBirth").value(false))
                .andExpect(jsonPath("$.adult").value(false));

        // Even draft writes require confirmed adulthood.
        assertThrows(ResponseStatusException.class, () -> profiles.save(dob, profile("FEMALE", "DRAFT")));
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(dob))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reason").value("DOB_REQUIRED"));

        // Saving DOB through the real profile-update path stamps
        // age_eligibility_confirmed_at — required by matchmaking_account_is_adult().
        mvc.perform(patch("/api/v1/me/profile").with(authentication(auth(dob)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dateOfBirth\":\"1990-01-01\"}"))
                .andExpect(status().isOk());
        assertEquals(Boolean.TRUE, jdbc.queryForObject(
                "SELECT age_eligibility_confirmed_at IS NOT NULL FROM profiles WHERE id=?",
                Boolean.class, dob));
        profiles.save(dob, profile("FEMALE", "DRAFT"));
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(dob))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reason").value("PROFILE_INCOMPLETE"))
                .andExpect(jsonPath("$.hasDateOfBirth").value(true))
                .andExpect(jsonPath("$.adult").value(true));
    }

    @Test
    void birthDateIsOneTimeValidatedAndAgeGatedServerSide() throws Exception {
        // Under-18 submission: stored once, then permanently NOT_ADULT.
        UUID minor = IdentityTestSupport.provision(ctx, ISSUER, "mm-minor");
        mvc.perform(patch("/api/v1/me/profile").with(authentication(auth(minor)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dateOfBirth\":\"" + LocalDate.now().minusYears(17) + "\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(minor))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reason").value("NOT_ADULT"))
                .andExpect(jsonPath("$.hasDateOfBirth").value(true))
                .andExpect(jsonPath("$.adult").value(false));

        // Exactly 18 today counts — eligible on the 18th birthday itself.
        UUID adult = IdentityTestSupport.provision(ctx, ISSUER, "mm-just-18");
        mvc.perform(patch("/api/v1/me/profile").with(authentication(auth(adult)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dateOfBirth\":\"" + LocalDate.now().minusYears(18) + "\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/matchmaking/eligibility").with(authentication(auth(adult))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.adult").value(true))
                .andExpect(jsonPath("$.reason").value("NO_PROFILE"));

        // A second submission cannot overwrite the stored DOB — the atomic
        // IS NULL predicate makes the loser fail with 409, value untouched.
        mvc.perform(patch("/api/v1/me/profile").with(authentication(auth(adult)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dateOfBirth\":\"1980-01-01\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DATE_OF_BIRTH_ALREADY_SET"));
        assertEquals(LocalDate.now().minusYears(18), jdbc.queryForObject(
                "SELECT date_of_birth FROM profiles WHERE id=?", LocalDate.class, adult));

        // Future dates are rejected by @Past validation — nothing is stored.
        UUID future = IdentityTestSupport.provision(ctx, ISSUER, "mm-future");
        mvc.perform(patch("/api/v1/me/profile").with(authentication(auth(future)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dateOfBirth\":\"" + LocalDate.now().plusDays(1) + "\"}"))
                .andExpect(status().isBadRequest());
        assertNull(jdbc.queryForObject(
                "SELECT date_of_birth FROM profiles WHERE id=?", LocalDate.class, future));

        // An under-18 account still cannot activate a Dating profile — the
        // write path enforces adult eligibility independently of the UI.
        assertThrows(ResponseStatusException.class, () -> profiles.save(minor, profile("FEMALE", "DRAFT")));
        assertThrows(ResponseStatusException.class, () -> preferences.replace(minor, preference()));
        assertThrows(ResponseStatusException.class,
                () -> profiles.save(minor, profile("FEMALE", "ACTIVE")));
    }

    @Test
    void retriesAndReversedDecisionsKeepOneCurrentStateAndAppendOnlyHistory() {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        swipes.record(u1, u2, "LIKE");
        swipes.record(u1, u2, "LIKE");
        assertEquals(1, count("billing_usage_records"));
        assertEquals(1, count("matchmaking_swipe_history"));
        assertEquals(u2, discovery.sentLikes(u1, null, 20).items().getFirst().userId());
        cancelLikes.cancel(u1, u2);
        assertEquals(u2, discovery.discover(u1, null, null, null, 20).items().getFirst().userId());
        swipes.record(u1, u2, "PASS");
        rewinds.rewind(u1);
        swipes.record(u1, u2, "LIKE");
        var matched = swipes.record(u2, u1, "LIKE");
        assertEquals(matched.matchId(), swipes.record(u2, u1, "LIKE").matchId());
        assertEquals(1, count("matchmaking_matches"));
        assertEquals(1, count("direct_conversations"));
        assertEquals(6, count("matchmaking_swipe_history"));
    }

    @Test
    void safePreviewAndMissingConfirmationAreEnforcedAcrossReadsAndChat() throws Exception {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        jdbc.update("UPDATE profiles SET bio='Find me at my shop',city='Private City' WHERE id=?", u2);
        jdbc.update("UPDATE matchmaking_profiles SET bio='Likes hiking',show_city=false WHERE user_id=?", u2);
        // The preview is what other members get: dating bio only, no hidden city or photo.
        var preview = discovery.preview(u2);
        assertEquals("Likes hiking", preview.bio());
        assertNull(preview.city());
        assertEquals("Germany", preview.country());
        assertNull(preview.photoUrl());
        assertTrue(preview.hasHiddenPhotos());
        jdbc.update("UPDATE matchmaking_profiles SET show_city=true WHERE user_id=?", u2);
        assertEquals("Private City", discovery.preview(u2).city());
        swipes.record(u1, u2, "LIKE");
        var matched = swipes.record(u2, u1, "LIKE");
        jdbc.update("UPDATE profiles SET age_eligibility_confirmed_at=NULL WHERE id=?", u2);
        for (String path : List.of("profile", "profile/preview", "preferences", "discover", "discovery-options", "matches", "reference-data")) {
            mvc.perform(get("/api/v1/matchmaking/" + path).with(authentication(auth(u2))))
                    .andExpect(status().isForbidden());
        }
        assertFalse(messagingService.canAccess(u1, matched.conversationId()));
        assertFalse(messagingService.canAccess(u2, matched.conversationId()));
        assertThrows(ResponseStatusException.class,
                () -> messagingService.sendMessage(u2, matched.conversationId(), "Denied", null, null));
    }

    @Test
    void staleDraftCannotOverwriteActivatedProfileAndReportsWorkAfterBlock() throws Exception {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        assertThrows(ResponseStatusException.class, () -> profiles.save(u1, profile("FEMALE", "DRAFT")));
        mvc.perform(post("/api/v1/matchmaking/blocks/{id}", handles.toHandle(u1, u2))
                        .with(authentication(auth(u1))))
                .andExpect(status().isOk());
        assertNotNull(matches.reportProfile(u1, u2, "HARASSMENT", "Please investigate"));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM reports WHERE target_id=?",
                Integer.class, u2));
    }

    @Test
    void errorEnvelopeCarriesMachineReadableReasonCodes() throws Exception {
        // u2 has no Dating profile — discovery must 403 with the real reason code
        mvc.perform(get("/api/v1/matchmaking/discover").with(authentication(auth(u2))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("MATCHMAKING_NOT_ELIGIBLE"))
                .andExpect(jsonPath("$.message").value("MATCHMAKING_NOT_ELIGIBLE"));
        mvc.perform(get("/api/v1/matchmaking/profile").with(authentication(auth(u1))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("MATCHMAKING_PROFILE_NOT_FOUND"));
    }

    @Test
    void extendedDiscoveryAndConcurrentLastLikeQuotaAreCommunityScoped() throws Exception {
        UUID passTarget = user("mm-extended-pass");
        UUID outsider = user("mm-default-outsider");
        jdbc.update("UPDATE profiles SET origin_country_id=(SELECT id FROM countries WHERE iso2='ET'),"
                + "current_country_id=(SELECT id FROM countries WHERE iso2='DE') WHERE id IN (?,?)",
                passTarget, outsider);
        communityService.completeOnboarding(passTarget);
        communityService.completeOnboarding(outsider);
        for (UUID user : new UUID[]{u1, u2, u3, passTarget, outsider}) {
            activate(user, user.equals(u1) ? "FEMALE" : "MALE");
        }

        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('France','FR','FRA')"
                + " ON CONFLICT(iso2) DO NOTHING");
        UUID france = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='FR'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('Matchmaking ET in FR','mm-et-in-fr',"
                + "(SELECT id FROM countries WHERE iso2='ET'),?) ON CONFLICT(slug) DO NOTHING", france);
        UUID extended = jdbc.queryForObject("SELECT id FROM communities WHERE slug='mm-et-in-fr'",
                UUID.class);
        for (UUID user : new UUID[]{u1, u2, u3, passTarget}) {
            communityService.join(user, extended);
            communityService.setActiveCommunity(user, extended);
        }

        var discovered = discovery.discover(u1, null, null, null, 20).items().stream()
                .map(item -> item.userId()).toList();
        assertEquals(3, discovered.size());
        assertTrue(discovered.containsAll(List.of(u2, u3, passTarget)));
        assertFalse(discovered.contains(outsider));
        assertEquals("MATCHMAKING_PROFILE_NOT_FOUND", assertThrows(ResponseStatusException.class,
                () -> swipes.record(u1, outsider, "LIKE")).getReason());

        jdbc.update("INSERT INTO billing_plan_entitlements(plan_id,feature_id,enabled,"
                + "quantity_limit,reset_period) SELECT p.id,f.id,true,1,'MONTH'"
                + " FROM billing_plans p,billing_features f WHERE p.plan_key='FREE'"
                + " AND f.feature_key='EXTENDED_MATCHMAKING_LIKE'"
                + " ON CONFLICT(plan_id,feature_id) DO UPDATE SET enabled=true,"
                + "quantity_limit=1,reset_period='MONTH'");
        swipes.record(u1, passTarget, "PASS");
        assertEquals(0, count("billing_usage_records"));

        try (var pool = Executors.newFixedThreadPool(2)) {
            var latch = new CountDownLatch(1);
            var first = pool.submit(() -> {
                latch.await();
                try {
                    swipes.record(u1, u2, "LIKE");
                    return u2;
                } catch (ResponseStatusException e) {
                    return e;
                }
            });
            var second = pool.submit(() -> {
                latch.await();
                try {
                    swipes.record(u1, u3, "LIKE");
                    return u3;
                } catch (ResponseStatusException e) {
                    return e;
                }
            });
            latch.countDown();
            Object firstOutcome = first.get();
            Object secondOutcome = second.get();
            assertTrue(firstOutcome instanceof UUID ^ secondOutcome instanceof UUID);
            Object denied = firstOutcome instanceof UUID ? secondOutcome : firstOutcome;
            assertTrue(denied instanceof ResponseStatusException);
            assertEquals("ENTITLEMENT_QUOTA_EXCEEDED",
                    ((ResponseStatusException) denied).getReason());
            UUID chargedTarget = firstOutcome instanceof UUID ? u2 : u3;
            swipes.record(u1, chargedTarget, "LIKE");
        }

        assertEquals(1, count("billing_usage_records"));
        assertEquals(extended, jdbc.queryForObject("SELECT target_id FROM billing_usage_records",
                UUID.class));
        assertEquals(2, count("matchmaking_swipes"));
        assertEquals(2, count("matchmaking_swipe_history"));
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM matchmaking_swipe_history"
                + " WHERE community_id=?", Integer.class, extended));
    }

    @Test
    void datingSelectionLimitsWhereAProfileIsVisibleInBothDirections() {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('Netherlands','NL','NLD')"
                + " ON CONFLICT(iso2) DO NOTHING");
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('Matchmaking pool in NL','mm-pool-nl',"
                + "(SELECT id FROM countries WHERE iso2='ET'),(SELECT id FROM countries WHERE iso2='NL'))"
                + " ON CONFLICT(slug) DO NOTHING");
        UUID second = jdbc.queryForObject("SELECT id FROM communities WHERE slug='mm-pool-nl'",
                UUID.class);
        UUID home = communityService.activeCommunityId(u1).orElseThrow();
        communityService.join(u1, second);
        communityService.join(u2, second);

        // Nothing selected: both are in their active community only.
        var before = discovery.discover(u1, null, null, null, 20).items();
        assertEquals(1, before.size());
        assertNotNull(before.get(0).communityName());

        // u2 dates only in the second community, so the home community no longer shows them,
        // although u2 is still a member of it, and u2 no longer sees u1 there either.
        preferences.replace(u2, preferenceIn(second));
        assertTrue(discovery.discover(u1, null, null, null, 20).items().isEmpty());
        assertTrue(discovery.discover(u2, null, null, null, 20).items().isEmpty());
        assertEquals("MATCHMAKING_PROFILE_NOT_FOUND", assertThrows(ResponseStatusException.class,
                () -> swipes.record(u1, u2, "LIKE")).getReason());

        // Once u1 picks it too they find each other, and the card names that community.
        preferences.replace(u1, preferenceIn(second));
        var found = discovery.discover(u1, null, null, null, 20).items();
        assertEquals(1, found.size());
        assertEquals("Matchmaking pool in NL", found.get(0).communityName());
        assertEquals(1, discovery.discover(u2, null, null, null, 20).items().size());

        // Leaving the only selected community falls back to the active one.
        jdbc.update("UPDATE community_memberships SET status='LEFT' WHERE community_id=? AND user_id=?",
                second, u2);
        preferences.replace(u1, preferenceIn(home));
        assertEquals(1, discovery.discover(u1, null, null, null, 20).items().size());
    }

    @Test
    void datingStaysOutOfCommunitiesSharingNeitherCountry() {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('Fiji','FJ','FJI'),"
                + "('Samoa','WS','WSM') ON CONFLICT(iso2) DO NOTHING");
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " SELECT 'Matchmaking pool elsewhere','mm-pool-elsewhere',o.id,d.id"
                + " FROM countries o, countries d WHERE o.iso2='FJ' AND d.iso2='WS'"
                + " ON CONFLICT(slug) DO NOTHING");
        UUID elsewhere = jdbc.queryForObject(
                "SELECT id FROM communities WHERE slug='mm-pool-elsewhere'", UUID.class);
        communityService.join(u1, elsewhere);
        communityService.join(u2, elsewhere);

        assertEquals("COMMUNITY_MODULE_NOT_AVAILABLE", assertThrows(ResponseStatusException.class,
                () -> preferences.replace(u1, preferenceIn(elsewhere))).getReason());

        // A selection made before the rule is neither used nor handed back.
        preferences.replace(u2, preferenceIn(communityService.activeCommunityId(u2).orElseThrow()));
        jdbc.update("UPDATE matchmaking_preference_communities SET community_id=? WHERE user_id=?",
                elsewhere, u2);
        assertTrue(preferences.preferences(u2).communityIds().isEmpty());
        assertEquals(1, discovery.discover(u1, null, null, null, 20).items().size()); // found at home instead

        // Viewing that community closes dating, and hides the viewer from it.
        communityService.setActiveCommunity(u2, elsewhere);
        assertThrows(ResponseStatusException.class, () -> discovery.discover(u2, null, null, null, 20));
        assertTrue(discovery.discover(u1, null, null, null, 20).items().isEmpty());
    }

    private static PreferenceCommand preferenceIn(UUID communityId) {
        return new PreferenceCommand(18, 110, null, false, "ANY", "ANY",
                List.of(), List.of(), List.of(communityId));
    }

    @Test
    void restEndpointsUsePrincipalAndReturnMatchIdentifiers() throws Exception {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        mvc.perform(get("/api/v1/matchmaking/profile").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userId").value(u1.toString()));
        mvc.perform(post("/api/v1/matchmaking/swipes").with(authentication(auth(u1)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetUserId\":\"" + handles.toHandle(u1, u2)
                                + "\",\"action\":\"LIKE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.matched").value(false));
        mvc.perform(post("/api/v1/matchmaking/swipes").with(authentication(auth(u2)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetUserId\":\"" + handles.toHandle(u2, u1)
                                + "\",\"action\":\"LIKE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.matched").value(true))
                .andExpect(jsonPath("$.matchId").exists())
                .andExpect(jsonPath("$.conversationId").exists());
        assertEquals(1, count("matchmaking_matches"));
    }

    @Test
    void candidateHandlesHideIdentityFromEveryOtherEndpoint() throws Exception {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        UUID handle = handles.toHandle(u1, u2);
        assertNotEquals(u2, handle);
        assertNotEquals(handle, handles.toHandle(u3Viewer(), u2), "handles are per viewer");
        assertEquals(u2, handles.fromHandle(u1, handle));
        assertNotEquals(u2, handles.fromHandle(u3Viewer(), handle), "another viewer cannot decode it");

        // The handle opens the candidate inside Dating ...
        mvc.perform(get("/api/v1/matchmaking/profiles/{id}", handle).with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userId").value(handle.toString()));
        // ... but is not a user id anywhere else.
        mvc.perform(get("/api/v1/social/profiles/{id}", handle).with(authentication(auth(u1))))
                .andExpect(status().is4xxClientError());
        // Sending the real user id to Dating no longer resolves the candidate.
        mvc.perform(get("/api/v1/matchmaking/profiles/{id}", u2).with(authentication(auth(u1))))
                .andExpect(status().is4xxClientError());

        // A dating block is enforced but stays out of the named social block list.
        mvc.perform(post("/api/v1/matchmaking/blocks/{id}", handle).with(authentication(auth(u1))))
                .andExpect(status().isOk());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM user_blocks WHERE blocker_user_id=?"
                + " AND blocked_user_id=?", Integer.class, u1, u2));
        mvc.perform(get("/api/v1/social/blocks").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(content().string(org.hamcrest.Matchers.not(
                        org.hamcrest.Matchers.containsString(u2.toString()))));
        mvc.perform(get("/api/v1/matchmaking/blocked").with(authentication(auth(u1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(handle.toString()))
                .andExpect(content().string(org.hamcrest.Matchers.not(
                        org.hamcrest.Matchers.containsString(u2.toString()))));
        mvc.perform(delete("/api/v1/matchmaking/blocks/{id}", handle).with(authentication(auth(u1))))
                .andExpect(status().isNoContent());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM user_blocks WHERE blocker_user_id=?",
                Integer.class, u1));
    }

    private UUID u3Viewer() {
        return UUID.fromString("00000000-0000-0000-0000-0000000000a3");
    }

    // ---------------- V44: erasure + reversible system suspensions ----------------

    private String scalar(String sql, Object... args) {
        return jdbc.queryForObject(sql, String.class, args);
    }

    private UUID matchPair() {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        swipes.record(u1, u2, "LIKE");
        return swipes.record(u2, u1, "LIKE").matchId();
    }

    @Test
    void deletingProfileErasesDatingDataAndAllowsANewProfile() {
        UUID matchId = matchPair();
        UUID conversation = jdbc.queryForObject("SELECT id FROM direct_conversations"
                + " WHERE matchmaking_match_id=?", UUID.class, matchId);

        profiles.delete(u1);

        assertEquals("DELETED", scalar("SELECT status::text FROM matchmaking_profiles WHERE user_id=?", u1));
        // Sensitive attributes are gone from the tombstone.
        assertEquals(Boolean.TRUE, jdbc.queryForObject("SELECT height_cm IS NULL AND smoking IS NULL"
                + " AND wants_children IS NULL AND has_children IS NULL AND activity_level IS NULL"
                + " AND religion_importance IS NULL AND anonymous_alias='Diasporum member'"
                + " AND bio IS NULL AND NOT photos_public AND NOT show_real_name AND NOT show_city"
                + " FROM matchmaking_profiles WHERE user_id=?", Boolean.class, u1));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM matchmaking_profile_photos WHERE user_id=?", Integer.class, u1));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM matchmaking_preferences WHERE user_id=?", Integer.class, u1));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM matchmaking_swipes WHERE swiper_user_id=? OR target_user_id=?", Integer.class, u1, u1));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM matchmaking_swipe_history WHERE swiper_user_id=?", Integer.class, u1));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM media_objects WHERE owner_user_id=?"
                + " AND purpose LIKE 'MATCHMAKING_%' AND status<>'DELETED'", Integer.class, u1));
        // The member's own decision: closed by them, not a restorable system closure.
        assertEquals("CLOSED", scalar("SELECT status::text FROM matchmaking_matches WHERE id=?", matchId));
        assertEquals(u1, jdbc.queryForObject("SELECT closed_by FROM matchmaking_matches WHERE id=?", UUID.class, matchId));
        assertNull(scalar("SELECT system_close_reason FROM matchmaking_matches WHERE id=?", matchId));
        assertEquals("CLOSED", scalar("SELECT status::text FROM direct_conversations WHERE id=?", conversation));

        // Not locked out: a fresh profile can be created again.
        profiles.save(u1, profile("FEMALE", "DRAFT"));
        assertEquals("DRAFT", profiles.profile(u1).status());
    }

    @Test
    void deletionIsNotEligibilityGatedAndModerationSuspensionSurvivesIt() {
        activate(u1, "FEMALE");
        activate(u2, "MALE");
        // An ineligible member (age confirmation withdrawn) can still erase.
        jdbc.update("UPDATE profiles SET age_eligibility_confirmed_at=NULL WHERE id=?", u2);
        assertEquals("ELIGIBILITY", scalar("SELECT suspension_reason FROM matchmaking_profiles WHERE user_id=?", u2));
        profiles.delete(u2);
        assertEquals("DELETED", scalar("SELECT status::text FROM matchmaking_profiles WHERE user_id=?", u2));
        assertNull(scalar("SELECT suspension_reason FROM matchmaking_profiles WHERE user_id=?", u2));

        // A moderation suspension cannot be shed by delete-and-recreate.
        jdbc.update("UPDATE matchmaking_profiles SET status='SUSPENDED',suspension_reason='MODERATION'"
                + " WHERE user_id=?", u1);
        profiles.delete(u1);
        assertEquals("SUSPENDED", scalar("SELECT status::text FROM matchmaking_profiles WHERE user_id=?", u1));
        assertEquals(Boolean.TRUE, jdbc.queryForObject("SELECT height_cm IS NULL FROM matchmaking_profiles"
                + " WHERE user_id=?", Boolean.class, u1));
        assertThrows(ResponseStatusException.class, () -> profiles.save(u1, profile("FEMALE", "DRAFT")));
    }

    @Test
    void eligibilitySuspensionAndItsMatchClosureAreRestoredOnReconfirmation() {
        UUID matchId = matchPair();
        UUID conversation = jdbc.queryForObject("SELECT id FROM direct_conversations"
                + " WHERE matchmaking_match_id=?", UUID.class, matchId);

        jdbc.update("UPDATE profiles SET age_eligibility_confirmed_at=NULL WHERE id=?", u2);
        assertEquals("SUSPENDED", scalar("SELECT status::text FROM matchmaking_profiles WHERE user_id=?", u2));
        assertEquals("CLOSED", scalar("SELECT status::text FROM matchmaking_matches WHERE id=?", matchId));
        assertEquals("ELIGIBILITY", scalar("SELECT system_close_reason FROM matchmaking_matches WHERE id=?", matchId));
        assertNull(jdbc.queryForObject("SELECT closed_by FROM matchmaking_matches WHERE id=?", UUID.class, matchId));
        assertEquals("CLOSED", scalar("SELECT status::text FROM direct_conversations WHERE id=?", conversation));

        jdbc.update("UPDATE profiles SET age_eligibility_confirmed_at=now() WHERE id=?", u2);
        // Profile returns PAUSED (the member chooses when to reappear) ...
        assertEquals("PAUSED", scalar("SELECT status::text FROM matchmaking_profiles WHERE user_id=?", u2));
        assertNull(scalar("SELECT suspension_reason FROM matchmaking_profiles WHERE user_id=?", u2));
        // ... and the system-closed match and its chat come back.
        assertEquals("MATCHED", scalar("SELECT status::text FROM matchmaking_matches WHERE id=?", matchId));
        assertEquals("ACCEPTED", scalar("SELECT status::text FROM direct_conversations WHERE id=?", conversation));
        assertTrue(messagingService.canAccess(u1, conversation));
        profiles.save(u2, profile("MALE", "ACTIVE"));
        assertEquals("ACTIVE", profiles.profile(u2).status());
    }

    @Test
    void accountReactivationRestoresProfileButNeverABlockedPair() {
        UUID matchId = matchPair();
        jdbc.update("UPDATE users SET account_status='SUSPENDED' WHERE id=?", u2);
        assertEquals("ACCOUNT", scalar("SELECT suspension_reason FROM matchmaking_profiles WHERE user_id=?", u2));
        assertEquals("ACCOUNT", scalar("SELECT system_close_reason FROM matchmaking_matches WHERE id=?", matchId));

        jdbc.update("INSERT INTO user_blocks(blocker_user_id,blocked_user_id) VALUES(?,?)", u1, u2);
        assertEquals("BLOCKED", scalar("SELECT status::text FROM matchmaking_matches WHERE id=?", matchId));

        jdbc.update("UPDATE users SET account_status='ACTIVE' WHERE id=?", u2);
        assertEquals("PAUSED", scalar("SELECT status::text FROM matchmaking_profiles WHERE user_id=?", u2));
        assertEquals("BLOCKED", scalar("SELECT status::text FROM matchmaking_matches WHERE id=?", matchId));
    }

    // ---------------- plan extras ----------------

    private void subscribe(UUID userId) {
        jdbc.update("INSERT INTO billing_subscriptions(plan_id,user_id,status,current_period_start,"
                + "current_period_end) SELECT id,?,'ACTIVE',now(),now()+interval '30 days' FROM billing_plans"
                + " WHERE plan_key='SILVER'", userId);
    }

    @Test
    void secondLookListsPassesAndBringsOneBack() {
        var c = fourCandidates();
        swipes.record(u1, c.get(0), "PASS");
        swipes.record(u1, c.get(1), "PASS");
        swipes.record(u1, c.get(2), "LIKE");
        assertCode("PREMIUM_REQUIRED", () -> discovery.passes(u1, null, 20));
        assertCode("PREMIUM_REQUIRED", () -> premium.bringBack(u1, c.get(0)));

        subscribe(u1);
        var page = discovery.passes(u1, null, 1);
        assertEquals(List.of(c.get(0)), page.items().stream().map(p -> p.userId()).toList());
        assertEquals(List.of(c.get(1)), discovery.passes(u1, page.nextCursor(), 1).items().stream()
                .map(p -> p.userId()).toList());

        // Not only the last decision: the first pass comes back, the second stays.
        premium.bringBack(u1, c.get(0));
        assertEquals(List.of(c.get(0), c.get(3)), walkDiscovery(20));
        assertCode("MATCHMAKING_PASS_NOT_ACTIVE", () -> premium.bringBack(u1, c.get(0)));
        assertCode("MATCHMAKING_PASS_NOT_ACTIVE", () -> premium.bringBack(u1, c.get(2)));
        matches.block(c.get(1), u1);
        assertEquals(List.of(), discovery.passes(u1, null, 20).items());
    }

    @Test
    void extraFiltersNarrowDiscoveryOnlyWhileThePlanIncludesThem() {
        var c = fourCandidates();
        jdbc.update("UPDATE matchmaking_profiles SET relationship_intention='MARRIAGE',height_cm=185"
                + " WHERE user_id=?", c.get(1));
        jdbc.update("UPDATE matchmaking_profiles SET relationship_intention='MARRIAGE',height_cm=160"
                + " WHERE user_id=?", c.get(2));
        var tall = new com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ExtraFilters(
                List.of("MARRIAGE"), null, null, List.of("NO"), null, 180, null);
        assertCode("PREMIUM_REQUIRED", () -> premium.saveFilters(u1, tall));

        subscribe(u1);
        assertEquals(4, walkDiscovery(20).size());
        var saved = premium.saveFilters(u1, tall);
        assertTrue(saved.included());
        assertEquals(180, saved.filters().minHeightCm());
        assertEquals(List.of(c.get(1)), walkDiscovery(1));
        // One way only: the filtered-out person still sees the member.
        assertEquals(List.of(u1), discovery.discover(c.get(2), null, null, null, 20).items().stream()
                .map(p -> p.userId()).toList());
        assertCode("INVALID_MATCHMAKING_FILTERS", () -> premium.saveFilters(u1,
                new com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ExtraFilters(
                        List.of("RICH"), null, null, null, null, null, null)));

        jdbc.update("UPDATE billing_subscriptions SET current_period_start=now()-interval '31 days',"
                + "current_period_end=now()-interval '1 day' WHERE user_id=?", u1);
        assertEquals(4, walkDiscovery(20).size(), "kept, but not applied without the plan");
        assertEquals(List.of("MARRIAGE"), premium.filters(u1).filters().intentions());
        assertFalse(premium.filters(u1).included());
    }

    @Test
    void aProfileBoostShowsTheMemberFirstButNeverMovesSomeoneSetAside() {
        var c = fourCandidates();
        assertCode("PREMIUM_REQUIRED", () -> premium.startBoost(c.get(3)));
        subscribe(c.get(3));
        assertEquals(1L, premium.boost(c.get(3)).remaining());
        var running = premium.startBoost(c.get(3));
        assertEquals(0L, running.remaining());
        assertTrue(running.activeUntil().isAfter(java.time.Instant.now().plusSeconds(23 * 3600)));
        assertCode("MATCHMAKING_BOOST_ACTIVE", () -> premium.startBoost(c.get(3)));

        var expected = List.of(c.get(3), c.get(0), c.get(1), c.get(2));
        assertEquals(expected, walkDiscovery(20));
        assertEquals(expected, walkDiscovery(1));
        deferrals.defer(u1, c.get(0));
        deferrals.defer(u1, c.get(3));
        assertEquals(List.of(c.get(1), c.get(2), c.get(0), c.get(3)), walkDiscovery(1));

        jdbc.update("DELETE FROM matchmaking_deferrals");
        jdbc.update("UPDATE matchmaking_profile_boosts SET started_at=now()-interval '25 hours',"
                + "ends_at=now()-interval '1 hour'");
        assertEquals(c, walkDiscovery(2));
        assertNull(premium.boost(c.get(3)).activeUntil());
        profiles.delete(c.get(3));
        assertEquals(0, count("matchmaking_profile_boosts"));
    }
}
