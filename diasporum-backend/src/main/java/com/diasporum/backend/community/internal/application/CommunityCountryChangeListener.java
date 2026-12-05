package com.diasporum.backend.community.internal.application;

import com.diasporum.backend.identity.IdentityApi.CountriesChangedEvent;
import java.util.UUID;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Reconciles community context synchronously with a completed profile country change. */
@Component
public class CommunityCountryChangeListener {

    private final CommunityService communities;

    public CommunityCountryChangeListener(CommunityService communities) {
        this.communities = communities;
    }

    @EventListener
    @Transactional
    public void onCountriesChanged(CountriesChangedEvent event) {
        UUID userId = event.profileId();
        // Every membership is kept, whatever its origin: any community can be joined.
        // join() reactivates a prior LEFT membership and completeOnboarding
        // atomically stores both default and active context. Missing/inactive
        // catalogue configuration aborts the profile update without data loss.
        communities.completeOnboarding(userId);
    }
}
