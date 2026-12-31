package com.diasporum.backend.matchmaking.internal.infrastructure.persistence;

import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.AvatarOption;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.DiscoveryCommunity;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.DiscoveryCountry;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.DiscoveryKey;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.DiscoveryRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ExtraFilters;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.HistorySwipe;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.MatchPageRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.MatchRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PreferenceCommand;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PreferenceView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfileCommand;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfilePhotoRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfileView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PublicProfileRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PrivateAddressOption;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ReferenceDataView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ReferenceOption;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.RevealRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.SwipeRow;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** PostgreSQL/PostGIS persistence for the existing matchmaking schema. */
@Repository
public class MatchmakingRepository {

    private static final UUID ZERO_UUID = new UUID(0, 0);
    private final JdbcTemplate jdbc;

    /** Nicknames of dating profiles, keyed by user id (missing profiles omitted). */
    public java.util.Map<UUID, String> aliases(java.util.Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) return java.util.Map.of();
        var out = new java.util.HashMap<UUID, String>();
        jdbc.query("SELECT user_id,anonymous_alias FROM matchmaking_profiles WHERE user_id = ANY(?)",
                rs -> { out.put(rs.getObject(1, UUID.class), rs.getString(2)); },
                (Object) userIds.toArray(new UUID[0]));
        return out;
    }

    public MatchmakingRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<ProfileView> profile(UUID userId) {
        return jdbc.query("SELECT * FROM matchmaking_profiles WHERE user_id=?",
                (rs, row) -> profile(rs, row), userId).stream().findFirst();
    }

    public void upsertProfile(UUID userId, ProfileCommand c) {
        jdbc.update("INSERT INTO matchmaking_profiles(user_id,gender_key,address_id,"
                + "nationality_country_id,religion_id,education_level,occupation,"
                + "relationship_intention,marital_status,has_children,wants_children,"
                + "smoking,drinking,activity_level,height_cm,marriage_timeline,"
                + "long_distance_relationship,religion_importance,willing_to_relocate,"
                + "anonymous_alias,avatar_key,bio,photos_public,show_real_name,show_city,"
                + "status,activated_at,last_active_at) VALUES(?,?,?,?,?,?,?,"
                + "?,?,?,?,?,?,?,"
                + "?,?,?,?,?,"
                + "?,?,?,?,?,?,?::matchmaking_profile_status,"
                + "CASE WHEN ?='ACTIVE' THEN now() ELSE NULL END,"
                + "CASE WHEN ?='ACTIVE' THEN now() ELSE NULL END) "
                + "ON CONFLICT(user_id) DO UPDATE SET gender_key=EXCLUDED.gender_key,"
                + "address_id=EXCLUDED.address_id,nationality_country_id=EXCLUDED.nationality_country_id,"
                + "religion_id=EXCLUDED.religion_id,education_level=EXCLUDED.education_level,"
                + "occupation=EXCLUDED.occupation,relationship_intention=EXCLUDED.relationship_intention,"
                + "marital_status=EXCLUDED.marital_status,has_children=EXCLUDED.has_children,"
                + "wants_children=EXCLUDED.wants_children,smoking=EXCLUDED.smoking,"
                + "drinking=EXCLUDED.drinking,activity_level=EXCLUDED.activity_level,"
                + "height_cm=EXCLUDED.height_cm,marriage_timeline=EXCLUDED.marriage_timeline,"
                + "long_distance_relationship=EXCLUDED.long_distance_relationship,"
                + "religion_importance=EXCLUDED.religion_importance,"
                + "willing_to_relocate=EXCLUDED.willing_to_relocate,"
                + "anonymous_alias=EXCLUDED.anonymous_alias,avatar_key=EXCLUDED.avatar_key,"
                + "bio=EXCLUDED.bio,photos_public=EXCLUDED.photos_public,"
                + "show_real_name=EXCLUDED.show_real_name,show_city=EXCLUDED.show_city,"
                + "status=EXCLUDED.status,"
                + "activated_at=CASE WHEN EXCLUDED.status='ACTIVE'"
                + " THEN COALESCE(matchmaking_profiles.activated_at,now())"
                + " ELSE matchmaking_profiles.activated_at END,"
                + "last_active_at=CASE WHEN EXCLUDED.status='ACTIVE' THEN now()"
                + " ELSE matchmaking_profiles.last_active_at END,updated_at=now()",
                userId, c.genderKey(), c.addressId(), c.nationalityCountryId(), c.religionId(),
                c.educationLevel(), c.occupation(), c.relationshipIntention(), c.maritalStatus(),
                c.hasChildren(), c.wantsChildren(), c.smoking(), c.drinking(), c.activityLevel(),
                c.heightCm(), c.marriageTimeline(), c.longDistanceRelationship(),
                c.religionImportance(), c.willingToRelocate(), c.anonymousAlias(),
                c.avatarKey(), c.bio(), c.photosPublic(), c.showRealName(), c.showCity(),
                c.status(), c.status(), c.status());
    }

    public void hidePublicPhotos(UUID userId) {
        jdbc.update("UPDATE matchmaking_profiles SET photos_public=false,updated_at=now()"
                + " WHERE user_id=? AND photos_public", userId);
    }

    public List<AvatarOption> avatars() {
        return jdbc.query("SELECT avatar_key,label,gender_key FROM matchmaking_avatars"
                        + " WHERE is_active ORDER BY sort_order,avatar_key",
                (rs, row) -> new AvatarOption(rs.getString("avatar_key"),
                        rs.getString("label"), rs.getString("gender_key")));
    }

    public boolean activeAvatar(String avatarKey) {
        return exists("SELECT 1 FROM matchmaking_avatars WHERE avatar_key=? AND is_active", avatarKey);
    }

    /** Erases the member's dating data, leaving a tombstone (V44). */
    public void eraseProfileData(UUID userId) {
        jdbc.query("SELECT matchmaking_erase_profile_data(?)", rs -> null, userId);
    }

    /** Every live matchmaking photo/derivative the member owns (for erasure). */
    public List<UUID> matchmakingMediaIds(UUID userId) {
        return jdbc.queryForList("SELECT id FROM media_objects WHERE owner_user_id=?"
                + " AND purpose IN ('MATCHMAKING_PROFILE_PHOTO','MATCHMAKING_PROFILE_BLURRED',"
                + "'MATCHMAKING_PROFILE_VIDEO')"
                + " AND status<>'DELETED'", UUID.class, userId);
    }

    public Optional<PreferenceView> preferences(UUID userId) {
        return jdbc.query("SELECT * FROM matchmaking_preferences WHERE user_id=?",
                (rs, i) -> new PreferenceView(userId, rs.getInt("min_age"),
                        rs.getInt("max_age"), rs.getObject("max_distance_km", Integer.class),
                        rs.getBoolean("show_verified_only"), rs.getString("has_children_preference"),
                        rs.getString("wants_children_preference"),
                        religionIds(userId), languageIds(userId),
                        preferenceCommunityIds(userId)), userId).stream().findFirst();
    }

    public void replacePreferences(UUID userId, PreferenceCommand c) {
        jdbc.update("INSERT INTO matchmaking_preferences(user_id,min_age,max_age,max_distance_km,"
                + "show_verified_only,has_children_preference,wants_children_preference)"
                + " VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET"
                + " min_age=EXCLUDED.min_age,max_age=EXCLUDED.max_age,"
                + " max_distance_km=EXCLUDED.max_distance_km,show_verified_only=EXCLUDED.show_verified_only,"
                + " has_children_preference=EXCLUDED.has_children_preference,"
                + " wants_children_preference=EXCLUDED.wants_children_preference,updated_at=now()",
                userId, c.minAge(), c.maxAge(), c.maxDistanceKm(), c.showVerifiedOnly(),
                c.hasChildrenPreference(), c.wantsChildrenPreference());
        jdbc.update("DELETE FROM matchmaking_preference_religions WHERE user_id=?", userId);
        jdbc.update("DELETE FROM matchmaking_preference_languages WHERE user_id=?", userId);
        jdbc.update("DELETE FROM matchmaking_preference_communities WHERE user_id=?", userId);
        for (UUID religion : c.religionIds()) {
            jdbc.update("INSERT INTO matchmaking_preference_religions(user_id,religion_id) VALUES(?,?)",
                    userId, religion);
        }
        for (UUID language : c.languageIds()) {
            jdbc.update("INSERT INTO matchmaking_preference_languages(user_id,language_id) VALUES(?,?)",
                    userId, language);
        }
        for (UUID community : c.communityIds()) {
            jdbc.update("INSERT INTO matchmaking_preference_communities(user_id,community_id)"
                    + " VALUES(?,?)", userId, community);
        }
    }

    /** The member's selected dating communities (empty = active community). */
    public List<UUID> preferenceCommunityIds(UUID userId) {
        return jdbc.queryForList("SELECT community_id FROM matchmaking_preference_communities"
                + " WHERE user_id=? ORDER BY community_id", UUID.class, userId);
    }

    /**
     * True for a membership row {@code cm} that puts its owner in that community's
     * dating pool: an ACTIVE membership of an active community sharing the owner's
     * origin or residence country, which the owner selected for dating, or, when
     * none of their selections still qualifies, their active community (DAT-03).
     * Visibility therefore follows the owner's own choice, and A can find B only
     * where B can find A.
     */
    private static final String IN_DATING_POOL = "cm.status='ACTIVE'"
            + " AND EXISTS(SELECT 1 FROM communities c JOIN profiles p ON p.id=cm.user_id"
            + " WHERE c.id=cm.community_id AND c.is_active"
            + " AND (c.origin_country_id=p.origin_country_id"
            + " OR c.destination_country_id=p.current_country_id))"
            + " AND (EXISTS(SELECT 1 FROM matchmaking_preference_communities pc"
            + " WHERE pc.user_id=cm.user_id AND pc.community_id=cm.community_id)"
            + " OR (EXISTS(SELECT 1 FROM user_settings us WHERE us.user_id=cm.user_id"
            + " AND us.active_community_id=cm.community_id)"
            + " AND NOT EXISTS(SELECT 1 FROM matchmaking_preference_communities pc"
            + " JOIN community_memberships live ON live.community_id=pc.community_id"
            + " AND live.user_id=pc.user_id AND live.status='ACTIVE'"
            + " JOIN communities lc ON lc.id=pc.community_id"
            + " JOIN profiles lp ON lp.id=pc.user_id"
            + " AND (lc.origin_country_id=lp.origin_country_id"
            + " OR lc.destination_country_id=lp.current_country_id)"
            + " WHERE pc.user_id=cm.user_id)))";

    /**
     * One community in {@code communityIds} whose dating pool contains
     * {@code target} — preferring the actor's cheapest billing context: PRIMARY
     * membership first, then any membership.
     */
    public Optional<UUID> sharedPoolCommunity(UUID actor, UUID target,
            List<UUID> communityIds) {
        if (communityIds.isEmpty()) {
            return Optional.empty();
        }
        String ph = String.join(",", java.util.Collections.nCopies(communityIds.size(), "?"));
        String sql = "SELECT cm.community_id FROM community_memberships cm"
                + " LEFT JOIN community_memberships am ON am.community_id=cm.community_id"
                + " AND am.user_id=? AND am.status='ACTIVE'"
                + " WHERE cm.user_id=? AND " + IN_DATING_POOL
                + " AND cm.community_id IN (" + ph + ")"
                + " ORDER BY CASE WHEN am.membership_type='PRIMARY' THEN 0"
                + " WHEN am.community_id IS NOT NULL THEN 1 ELSE 2 END, cm.community_id LIMIT 1";
        var args = new java.util.ArrayList<Object>(List.of(actor, target));
        args.addAll(communityIds);
        return jdbc.query(sql, (rs, i) -> rs.getObject(1, UUID.class),
                args.toArray()).stream().findFirst();
    }

    private List<UUID> religionIds(UUID userId) {
        return jdbc.queryForList("SELECT religion_id FROM matchmaking_preference_religions"
                + " WHERE user_id=? ORDER BY religion_id", UUID.class, userId);
    }

    private List<UUID> languageIds(UUID userId) {
        return jdbc.queryForList("SELECT language_id FROM matchmaking_preference_languages"
                + " WHERE user_id=? ORDER BY language_id", UUID.class, userId);
    }

    public boolean activeCountry(UUID countryId) {
        return bool("SELECT EXISTS(SELECT 1 FROM countries WHERE id=? AND is_active=true)",
                countryId);
    }

    public boolean privateAddressOwned(UUID userId, UUID addressId) {
        return bool("SELECT EXISTS(SELECT 1 FROM addresses WHERE id=? AND owner_user_id=?"
                + " AND visibility='PRIVATE')", addressId, userId);
    }

    public boolean activeAccount(UUID userId) {
        return exists("SELECT 1 FROM users WHERE id=? AND account_status='ACTIVE' AND deleted_at IS NULL", userId);
    }

    public boolean needsAgeConfirmation(UUID userId) {
        return exists("SELECT 1 FROM profiles WHERE id=? AND age_eligibility_confirmed_at IS NULL"
                + " AND date_of_birth <= (CURRENT_DATE - INTERVAL '18 years')::date", userId);
    }

    public boolean adult(UUID userId) {
        return bool("SELECT matchmaking_account_is_adult(?)", userId);
    }

    public boolean hasDateOfBirth(UUID userId) {
        return bool("SELECT COALESCE((SELECT date_of_birth IS NOT NULL"
                + " FROM profiles WHERE id=?),false)", userId);
    }

    public boolean eligible(UUID userId) {
        return bool("SELECT matchmaking_user_is_eligible(?)", userId);
    }

    public boolean hasDiscoveryLocation(UUID userId) {
        return exists("SELECT 1 FROM user_discovery_locations WHERE user_id=?", userId);
    }

    public Optional<MatchRow> matchForPair(UUID a, UUID b) {
        return jdbc.query("SELECT id,user_a_id,user_b_id,status::text,matched_at,closed_at,"
                + "closed_by,close_reason FROM matchmaking_matches WHERE user_a_id=least(?::uuid,?::uuid)"
                + " AND user_b_id=greatest(?::uuid,?::uuid)",
                (rs, row) -> match(rs, row), a, b, a, b).stream().findFirst();
    }

    public void actorLock(UUID actor) {
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended('matchmaking-actor:'||?::text,0))",
                rs -> null, actor);
    }

    public boolean discoveryOptedIn(UUID userId) {
        return bool("SELECT COALESCE((SELECT allow_matchmaking_discovery"
                + " FROM user_privacy_settings WHERE user_id=?),false)", userId);
    }

    public boolean compatible(UUID a, UUID b) {
        return bool("SELECT matchmaking_users_compatible(?,?)", a, b);
    }

    public void pairLock(UUID a, UUID b) {
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended("
                + "least(?::text,?::text)||':'||greatest(?::text,?::text),0))", rs -> null,
                a.toString(), b.toString(), a.toString(), b.toString());
    }

    /**
     * Discovery feed across {@code communityIds}: a candidate is in scope only when
     * they are in one of those communities' dating pools, and lives in
     * {@code countryId} when one is given.
     *
     * <p>Two phases in one keyset: candidates the actor has not deferred, boosted
     * profiles first and then by user id, and after them the deferred ones ("Not for
     * now"), oldest deferral first. The key is {@code (deferred, not boosted,
     * deferred_at, user_id)}; {@code after} resumes after the last row of the
     * previous page (null = from the start). A boost never moves someone the actor
     * put aside.
     */
    public List<DiscoveryRow> discover(UUID actor, List<UUID> communityIds,
            UUID countryId, ExtraFilters filters, DiscoveryKey after, int limit) {
        String ph = String.join(",", java.util.Collections.nCopies(communityIds.size(), "?"));
        var narrowed = new java.util.ArrayList<Object>();
        String narrowing = narrowing(filters, narrowed);
        String sql = "SELECT " + PUBLIC_COLUMNS + ",d.deferred_at AS deferral_at,"
                + DISCOVERY_BOOSTED + " AS boosted" + PUBLIC_FROM
                + " LEFT JOIN matchmaking_deferrals d ON d.viewer_user_id=?"
                + " AND d.target_user_id=mp.user_id"
                + " WHERE " + DISCOVERY_KEY + ">(?::boolean,?::boolean,"
                + "COALESCE(?::timestamptz,'-infinity'::timestamptz),?::uuid)"
                + " AND mp.user_id<>?"
                + " AND EXISTS(SELECT 1 FROM community_memberships cm"
                + " WHERE cm.user_id=mp.user_id AND cm.community_id IN (" + ph + ")"
                + " AND " + IN_DATING_POOL + ")"
                + (countryId == null ? "" : " AND p.current_country_id=?") + narrowing
                + " AND matchmaking_user_is_eligible(mp.user_id)"
                + " AND matchmaking_users_compatible(?,mp.user_id)"
                + " AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE"
                + " (b.blocker_user_id=? AND b.blocked_user_id=mp.user_id)"
                + " OR (b.blocker_user_id=mp.user_id AND b.blocked_user_id=?))"
                + " AND NOT EXISTS(SELECT 1 FROM matchmaking_swipes s"
                + " WHERE s.swiper_user_id=? AND s.target_user_id=mp.user_id AND s.status='ACTIVE')"
                + " AND NOT EXISTS(SELECT 1 FROM matchmaking_matches m"
                + " WHERE m.user_a_id=least(?::uuid,mp.user_id)"
                + " AND m.user_b_id=greatest(?::uuid,mp.user_id))"
                + " ORDER BY " + DISCOVERY_KEY_ORDER + " LIMIT ?";
        var args = new java.util.ArrayList<Object>();
        args.add(actor);
        args.add(after != null && after.deferredAt() != null);
        args.add(after != null && !after.boosted());
        args.add(after == null || after.deferredAt() == null ? null
                : Timestamp.from(after.deferredAt()));
        args.add(after == null || after.userId() == null ? ZERO_UUID : after.userId());
        args.add(actor);
        args.addAll(communityIds);
        if (countryId != null) {
            args.add(countryId);
        }
        args.addAll(narrowed);
        args.addAll(List.of(actor, actor, actor, actor, actor, actor, limit));
        return jdbc.query(sql, (rs, row) -> new DiscoveryRow(publicProfile(rs, row),
                instant(rs, "deferral_at"), rs.getBoolean("boosted")), args.toArray());
    }

    /** A filter keeps only candidates who stated one of the chosen values. */
    private static String narrowing(ExtraFilters f, List<Object> args) {
        var sql = new StringBuilder();
        anyOf(sql, args, "mp.relationship_intention", f.intentions());
        anyOf(sql, args, "mp.marriage_timeline", f.timelines());
        anyOf(sql, args, "mp.education_level", f.education());
        anyOf(sql, args, "mp.smoking", f.smoking());
        anyOf(sql, args, "mp.drinking", f.drinking());
        if (f.minHeightCm() != null) {
            sql.append(" AND mp.height_cm>=?");
            args.add(f.minHeightCm());
        }
        if (f.maxHeightCm() != null) {
            sql.append(" AND mp.height_cm<=?");
            args.add(f.maxHeightCm());
        }
        return sql.toString();
    }

    private static void anyOf(StringBuilder sql, List<Object> args, String column, List<String> values) {
        if (!values.isEmpty()) {
            sql.append(" AND ").append(column).append("::text=ANY(?)");
            args.add(values.toArray(new String[0]));
        }
    }

    public ExtraFilters extraFilters(UUID userId) {
        return jdbc.query("SELECT relationship_intentions,marriage_timelines,education_levels,smoking,"
                        + "drinking,min_height_cm,max_height_cm FROM matchmaking_extra_filters WHERE user_id=?",
                (rs, row) -> new ExtraFilters(texts(rs, 1), texts(rs, 2), texts(rs, 3), texts(rs, 4),
                        texts(rs, 5), rs.getObject(6, Integer.class), rs.getObject(7, Integer.class)), userId)
                .stream().findFirst().orElse(ExtraFilters.NONE);
    }

    private static List<String> texts(ResultSet rs, int column) throws SQLException {
        return List.of((String[]) rs.getArray(column).getArray());
    }

    public void saveExtraFilters(UUID userId, ExtraFilters f) {
        jdbc.update("INSERT INTO matchmaking_extra_filters(user_id,relationship_intentions,marriage_timelines,"
                        + "education_levels,smoking,drinking,min_height_cm,max_height_cm) VALUES(?,?,?,?,?,?,?,?)"
                        + " ON CONFLICT(user_id) DO UPDATE SET"
                        + " relationship_intentions=EXCLUDED.relationship_intentions,"
                        + "marriage_timelines=EXCLUDED.marriage_timelines,education_levels=EXCLUDED.education_levels,"
                        + "smoking=EXCLUDED.smoking,drinking=EXCLUDED.drinking,min_height_cm=EXCLUDED.min_height_cm,"
                        + "max_height_cm=EXCLUDED.max_height_cm,updated_at=now()",
                userId, f.intentions().toArray(new String[0]), f.timelines().toArray(new String[0]),
                f.education().toArray(new String[0]), f.smoking().toArray(new String[0]),
                f.drinking().toArray(new String[0]), f.minHeightCm(), f.maxHeightCm());
    }

    public Optional<Instant> boostedUntil(UUID userId) {
        return jdbc.query("SELECT ends_at FROM matchmaking_profile_boosts WHERE user_id=? AND ends_at>now()"
                        + " ORDER BY ends_at DESC LIMIT 1",
                (rs, row) -> instant(rs, "ends_at"), userId).stream().findFirst();
    }

    public void insertBoost(UUID id, UUID userId, java.time.Duration length) {
        jdbc.update("INSERT INTO matchmaking_profile_boosts(id,user_id,ends_at)"
                + " VALUES(?,?,now()+?*interval '1 second')", id, userId, length.toSeconds());
    }

    /** Puts {@code target} aside for {@code viewer}; again moves them to the back. */
    public void defer(UUID viewer, UUID target) {
        jdbc.update("INSERT INTO matchmaking_deferrals(viewer_user_id,target_user_id)"
                + " VALUES(?,?) ON CONFLICT(viewer_user_id,target_user_id)"
                + " DO UPDATE SET deferred_at=now()", viewer, target);
    }

    /** A decision on the candidate replaces any "Not for now". */
    public void clearDeferral(UUID viewer, UUID target) {
        jdbc.update("DELETE FROM matchmaking_deferrals WHERE viewer_user_id=? AND target_user_id=?",
                viewer, target);
    }

    /**
     * Active communities sharing the member's origin or residence country, each with
     * its base country. {@code dating} are the ones the member currently dates in.
     */
    public List<DiscoveryCommunity> relatedCommunities(UUID actor, Collection<UUID> dating) {
        return jdbc.query("SELECT c.id,c.name,c.destination_country_id,"
                        + " EXISTS(SELECT 1 FROM community_memberships cm WHERE cm.community_id=c.id"
                        + " AND cm.user_id=p.id AND cm.status='ACTIVE') AS joined"
                        + " FROM communities c JOIN profiles p ON p.id=?"
                        + " WHERE c.is_active AND (c.origin_country_id=p.origin_country_id"
                        + " OR c.destination_country_id=p.current_country_id)"
                        + " ORDER BY c.name,c.id",
                (rs, row) -> {
                    UUID id = rs.getObject("id", UUID.class);
                    return new DiscoveryCommunity(id, rs.getString("name"),
                            rs.getObject("destination_country_id", UUID.class),
                            dating.contains(id) ? "DATING"
                                    : rs.getBoolean("joined") ? "JOINED" : "NOT_JOINED");
                }, actor);
    }

    /** The given countries plus the member's own residence, home first. */
    public List<DiscoveryCountry> discoveryCountries(UUID actor, Collection<UUID> countryIds) {
        return jdbc.query("SELECT co.id,co.name,co.flag_emoji,"
                        + " (co.id=p.current_country_id) IS TRUE AS home"
                        + " FROM countries co JOIN profiles p ON p.id=?"
                        + " WHERE co.id=ANY(?) OR co.id=p.current_country_id"
                        + " ORDER BY home DESC,co.name,co.id",
                (rs, row) -> new DiscoveryCountry(rs.getObject("id", UUID.class),
                        rs.getString("name"), rs.getString("flag_emoji"), rs.getBoolean("home")),
                actor, countryIds.toArray(new UUID[0]));
    }

    public Optional<PublicProfileRow> publicProfile(UUID userId) {
        return jdbc.query(PUBLIC_SELECT + " WHERE mp.user_id=?",
                (rs, row) -> publicProfile(rs, row), userId).stream().findFirst();
    }

    public List<PublicProfileRow> publicProfiles(Collection<UUID> userIds) {
        return jdbc.query(PUBLIC_SELECT + " WHERE mp.user_id=ANY(?)",
                (rs, row) -> publicProfile(rs, row), (Object) userIds.toArray(new UUID[0]));
    }

    public List<PublicProfileRow> receivedLikes(UUID actor, UUID after, int limit) {
        String sql = PUBLIC_SELECT + " JOIN matchmaking_swipes s ON s.swiper_user_id=mp.user_id"
                + " AND s.target_user_id=? AND s.action='LIKE' AND s.status='ACTIVE'"
                + " WHERE mp.user_id>? AND matchmaking_user_is_eligible(mp.user_id)"
                + " AND matchmaking_users_compatible(?,mp.user_id)"
                + " AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE"
                + " (b.blocker_user_id=? AND b.blocked_user_id=mp.user_id)"
                + " OR (b.blocker_user_id=mp.user_id AND b.blocked_user_id=?))"
                + " AND NOT EXISTS(SELECT 1 FROM matchmaking_matches m"
                + " WHERE m.user_a_id=least(?::uuid,mp.user_id)"
                + " AND m.user_b_id=greatest(?::uuid,mp.user_id))"
                + " ORDER BY mp.user_id LIMIT ?";
        return jdbc.query(sql, (rs, row) -> publicProfile(rs, row), actor,
                after == null ? ZERO_UUID : after,
                actor, actor, actor, actor, actor, limit);
    }

    public Optional<SwipeRow> swipe(UUID actor, UUID target) {
        return jdbc.query("SELECT * FROM matchmaking_swipes WHERE swiper_user_id=?"
                        + " AND target_user_id=?", (rs, row) -> swipe(rs, row), actor, target)
                .stream().findFirst();
    }

    public UUID insertSwipe(UUID actor, UUID target, String action, UUID communityId) {
        jdbc.update("INSERT INTO matchmaking_swipes(swiper_user_id,target_user_id,action,status,community_id)"
                + " VALUES(?,?,?::matchmaking_swipe_action,'ACTIVE',?)"
                                + " ON CONFLICT(swiper_user_id,target_user_id) DO UPDATE SET action=EXCLUDED.action,"
                                + "status='ACTIVE',community_id=EXCLUDED.community_id,"
                                + "created_at=now(),updated_at=now()"
                                + " WHERE matchmaking_swipes.status IN ('WITHDRAWN','REWOUND')",
                actor, target, action, communityId);
        return jdbc.queryForObject("INSERT INTO matchmaking_swipe_history(swiper_user_id,"
                + "target_user_id,event_type,action,community_id)"
                + " VALUES(?,?,'SWIPE',?::matchmaking_swipe_action,?) RETURNING id",
                UUID.class, actor, target, action, communityId);
    }

    public boolean reciprocalActiveLike(UUID actor, UUID target) {
        return exists("SELECT 1 FROM matchmaking_swipes WHERE swiper_user_id=?"
                + " AND target_user_id=? AND action='LIKE' AND status='ACTIVE'", target, actor);
    }

    public UUID insertMatch(UUID actor, UUID target) {
        return jdbc.queryForObject("INSERT INTO matchmaking_matches(user_a_id,user_b_id,status)"
                + " VALUES(least(?::uuid,?::uuid),greatest(?::uuid,?::uuid),'MATCHED') RETURNING id",
                UUID.class, actor, target, actor, target);
    }

    public boolean matchExistsForPair(UUID a, UUID b) {
        return exists("SELECT 1 FROM matchmaking_matches WHERE user_a_id=least(?::uuid,?::uuid)"
                + " AND user_b_id=greatest(?::uuid,?::uuid)", a, b, a, b);
    }

    public boolean activeMatchForPair(UUID a, UUID b) {
        return exists("SELECT 1 FROM matchmaking_matches WHERE user_a_id=least(?::uuid,?::uuid)"
                + " AND user_b_id=greatest(?::uuid,?::uuid) AND status='MATCHED'", a, b, a, b);
    }

    public Optional<MatchRow> match(UUID matchId) {
        return jdbc.query("SELECT id,user_a_id,user_b_id,status::text,matched_at,closed_at,"
                + "closed_by,close_reason FROM matchmaking_matches WHERE id=?",
                (rs, row) -> match(rs, row), matchId).stream().findFirst();
    }

    public Optional<MatchRow> matchForUpdate(UUID matchId) {
        return jdbc.query("SELECT id,user_a_id,user_b_id,status::text,matched_at,closed_at,"
                + "closed_by,close_reason FROM matchmaking_matches WHERE id=? FOR UPDATE",
                (rs, row) -> match(rs, row), matchId).stream().findFirst();
    }

    public List<MatchPageRow> matches(UUID actor, Instant matchedAt, UUID matchId, int limit) {
        String cursor = matchedAt == null ? "" : " AND (m.matched_at,m.id)<(?,?)";
        String sql = "SELECT " + PUBLIC_COLUMNS
                + ",m.id,m.user_a_id,m.user_b_id,m.status::text AS status,"
                + "m.matched_at,m.closed_at,m.closed_by,m.close_reason" + PUBLIC_FROM
                + " JOIN matchmaking_matches m ON m.status='MATCHED'"
                + " AND ((m.user_a_id=? AND m.user_b_id=mp.user_id)"
                + " OR (m.user_b_id=? AND m.user_a_id=mp.user_id))"
                                + " WHERE matchmaking_account_is_adult(mp.user_id)"
                                + " AND mp.status NOT IN ('SUSPENDED','DELETED')"
                                + " AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE"
                                + " (b.blocker_user_id=m.user_a_id AND b.blocked_user_id=m.user_b_id)"
                                + " OR (b.blocker_user_id=m.user_b_id AND b.blocked_user_id=m.user_a_id))" + cursor
                + " ORDER BY m.matched_at DESC,m.id DESC LIMIT ?";
        return jdbc.query(sql,
                (rs, row) -> new MatchPageRow(match(rs, row), publicProfile(rs, row)),
                matchedAt == null ? new Object[]{actor, actor, limit}
                        : new Object[]{actor, actor, Timestamp.from(matchedAt), matchId, limit});
    }

    public Optional<HistorySwipe> latestSwipeForPair(UUID actor, UUID target) {
        return jdbc.query("SELECT h.id,h.swiper_user_id,h.target_user_id,h.action::text"
                        + " FROM matchmaking_swipe_history h WHERE h.swiper_user_id=?"
                        + " AND h.target_user_id=? AND h.event_type='SWIPE'"
                        + " ORDER BY h.created_at DESC,h.id DESC LIMIT 1 FOR UPDATE",
                (rs, row) -> historySwipe(rs, row), actor, target).stream().findFirst();
    }

    public Optional<HistorySwipe> latestUnreversedSwipe(UUID actor) {
        return jdbc.query("SELECT h.id,h.swiper_user_id,h.target_user_id,h.action::text"
                        + " FROM matchmaking_swipe_history h JOIN matchmaking_swipes s"
                        + " ON s.swiper_user_id=h.swiper_user_id AND s.target_user_id=h.target_user_id"
                        + " AND s.action=h.action AND s.status='ACTIVE'"
                        + " WHERE h.swiper_user_id=? AND h.event_type='SWIPE'"
                        + " AND NOT EXISTS(SELECT 1 FROM matchmaking_swipe_history r"
                        + " WHERE r.reverses_event_id=h.id)"
                        + " ORDER BY h.created_at DESC,h.id DESC LIMIT 1",
                (rs, row) -> historySwipe(rs, row), actor).stream().findFirst();
    }

    public List<PublicProfileRow> sentLikes(UUID actor, UUID after, int limit) {
        return decided("LIKE", "", actor, after, limit);
    }

    /** Passes that can be taken back: the person is still in dating and still a fit. */
    public List<PublicProfileRow> passes(UUID actor, UUID after, int limit) {
        return decided("PASS", " AND matchmaking_user_is_eligible(mp.user_id)", actor, after, limit);
    }

    private List<PublicProfileRow> decided(String action, String extra, UUID actor, UUID after, int limit) {
        return jdbc.query(PUBLIC_SELECT
                + " JOIN matchmaking_swipes s ON s.target_user_id=mp.user_id AND s.swiper_user_id=?"
                + " AND s.action='" + action + "' AND s.status='ACTIVE'"
                + " WHERE mp.user_id>? AND matchmaking_users_compatible(?,mp.user_id)" + extra
                + " AND NOT EXISTS(SELECT 1 FROM matchmaking_matches m WHERE"
                + " m.user_a_id=least(?::uuid,mp.user_id) AND m.user_b_id=greatest(?::uuid,mp.user_id))"
                + " AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE"
                + " (b.blocker_user_id=? AND b.blocked_user_id=mp.user_id)"
                + " OR (b.blocker_user_id=mp.user_id AND b.blocked_user_id=?))"
                + " ORDER BY mp.user_id LIMIT ?", (rs, row) -> publicProfile(rs, row),
                actor, after == null ? ZERO_UUID : after, actor, actor, actor, actor, actor, limit);
    }

    public void reverseSwipe(HistorySwipe event, String eventType, String status) {
        int updated = jdbc.update("UPDATE matchmaking_swipes SET status=?::matchmaking_swipe_status,"
                + "updated_at=now() WHERE swiper_user_id=? AND target_user_id=? AND status='ACTIVE'",
                status, event.swiperUserId(), event.targetUserId());
        if (updated != 1) {
            throw new IllegalStateException("SWIPE_STATE_CONFLICT");
        }
        jdbc.update("INSERT INTO matchmaking_swipe_history(swiper_user_id,target_user_id,"
                + "event_type,reverses_event_id) VALUES(?,?,?::matchmaking_swipe_history_event_type,?)",
                event.swiperUserId(), event.targetUserId(), eventType, event.eventId());
    }

    public void closeActiveMatchesForUser(UUID userId) {
        jdbc.update("UPDATE matchmaking_matches SET status='CLOSED',closed_at=now(),"
                + "closed_by=?,close_reason='Matchmaking profile deleted',updated_at=now()"
                + " WHERE status='MATCHED' AND (user_a_id=? OR user_b_id=?)", userId, userId, userId);
    }

    public boolean unmatch(UUID matchId, UUID actor, String reason) {
        return jdbc.update("UPDATE matchmaking_matches SET status='UNMATCHED',closed_at=now(),"
                + "closed_by=?,close_reason=?,updated_at=now() WHERE id=? AND status='MATCHED'",
                actor, reason, matchId) == 1;
    }

    // ---- match-level photo reveal ----

    public Optional<RevealRow> reveal(UUID matchId) {
        return jdbc.query("SELECT * FROM matchmaking_photo_reveals WHERE match_id=?",
                (rs, row) -> reveal(rs), matchId).stream().findFirst();
    }

    /** Reveal rows of a page of matches, keyed by match id. */
    public java.util.Map<UUID, RevealRow> reveals(Collection<UUID> matchIds) {
        var out = new java.util.HashMap<UUID, RevealRow>();
        if (matchIds.isEmpty()) return out;
        jdbc.query("SELECT * FROM matchmaking_photo_reveals WHERE match_id=ANY(?)",
                rs -> { out.put(rs.getObject("match_id", UUID.class), reveal(rs)); },
                (Object) matchIds.toArray(new UUID[0]));
        return out;
    }

    /** The members among {@code others} with whom {@code viewer} has an accepted reveal in a live match. */
    public java.util.Set<UUID> revealedWith(UUID viewer, Collection<UUID> others) {
        if (others.isEmpty()) return java.util.Set.of();
        UUID[] ids = others.toArray(new UUID[0]);
        return java.util.Set.copyOf(jdbc.queryForList("SELECT CASE WHEN m.user_a_id=? THEN m.user_b_id"
                + " ELSE m.user_a_id END FROM matchmaking_matches m"
                + " JOIN matchmaking_photo_reveals r ON r.match_id=m.id AND r.status='ACCEPTED'"
                + " WHERE m.status='MATCHED' AND ((m.user_a_id=? AND m.user_b_id=ANY(?))"
                + " OR (m.user_b_id=? AND m.user_a_id=ANY(?)))", UUID.class,
                viewer, viewer, ids, viewer, ids));
    }

    /** Opens a request. The cooldown of an earlier decline or hide is over or belongs to the other member. */
    public void requestReveal(UUID matchId, UUID actor, Instant now) {
        jdbc.update("INSERT INTO matchmaking_photo_reveals(match_id,status,requested_by,requested_at,"
                        + "updated_at) VALUES(?,'REQUESTED',?,?,?) ON CONFLICT(match_id) DO UPDATE SET"
                        + " status='REQUESTED',requested_by=EXCLUDED.requested_by,"
                        + "requested_at=EXCLUDED.requested_at,responded_at=NULL,locked_until=NULL,"
                        + "hidden_by=NULL,hidden_at=NULL,cooldown_user_id=NULL,cooldown_until=NULL,"
                        + "updated_at=EXCLUDED.updated_at",
                matchId, actor, Timestamp.from(now), Timestamp.from(now));
    }

    public void acceptReveal(UUID matchId, Instant now, Instant lockedUntil) {
        jdbc.update("UPDATE matchmaking_photo_reveals SET status='ACCEPTED',responded_at=?,"
                        + "locked_until=?,updated_at=? WHERE match_id=?",
                Timestamp.from(now), Timestamp.from(lockedUntil), Timestamp.from(now), matchId);
    }

    public void declineReveal(UUID matchId, Instant now, UUID cooldownUser, Instant cooldownUntil) {
        jdbc.update("UPDATE matchmaking_photo_reveals SET status='DECLINED',responded_at=?,"
                        + "cooldown_user_id=?,cooldown_until=?,updated_at=? WHERE match_id=?",
                Timestamp.from(now), cooldownUser, Timestamp.from(cooldownUntil),
                Timestamp.from(now), matchId);
    }

    public void cancelReveal(UUID matchId, Instant now) {
        jdbc.update("UPDATE matchmaking_photo_reveals SET status='CANCELLED',updated_at=?"
                + " WHERE match_id=?", Timestamp.from(now), matchId);
    }

    public void hideReveal(UUID matchId, UUID actor, Instant now, UUID cooldownUser,
            Instant cooldownUntil) {
        jdbc.update("UPDATE matchmaking_photo_reveals SET status='HIDDEN',hidden_by=?,hidden_at=?,"
                        + "cooldown_user_id=?,cooldown_until=?,updated_at=? WHERE match_id=?",
                actor, Timestamp.from(now), cooldownUser, Timestamp.from(cooldownUntil),
                Timestamp.from(now), matchId);
    }

    private static RevealRow reveal(ResultSet rs) throws SQLException {
        return new RevealRow(rs.getObject("match_id", UUID.class), rs.getString("status"),
                rs.getObject("requested_by", UUID.class), instant(rs, "requested_at"),
                instant(rs, "responded_at"), instant(rs, "locked_until"),
                rs.getObject("cooldown_user_id", UUID.class), instant(rs, "cooldown_until"));
    }

    public void outbox(UUID recipient, String eventType, UUID matchId, String dedupeKey) {
        jdbc.update("INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,destination,"
                + "destination_key,payload,event_dedupe_key) VALUES('USER',?,?,'REALTIME',?,"
                + "jsonb_build_object('matchId',?::uuid),?) ON CONFLICT(event_dedupe_key) DO NOTHING",
                recipient, eventType, "user:" + recipient, matchId, dedupeKey);
    }

    public ReferenceDataView referenceData(UUID actor) {
        return new ReferenceDataView(
                jdbc.query("SELECT gender_key,display_name FROM matchmaking_genders"
                        + " WHERE is_active=true ORDER BY sort_order,gender_key",
                        (rs, row) -> new ReferenceOption(rs.getString("gender_key"),
                                rs.getString("display_name"))),
                jdbc.query("SELECT id,display_name FROM matchmaking_religions"
                        + " WHERE is_active=true ORDER BY sort_order,display_name,id",
                        (rs, row) -> new ReferenceOption(rs.getObject("id", UUID.class).toString(),
                                rs.getString("display_name"))),
                jdbc.query("SELECT id,name FROM countries WHERE is_active=true"
                        + " ORDER BY name,id",
                        (rs, row) -> new ReferenceOption(rs.getObject("id", UUID.class).toString(),
                                rs.getString("name"))),
                jdbc.query("SELECT id,display_name FROM languages WHERE is_active=true"
                        + " ORDER BY sort_order,display_name,id",
                        (rs, row) -> new ReferenceOption(rs.getObject("id", UUID.class).toString(),
                                rs.getString("display_name"))),
                jdbc.query("SELECT id,country_id,COALESCE(NULLIF(city,''),NULLIF(region,''),"
                        + "'Private address') AS label FROM addresses WHERE owner_user_id=?"
                        + " AND visibility='PRIVATE' ORDER BY label,id",
                        (rs, row) -> new PrivateAddressOption(
                                rs.getObject("id", UUID.class).toString(), rs.getString("label"),
                                rs.getObject("country_id", UUID.class).toString()), actor));
    }

    public Optional<UUID> createMatchReport(UUID reporter, UUID matchId,
            String reason, String details) {
        UUID id = UUID.randomUUID();
        return jdbc.query("INSERT INTO reports(id,reporter_id,target_type,target_id,reason,details)"
                        + " SELECT ?,?,'MATCHMAKING_MATCH',?,?,? WHERE NOT EXISTS("
                        + " SELECT 1 FROM reports WHERE reporter_id=?"
                        + " AND target_type='MATCHMAKING_MATCH' AND target_id=? AND status='OPEN')"
                        + " RETURNING id",
                (rs, row) -> rs.getObject("id", UUID.class), id, reporter, matchId, reason,
                details, reporter, matchId).stream().findFirst();
    }

    // ---- profile photos ----

    public List<ProfilePhotoRow> photos(UUID userId) {
        return jdbc.query("SELECT id,media_id,media_kind,sort_order,is_primary"
                        + " FROM matchmaking_profile_photos WHERE user_id=?"
                        + " ORDER BY sort_order,id",
                (rs, row) -> new ProfilePhotoRow(rs.getObject("id", UUID.class),
                        rs.getObject("media_id", UUID.class), rs.getString("media_kind"),
                        rs.getInt("sort_order"),
                        rs.getBoolean("is_primary"), userId), userId);
    }

    /** Batch photo load keyed by profile owner for page projections. */
    public java.util.Map<UUID, List<ProfilePhotoRow>> photosForUsers(
            Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return java.util.Map.of();
        }
        String ph = placeholders(userIds.size());
        var byUser = new java.util.LinkedHashMap<UUID, List<ProfilePhotoRow>>();
        List<ProfilePhotoRow> rows = jdbc.query(
                "SELECT id,user_id,media_id,media_kind,sort_order,is_primary"
                        + " FROM matchmaking_profile_photos WHERE user_id IN (" + ph + ")"
                        + " ORDER BY user_id,sort_order,id",
                (rs, row) -> new ProfilePhotoRow(rs.getObject("id", UUID.class),
                        rs.getObject("media_id", UUID.class), rs.getString("media_kind"),
                        rs.getInt("sort_order"),
                        rs.getBoolean("is_primary"),
                        rs.getObject("user_id", UUID.class)),
                userIds.toArray());
        for (ProfilePhotoRow row : rows) {
            byUser.computeIfAbsent(row.userId(), k -> new java.util.ArrayList<>())
                    .add(row);
        }
        return byUser;
    }

    public Optional<ProfilePhotoRow> photo(UUID userId, UUID photoId) {
        return jdbc.query("SELECT id,media_id,media_kind,sort_order,is_primary"
                        + " FROM matchmaking_profile_photos WHERE user_id=? AND id=?",
                (rs, row) -> new ProfilePhotoRow(rs.getObject("id", UUID.class),
                        rs.getObject("media_id", UUID.class), rs.getString("media_kind"),
                        rs.getInt("sort_order"),
                        rs.getBoolean("is_primary"), userId), userId, photoId)
                .stream().findFirst();
    }

    public int photoCount(UUID userId) {
        return count("SELECT count(*) FROM matchmaking_profile_photos WHERE user_id=?", userId);
    }

    /** Whether the member has a photo to show; a video alone does not count. */
    public boolean hasReadyPhoto(UUID userId) {
        return exists("SELECT 1 FROM matchmaking_profile_photos pp"
                + " JOIN media_objects m ON m.id=pp.media_id AND m.status='READY'"
                + " WHERE pp.user_id=? AND pp.media_kind='PHOTO'", userId);
    }

    public ProfilePhotoRow insertPhoto(UUID userId, UUID mediaId, String kind, boolean primary) {
        if (primary) {
            jdbc.update("UPDATE matchmaking_profile_photos SET is_primary=false"
                    + " WHERE user_id=? AND is_primary", userId);
        }
        UUID id = jdbc.queryForObject(
                "INSERT INTO matchmaking_profile_photos(user_id,media_id,media_kind,sort_order,is_primary)"
                        + " VALUES(?,?,?,(SELECT COALESCE(max(sort_order),-1)+1"
                        + " FROM matchmaking_profile_photos WHERE user_id=?),?)"
                        + " RETURNING id",
                UUID.class, userId, mediaId, kind, userId, primary);
        return photo(userId, id).orElseThrow();
    }

    public void deletePhoto(UUID userId, UUID photoId) {
        // AFTER DELETE trigger promotes the next photo when the primary is removed.
        jdbc.update("DELETE FROM matchmaking_profile_photos WHERE user_id=? AND id=?",
                userId, photoId);
    }

    public void setPrimaryPhoto(UUID userId, UUID photoId) {
        jdbc.update("UPDATE matchmaking_profile_photos SET is_primary=false"
                + " WHERE user_id=? AND is_primary", userId);
        jdbc.update("UPDATE matchmaking_profile_photos SET is_primary=true"
                + " WHERE user_id=? AND id=?", userId, photoId);
    }

    /**
     * Atomic reorder: two phases so the (user_id, sort_order) unique index is
     * never violated mid-swap. Caller supplies the complete desired id order.
     */
    public void reorderPhotos(UUID userId, List<UUID> photoIds) {
        for (int i = 0; i < photoIds.size(); i++) {
            jdbc.update("UPDATE matchmaking_profile_photos SET sort_order=?"
                    + " WHERE user_id=? AND id=?", -(i + 1), userId, photoIds.get(i));
        }
        for (int i = 0; i < photoIds.size(); i++) {
            jdbc.update("UPDATE matchmaking_profile_photos SET sort_order=?"
                    + " WHERE user_id=? AND id=?", i, userId, photoIds.get(i));
        }
    }

    public int invalidReligions(Collection<UUID> values) {
        if (values.isEmpty()) return 0;
        String ph = placeholders(values.size());
        return count("SELECT count(*) FROM (SELECT DISTINCT value FROM unnest(ARRAY[" + ph + "]::uuid[])"
                + " AS value) v LEFT JOIN matchmaking_religions r ON r.id=v.value"
                + " AND r.is_active=true WHERE r.id IS NULL", values.toArray());
    }

    public int invalidLanguages(Collection<UUID> values) {
        if (values.isEmpty()) return 0;
        String ph = placeholders(values.size());
        return count("SELECT count(*) FROM (SELECT DISTINCT value FROM unnest(ARRAY[" + ph + "]::uuid[])"
                + " AS value) v LEFT JOIN languages l ON l.id=v.value"
                + " AND l.is_active=true WHERE l.id IS NULL", values.toArray());
    }

    private static String placeholders(int size) {
        return String.join(",", Collections.nCopies(size, "?"));
    }

    private int count(String sql, Object... args) {
        Integer value = jdbc.queryForObject(sql, Integer.class, args);
        return value == null ? 0 : value;
    }

    private boolean exists(String sql, Object... args) {
        return bool("SELECT EXISTS(" + sql + ")", args);
    }

    private boolean bool(String sql, Object... args) {
        return Boolean.TRUE.equals(jdbc.queryForObject(sql, Boolean.class, args));
    }

    private ProfileView profile(ResultSet rs, int row) throws SQLException {
        return new ProfileView(rs.getObject("user_id", UUID.class), rs.getString("gender_key"),
                rs.getObject("address_id", UUID.class), rs.getObject("nationality_country_id", UUID.class),
                rs.getObject("religion_id", UUID.class), rs.getString("education_level"),
                rs.getString("occupation"), rs.getString("relationship_intention"),
                rs.getString("marital_status"), rs.getObject("has_children", Boolean.class),
                rs.getString("wants_children"), rs.getString("smoking"), rs.getString("drinking"),
                rs.getString("activity_level"), rs.getObject("height_cm", Integer.class),
                rs.getString("marriage_timeline"), rs.getObject("long_distance_relationship", Boolean.class),
                rs.getString("religion_importance"), rs.getObject("willing_to_relocate", Boolean.class),
                rs.getString("anonymous_alias"), rs.getString("avatar_key"), rs.getString("bio"),
                rs.getBoolean("photos_public"), rs.getBoolean("show_real_name"),
                rs.getBoolean("show_city"), rs.getString("verification_status"),
                rs.getString("status"), instant(rs, "activated_at"), instant(rs, "last_active_at"),
                instant(rs, "created_at"), instant(rs, "updated_at"), List.of(), 0);
    }

    private SwipeRow swipe(ResultSet rs, int row) throws SQLException {
        return new SwipeRow(rs.getObject("swiper_user_id", UUID.class),
                rs.getObject("target_user_id", UUID.class), rs.getString("action"),
                rs.getString("status"), instant(rs, "created_at"));
    }

    private MatchRow match(ResultSet rs, int row) throws SQLException {
        return new MatchRow(rs.getObject("id", UUID.class), rs.getObject("user_a_id", UUID.class),
                rs.getObject("user_b_id", UUID.class), rs.getString("status"),
                instant(rs, "matched_at"), instant(rs, "closed_at"),
                rs.getObject("closed_by", UUID.class), rs.getString("close_reason"));
    }

    private HistorySwipe historySwipe(ResultSet rs, int row) throws SQLException {
        return new HistorySwipe(rs.getObject("id", UUID.class),
                rs.getObject("swiper_user_id", UUID.class), rs.getObject("target_user_id", UUID.class),
                rs.getString("action"));
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        Timestamp value = rs.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }

    private PublicProfileRow publicProfile(ResultSet rs, int row) throws SQLException {
        return new PublicProfileRow(rs.getObject("user_id", UUID.class), rs.getString("display_name"),
                rs.getString("anonymous_alias"), rs.getString("avatar_key"),
                rs.getBoolean("show_real_name"), rs.getBoolean("photos_public"),
                rs.getString("gender_key"),
                rs.getObject("age", Integer.class), rs.getObject("nationality_country_id", UUID.class),
                rs.getObject("religion_id", UUID.class), rs.getString("education_level"),
                rs.getString("occupation"), rs.getString("relationship_intention"),
                rs.getString("marital_status"), rs.getObject("has_children", Boolean.class),
                rs.getString("wants_children"), rs.getString("smoking"), rs.getString("drinking"),
                rs.getString("activity_level"), rs.getObject("height_cm", Integer.class),
                rs.getString("marriage_timeline"), rs.getObject("long_distance_relationship", Boolean.class),
                rs.getString("religion_importance"), rs.getObject("willing_to_relocate", Boolean.class),
                rs.getString("verification_status"), rs.getString("bio"),
                rs.getString("city"), rs.getString("country"),
                List.of((String[]) rs.getArray("interests").getArray()),
                List.of((String[]) rs.getArray("languages").getArray()));
    }

    /**
     * Raw fields only — the real display name, alias and privacy switches are
     * selected unchanged so the visibility service can resolve the authorised
     * representation per viewer. Photos are joined separately in batches.
     */
    private static final String PUBLIC_COLUMNS = "mp.user_id,"
            + " p.display_name,mp.anonymous_alias,mp.avatar_key,mp.show_real_name,mp.photos_public,"
            + " mp.gender_key,extract(year FROM age(current_date,p.date_of_birth))::integer AS age,"
            + " mp.nationality_country_id,mp.religion_id,mp.education_level,mp.occupation,"
            + " mp.relationship_intention,mp.marital_status,mp.has_children,mp.wants_children,"
            + " mp.smoking,mp.drinking,mp.activity_level,mp.height_cm,mp.marriage_timeline,"
            + " mp.long_distance_relationship,mp.religion_importance,mp.willing_to_relocate,"
            + " mp.verification_status,mp.bio,"
            + " CASE WHEN mp.show_city THEN NULLIF(p.city,'') END AS city,country.name AS country,"
            + " ARRAY(SELECT i.display_name FROM user_interests ui JOIN interests i ON i.id=ui.interest_id"
            + " WHERE ui.user_id=mp.user_id AND i.is_active ORDER BY i.display_name) AS interests,"
            + " ARRAY(SELECT l.display_name FROM user_languages ul JOIN languages l ON l.id=ul.language_id"
            + " WHERE ul.user_id=mp.user_id AND l.is_active ORDER BY l.display_name) AS languages";
    private static final String PUBLIC_FROM = " FROM matchmaking_profiles mp"
            + " JOIN profiles p ON p.id=mp.user_id"
            + " LEFT JOIN countries country ON country.id=p.current_country_id";
    private static final String PUBLIC_SELECT = "SELECT " + PUBLIC_COLUMNS + PUBLIC_FROM;
    private static final String DISCOVERY_BOOSTED = "(d.deferred_at IS NULL AND EXISTS("
            + "SELECT 1 FROM matchmaking_profile_boosts pb"
            + " WHERE pb.user_id=mp.user_id AND pb.ends_at>now()))";
    /** Discovery keyset: not deferred first (false < true), boosted before others, then by deferral time. */
    private static final String DISCOVERY_KEY = "(d.deferred_at IS NOT NULL,NOT " + DISCOVERY_BOOSTED + ","
            + "COALESCE(d.deferred_at,'-infinity'::timestamptz),mp.user_id)";
    private static final String DISCOVERY_KEY_ORDER = "d.deferred_at IS NOT NULL,NOT "
            + DISCOVERY_BOOSTED + ","
            + "COALESCE(d.deferred_at,'-infinity'::timestamptz),mp.user_id";
}
