package com.diasporum.backend.matchmaking.internal.application;

import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PublicProfileView;
import com.diasporum.backend.matchmaking.internal.infrastructure.persistence.MatchmakingRepository;
import com.diasporum.backend.messaging.MatchIdentityProvider;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

/** Gives dating chats the same nickname, avatar, photo and handle as the rest of dating. */
@Component
public class MatchChatIdentity implements MatchIdentityProvider {

    private final MatchmakingRepository repository;
    private final MatchmakingProfileVisibilityService visibility;
    private final CandidateHandles handles;

    public MatchChatIdentity(MatchmakingRepository repository,
            MatchmakingProfileVisibilityService visibility, CandidateHandles handles) {
        this.repository = repository;
        this.visibility = visibility;
        this.handles = handles;
    }

    @Override
    public UUID handle(UUID viewer, UUID member) {
        return handles.toHandle(viewer, member);
    }

    @Override
    public Map<UUID, MatchIdentity> identities(UUID viewer, Collection<UUID> members) {
        return visibility.resolveAll(viewer, repository.publicProfiles(members)).stream()
                .collect(Collectors.toMap(PublicProfileView::userId,
                        p -> new MatchIdentity(handles.toHandle(viewer, p.userId()),
                                p.displayName(), p.avatarKey(), p.photoUrl())));
    }
}
