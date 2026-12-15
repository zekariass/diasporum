package com.diasporum.backend.messaging;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;

/**
 * Who the other member of a dating chat is, as the viewer may know them. Implemented
 * by the matchmaking module, which owns that privacy policy; messaging uses it for
 * every {@code MATCHMAKING_MATCH} conversation so that neither the user id nor the
 * real name or profile picture of a match leaves the server through a chat.
 */
public interface MatchIdentityProvider {

    /** The id {@code viewer} knows {@code member} by; the same one dating screens use. */
    UUID handle(UUID viewer, UUID member);

    /** Identities of {@code members} as {@code viewer} may see them, keyed by user id. */
    Map<UUID, MatchIdentity> identities(UUID viewer, Collection<UUID> members);

    /**
     * @param handle      {@link #handle} of the member
     * @param displayName nickname, or the real name when the member shows it
     * @param avatarKey   platform avatar
     * @param photoUrl    short-lived photo URL, or null while photos are hidden
     */
    record MatchIdentity(UUID handle, String displayName, String avatarKey, String photoUrl) {
    }
}
