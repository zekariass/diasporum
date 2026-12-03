package com.diasporum.backend.matchmaking.internal.application;

import com.diasporum.backend.community.CommunityApi;
import com.diasporum.backend.matchmaking.internal.infrastructure.persistence.MatchmakingRepository;
import com.diasporum.backend.social.SocialApi;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** Central authorization policy shared by read and write use cases. */
@Component
public class MatchmakingAccess {

    private final MatchmakingRepository repository;
    private final SocialApi social;
    private final CommunityApi community;

    public MatchmakingAccess(MatchmakingRepository repository, SocialApi social,
            CommunityApi community) {
        this.repository = repository;
        this.social = social;
        this.community = community;
    }

    /**
     * The community pools the member browses: their stored dating-community
     * selection, or the active community when nothing is selected (pre-V60
     * behaviour). A community's pool is its ACTIVE members ∪ members who
     * selected it — membership is not required to select one.
     */
    public List<UUID> discoveryCommunities(UUID actor) {
        List<UUID> selected = repository.preferenceCommunityIds(actor);
        if (!selected.isEmpty()) {
            return selected;
        }
        return community.activeCommunityId(actor).map(List::of).orElse(List.of());
    }

    public void requireAdult(UUID userId) {
        if (!repository.adult(userId)) {
            throw MatchmakingSupport.forbidden("MATCHMAKING_NOT_ELIGIBLE");
        }
    }

    public void requireEligible(UUID userId) {
        requireAdult(userId);
        if (!repository.eligible(userId)) {
            throw MatchmakingSupport.forbidden("MATCHMAKING_NOT_ELIGIBLE");
        }
    }

    public void requireDiscoverableTarget(UUID actor, UUID target) {
        if (!repository.eligible(target) || !social.canInteract(actor, target)) {
            throw MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND");
        }
    }

    public void requireUnblocked(UUID actor, UUID target) {
        if (!repository.adult(target) || !social.canInteract(actor, target)) {
            throw MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND");
        }
    }
}
