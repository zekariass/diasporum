package com.diasporum.backend.community.internal.application;

import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.CountriesChangedEvent;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import com.diasporum.backend.notifications.NotificationsApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import com.diasporum.backend.taxonomy.TaxonomyApi.CommunityView;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Where a member's home community is: the one matching their origin and current
 * country. Covers moving it when those change (once per waiting period), and
 * members whose pair has no community yet, who read other communities and can
 * ask to be told when theirs opens.
 */
@Service
public class CommunityHomeService {

    private static final int MAX_STARTING_COMMUNITIES = 10;
    private static final int NOTIFY_BATCH = 200;

    private final JdbcTemplate jdbc;
    private final IdentityApi identity;
    private final TaxonomyApi taxonomy;
    private final CommunityService communities;
    private final CommunityAccessPolicyService accessPolicy;
    private final NotificationsApi notifications;
    private final Duration cooldown;

    public CommunityHomeService(JdbcTemplate jdbc, IdentityApi identity, TaxonomyApi taxonomy,
            CommunityService communities, CommunityAccessPolicyService accessPolicy,
            NotificationsApi notifications,
            @Value("${diasporum.community.country-change-cooldown:P30D}") Duration cooldown) {
        this.jdbc = jdbc;
        this.identity = identity;
        this.taxonomy = taxonomy;
        this.communities = communities;
        this.accessPolicy = accessPolicy;
        this.notifications = notifications;
        this.cooldown = cooldown;
    }

    public record CommunityRef(UUID id, String name) {}

    /** What saving a pair of countries would do to the home community. A null
     * home means there is none: posting then needs Premium everywhere. */
    public record MovePreview(boolean homeChanges, CommunityRef currentHome,
            CommunityRef newHome, boolean allowed, Instant nextChangeAllowedAt,
            long cooldownDays) {}

    // ---- moving ----

    public MovePreview previewMove(UUID userId, UUID originCountryId, UUID currentCountryId) {
        var profile = requireProfile(userId);
        UUID origin = originCountryId != null ? originCountryId : profile.originCountryId();
        UUID current = currentCountryId != null ? currentCountryId : profile.currentCountryId();
        var home = home(userId);
        var next = openCommunity(origin, current)
                .map(c -> new CommunityRef(c.id(), c.name()));
        boolean countriesChange = !Objects.equals(origin, profile.originCountryId())
                || !Objects.equals(current, profile.currentCountryId());
        boolean moves = countriesChange && hasEverJoined(userId)
                && !Objects.equals(home.map(CommunityRef::id), next.map(CommunityRef::id));
        var blockedUntil = moves ? blockedUntil(userId) : Optional.<Instant>empty();
        return new MovePreview(moves, home.orElse(null), next.orElse(null),
                blockedUntil.isEmpty(), blockedUntil.orElse(null), cooldown.toDays());
    }

    /** Runs in the profile update's transaction, so a refusal rolls it back. */
    @Transactional
    public void applyCountryChange(CountriesChangedEvent event) {
        UUID userId = event.profileId();
        // Still onboarding: nothing to move, and the flow places them itself.
        if (!hasEverJoined(userId)) {
            return;
        }
        var home = home(userId).map(CommunityRef::id);
        var next = openCommunity(event.originCountryId(), event.currentCountryId())
                .map(CommunityView::id);
        if (home.equals(next)) {
            return;
        }
        if (blockedUntil(userId).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "COUNTRY_CHANGE_COOLDOWN");
        }
        jdbc.update("INSERT INTO community_country_changes(user_id,previous_origin_country_id,"
                        + "previous_current_country_id,origin_country_id,current_country_id)"
                        + " VALUES(?,?,?,?,?)", userId, event.previousOriginCountryId(),
                event.previousCurrentCountryId(), event.originCountryId(),
                event.currentCountryId());
        if (next.isPresent()) {
            communities.completeOnboarding(userId);
        } else {
            communities.giveUpHome(userId);
        }
    }

    /** When the next move becomes possible; empty if it is possible now. */
    private Optional<Instant> blockedUntil(UUID userId) {
        Timestamp last = jdbc.queryForObject("SELECT max(changed_at) FROM community_country_changes"
                + " WHERE user_id=? AND waived_at IS NULL", Timestamp.class, userId);
        return Optional.ofNullable(last)
                .map(t -> t.toInstant().plus(cooldown))
                .filter(until -> until.isAfter(Instant.now()));
    }

    // ---- no community for the pair ----

    /** Lets a member whose pair has no community start by reading others. The
     * first one chosen is the one they see. */
    @Transactional
    public void startWithoutHome(UUID userId, List<UUID> communityIds, boolean notifyMe) {
        var profile = requireCountries(userId);
        requireNoCommunity(profile);
        var ids = communityIds == null ? List.<UUID>of()
                : communityIds.stream().filter(Objects::nonNull).distinct().toList();
        if (ids.isEmpty() || ids.size() > MAX_STARTING_COMMUNITIES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "COMMUNITY_SELECTION_INVALID");
        }
        ids.forEach(id -> communities.join(userId, id));
        accessPolicy.requireActivatable(userId, accessPolicy.context(userId, ids.get(0)));
        communities.setActiveCommunity(userId, ids.get(0));
        if (notifyMe) {
            waitFor(userId, profile);
        }
    }

    public boolean isWaiting(UUID userId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM community_waitlist w"
                + " JOIN profiles p ON p.id=w.user_id AND p.origin_country_id=w.origin_country_id"
                + " AND p.current_country_id=w.destination_country_id"
                + " WHERE w.user_id=? AND w.notified_at IS NULL", Integer.class, userId);
        return n != null && n > 0;
    }

    @Transactional
    public void joinWaitlist(UUID userId) {
        var profile = requireCountries(userId);
        requireNoCommunity(profile);
        waitFor(userId, profile);
    }

    public void leaveWaitlist(UUID userId) {
        jdbc.update("DELETE FROM community_waitlist WHERE user_id=?", userId);
    }

    private void waitFor(UUID userId, ProfileSummary profile) {
        jdbc.update("INSERT INTO community_waitlist(user_id,origin_country_id,destination_country_id)"
                        + " VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET"
                        + " origin_country_id=EXCLUDED.origin_country_id,"
                        + " destination_country_id=EXCLUDED.destination_country_id,"
                        + " notified_at=NULL, created_at=now()",
                userId, profile.originCountryId(), profile.currentCountryId());
    }

    private record Opening(UUID userId, UUID communityId, String name) {}

    /** Tells waiting members once a community for their pair is active. Polled,
     * so it works however the community was created or reactivated. */
    @Scheduled(fixedDelayString = "${diasporum.community.waitlist-interval:PT10M}",
            initialDelayString = "${diasporum.community.waitlist-interval:PT10M}")
    @Transactional
    public int notifyOpenedCommunities() {
        var openings = jdbc.query("SELECT w.user_id,c.id,c.name FROM community_waitlist w"
                        + " JOIN profiles p ON p.id=w.user_id"
                        + " AND p.origin_country_id=w.origin_country_id"
                        + " AND p.current_country_id=w.destination_country_id"
                        + " JOIN communities c ON c.origin_country_id=w.origin_country_id"
                        + " AND c.destination_country_id=w.destination_country_id AND c.is_active"
                        + " WHERE w.notified_at IS NULL ORDER BY w.created_at LIMIT ?"
                        + " FOR UPDATE OF w SKIP LOCKED",
                (rs, i) -> new Opening(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getString(3)), NOTIFY_BATCH);
        for (var o : openings) {
            notifications.notify(o.userId(), "SYSTEM", o.name() + " is now open",
                    "Join it to make it your home community, where posting is free.",
                    "COMMUNITY", o.communityId(),
                    "community-opened:" + o.communityId() + ":" + o.userId());
            jdbc.update("UPDATE community_waitlist SET notified_at=now() WHERE user_id=?",
                    o.userId());
        }
        return openings.size();
    }

    // ---- shared ----

    private Optional<CommunityRef> home(UUID userId) {
        return accessPolicy.defaultCommunityId(userId)
                .flatMap(taxonomy::findCommunityById)
                .map(c -> new CommunityRef(c.id(), c.name()));
    }

    private Optional<CommunityView> openCommunity(UUID originCountryId, UUID currentCountryId) {
        if (originCountryId == null || currentCountryId == null) {
            return Optional.empty();
        }
        return taxonomy.findCommunityByPair(originCountryId, currentCountryId)
                .filter(CommunityView::active);
    }

    private boolean hasEverJoined(UUID userId) {
        Integer n = jdbc.queryForObject(
                "SELECT count(*) FROM community_memberships WHERE user_id=?",
                Integer.class, userId);
        return n != null && n > 0;
    }

    private ProfileSummary requireProfile(UUID userId) {
        return identity.profileSummary(userId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));
    }

    private ProfileSummary requireCountries(UUID userId) {
        var profile = requireProfile(userId);
        if (profile.originCountryId() == null || profile.currentCountryId() == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "COUNTRIES_NOT_SET");
        }
        return profile;
    }

    private void requireNoCommunity(ProfileSummary profile) {
        if (openCommunity(profile.originCountryId(), profile.currentCountryId()).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "COMMUNITY_AVAILABLE");
        }
    }
}
