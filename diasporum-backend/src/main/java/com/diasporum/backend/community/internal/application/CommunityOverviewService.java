package com.diasporum.backend.community.internal.application;

import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.social.SocialApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import com.diasporum.backend.taxonomy.TaxonomyApi.CommunityView;
import com.diasporum.backend.taxonomy.TaxonomyApi.CountryView;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * What a community card and a community page show: size, where it connects, and
 * the people the viewer follows who are in it.
 *
 * <p>Privacy: the member count is an aggregate anyone signed in may see. Who is in
 * a community is not — the followed-people preview is filled only for communities
 * whose member list is already open to the viewer, and never includes blocked
 * pairs or inactive accounts.
 */
@Service
public class CommunityOverviewService {

    static final int MAX_IDS = 50;
    private static final int PREVIEW = 3;

    private final JdbcTemplate jdbc;
    private final TaxonomyApi taxonomy;
    private final SocialApi social;
    private final IdentityApi identity;

    private final CommunityService communities;

    public CommunityOverviewService(JdbcTemplate jdbc, TaxonomyApi taxonomy, SocialApi social,
            IdentityApi identity, CommunityService communities) {
        this.communities = communities;
        this.jdbc = jdbc;
        this.taxonomy = taxonomy;
        this.social = social;
        this.identity = identity;
    }

    public record Country(UUID id, String name, String iso2, String flagEmoji) {
    }

    public record Person(UUID userId, String username, String displayName, UUID avatarMediaId) {
    }

    public record Overview(UUID communityId, String name, String description, Country origin,
            Country destination, int memberCount, boolean joined, int followedCount,
            List<Person> followedPreview) {
    }

    /** Overviews of the active communities among {@code ids}, in the order asked. */
    @Transactional(readOnly = true)
    public List<Overview> overviews(UUID viewer, List<UUID> ids) {
        List<UUID> wanted = new ArrayList<>(new LinkedHashSet<>(ids == null ? List.of() : ids));
        if (wanted.size() > MAX_IDS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "TOO_MANY_COMMUNITIES");
        }
        if (wanted.isEmpty()) {
            return List.of();
        }
        String array = "{" + String.join(",", wanted.stream().map(UUID::toString).toList()) + "}";
        Map<UUID, Integer> counts = new HashMap<>();
        jdbc.query("SELECT community_id,count(*) FROM community_memberships WHERE status='ACTIVE'"
                + " AND community_id=ANY(?::uuid[]) GROUP BY community_id",
                rs -> { counts.put(rs.getObject(1, UUID.class), rs.getInt(2)); }, array);
        Set<UUID> joined = new LinkedHashSet<>(jdbc.queryForList("SELECT community_id FROM community_memberships"
                + " WHERE user_id=? AND status='ACTIVE' AND community_id=ANY(?::uuid[])", UUID.class, viewer, array));
        Set<UUID> listOpen = new LinkedHashSet<>(joined.stream()
                .filter(id -> communities.seesMembers(viewer, id)).toList());
        Map<UUID, List<UUID>> followed = followedMembers(viewer, listOpen);

        Map<UUID, Optional<CountryView>> countries = new HashMap<>();
        List<Overview> result = new ArrayList<>();
        for (UUID id : wanted) {
            CommunityView c = taxonomy.findCommunityById(id).filter(CommunityView::active).orElse(null);
            if (c == null) {
                continue;
            }
            List<UUID> people = followed.getOrDefault(id, List.of());
            List<Person> preview = people.isEmpty() ? List.of()
                    : identity.profileSummaries(people.subList(0, Math.min(PREVIEW, people.size()))).stream()
                            .map(p -> new Person(p.id(), p.username(), p.displayName(), p.avatarMediaId()))
                            .toList();
            result.add(new Overview(id, c.name(), c.description(),
                    country(countries, c.originCountryId()), country(countries, c.destinationCountryId()),
                    counts.getOrDefault(id, 0), joined.contains(id), people.size(), preview));
        }
        return result;
    }

    /** People the viewer follows, per open community; blocks and inactive accounts removed. */
    private Map<UUID, List<UUID>> followedMembers(UUID viewer, Set<UUID> joined) {
        List<UUID> following = social.followingIds(viewer);
        if (joined.isEmpty() || following.isEmpty()) {
            return Map.of();
        }
        Set<UUID> blocked = social.blockedWith(viewer, following);
        List<String> visible = following.stream().filter(u -> !blocked.contains(u) && !u.equals(viewer))
                .map(UUID::toString).toList();
        if (visible.isEmpty()) {
            return Map.of();
        }
        Map<UUID, List<UUID>> out = new LinkedHashMap<>();
        jdbc.query("SELECT cm.community_id,cm.user_id FROM community_memberships cm JOIN users u ON u.id=cm.user_id"
                + " WHERE cm.status='ACTIVE' AND u.account_status='ACTIVE' AND u.deleted_at IS NULL"
                + " AND cm.community_id=ANY(?::uuid[]) AND cm.user_id=ANY(?::uuid[]) ORDER BY cm.joined_at",
                rs -> {
                    out.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>())
                            .add(rs.getObject(2, UUID.class));
                },
                "{" + String.join(",", joined.stream().map(UUID::toString).toList()) + "}",
                "{" + String.join(",", visible) + "}");
        return out;
    }

    private Country country(Map<UUID, Optional<CountryView>> cache, UUID id) {
        return cache.computeIfAbsent(id, taxonomy::findCountryById)
                .map(c -> new Country(c.id(), c.name(), c.iso2() == null ? null : c.iso2().trim(), c.flagEmoji()))
                .orElse(null);
    }
}
