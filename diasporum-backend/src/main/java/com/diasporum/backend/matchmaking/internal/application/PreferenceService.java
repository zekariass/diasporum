package com.diasporum.backend.matchmaking.internal.application;

import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PreferenceCommand;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PreferenceView;
import com.diasporum.backend.matchmaking.internal.infrastructure.persistence.MatchmakingRepository;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Atomic replacement and validation of reciprocal discovery preferences. */
@Service
public class PreferenceService {

    private static final Set<String> CHILDREN = Set.of("ANY", "YES", "NO");
    private static final Set<String> WANTS_CHILDREN = Set.of("ANY", "YES", "NO", "UNSURE");

    private final MatchmakingRepository repository;

    private final MatchmakingAccess access;

    private final IdentityApi identity;

    private final TaxonomyApi taxonomy;
    private final com.diasporum.backend.community.CommunityApi community;

    public PreferenceService(MatchmakingRepository repository, MatchmakingAccess access,
            IdentityApi identity, TaxonomyApi taxonomy,
            com.diasporum.backend.community.CommunityApi community) {
        this.community = community;
        this.repository = repository;
        this.access = access;
        this.identity = identity;
        this.taxonomy = taxonomy;
    }

    @Transactional(readOnly = true)
    public PreferenceView preferences(UUID actor) {
        access.requireAdult(actor);
        var stored = repository.preferences(actor).orElseThrow(
                () -> MatchmakingSupport.notFound("MATCHMAKING_PREFERENCES_NOT_FOUND"));
        // A selection that no longer shares a country is dropped, so that saving
        // the preferences again is not refused because of it.
        return stored.withCommunities(stored.communityIds().stream()
                .filter(id -> community.sharesCountry(actor, id)).toList());
    }

    @Transactional
    public PreferenceView replace(UUID actor, PreferenceCommand command) {
        access.requireAdult(actor);
        var profile = repository.profile(actor).orElseThrow(
                () -> MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND"));
        if ("DELETED".equals(profile.status()) || "SUSPENDED".equals(profile.status())) {
            throw MatchmakingSupport.conflict("MATCHMAKING_PROFILE_NOT_EDITABLE");
        }
        validate(command);
        validateCommunities(actor, command.communityIds());
        if (command.maxDistanceKm() != null && !repository.hasDiscoveryLocation(actor)) {
            throw MatchmakingSupport.bad("MATCHMAKING_DISCOVERY_LOCATION_REQUIRED");
        }
        var normalized = new PreferenceCommand(command.minAge(), command.maxAge(),
                command.maxDistanceKm(), command.showVerifiedOnly(),
                command.hasChildrenPreference(), command.wantsChildrenPreference(),
                command.religionIds().stream().distinct().toList(),
                command.languageIds().stream().distinct().toList(),
                command.communityIds().stream().distinct().toList());
        repository.replacePreferences(actor, normalized);
        return preferences(actor);
    }

    /**
     * Selected dating communities must be active communities the member has joined
     * (DAT-02): dating never browses a community the member is not part of, and the
     * Dating module must be enabled there.
     */
    private void validateCommunities(UUID actor, List<UUID> communityIds) {
        if (communityIds.isEmpty()) {
            return;
        }
        var origin = identity.profileSummary(actor)
                .map(ProfileSummary::originCountryId).orElse(null);
        for (UUID communityId : communityIds) {
            var community = taxonomy.findCommunityById(communityId).orElseThrow(
                    () -> MatchmakingSupport.bad("INVALID_MATCHMAKING_REFERENCE"));
            if (!community.active()) {
                throw MatchmakingSupport.bad("INVALID_MATCHMAKING_REFERENCE");
            }
            if (origin == null || !this.community.isActiveMember(actor, communityId)) {
                throw MatchmakingSupport.forbidden("NOT_A_MEMBER");
            }
            this.community.requireModule(actor, communityId, "MATCHMAKING");
        }
    }

    private void validate(PreferenceCommand c) {
        if (c == null || c.minAge() == null || c.maxAge() == null
                || c.showVerifiedOnly() == null
                || c.religionIds() == null || c.languageIds() == null
                || c.communityIds() == null
                || c.minAge() < 18 || c.maxAge() > 110 || c.maxAge() < c.minAge()
                || c.maxDistanceKm() != null
                    && (c.maxDistanceKm() < 1 || c.maxDistanceKm() > 20_000)
                || !CHILDREN.contains(c.hasChildrenPreference())
                || !WANTS_CHILDREN.contains(c.wantsChildrenPreference())) {
            throw MatchmakingSupport.bad("INVALID_MATCHMAKING_PREFERENCES");
        }
        if (repository.invalidReligions(c.religionIds()) != 0
                || repository.invalidLanguages(c.languageIds()) != 0) {
            throw MatchmakingSupport.bad("INVALID_MATCHMAKING_REFERENCE");
        }
    }
}
