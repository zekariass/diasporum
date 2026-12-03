package com.diasporum.backend.servicemarketplace.internal.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/** Domain records for the Service Marketplace lead-generation workflows. */
public final class ServiceMarketplaceModels {
    private ServiceMarketplaceModels() {
    }

    public record Page<T>(List<T> items, String nextCursor) {
    }

    public record Category(UUID id, String categoryKey, UUID parentId,
            String displayName, String description, int sortOrder) {
    }

    public record ProviderInput(UUID businessAccountId, String displayName,
            String description, Double baseLatitude, Double baseLongitude,
            BigDecimal radiusKm, List<UUID> categoryIds) {
    }

    public record Provider(UUID id, UUID ownerUserId, UUID businessAccountId,
            String displayName, String description, Double baseLatitude,
            Double baseLongitude, BigDecimal radiusKm, String status,
            String verificationStatus, String onboardingStatus,
            Instant onboardingSubmittedAt, Instant onboardingReviewedAt,
            UUID onboardingReviewedByUserId, String onboardingRejectionReason,
            List<Category> categories, Double distanceMeters, boolean canManage,
            Instant createdAt, Instant updatedAt) {
        public Provider with(List<Category> nextCategories, Double distance,
                boolean manageable) {
            return new Provider(id, ownerUserId, businessAccountId, displayName,
                    description, baseLatitude, baseLongitude, radiusKm, status,
                    verificationStatus, onboardingStatus, onboardingSubmittedAt,
                    onboardingReviewedAt, onboardingReviewedByUserId,
                    onboardingRejectionReason, nextCategories, distance, manageable,
                    createdAt, updatedAt);
        }
    }

    public record RequestInput(UUID serviceCategoryId, UUID countryId,
            UUID addressId, Double latitude, Double longitude, String title,
            String description, BigDecimal budgetMin, BigDecimal budgetMax,
            String currencyCode, LocalDate preferredDate, Instant expiresAt,
            List<UUID> mediaIds) {
    }

    public record ServiceRequest(UUID id, UUID customerUserId,
            String customerDisplayName, UUID serviceCategoryId,
            String categoryDisplayName, UUID repostedFromRequestId,
            UUID countryId, UUID addressId,
            Double latitude, Double longitude, String title, String description,
            BigDecimal budgetMin, BigDecimal budgetMax, String currencyCode,
            LocalDate preferredDate, String status, Instant expiresAt,
            Instant publishedAt, List<UUID> mediaIds, Double distanceMeters,
            boolean canManage, Instant createdAt, Instant updatedAt) {
        public ServiceRequest with(String displayName, List<UUID> media,
                Double distance, boolean manageable) {
            return new ServiceRequest(id, customerUserId, displayName,
                    serviceCategoryId, categoryDisplayName, repostedFromRequestId, countryId, addressId,
                    latitude, longitude, title, description, budgetMin, budgetMax,
                    currencyCode, preferredDate, status, expiresAt, publishedAt,
                    media, distance, manageable, createdAt, updatedAt);
        }
    }

    public record ResponseInput(UUID serviceProviderId, String responseType,
            String message, BigDecimal quotedAmount, String currencyCode) {
    }

    public record ProviderResponse(UUID id, UUID serviceRequestId,
            UUID serviceProviderId, String providerDisplayName,
            UUID respondedByUserId, String responseType, String message,
            BigDecimal quotedAmount, String currencyCode, String status,
            Instant createdAt, Instant updatedAt) {
    }

    public record LeadInput(UUID serviceProviderId, boolean enableChat,
            boolean unlockContactDetails) {
    }

    public record ContactAddress(UUID id, String addressLine1,
            String addressLine2, String city, String region, String postalCode,
            String formattedAddress, Double latitude, Double longitude) {
    }

    public record LeadAccess(UUID id, UUID serviceRequestId,
            UUID serviceProviderId, boolean chatEnabled,
            boolean contactDetailsUnlocked, String status, UUID grantedByUserId,
            UUID billingUsageRecordId, BigDecimal leadPrice, String leadCurrency,
            Instant accessedAt, ContactAddress contactAddress) {
        public LeadAccess withAddress(ContactAddress address) {
            return new LeadAccess(id, serviceRequestId, serviceProviderId,
                    chatEnabled, contactDetailsUnlocked, status, grantedByUserId,
                    billingUsageRecordId, leadPrice, leadCurrency, accessedAt, address);
        }
    }

    /**
     * Server-computed purchase terms for one provider and one request, shown
     * before the provider confirms. {@code reason} is OK when
     * {@code canPurchase}; otherwise the machine code the purchase would fail
     * with (ALREADY_PURCHASED when an active grant exists — upgrades are free).
     * Credit figures come from billing: {@code availableCredits} is the
     * prepaid lead-credit balance (null when unlimited or not credit-based),
     * {@code remainingIncludedLeads} the plan allowance left this period.
     */
    public record LeadQuote(UUID serviceRequestId, UUID serviceProviderId,
            BigDecimal price, String currency, boolean free, boolean purchased,
            UUID leadAccessId, boolean chatEnabled, boolean contactDetailsUnlocked,
            boolean canPurchase, String reason, String creditSource,
            Long availableCredits, Long remainingIncludedLeads,
            boolean billedToBusiness) {
    }

    /** A provider's purchased lead with the request summary it unlocked. */
    public record PurchasedLead(UUID id, UUID serviceRequestId,
            UUID serviceProviderId, String providerDisplayName,
            String requestTitle, String categoryDisplayName, String requestStatus,
            UUID customerUserId, String customerDisplayName, boolean chatEnabled,
            boolean contactDetailsUnlocked, String status, BigDecimal leadPrice,
            String leadCurrency, Instant accessedAt) {
        public PurchasedLead withCustomerName(String name) {
            return new PurchasedLead(id, serviceRequestId, serviceProviderId,
                    providerDisplayName, requestTitle, categoryDisplayName,
                    requestStatus, customerUserId, name, chatEnabled,
                    contactDetailsUnlocked, status, leadPrice, leadCurrency, accessedAt);
        }
    }

    public record QuoteItemInput(String description, BigDecimal quantity,
            String unitLabel, BigDecimal unitAmount) {
    }

    public record QuoteInput(UUID serviceProviderId, UUID supersedesQuoteId,
            String title, String scopeOfWork, BigDecimal amount, String currencyCode,
            Integer estimatedDurationValue, String estimatedDurationUnit,
            Instant validUntil, String inclusions, String exclusions,
            String termsAndConditions, List<QuoteItemInput> items) {
    }

    public record QuoteItem(UUID id, int lineNo, String description,
            BigDecimal quantity, String unitLabel, BigDecimal unitAmount,
            BigDecimal lineAmount) {
    }

    public record Quote(UUID id, UUID serviceRequestId, UUID serviceProviderId,
            String providerDisplayName, int revisionNo, UUID supersedesQuoteId,
            UUID submittedByUserId, String title, String scopeOfWork,
            BigDecimal amount, String currencyCode, Integer estimatedDurationValue,
            String estimatedDurationUnit, Instant validUntil, String inclusions,
            String exclusions, String termsAndConditions, String status,
            Instant sentAt, Instant respondedAt, List<QuoteItem> items) {
        public Quote withItems(List<QuoteItem> quoteItems) {
            return new Quote(id, serviceRequestId, serviceProviderId,
                    providerDisplayName, revisionNo, supersedesQuoteId,
                    submittedByUserId, title, scopeOfWork, amount, currencyCode,
                    estimatedDurationValue, estimatedDurationUnit, validUntil,
                    inclusions, exclusions, termsAndConditions, status, sentAt,
                    respondedAt, quoteItems);
        }
    }

    public record Engagement(UUID id, UUID serviceRequestId, UUID acceptedQuoteId,
            UUID serviceProviderId, String providerDisplayName, UUID customerUserId,
            String status, Instant acceptedAt, Instant startedAt,
            Instant completionSubmittedAt, Instant completedAt, Instant cancelledAt,
            Instant issueRaisedAt, String issueReason, String customerCompletionNote,
            String providerCompletionNote, Instant createdAt, Instant updatedAt) {
    }

    public record ReviewInput(UUID serviceProviderId, int rating,
            String reviewText) {
    }

    public record Review(UUID id, UUID serviceRequestId, UUID serviceProviderId,
            UUID reviewerUserId, String reviewerDisplayName, int rating,
            String reviewText, String status, String providerResponse,
            Instant createdAt, Instant updatedAt) {
    }

    public record ReportInput(String targetType, UUID targetId,
            String reasonCode, String description) {
    }

    public record Report(UUID id, UUID reporterUserId, String targetType,
            UUID targetId, String reasonCode, String description, String status,
            Instant createdAt, Instant resolvedAt, String resolutionNote) {
    }

    public record ProviderSearch(UUID categoryId, Double originLatitude,
            Double originLongitude, BigDecimal radiusKm, String query,
            String sort) {
    }

    public record RequestSearch(UUID serviceProviderId, UUID categoryId,
            UUID countryId, String city, BigDecimal budgetMin,
            BigDecimal budgetMax, String currencyCode,
            LocalDate preferredDateFrom, LocalDate preferredDateTo,
            BigDecimal maxDistanceKm, String sort) {
    }

    public record Cursor(String sort, String fingerprint, String primary,
            String secondary, UUID id) {
    }
}
