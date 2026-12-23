package com.diasporum.backend.matchmaking;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Verifies a populated V7 upgrade independently of the Spring fresh-install tests. */
@Testcontainers
class MatchmakingMigrationIntegrationTest {

    @Container
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5")
                    .asCompatibleSubstituteFor("postgres"));

    @Test
    void populatedV7UpgradeBackfillsFriendshipAndReplacesTriggers() {
        var dataSource = new DriverManagerDataSource(postgres.getJdbcUrl(),
                postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(dataSource).target("7").load().migrate();
        var jdbc = new JdbcTemplate(dataSource);
        UUID country = UUID.randomUUID();
        jdbc.update("INSERT INTO countries(id,name,iso2,iso3) VALUES(?,?,?,?)",
                country, "Migration Testland", "ZZ", "ZZZ");
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        for (UUID id : new UUID[]{a, b}) {
            jdbc.update("INSERT INTO users(id,email,email_verified_at,account_status)"
                    + " VALUES(?,?,now(),'ACTIVE')", id, id + "@migration.test");
            jdbc.update("INSERT INTO profiles(id,display_name,origin_country_id,"
                    + "current_country_id,trust_score) VALUES(?,?,?,?,0)",
                    id, "Migration " + id, country, country);
            jdbc.update("INSERT INTO user_privacy_settings(user_id) VALUES(?)"
                    + " ON CONFLICT(user_id) DO NOTHING", id);
        }
        jdbc.update("INSERT INTO user_follows(follower_user_id,followed_user_id) VALUES(?,?),(?,?)",
                a, b, b, a);
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM user_mutual_connections"
                + " WHERE user_a_id=least(?::uuid,?::uuid) AND user_b_id=greatest(?::uuid,?::uuid)",
                Integer.class, a, b, a, b));

        Flyway.configure().dataSource(dataSource).target("14").load().migrate();
        jdbc.update("UPDATE profiles SET date_of_birth='1990-01-01',age_eligibility_confirmed_at=NULL WHERE id IN (?,?)", a, b);
        Flyway.configure().dataSource(dataSource).target("15").load().migrate();
        assertTrue(Boolean.TRUE.equals(jdbc.queryForObject("SELECT age_eligibility_confirmed_at IS NOT NULL FROM profiles WHERE id=?", Boolean.class, a)));
        jdbc.update("UPDATE profiles SET age_eligibility_confirmed_at=(SELECT installed_on AT TIME ZONE current_setting('TIMEZONE') + INTERVAL '1 second' FROM flyway_schema_history WHERE version='15') WHERE id=?", b);
        var upgraded = Flyway.configure().dataSource(dataSource).load();
        assertTrue(upgraded.migrate().migrationsExecuted > 0);
        assertEquals(0, upgraded.info().pending().length);
        assertTrue(Boolean.TRUE.equals(jdbc.queryForObject("SELECT age_eligibility_confirmed_at IS NULL AND date_of_birth='1990-01-01' FROM profiles WHERE id=?", Boolean.class, a)));
        assertTrue(Boolean.TRUE.equals(jdbc.queryForObject("SELECT age_eligibility_confirmed_at IS NOT NULL FROM profiles WHERE id=?", Boolean.class, b)));
        assertTrue(Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM"
                + " pg_proc WHERE proname='matchmaking_chat_is_accessible')", Boolean.class)));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM friendships"
                + " WHERE user_a_id=least(?::uuid,?::uuid) AND user_b_id=greatest(?::uuid,?::uuid)",
                Integer.class, a, b, a, b));
        assertTrue(Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM"
                + " pg_proc WHERE proname='validate_matchmaking_swipe_update')", Boolean.class)));
        assertFalse(Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM"
                + " pg_proc WHERE proname='create_match_after_mutual_like')", Boolean.class)));
        assertFalse(Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM"
                + " pg_proc WHERE proname='create_conversation_for_match')", Boolean.class)));
    }

    /** V99: switches carry over, and each match gets a thread apart from personal ones. */
    @Test
    void datingRedesignKeepsPrivacyChoicesAndSeparatesChats() {
        new JdbcTemplate(new DriverManagerDataSource(postgres.getJdbcUrl(),
                postgres.getUsername(), postgres.getPassword())).execute("CREATE DATABASE v98");
        var dataSource = new DriverManagerDataSource(
                postgres.getJdbcUrl().replaceFirst("/[^/?]+(\\?|$)", "/v98$1"),
                postgres.getUsername(), postgres.getPassword());
        Flyway.configure().dataSource(dataSource).target("97").load().migrate();
        var jdbc = new JdbcTemplate(dataSource);
        // f1 hides everything; m1 shows everything; m2 only hides the name.
        UUID f1 = member(jdbc, "FEMALE", true, true, true);
        UUID m1 = member(jdbc, "MALE", false, false, false);
        UUID m2 = member(jdbc, "MALE", false, true, false);
        // f1 and m1 were already talking before they matched; f1 and m2 were not.
        UUID personal = conversation(jdbc, f1, m1, null);
        UUID firstMatch = match(jdbc, f1, m1);
        jdbc.update("UPDATE direct_conversations SET matchmaking_match_id=?,"
                + "created_at=now()-interval '3 days' WHERE id=?", firstMatch, personal);
        UUID secondMatch = match(jdbc, f1, m2);
        UUID created = conversation(jdbc, f1, m2, secondMatch);

        Flyway.configure().dataSource(dataSource).load().migrate();

        assertEquals("false|false|Loves coffee|true", choices(jdbc, f1));
        assertEquals("true|true|Loves coffee|false", choices(jdbc, m1));
        assertEquals("true|false|Loves coffee|false", choices(jdbc, m2));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM matchmaking_profiles mp"
                + " JOIN matchmaking_avatars a USING(avatar_key) WHERE a.gender_key<>mp.gender_key",
                Integer.class));
        assertEquals(3, jdbc.queryForObject("SELECT count(*) FROM matchmaking_profiles"
                + " WHERE status='ACTIVE' AND avatar_key IS NOT NULL", Integer.class));

        assertEquals("GENERAL", jdbc.queryForObject("SELECT context_type FROM direct_conversations"
                + " WHERE id=? AND matchmaking_match_id IS NULL", String.class, personal));
        assertEquals("MATCHMAKING_MATCH", jdbc.queryForObject("SELECT context_type"
                + " FROM direct_conversations WHERE matchmaking_match_id=? AND context_id=? AND id<>?",
                String.class, firstMatch, firstMatch, personal));
        assertEquals(created, jdbc.queryForObject("SELECT id FROM direct_conversations"
                + " WHERE context_type='MATCHMAKING_MATCH' AND matchmaking_match_id=?",
                UUID.class, secondMatch));
        assertEquals(3, jdbc.queryForObject("SELECT count(*) FROM direct_conversations", Integer.class));
    }

    private static String choices(JdbcTemplate jdbc, UUID user) {
        return jdbc.queryForObject("SELECT photos_public||'|'||show_real_name||'|'||bio||'|'||show_city"
                + " FROM matchmaking_profiles WHERE user_id=?", String.class, user);
    }

    private static UUID member(JdbcTemplate jdbc, String gender, boolean blur, boolean hideName,
            boolean showCity) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO users(id,email,email_verified_at,account_status)"
                + " VALUES(?,?,now(),'ACTIVE')", id, id + "@migration.test");
        jdbc.update("INSERT INTO profiles(id,display_name,bio,date_of_birth,"
                + "age_eligibility_confirmed_at) VALUES(?,?,'Loves coffee','1990-01-01',now())",
                id, "Migration " + id);
        jdbc.update("INSERT INTO user_privacy_settings(user_id,allow_matchmaking_discovery,show_city)"
                + " VALUES(?,true,?) ON CONFLICT(user_id) DO UPDATE SET"
                + " allow_matchmaking_discovery=true,show_city=excluded.show_city", id, showCity);
        jdbc.update("INSERT INTO matchmaking_profiles(user_id,gender_key,status,"
                + "blur_photos_until_match,hide_name_until_match) VALUES(?,?,'DRAFT',?,?)",
                id, gender, blur, hideName);
        jdbc.update("INSERT INTO matchmaking_preferences(user_id) VALUES(?)", id);
        UUID media = UUID.randomUUID();
        jdbc.update("INSERT INTO media_objects(id,owner_user_id,bucket_name,object_key,purpose,"
                + "mime_type,status,uploaded_at) VALUES(?,?,'test',?,'MATCHMAKING_PROFILE_PHOTO',"
                + "'image/png','READY',now())", media, id, "migration/" + media);
        jdbc.update("INSERT INTO matchmaking_profile_photos(user_id,media_id,is_primary)"
                + " VALUES(?,?,true)", id, media);
        jdbc.update("UPDATE matchmaking_profiles SET status='ACTIVE' WHERE user_id=?", id);
        return id;
    }

    private static UUID match(JdbcTemplate jdbc, UUID a, UUID b) {
        jdbc.update("INSERT INTO matchmaking_swipes(swiper_user_id,target_user_id,action)"
                + " VALUES(?,?,'LIKE'),(?,?,'LIKE')", a, b, b, a);
        return jdbc.queryForObject("INSERT INTO matchmaking_matches(user_a_id,user_b_id)"
                + " VALUES(least(?::uuid,?::uuid),greatest(?::uuid,?::uuid)) RETURNING id",
                UUID.class, a, b, a, b);
    }

    private static UUID conversation(JdbcTemplate jdbc, UUID a, UUID b, UUID matchId) {
        return jdbc.queryForObject("INSERT INTO direct_conversations(participant_a_id,"
                + "participant_b_id,context_type,matchmaking_match_id,status,created_by)"
                + " VALUES(?,?,'GENERAL',?,'ACCEPTED',?) RETURNING id",
                UUID.class, a, b, matchId, a);
    }
}
