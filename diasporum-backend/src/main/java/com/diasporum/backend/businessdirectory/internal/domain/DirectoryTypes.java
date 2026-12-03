package com.diasporum.backend.businessdirectory.internal.domain;

import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

/** Public-safe directory projections. Persistence rows never cross the REST boundary. */
public final class DirectoryTypes {

    private DirectoryTypes() {
    }

    public record CategoryView(UUID id, UUID countryId, String name, String slug,
            String iconKey, boolean active) {
    }

    public record AddressView(String addressLine1, String addressLine2, String city,
            String region, String postalCode, String formattedAddress,
            Double latitude, Double longitude) {
    }

    public record OpeningHourView(int dayOfWeek, LocalTime openTime,
            LocalTime closeTime, boolean closed) {
    }

    public record BranchView(UUID id, UUID businessId, UUID addressId,
            String locationName, String phone, boolean primary, boolean active,
            String timezone, AddressView address, List<OpeningHourView> hours) {
    }

    public record MediaView(UUID mediaId, int sortOrder, String role) {
    }

    public record BusinessView(UUID id, UUID countryId, CategoryView category,
            String name, String slug, String description, String phone, String email,
            String websiteUrl, String verificationStatus, String status,
            String visibilityScope, UUID communityId, BigDecimal averageRating,
            int reviewCount, boolean sponsored, Instant createdAt, Instant updatedAt,
            boolean saved, boolean canManage, UUID businessAccountId,
            String businessAccountName,
            UUID logoMediaId, UUID coverMediaId, Double distanceMeters,
            long listingCount, long locationCount, String primaryCity,
            /**
             * Opening status resolved from active branches' hours in the
             * branch timezone; null when the business publishes no hours.
             * openStatusTime is the next boundary ("HH:mm"): close time when
             * openNow, otherwise the next opening time. openStatusDay is how
             * many days ahead that boundary falls (0 = today);
             * openStatusWeekday names it ("Monday") for closed-tomorrow+
             * cases.
             */
            Boolean openNow, String openStatusTime, Integer openStatusDay,
            String openStatusWeekday,
            /** Managers only, on single-profile reads; null otherwise. */
            List<UUID> selectedCommunityIds) {
    }

    /** Discovery page with the total matching count for "N businesses" labels. */
    public record DiscoverPage<T>(List<T> items, String nextCursor, long totalCount) {
    }

    public record ReviewView(UUID id, UUID businessId, int rating, String body,
            String ownerResponse, Instant ownerRespondedAt, Instant createdAt,
            Instant updatedAt, ProfileSummary reviewer, boolean mine) {
    }

    public record Page<T>(List<T> items, String nextCursor) {
    }
}
