package com.diasporum.backend.matchmaking.internal.application;

import com.diasporum.backend.community.CommunityApi;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.DiscoveryCommunity;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.DiscoveryKey;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.DiscoveryRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.DiscoveryOptionsView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.Page;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PublicProfileRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PublicProfileView;
import com.diasporum.backend.matchmaking.internal.infrastructure.persistence.MatchmakingRepository;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import java.util.HashMap;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Privacy-safe discovery, candidate detail, and received-LIKE projections. */
@Service
public class DiscoveryService {

    private final MatchmakingRepository repository;
    private final MatchmakingAccess access;
    private final MatchmakingProfileVisibilityService visibility;
    private final CommunityApi community;
    private final TaxonomyApi taxonomy;
    private final CandidateHandles handles;
    private final PremiumDatingService premium;

    public DiscoveryService(MatchmakingRepository repository, MatchmakingAccess access,
            MatchmakingProfileVisibilityService visibility, CommunityApi community,
            TaxonomyApi taxonomy, CandidateHandles handles, PremiumDatingService premium) {
        this.premium = premium;
        this.handles = handles;
        this.taxonomy = taxonomy;
        this.repository = repository;
        this.access = access;
        this.visibility = visibility;
        this.community = community;
    }

    @Transactional(readOnly = true)
    public Page<PublicProfileView> discover(UUID actor, UUID countryId, UUID communityId,
            String cursor, int size) {
        access.requireEligible(actor);
        var context = community.requireActiveModule(actor, "MATCHMAKING");
        int limit = MatchmakingSupport.limit(size);
        var selected = access.discoveryCommunities(actor);
        var scope = selected.isEmpty() ? List.of(context.communityId()) : selected;
        if (communityId != null) {
            // Filtering narrows the member's own pools. Browsing a community they do
            // not date in would show them people who cannot see them back (DAT-03).
            if (!scope.contains(communityId)) {
                throw community.isActiveMember(actor, communityId)
                        ? MatchmakingSupport.conflict("MATCHMAKING_COMMUNITY_NOT_SELECTED")
                        : MatchmakingSupport.forbidden("NOT_A_MEMBER");
            }
            scope = List.of(communityId);
        }
        var position = MatchmakingSupport.discoveryCursor(cursor);
        var after = position == null ? null : new DiscoveryKey(position.deferredAt(), position.boosted(),
                handles.fromHandle(actor, position.id()));
        List<DiscoveryRow> rows = repository.discover(actor, scope, countryId,
                premium.activeFilters(actor), after, limit + 1);
        String next = null;
        if (rows.size() > limit) {
            rows = rows.subList(0, limit);
            var last = rows.get(rows.size() - 1);
            // Like every cursor, it carries the viewer's handle, not the user id (DAT-01).
            next = MatchmakingSupport.discoveryCursor(last.deferredAt(), last.boosted(),
                    handles.toHandle(actor, last.profile().userId()));
        }
        var page = new Page<>(visibility.resolveAll(actor,
                rows.stream().map(DiscoveryRow::profile).toList()), next);
        return inCommunities(actor, page, scope);
    }

    /** What the discovery country and community pickers offer this member. */
    @Transactional(readOnly = true)
    public DiscoveryOptionsView options(UUID actor) {
        access.requireAdult(actor);
        var communities = repository.relatedCommunities(actor, access.discoveryCommunities(actor));
        var countries = repository.discoveryCountries(actor, communities.stream()
                .map(DiscoveryCommunity::countryId).distinct().toList());
        return new DiscoveryOptionsView(countries, communities);
    }

    /** Names the community each candidate was found in. */
    private Page<PublicProfileView> inCommunities(UUID actor, Page<PublicProfileView> page,
            List<UUID> scope) {
        var names = new HashMap<UUID, String>();
        return new Page<>(page.items().stream()
                .map(item -> item.withCommunity(repository
                        .sharedPoolCommunity(actor, item.userId(), scope)
                        .map(id -> names.computeIfAbsent(id, key -> taxonomy.findCommunityById(key)
                                .map(TaxonomyApi.CommunityView::name).orElse(null)))
                        .orElse(null)))
                .toList(), page.nextCursor());
    }

    @Transactional(readOnly = true)
    public Page<PublicProfileView> receivedLikes(UUID actor, String cursor, int size) {
        access.requireEligible(actor);
        int limit = MatchmakingSupport.limit(size);
        List<PublicProfileRow> rows = repository.receivedLikes(actor,
                after(actor, cursor), limit + 1);
        return profilePage(actor, rows, limit);
    }

    @Transactional(readOnly = true)
    public Page<PublicProfileView> sentLikes(UUID actor, String cursor, int size) {
        access.requireEligible(actor);
        int limit = MatchmakingSupport.limit(size);
        return profilePage(actor, repository.sentLikes(actor,
                after(actor, cursor), limit + 1), limit);
    }

    /** People the member passed on and could still meet (second look). */
    @Transactional(readOnly = true)
    public Page<PublicProfileView> passes(UUID actor, String cursor, int size) {
        access.requireEligible(actor);
        premium.requireSecondLook(actor);
        int limit = MatchmakingSupport.limit(size);
        return profilePage(actor, repository.passes(actor, after(actor, cursor), limit + 1), limit);
    }

    @Transactional(readOnly = true)
    public PublicProfileView profile(UUID actor, UUID target) {
        access.requireEligible(actor);
        if (actor.equals(target)) {
            throw MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND");
        }
        access.requireUnblocked(actor, target);
        if (!repository.activeMatchForPair(actor, target)) {
            community.requireActiveModule(actor, "MATCHMAKING");
            if (repository.sharedPoolCommunity(actor, target,
                    access.discoveryCommunities(actor)).isEmpty()) {
                throw MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND");
            }
            access.requireDiscoverableTarget(actor, target);
            if (!repository.compatible(actor, target)
                    || repository.matchExistsForPair(actor, target)
                    || repository.swipe(actor, target).filter(s -> "ACTIVE".equals(s.status())
                        && "PASS".equals(s.action())).isPresent()) {
                throw MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND");
            }
        }
        return repository.publicProfile(target).map(row -> visibility.resolve(actor, row))
                .orElseThrow(() -> MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND"));
    }

    /** The member's own profile exactly as people in discovery see it. */
    @Transactional(readOnly = true)
    public PublicProfileView preview(UUID actor) {
        access.requireAdult(actor);
        return repository.publicProfile(actor).map(row -> visibility.resolve(actor, row))
                .orElseThrow(() -> MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND"));
    }

    private Page<PublicProfileView> profilePage(UUID actor, List<PublicProfileRow> rows,
            int limit) {
        String next = null;
        if (rows.size() > limit) {
            rows = rows.subList(0, limit);
            // Cursors carry the viewer's handle: a raw user id would undo it (DAT-01).
            next = MatchmakingSupport.cursor(
                    handles.toHandle(actor, rows.get(rows.size() - 1).userId()));
        }
        return new Page<>(visibility.resolveAll(actor, rows), next);
    }

    private UUID after(UUID actor, String cursor) {
        return handles.fromHandle(actor, MatchmakingSupport.uuidCursor(cursor));
    }
}
