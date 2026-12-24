package com.diasporum.backend.matchmaking.internal.application;

import com.diasporum.backend.community.CommunityApi;
import com.diasporum.backend.matchmaking.internal.infrastructure.persistence.MatchmakingRepository;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * "Not for now": puts a discovery candidate aside without passing on them.
 * Discovery shows deferred candidates again after everyone not yet seen. It is
 * not a swipe — no quota, no history, nothing the candidate can observe — but
 * it needs the same access a swipe needs, so it cannot probe profiles the
 * viewer could not swipe on.
 */
@Service
public class DeferCandidateService {

    private final MatchmakingRepository repository;
    private final MatchmakingAccess access;
    private final CommunityApi community;

    public DeferCandidateService(MatchmakingRepository repository, MatchmakingAccess access,
            CommunityApi community) {
        this.repository = repository;
        this.access = access;
        this.community = community;
    }

    @Transactional
    public void defer(UUID actor, UUID target) {
        if (actor.equals(target)) {
            throw MatchmakingSupport.bad("INVALID_MATCHMAKING_DEFERRAL");
        }
        access.requireEligible(actor);
        community.requireActiveModule(actor, "MATCHMAKING");
        repository.actorLock(actor);
        repository.pairLock(actor, target);
        access.requireDiscoverableTarget(actor, target);
        if (!repository.compatible(actor, target)) {
            throw MatchmakingSupport.conflict("MATCHMAKING_PROFILES_INCOMPATIBLE");
        }
        if (repository.sharedPoolCommunity(actor, target,
                access.discoveryCommunities(actor)).isEmpty()) {
            throw MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND");
        }
        // Already decided or matched: the candidate is out of discovery for good.
        if (repository.matchExistsForPair(actor, target) || repository.swipe(actor, target)
                .filter(s -> "ACTIVE".equals(s.status())).isPresent()) {
            throw MatchmakingSupport.conflict("MATCHMAKING_SWIPE_CONFLICT");
        }
        repository.defer(actor, target);
    }
}
