package com.diasporum.backend.community.internal.application;

import com.diasporum.backend.identity.IdentityApi.CountriesChangedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/** Reconciles community context synchronously with a completed profile country change. */
@Component
public class CommunityCountryChangeListener {

    private final CommunityHomeService homes;

    public CommunityCountryChangeListener(CommunityHomeService homes) {
        this.homes = homes;
    }

    @EventListener
    public void onCountriesChanged(CountriesChangedEvent event) {
        homes.applyCountryChange(event);
    }
}
