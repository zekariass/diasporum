package com.diasporum.backend.matchmaking.internal.domain;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Application/domain contracts; REST transport types stay in the controller. */
public final class MatchmakingModels {

    private MatchmakingModels() {
    }

    /**
     * Profile write command. Photos are managed through the dedicated photo
     * endpoints, never through this record. {@code anonymousAlias} is the
     * nickname. {@code photosPublic}, {@code showRealName} and {@code showCity}
     * are the privacy switches; they and {@code avatarKey} keep their stored
     * value when null.
     */
    public record ProfileCommand(String genderKey, UUID addressId,
            UUID nationalityCountryId, UUID religionId, String educationLevel,
            String occupation, String relationshipIntention, String maritalStatus,
            Boolean hasChildren, String wantsChildren, String smoking, String drinking,
            String activityLevel, Integer heightCm, String marriageTimeline,
            Boolean longDistanceRelationship, String religionImportance,
            Boolean willingToRelocate, String anonymousAlias, String avatarKey, String bio,
            Boolean photosPublic, Boolean showRealName, Boolean showCity, String status) {
    }

    public record ProfileView(UUID userId, String genderKey, UUID addressId,
            UUID nationalityCountryId, UUID religionId, String educationLevel,
            String occupation, String relationshipIntention, String maritalStatus,
            Boolean hasChildren, String wantsChildren, String smoking, String drinking,
            String activityLevel, Integer heightCm, String marriageTimeline,
            Boolean longDistanceRelationship, String religionImportance,
            Boolean willingToRelocate, String anonymousAlias, String avatarKey, String bio,
            boolean photosPublic, boolean showRealName, boolean showCity,
            String verificationStatus, String status, Instant activatedAt,
            Instant lastActiveAt, Instant createdAt, Instant updatedAt,
            List<ProfilePhotoView> photos, int maxProfilePhotos) {

        /** Copy with the gallery collection + configured limit attached. */
        public ProfileView withPhotos(List<ProfilePhotoView> photos, int maxProfilePhotos) {
            return new ProfileView(userId, genderKey, addressId, nationalityCountryId,
                    religionId, educationLevel, occupation, relationshipIntention,
                    maritalStatus, hasChildren, wantsChildren, smoking, drinking,
                    activityLevel, heightCm, marriageTimeline,
                    longDistanceRelationship, religionImportance, willingToRelocate,
                    anonymousAlias, avatarKey, bio, photosPublic, showRealName, showCity,
                    verificationStatus, status, activatedAt, lastActiveAt, createdAt,
                    updatedAt, photos, maxProfilePhotos);
        }
    }

    /** Gallery item kinds. Only a PHOTO can be the primary item. */
    public static final String PHOTO = "PHOTO";
    public static final String VIDEO = "VIDEO";

    /** One owned gallery item. {@code url} is a presigned original rendition. */
    public record ProfilePhotoView(UUID id, UUID mediaId, String kind, int sortOrder,
            boolean isPrimary, String url, Long durationMs) {
    }

    /** The gallery plus the configured upload limits. */
    public record ProfilePhotoListView(List<ProfilePhotoView> photos, int maxPhotos,
            int maxVideos, long maxVideoDurationMs, boolean photosPublic) {
    }

    /** Gender is implicit (automatic opposite-gender discovery).
     * {@code communityIds} are the same-origin communities the member dates in
     * (pool = members ∪ selectors); empty keeps the active-community default. */
    public record PreferenceCommand(Integer minAge, Integer maxAge,
            Integer maxDistanceKm, Boolean showVerifiedOnly,
            String hasChildrenPreference, String wantsChildrenPreference,
            List<UUID> religionIds, List<UUID> languageIds,
            List<UUID> communityIds) {
    }

    public record PreferenceView(UUID userId, int minAge, int maxAge,
            Integer maxDistanceKm, boolean showVerifiedOnly,
            String hasChildrenPreference, String wantsChildrenPreference,
            List<UUID> religionIds, List<UUID> languageIds,
            List<UUID> communityIds) {

        public PreferenceView withCommunities(List<UUID> ids) {
            return new PreferenceView(userId, minAge, maxAge, maxDistanceKm,
                    showVerifiedOnly, hasChildrenPreference, wantsChildrenPreference,
                    religionIds, languageIds, ids);
        }
    }

    /**
     * Internal projection row: raw display name, alias and privacy switches.
     * Never serialised — the visibility service resolves the authorised view.
     */
    public record PublicProfileRow(UUID userId, String displayName, String anonymousAlias,
            String avatarKey, boolean showRealName, boolean photosPublic,
            String genderKey, Integer age, UUID nationalityCountryId, UUID religionId,
            String educationLevel, String occupation, String relationshipIntention,
            String maritalStatus, Boolean hasChildren, String wantsChildren,
            String smoking, String drinking, String activityLevel, Integer heightCm,
            String marriageTimeline, Boolean longDistanceRelationship,
            String religionImportance, Boolean willingToRelocate,
            String verificationStatus, String bio, String city, String country,
            List<String> interests, List<String> languages) {
    }

    /**
     * Where a discovery page resumes. Discovery lists candidates the viewer has not
     * put aside first (boosted profiles, then the rest, each by user id), then the
     * ones they deferred ("Not for now"), oldest deferral first. {@code deferredAt}
     * is null in the first phase, and {@code boosted} is false outside it.
     */
    public record DiscoveryKey(Instant deferredAt, boolean boosted, UUID userId) {
    }

    /** A discovery candidate with the viewer's deferral time, if any. */
    public record DiscoveryRow(PublicProfileRow profile, Instant deferredAt, boolean boosted) {
    }

    /**
     * One-way filters on what candidates wrote in their profile; empty means any. They narrow
     * what the member sees and never who sees the member.
     */
    public record ExtraFilters(List<String> intentions, List<String> timelines, List<String> education,
            List<String> smoking, List<String> drinking, Integer minHeightCm, Integer maxHeightCm) {

        public static final ExtraFilters NONE = new ExtraFilters(List.of(), List.of(), List.of(),
                List.of(), List.of(), null, null);
    }

    /** {@code included} false: the plan does not cover the filters, so they are kept but not applied. */
    public record ExtraFiltersView(boolean included, ExtraFilters filters) {
    }

    /** {@code remaining} is null when unlimited; {@code activeUntil} null when no boost runs. */
    public record ProfileBoostView(boolean included, int hours, Long limit, Long remaining,
            Instant activeUntil) {
    }

    /** Internal gallery row (original media id only — resolved per viewer). */
    public record ProfilePhotoRow(UUID id, UUID mediaId, String kind, int sortOrder,
            boolean isPrimary, UUID userId) {
    }

    /** A gallery item the viewer is allowed to see. */
    public record PublicPhotoView(String url, String kind, boolean isPrimary, int sortOrder,
            Long durationMs) {
    }

    /**
     * A dating profile as one viewer may see it. {@code displayName} is the
     * nickname unless {@code nameRevealed}. While photos are hidden
     * {@code photoUrl} is null, {@code photos} is empty and {@code hasHiddenPhotos}
     * tells whether there is anything to reveal; clients show the avatar.
     */
    public record PublicProfileView(UUID userId, String displayName, String avatarKey,
            String photoUrl, List<PublicPhotoView> photos, boolean hasHiddenPhotos,
            boolean nameRevealed,
            String genderKey, Integer age, UUID nationalityCountryId, UUID religionId,
            String educationLevel, String occupation, String relationshipIntention,
            String maritalStatus, Boolean hasChildren, String wantsChildren,
            String smoking, String drinking, String activityLevel, Integer heightCm,
            String marriageTimeline, Boolean longDistanceRelationship,
            String religionImportance, Boolean willingToRelocate,
            String verificationStatus, String bio, String city, String country,
            List<String> interests, List<String> languages, String communityName) {

        /** Same profile naming the dating community the viewer found it in. */
        public PublicProfileView withCommunity(String name) {
            return new PublicProfileView(userId, displayName, avatarKey, photoUrl, photos,
                    hasHiddenPhotos, nameRevealed, genderKey,
                    age, nationalityCountryId, religionId, educationLevel, occupation,
                    relationshipIntention, maritalStatus, hasChildren, wantsChildren, smoking,
                    drinking, activityLevel, heightCm, marriageTimeline, longDistanceRelationship,
                    religionImportance, willingToRelocate, verificationStatus, bio, city, country,
                    interests, languages, name);
        }

        /** Same profile with a different identifier (e.g. the viewer's candidate handle). */
        public PublicProfileView withUserId(UUID id) {
            return new PublicProfileView(id, displayName, avatarKey, photoUrl, photos,
                    hasHiddenPhotos, nameRevealed, genderKey,
                    age, nationalityCountryId, religionId, educationLevel, occupation,
                    relationshipIntention, maritalStatus, hasChildren, wantsChildren, smoking,
                    drinking, activityLevel, heightCm, marriageTimeline, longDistanceRelationship,
                    religionImportance, willingToRelocate, verificationStatus, bio, city, country,
                    interests, languages, communityName);
        }
    }

    public record MatchRow(UUID id, UUID userAId, UUID userBId, String status,
            Instant matchedAt, Instant closedAt, UUID closedBy, String closeReason) {
        public boolean includes(UUID userId) {
            return userAId.equals(userId) || userBId.equals(userId);
        }

        public UUID other(UUID userId) {
            return userAId.equals(userId) ? userBId : userAId;
        }
    }

    public record MatchView(UUID id, String status, PublicProfileView other,
            Instant matchedAt, Instant closedAt, UUID conversationId, RevealView reveal) {
    }

    /** Stored match-level reveal state; one row per match. */
    public record RevealRow(UUID matchId, String status, UUID requestedBy, Instant requestedAt,
            Instant respondedAt, Instant lockedUntil, UUID cooldownUserId, Instant cooldownUntil) {
    }

    /**
     * The match-level photo reveal as one member sees it.
     *
     * @param state           NONE, REQUEST_SENT, REQUEST_RECEIVED or REVEALED
     * @param requestedAt     when the open request was sent
     * @param revealedAt      when both galleries opened
     * @param lockedUntil     until when neither member can hide again (REVEALED only)
     * @param canHide         REVEALED and the lock has passed
     * @param canRequest      NONE and nothing stands in the way; otherwise see {@code blockedBy}
     * @param blockedBy       PHOTOS_ALREADY_VISIBLE, OWN_PHOTO_REQUIRED, COOLDOWN or null
     * @param nextRequestAt   when the COOLDOWN ends
     * @param lockSeconds     the lock a new reveal would get, for explaining it beforehand
     * @param ownPhotosPublic the viewer already shows their photos to everyone
     */
    public record RevealView(String state, Instant requestedAt, Instant revealedAt,
            Instant lockedUntil, boolean canHide, boolean canRequest, String blockedBy,
            Instant nextRequestAt, long lockSeconds, boolean ownPhotosPublic) {
    }

    public record SwipeRow(UUID swiperUserId, UUID targetUserId, String action,
            String status, Instant createdAt) {
    }

    public record HistorySwipe(UUID eventId, UUID swiperUserId, UUID targetUserId,
            String action) {
    }

    public record SwipeResult(String action, String status, boolean matched,
            UUID matchId, UUID conversationId) {
    }

    /**
     * Server-computed Dating entry state. {@code reason} explains why a user is not
     * eligible so clients can route to the correct screen: DOB_REQUIRED (no stored
     * date of birth — collect it first), NO_PROFILE, PROFILE_INCOMPLETE,
     * PROFILE_PAUSED, PROFILE_SUSPENDED, PROFILE_DELETED, NOT_ADULT (a birth date
     * exists but fails the 18+ check), DISCOVERY_OPT_IN_REQUIRED or ELIGIBLE.
     */
    public record EligibilityView(boolean eligible, String reason, String profileStatus,
            String verificationStatus, boolean adult, boolean hasDateOfBirth,
            boolean discoveryOptIn, boolean hasPreferences) {
    }

    public record MatchPageRow(MatchRow match, PublicProfileRow other) {
    }

    public record ReferenceOption(String id, String label) {
    }

    /** A platform avatar; its image is {@code /api/v1/matchmaking/avatars/{key}.png}. */
    public record AvatarOption(String key, String label, String genderKey) {
    }

    /**
     * Discovery picker choices. Countries are where the member's related
     * communities are based, home first.
     */
    public record DiscoveryOptionsView(List<DiscoveryCountry> countries,
            List<DiscoveryCommunity> communities) {
    }

    public record DiscoveryCountry(UUID id, String name, String flagEmoji, boolean home) {
    }

    /**
     * A community sharing the member's origin or residence country.
     * {@code state} is DATING (they date there), JOINED (member, dating off) or
     * NOT_JOINED.
     */
    public record DiscoveryCommunity(UUID id, String name, UUID countryId, String state) {
    }

    public record PrivateAddressOption(String id, String label, String countryId) {
    }

    public record ReferenceDataView(List<ReferenceOption> genders,
            List<ReferenceOption> religions, List<ReferenceOption> countries,
            List<ReferenceOption> languages, List<PrivateAddressOption> addresses,
            java.util.Map<String, List<ReferenceOption>> profileOptions,
            int maxProfilePhotos, List<AvatarOption> avatars) {
        public ReferenceDataView(List<ReferenceOption> genders, List<ReferenceOption> religions,
                List<ReferenceOption> countries, List<ReferenceOption> languages, List<PrivateAddressOption> addresses) {
            this(genders, religions, countries, languages, addresses, java.util.Map.of(), 0, List.of());
        }
    }

    public record Page<T>(List<T> items, String nextCursor) {
    }
}
