package com.diasporum.backend.identity;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Public API of the identity module. Other modules must interact with
 * Identity exclusively through this interface — never via
 * {@code identity.internal.*}.
 *
 * <p>Lookup-only operations: provisioning on first login is an internal
 * concern of the {@code /api/v1/*} endpoints and must not be triggered by
 * callers of this API.
 */
public interface IdentityApi {

    /**
     * Maps an external identity pair to an internal profile, if one exists.
     * Does NOT provision — returns empty when unmapped.
     */
    Optional<IdentityView> findByExternalId(String issuer, String subject);

    /**
     * Public-safe profile fields for cross-module display/authorization use.
     * No email, DOB or privacy-restricted data.
     */
    Optional<ProfileSummary> profileSummary(UUID profileId);

    /**
     * Resolves a username (case-insensitive, trimmed) to a profile summary.
     * Used by flows that address people by handle, e.g. business team invites.
     */
    Optional<ProfileSummary> findByUsername(String username);

    /** Batch version of {@link #profileSummary} — one query for many ids,
     * for cross-module list enrichment (e.g. social relationship pages). */
    List<ProfileSummary> profileSummaries(Collection<UUID> profileIds);

    /**
     * Which of these users allow their city to be shown to others
     * ({@code user_privacy_settings.show_city}; off unless they turned it on).
     * Modules that list people must clear {@link ProfileSummary#city()} for
     * everyone not in this set.
     */
    java.util.Set<UUID> usersShowingCity(Collection<UUID> profileIds);

    /** The user's persisted active community selection ({@code user_settings}), if set. */
    Optional<UUID> activeCommunityId(UUID profileId);

    /** The user's persisted default community selection, if set. */
    Optional<UUID> defaultCommunityId(UUID profileId);

    /**
     * The account's verified email address, for receipts a payment provider sends on the
     * platform's behalf. Empty when the address is not verified or the account is not active.
     */
    Optional<String> verifiedEmail(UUID userId);

    /**
     * Stores the user's active community selection in {@code user_settings}.
     * Callers must validate membership/eligibility first — this only persists.
     * {@code null} clears the selection.
     */
    void setActiveCommunity(UUID profileId, UUID communityId);

    /**
     * Stores the user's default community in {@code user_settings}.
     * Set once during onboarding to the origin+destination matched community.
     * Callers must validate membership/eligibility first — this only persists.
     */
    void setDefaultCommunity(UUID profileId, UUID communityId);

    /** Synchronous domain event; community reconciliation participates in the profile transaction. */
    /**
     * Published when a deleted account's grace period has ended and its personal data is
     * being erased. Each module erases or anonymises what it owns for {@code userId}
     * synchronously, inside the erasure transaction. Records that must be kept (orders,
     * tickets, ledgers) stay, linked to the anonymised account.
     */
    record AccountErasedEvent(UUID userId) {
    }

    /**
     * Published synchronously, before an account is moved to DELETION_PENDING. A module that
     * cannot let the account go yet (money owed to the user, orders still to fulfil) vetoes it by
     * throwing a {@code ResponseStatusException} whose reason is a machine code; the deletion
     * request then fails with that code and nothing changes.
     */
    record AccountDeletionRequestedEvent(UUID userId) {
    }

    record CountriesChangedEvent(UUID profileId, UUID previousOriginCountryId,
            UUID previousCurrentCountryId, UUID originCountryId, UUID currentCountryId) {
    }

    /** External-identity mapping view. */
    record IdentityView(UUID profileId, String issuer, String subject) {
    }

    /** Cross-module-safe profile projection. */
    record ProfileSummary(UUID id, String username, String displayName,
            String accountStatus, boolean profileCompleted,
            UUID originCountryId, UUID currentCountryId,
            UUID avatarMediaId, String bio, String city) {
    }
}
