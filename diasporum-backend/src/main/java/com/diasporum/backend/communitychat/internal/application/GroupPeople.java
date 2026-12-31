package com.diasporum.backend.communitychat.internal.application;

import com.diasporum.backend.communitychat.internal.domain.GroupModels.Person;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.media.MediaApi;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * Resolves user ids to {@link Person}s (display name and a short-lived avatar URL) in one
 * profile lookup and one media lookup, however many ids a response needs.
 */
@Component
class GroupPeople {

    static final String UNKNOWN = "Diasporum member";

    private final IdentityApi identity;
    private final MediaApi media;

    GroupPeople(IdentityApi identity, MediaApi media) {
        this.identity = identity;
        this.media = media;
    }

    /** Every id in {@code ids} maps to a person; unknown profiles get a neutral name. */
    Map<UUID, Person> resolve(Collection<UUID> ids) {
        List<UUID> wanted = ids.stream().filter(Objects::nonNull).distinct().toList();
        Map<UUID, Person> out = new HashMap<>();
        if (wanted.isEmpty()) {
            return out;
        }
        Map<UUID, IdentityApi.ProfileSummary> profiles = new HashMap<>();
        for (IdentityApi.ProfileSummary p : identity.profileSummaries(wanted)) {
            profiles.put(p.id(), p);
        }
        Map<UUID, String> urls = avatarUrls(profiles.values().stream()
                .map(IdentityApi.ProfileSummary::avatarMediaId).filter(Objects::nonNull).toList());
        for (UUID id : wanted) {
            IdentityApi.ProfileSummary p = profiles.get(id);
            String avatar = p == null || p.avatarMediaId() == null ? null : urls.get(p.avatarMediaId());
            out.put(id, new Person(id, name(p), avatar));
        }
        return out;
    }

    Person one(UUID id) {
        return id == null ? null : resolve(List.of(id)).get(id);
    }

    /** The display name notifications use for {@code id}. */
    String name(UUID id) {
        return identity.profileSummary(id).map(GroupPeople::name).orElse(UNKNOWN);
    }

    static String name(IdentityApi.ProfileSummary p) {
        if (p == null) {
            return UNKNOWN;
        }
        String name = p.displayName() != null && !p.displayName().isBlank() ? p.displayName()
                : p.username();
        if (name == null || name.isBlank()) {
            return UNKNOWN;
        }
        return name.length() > 100 ? name.substring(0, 100) : name;
    }

    /** Media can be disabled or failing: avatars then fall back to initials. */
    private Map<UUID, String> avatarUrls(List<UUID> mediaIds) {
        if (mediaIds.isEmpty()) {
            return Map.of();
        }
        try {
            return new HashMap<>(media.authorizedDownloadUrls(mediaIds));
        } catch (RuntimeException e) {
            return Map.of();
        }
    }
}
