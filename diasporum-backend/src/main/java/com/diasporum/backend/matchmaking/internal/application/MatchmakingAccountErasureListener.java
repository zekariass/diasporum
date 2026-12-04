package com.diasporum.backend.matchmaking.internal.application;

import com.diasporum.backend.identity.IdentityApi.AccountErasedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/** Erases an erased account's dating profile, photos and open matches. */
@Component
class MatchmakingAccountErasureListener {

    private final MatchmakingProfileService profiles;

    MatchmakingAccountErasureListener(MatchmakingProfileService profiles) {
        this.profiles = profiles;
    }

    @EventListener
    void onAccountErased(AccountErasedEvent event) {
        profiles.delete(event.userId());
    }
}
