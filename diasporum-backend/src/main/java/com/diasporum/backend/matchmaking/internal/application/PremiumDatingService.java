package com.diasporum.backend.matchmaking.internal.application;

import com.diasporum.backend.billing.BillingApi;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ExtraFilters;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ExtraFiltersView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfileBoostView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.SwipeResult;
import com.diasporum.backend.matchmaking.internal.infrastructure.persistence.MatchmakingRepository;
import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Dating extras of a paid plan: a second look at passes, more filters and profile boosts. */
@Service
public class PremiumDatingService {

    private static final String SECOND_LOOK = "MATCHMAKING_SECOND_LOOK";
    private static final String FILTERS = "MATCHMAKING_EXTRA_FILTERS";
    private static final String BOOST = "MATCHMAKING_PROFILE_BOOST";
    private static final int DEFAULT_BOOST_HOURS = 24;

    private final MatchmakingRepository repository;
    private final MatchmakingAccess access;
    private final BillingApi billing;

    public PremiumDatingService(MatchmakingRepository repository, MatchmakingAccess access,
            BillingApi billing) {
        this.repository = repository;
        this.access = access;
        this.billing = billing;
    }

    void requireSecondLook(UUID actor) {
        require(actor, SECOND_LOOK);
    }

    /** Takes back one earlier pass, so discovery shows the person again. */
    @Transactional
    public SwipeResult bringBack(UUID actor, UUID target) {
        access.requireEligible(actor);
        requireSecondLook(actor);
        repository.actorLock(actor);
        repository.pairLock(actor, target);
        access.requireDiscoverableTarget(actor, target);
        var swipe = repository.swipe(actor, target)
                .filter(s -> "PASS".equals(s.action()) && "ACTIVE".equals(s.status()))
                .orElseThrow(() -> MatchmakingSupport.conflict("MATCHMAKING_PASS_NOT_ACTIVE"));
        var history = repository.latestSwipeForPair(actor, target)
                .filter(h -> swipe.action().equals(h.action()))
                .orElseThrow(() -> MatchmakingSupport.conflict("MATCHMAKING_PASS_NOT_ACTIVE"));
        repository.reverseSwipe(history, "REWOUND", "REWOUND");
        return new SwipeResult("PASS", "REWOUND", false, null, null);
    }

    // ---- filters ----

    @Transactional(readOnly = true)
    public ExtraFiltersView filters(UUID actor) {
        access.requireAdult(actor);
        return new ExtraFiltersView(billing.personalAccess(actor, FILTERS).included(),
                repository.extraFilters(actor));
    }

    @Transactional
    public ExtraFiltersView saveFilters(UUID actor, ExtraFilters f) {
        access.requireAdult(actor);
        require(actor, FILTERS);
        if (outOfRange(f.minHeightCm()) || outOfRange(f.maxHeightCm())
                || f.minHeightCm() != null && f.maxHeightCm() != null && f.minHeightCm() > f.maxHeightCm()) {
            throw MatchmakingSupport.bad("INVALID_MATCHMAKING_FILTERS");
        }
        repository.saveExtraFilters(actor, new ExtraFilters(
                chosen(f.intentions(), "intentions"), chosen(f.timelines(), "timeline"),
                chosen(f.education(), "education"), chosen(f.smoking(), "habits"),
                chosen(f.drinking(), "habits"), f.minHeightCm(), f.maxHeightCm()));
        return filters(actor);
    }

    /** The filters discovery applies now; none once the plan no longer includes them. */
    ExtraFilters activeFilters(UUID actor) {
        return billing.personalAccess(actor, FILTERS).included()
                ? repository.extraFilters(actor) : ExtraFilters.NONE;
    }

    private static List<String> chosen(List<String> values, String option) {
        if (values == null || values.isEmpty()) return List.of();
        Set<String> known = MatchmakingProfileService.profileOptions().get(option).stream()
                .map(o -> o.id()).collect(java.util.stream.Collectors.toSet());
        if (!known.containsAll(values)) throw MatchmakingSupport.bad("INVALID_MATCHMAKING_FILTERS");
        return values.stream().distinct().sorted().toList();
    }

    private static boolean outOfRange(Integer cm) {
        return cm != null && (cm < 80 || cm > 250);
    }

    // ---- boost ----

    @Transactional
    public ProfileBoostView boost(UUID actor) {
        access.requireAdult(actor);
        var plan = billing.personalAccess(actor, BOOST);
        var left = billing.preview(actor, null, BOOST, "MATCHMAKING_BOOST", null, 1);
        return new ProfileBoostView(plan.included(), plan.setting("hours", DEFAULT_BOOST_HOURS), plan.limit(),
                !plan.included() ? Long.valueOf(0)
                        : left.availableCredits() != null ? left.availableCredits() : left.remainingFreeQuota(),
                repository.boostedUntil(actor).orElse(null));
    }

    @Transactional
    public ProfileBoostView startBoost(UUID actor) {
        access.requireEligible(actor);
        require(actor, BOOST);
        repository.actorLock(actor);
        if (repository.boostedUntil(actor).isPresent()) {
            throw MatchmakingSupport.conflict("MATCHMAKING_BOOST_ACTIVE");
        }
        UUID id = UUID.randomUUID();
        billing.consume(new BillingApi.ConsumptionCommand(actor, null, BOOST, 1,
                "MATCHMAKING_BOOST", id, "dating-boost:" + id));
        repository.insertBoost(id, actor, Duration.ofHours(
                billing.personalAccess(actor, BOOST).setting("hours", DEFAULT_BOOST_HOURS)));
        return boost(actor);
    }

    private void require(UUID actor, String feature) {
        if (!billing.personalAccess(actor, feature).included()) {
            throw MatchmakingSupport.forbidden("PREMIUM_REQUIRED");
        }
    }
}
