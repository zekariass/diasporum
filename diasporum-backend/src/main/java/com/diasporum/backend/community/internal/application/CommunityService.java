package com.diasporum.backend.community.internal.application;

import com.diasporum.backend.community.CommunityApi.MembershipView;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import com.diasporum.backend.social.SocialApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import com.diasporum.backend.taxonomy.TaxonomyApi.CommunityView;
import com.diasporum.backend.taxonomy.TaxonomyApi.CountryView;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Membership lifecycle, active-community switching, member listing and
 * community-role authorization over {@code community_memberships}.
 * Catalogue data comes from {@link TaxonomyApi}; identity/profile data from
 * {@link IdentityApi}; block filtering from {@link SocialApi}.
 * Eligibility is also enforced by the DB trigger
 * {@code trg_membership_origin_country} as a safety net.
 */
@Service
public class CommunityService {

    private final JdbcTemplate jdbc;
    private final IdentityApi identity;
    private final TaxonomyApi taxonomy;
    private final SocialApi social;

    public CommunityService(JdbcTemplate jdbc, IdentityApi identity,
            TaxonomyApi taxonomy, SocialApi social) {
        this.jdbc = jdbc;
        this.identity = identity;
        this.taxonomy = taxonomy;
        this.social = social;
    }

    private static MembershipView row(java.sql.ResultSet rs, int i)
            throws java.sql.SQLException {
        return new MembershipView(rs.getObject("community_id", UUID.class),
                rs.getObject("user_id", UUID.class), rs.getString("role"),
                rs.getString("status"), rs.getTimestamp("joined_at").toInstant(),
                rs.getString("membership_type"));
    }

    private static final String SELECT = "SELECT community_id,user_id,role::text,"
            + " status::text,joined_at,membership_type FROM community_memberships";

    private ProfileSummary requireUser(UUID userId) {
        return identity.profileSummary(userId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));
    }

    private CommunityView requireCommunity(UUID communityId) {
        var c = taxonomy.findCommunityById(communityId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "COMMUNITY_NOT_FOUND"));
        if (!c.active()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "COMMUNITY_INACTIVE");
        }
        return c;
    }

    public Optional<MembershipView> membershipOf(UUID userId, UUID communityId) {
        return jdbc.query(SELECT + " WHERE community_id=? AND user_id=?",
                        CommunityService::row, communityId, userId)
                .stream().findFirst();
    }

    public boolean isActiveMember(UUID userId, UUID communityId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM community_memberships"
                + " WHERE community_id=? AND user_id=? AND status='ACTIVE'",
                Integer.class, communityId, userId);
        return n != null && n > 0;
    }

    public List<MembershipView> membershipsOf(UUID userId) {
        return jdbc.query(SELECT + " WHERE user_id=? AND status='ACTIVE'"
                + " ORDER BY joined_at", CommunityService::row, userId);
    }

    /** Eligible-to-join communities: active catalogue entries matching the
     * user's origin country (mirrors the DB trigger's rule). A candidate is
     * excluded only when it is BOTH the community matching the user's
     * origin+current-country pair (i.e. would be PRIMARY) AND the user is
     * already an active member of it — that is the auto-assigned community,
     * not something left to "join" from a browse list. Any other candidate
     * (not yet joined, or already-joined SECONDARY) remains available. */
    public List<CommunityView> availableCommunities(UUID userId) {
        var p = requireUser(userId);
        if (p.originCountryId() == null) {
            return List.of();
        }
        // Any active community can be discovered and joined (CF-F-3); the user's own
        // origin comes first because those are usually the most relevant.
        return taxonomy.activeCommunities().stream()
                .filter(c -> !(c.originCountryId().equals(p.originCountryId())
                        && p.currentCountryId() != null
                        && c.destinationCountryId().equals(p.currentCountryId())
                        && isActiveMember(userId, c.id())))
                .sorted(java.util.Comparator.comparing(
                        (CommunityView c) -> !c.originCountryId().equals(p.originCountryId())))
                .toList();
    }

    // ---- onboarding: preview + auto-assign ----

    /** The community the user will automatically join, based on their
     * origin + current country pair. 404 when either is unset or no
     * matching active community exists. */
    public CommunityPreviewResult communityPreview(UUID userId) {
        var p = requireUser(userId);
        return previewFor(p);
    }

    private CommunityPreviewResult previewFor(ProfileSummary p) {
        if (p.originCountryId() == null || p.currentCountryId() == null) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "COUNTRIES_NOT_SET");
        }
        var community = taxonomy.findCommunityByPair(p.originCountryId(),
                        p.currentCountryId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "COMMUNITY_NOT_FOUND"));
        if (!community.active()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "COMMUNITY_INACTIVE");
        }
        var origin = taxonomy.findCountryById(community.originCountryId()).orElse(null);
        var dest = taxonomy.findCountryById(community.destinationCountryId()).orElse(null);
        return new CommunityPreviewResult(community, origin, dest);
    }

    /** Completes onboarding: creates membership (idempotent), sets
     * default_community_id + active_community_id, all in one transaction. */
    @Transactional
    public OnboardingResult completeOnboarding(UUID userId) {
        var p = requireUser(userId);
        var preview = previewFor(p);
        var community = preview.community();
        var membership = join(userId, community.id());
        identity.setDefaultCommunity(userId, community.id());
        identity.setActiveCommunity(userId, community.id());
        return new OnboardingResult(membership, community);
    }

    public record CommunityPreviewResult(CommunityView community,
            CountryView originCountry, CountryView destinationCountry) {}

    public record OnboardingResult(MembershipView membership, CommunityView community) {}

    // ---- join / leave ----

    @Transactional
    public MembershipView join(UUID userId, UUID communityId) {
        var p = requireUser(userId);
        // Mirrors the login gate: pending-verification accounts may proceed
        // while email verification is deferred (see AuthService.register).
        if (!"ACTIVE".equals(p.accountStatus())
                && !"PENDING_VERIFICATION".equals(p.accountStatus())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "ACCOUNT_NOT_ACTIVE");
        }
        var community = requireCommunity(communityId);
        if (p.originCountryId() == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "PROFILE_INCOMPLETE");
        }
        // Any active community may be joined as a secondary membership (CF-F-3, owner
        // decision Q4); posting there still needs premium and an allowance.
        // PRIMARY = matches the user's origin+current-country pair exactly
        // (mirrors validate_membership_v10_15()); anything else is SECONDARY.
        boolean isPrimary = community.originCountryId().equals(p.originCountryId())
                && community.destinationCountryId().equals(p.currentCountryId());
        String membershipType = isPrimary ? "PRIMARY" : "SECONDARY";
        if (isPrimary) {
            // At most one ACTIVE+PRIMARY row per user (ux_community_membership_primary).
            // Demote any other community's ACTIVE PRIMARY row before this one is
            // promoted/inserted, whichever branch below runs next.
            jdbc.update("UPDATE community_memberships SET membership_type='SECONDARY',"
                            + " updated_at=now() WHERE user_id=? AND membership_type='PRIMARY'"
                            + " AND status='ACTIVE' AND community_id<>?",
                    userId, communityId);
        }
        var membership = addMembership(userId, communityId, membershipType);
        if (isPrimary) {
            identity.setDefaultCommunity(userId, communityId);
        }
        return membership;
    }

    private MembershipView addMembership(UUID userId, UUID communityId, String membershipType) {
        var existing = membershipOf(userId, communityId);
        if (existing.isPresent()) {
            var m = existing.get();
            if ("ACTIVE".equals(m.status())) {
                if (!membershipType.equals(m.membershipType())) {
                    // Self-healing: a country change can flip which community
                    // is primary for an already-ACTIVE membership.
                    jdbc.update("UPDATE community_memberships SET membership_type=?,"
                                    + " updated_at=now() WHERE community_id=? AND user_id=?",
                            membershipType, communityId, userId);
                    return membershipOf(userId, communityId).orElseThrow();
                }
                return m;                       // idempotent — already a member, already correct
            }
            if ("SUSPENDED".equals(m.status())) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "MEMBERSHIP_SUSPENDED");
            }
            // LEFT → reactivate
            jdbc.update("UPDATE community_memberships SET status='ACTIVE',"
                            + " left_at=null, joined_at=now(), updated_at=now(),"
                            + " membership_type=? WHERE community_id=? AND user_id=?",
                    membershipType, communityId, userId);
            return membershipOf(userId, communityId).orElseThrow();
        }
        try {
            jdbc.update("INSERT INTO community_memberships(community_id,user_id,"
                            + "membership_type) VALUES(?,?,?)",
                    communityId, userId, membershipType);
        } catch (DuplicateKeyException e) {
            return membershipOf(userId, communityId).orElseThrow();  // race winner
        }
        return membershipOf(userId, communityId).orElseThrow();
    }

    @Transactional
    public void leave(UUID userId, UUID communityId) {
        var m = membershipOf(userId, communityId).orElse(null);
        if (m == null || "LEFT".equals(m.status())) {
            return;                                 // idempotent no-op
        }
        // Otherwise leaving and rejoining would lift the suspension.
        if ("SUSPENDED".equals(m.status())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "MEMBERSHIP_SUSPENDED");
        }
        requireNotHome(m);
        endMembership(userId, communityId);
    }

    /** The home community changes only when the user's countries change. */
    private static void requireNotHome(MembershipView membership) {
        if ("PRIMARY".equals(membership.membershipType())
                && "ACTIVE".equals(membership.status())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "DEFAULT_COMMUNITY_REQUIRED");
        }
    }

    /** Ends a membership. Someone viewing that community moves to their home,
     * or without one to the community they joined most recently. */
    private void endMembership(UUID userId, UUID communityId) {
        // Read first: a database trigger clears the selection with the membership.
        boolean viewing = identity.activeCommunityId(userId)
                .filter(communityId::equals).isPresent();
        jdbc.update("UPDATE community_memberships SET status='LEFT',"
                + " left_at=now(), updated_at=now() WHERE community_id=?"
                + " AND user_id=?", communityId, userId);
        if (viewing) {
            identity.setActiveCommunity(userId, fallbackCommunityId(userId).orElse(null));
        }
    }

    /** Where to point someone with no current selection: home first. */
    Optional<UUID> fallbackCommunityId(UUID userId) {
        return jdbc.query("SELECT m.community_id FROM community_memberships m"
                        + " JOIN communities c ON c.id=m.community_id"
                        + " WHERE m.user_id=? AND m.status='ACTIVE' AND c.is_active"
                        + " ORDER BY (m.membership_type='PRIMARY') DESC, m.joined_at DESC,"
                        + " m.community_id LIMIT 1",
                (rs, i) -> rs.getObject(1, UUID.class), userId).stream().findFirst();
    }

    /** Turns the home membership into a secondary one: the member's countries no
     * longer have a community. They keep it, and everything else they joined. */
    @Transactional
    void giveUpHome(UUID userId) {
        jdbc.update("UPDATE community_memberships SET membership_type='SECONDARY',"
                + " updated_at=now() WHERE user_id=? AND membership_type='PRIMARY'"
                + " AND status='ACTIVE'", userId);
        identity.setDefaultCommunity(userId, null);
        if (identity.activeCommunityId(userId).isEmpty()) {
            fallbackCommunityId(userId).ifPresent(id -> identity.setActiveCommunity(userId, id));
        }
    }

    // ---- active community ----

    public Optional<UUID> activeCommunityId(UUID userId) {
        return identity.activeCommunityId(userId);
    }

    @Transactional
    public void setActiveCommunity(UUID userId, UUID communityId) {
        if (communityId == null) {
            identity.setActiveCommunity(userId, null);
            return;
        }
        var community = requireCommunity(communityId);
        requireUser(userId);
        if (!isActiveMember(userId, community.id())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "NOT_A_MEMBER");
        }
        identity.setActiveCommunity(userId, communityId);
    }

    // ---- members ----

    public int activeMemberCount(UUID communityId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM community_memberships"
                + " WHERE community_id=? AND status='ACTIVE'",
                Integer.class, communityId);
        return n == null ? 0 : n;
    }

    /** Whether the community is tied to the user by origin or residence country.
     * Anyone may join and read any community; dating and the member list are
     * open only in these. */
    public boolean sharesCountry(UUID userId, UUID communityId) {
        var profile = identity.profileSummary(userId).orElse(null);
        var community = taxonomy.findCommunityById(communityId).orElse(null);
        return profile != null && community != null && sharesCountry(profile, community);
    }

    static boolean sharesCountry(ProfileSummary profile, CommunityView community) {
        return community.originCountryId().equals(profile.originCountryId())
                || community.destinationCountryId().equals(profile.currentCountryId());
    }

    /** Who may see who is in a community: members who share a country with it,
     * and its moderators, who need the list to do their work. */
    public boolean seesMembers(UUID viewerId, UUID communityId) {
        return isActiveMember(viewerId, communityId)
                && (sharesCountry(viewerId, communityId)
                        || isModeratorOrAbove(viewerId, communityId));
    }

    public void requireMemberList(UUID viewerId, UUID communityId) {
        if (!isActiveMember(viewerId, communityId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "NOT_A_MEMBER");
        }
        if (!seesMembers(viewerId, communityId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "MEMBER_LIST_RESTRICTED");
        }
    }

    /** Members visible to {@code viewer}: ACTIVE members only, minus users
     * blocked in either direction (viewer must itself see the member list). */
    public List<MembershipView> members(UUID viewerId, UUID communityId,
            int page, int size) {
        requireMemberList(viewerId, communityId);
        return jdbc.query(SELECT + " WHERE community_id=? AND status='ACTIVE'"
                        + " ORDER BY joined_at, user_id LIMIT ? OFFSET ?",
                CommunityService::row, communityId, size, page * size);
    }

    /** One page of a member search; {@code total} counts every match. */
    public record MemberMatches(List<UUID> userIds, int total) {
    }

    private static final int SEARCH_MAX_WORDS = 5;

    /**
     * Other members whose name, username or bio contains every word of
     * {@code q}, best name matches first. Same access as {@link #members};
     * also leaves out blocked pairs and members who chose not to be found.
     */
    public MemberMatches searchMembers(UUID viewerId, UUID communityId, String q,
            int page, int size) {
        requireMemberList(viewerId, communityId);
        var text = q.strip().replaceFirst("^@+", "");
        if (text.length() < 2) {
            return new MemberMatches(List.of(), 0);
        }
        var where = new StringBuilder(" FROM community_memberships cm"
                + " JOIN profiles p ON p.id=cm.user_id"
                + " JOIN users u ON u.id=cm.user_id AND u.account_status='ACTIVE'"
                + " WHERE cm.community_id=? AND cm.status='ACTIVE' AND cm.user_id<>?"
                + " AND NOT EXISTS (SELECT 1 FROM user_blocks b"
                + " WHERE (b.blocker_user_id=? AND b.blocked_user_id=cm.user_id)"
                + " OR (b.blocked_user_id=? AND b.blocker_user_id=cm.user_id))"
                + " AND COALESCE((SELECT ups.profile_discoverable"
                + " FROM user_privacy_settings ups WHERE ups.user_id=cm.user_id),true)");
        var args = new java.util.ArrayList<Object>(
                List.of(communityId, viewerId, viewerId, viewerId));
        for (String word : java.util.Arrays.stream(text.split("\\s+"))
                .limit(SEARCH_MAX_WORDS).toList()) {
            where.append(" AND (p.display_name ILIKE ? OR p.username ILIKE ?"
                    + " OR p.bio ILIKE ?)");
            args.addAll(java.util.Collections.nCopies(3, "%" + likeText(word) + "%"));
        }
        Integer total = jdbc.queryForObject("SELECT count(*)" + where,
                Integer.class, args.toArray());
        String start = likeText(text) + "%";
        args.addAll(List.of(start, start, "% " + start, "%" + start, "%" + start,
                size, page * size));
        var ids = jdbc.queryForList("SELECT cm.user_id" + where
                        + " ORDER BY CASE"
                        + " WHEN p.display_name ILIKE ? OR p.username ILIKE ? THEN 0"
                        + " WHEN p.display_name ILIKE ? THEN 1"
                        + " WHEN p.display_name ILIKE ? OR p.username ILIKE ? THEN 2"
                        + " ELSE 3 END, lower(p.display_name), p.id LIMIT ? OFFSET ?",
                UUID.class, args.toArray());
        return new MemberMatches(ids, total == null ? 0 : total);
    }

    private static String likeText(String s) {
        return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    public Set<UUID> hiddenMembers(UUID viewerId, List<MembershipView> members) {
        var ids = members.stream().map(MembershipView::userId).toList();
        return social.blockedWith(viewerId, ids);
    }

    // ---- roles ----

    public boolean hasRole(UUID userId, UUID communityId, String role) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM community_memberships"
                + " WHERE community_id=? AND user_id=? AND status='ACTIVE'"
                + " AND role=?::community_role",
                Integer.class, communityId, userId, role);
        return n != null && n > 0;
    }

    public boolean isCommunityAdmin(UUID userId, UUID communityId) {
        return hasRole(userId, communityId, "COMMUNITY_ADMIN");
    }

    public boolean isModeratorOrAbove(UUID userId, UUID communityId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM community_memberships"
                + " WHERE community_id=? AND user_id=? AND status='ACTIVE'"
                + " AND role IN ('MODERATOR','COMMUNITY_ADMIN')",
                Integer.class, communityId, userId);
        return n != null && n > 0;
    }

    /** COMMUNITY_ADMIN-only member removal → status LEFT (history preserved).
     * The last COMMUNITY_ADMIN cannot be removed. */
    @Transactional
    public void removeMember(UUID actorId, UUID communityId, UUID targetId) {
        if (!isCommunityAdmin(actorId, communityId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "ADMIN_REQUIRED");
        }
        if (actorId.equals(targetId)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "USE_LEAVE");
        }
        var target = membershipOf(targetId, communityId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "MEMBERSHIP_NOT_FOUND"));
        requireNotHome(target);
        if ("COMMUNITY_ADMIN".equals(target.role())
                && countByRole(communityId, "COMMUNITY_ADMIN") <= 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "LAST_ADMIN");
        }
        endMembership(targetId, communityId);
    }

    /** COMMUNITY_ADMIN-only role change; last COMMUNITY_ADMIN cannot be demoted. */
    @Transactional
    public MembershipView changeRole(UUID actorId, UUID communityId,
            UUID targetId, String role) {
        if (!isCommunityAdmin(actorId, communityId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "ADMIN_REQUIRED");
        }
        var target = membershipOf(targetId, communityId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "MEMBERSHIP_NOT_FOUND"));
        if (!"ACTIVE".equals(target.status())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "MEMBERSHIP_NOT_ACTIVE");
        }
        if ("COMMUNITY_ADMIN".equals(target.role())
                && !"COMMUNITY_ADMIN".equals(role)
                && countByRole(communityId, "COMMUNITY_ADMIN") <= 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "LAST_ADMIN");
        }
        try {
            jdbc.update("UPDATE community_memberships SET role=?::community_role,"
                    + " updated_at=now() WHERE community_id=? AND user_id=?",
                    role, communityId, targetId);
        } catch (org.springframework.dao.DataIntegrityViolationException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_ROLE");
        }
        return membershipOf(targetId, communityId).orElseThrow();
    }

    private int countByRole(UUID communityId, String role) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM community_memberships"
                + " WHERE community_id=? AND status='ACTIVE' AND role=?::community_role",
                Integer.class, communityId, role);
        return n == null ? 0 : n;
    }
}
