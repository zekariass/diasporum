package com.diasporum.backend.servicemarketplace.internal.application;

import static com.diasporum.backend.servicemarketplace.internal.application.ServiceMarketplaceSupport.badRequest;
import static com.diasporum.backend.servicemarketplace.internal.application.ServiceMarketplaceSupport.conflict;
import static com.diasporum.backend.servicemarketplace.internal.application.ServiceMarketplaceSupport.forbidden;
import static com.diasporum.backend.servicemarketplace.internal.application.ServiceMarketplaceSupport.notFound;

import com.diasporum.backend.billing.BillingApi;
import com.diasporum.backend.billing.BillingApi.ActionEligibility;
import com.diasporum.backend.billing.BillingApi.ConsumptionCommand;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.Cursor;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.LeadAccess;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.LeadInput;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.LeadQuote;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.Page;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.Provider;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.ProviderResponse;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.PurchasedLead;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.ResponseInput;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.ServiceRequest;
import com.diasporum.backend.servicemarketplace.internal.infrastructure.persistence.ServiceCursor;
import com.diasporum.backend.servicemarketplace.internal.infrastructure.persistence.ServiceEngagementRepository;
import com.diasporum.backend.servicemarketplace.internal.infrastructure.persistence.ServiceProviderRepository;
import com.diasporum.backend.servicemarketplace.internal.infrastructure.persistence.ServiceRequestRepository;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Interest/contact responses, lead purchase terms, one-time paid lead grants and lead history. */
@Service
public class ServiceResponseService {
    private static final Set<String> RESPONSE_TYPES = Set.of("INTEREST", "CONTACT");
    private static final String LEAD_FEATURE = "SERVICE_LEAD_ACCESS";
    /** Billing denials that mean "no lead credit available" to the provider. */
    private static final Set<String> CREDIT_DENIALS = Set.of(
            "ENTITLEMENT_QUOTA_EXCEEDED", "ENTITLEMENT_NOT_CONFIGURED");
    /** Request statuses in which an existing grant may still be upgraded (the DB trigger agrees). */
    private static final Set<String> UPGRADABLE_REQUEST_STATUSES = Set.of("OPEN", "PAUSED");

    private final ServiceEngagementRepository repository;
    private final ServiceProviderRepository providers;
    private final ServiceMarketplaceSupport support;
    private final BillingApi billing;
    private final JdbcTemplate jdbc;
    private final ServiceRequestRepository requests;
    private final ServiceMarketplaceProperties properties;

    public ServiceResponseService(ServiceEngagementRepository repository,
            ServiceProviderRepository providers, ServiceMarketplaceSupport support,
            BillingApi billing, JdbcTemplate jdbc, ServiceRequestRepository requests,
            ServiceMarketplaceProperties properties) {
        this.repository = repository;
        this.providers = providers;
        this.support = support;
        this.billing = billing;
        this.jdbc = jdbc;
        this.requests = requests;
        this.properties = properties;
    }

    @Transactional
    public ProviderResponse respond(UUID actorUserId, UUID requestId, ResponseInput in) {
        support.requireRequestVisible(actorUserId, requestId);
        Provider provider = support.requireProvider(in.serviceProviderId());
        support.requireProviderManager(actorUserId, provider);
        ServiceRequest request = requests.findForUpdate(requestId)
                .orElseThrow(() -> notFound("SERVICE_REQUEST_NOT_FOUND"));
        validateResponse(request, provider, in);
        ensureCapacity(requestId, provider.id());
        if (repository.findResponse(requestId, provider.id()).isPresent()) {
            throw conflict("PROVIDER_RESPONSE_ALREADY_EXISTS");
        }
        try {
            ProviderResponse response = repository.insertResponse(UUID.randomUUID(), requestId, actorUserId, in);
            support.notify(request.customerUserId(), "SERVICE_RESPONSE", requestId,
                    "service-response:" + response.id());
            return response;
        } catch (DuplicateKeyException e) {
            throw conflict("PROVIDER_RESPONSE_ALREADY_EXISTS");
        }
    }

    public Page<ProviderResponse> responsesForRequest(UUID actorUserId, UUID requestId,
            String encodedCursor, Integer size) {
        ServiceRequest request = support.requireRequestVisible(actorUserId, requestId);
        int limit = ServiceCursor.pageSize(size);
        String fingerprint = ServiceCursor.fingerprint("request-responses:" + requestId);
        Cursor cursor = ServiceCursor.decode(encodedCursor, "NEWEST", fingerprint);
        List<ProviderResponse> rows = repository.responsesForRequest(requestId, cursor, limit);
        boolean owner = actorUserId.equals(request.customerUserId());
        if (!owner) {
            rows = rows.stream().filter(r -> support.canManage(actorUserId,
                    support.requireProvider(r.serviceProviderId()))).toList();
            if (rows.isEmpty()) {
                throw notFound("SERVICE_REQUEST_NOT_FOUND");
            }
        }
        String next = nextResponse(rows, limit, fingerprint);
        return new Page<>(rows.stream().limit(limit).toList(), next);
    }

    public Page<ProviderResponse> ownResponses(UUID actorUserId, UUID providerId,
            String encodedCursor, Integer size) {
        List<UUID> providerIds = manageableProviderIds(actorUserId, providerId);
        int limit = ServiceCursor.pageSize(size);
        String fingerprint = ServiceCursor.fingerprint("own-responses:" + actorUserId + ":" + providerIds);
        Cursor cursor = ServiceCursor.decode(encodedCursor, "NEWEST", fingerprint);
        List<ProviderResponse> rows = repository.responsesForProviders(providerIds, cursor, limit);
        String next = nextResponse(rows, limit, fingerprint);
        return new Page<>(rows.stream().limit(limit).toList(), next);
    }

    public ProviderResponse getResponse(UUID actorUserId, UUID responseId) {
        ProviderResponse response = repository.findResponse(responseId)
                .orElseThrow(() -> notFound("PROVIDER_RESPONSE_NOT_FOUND"));
        ServiceRequest request = support.requireRequestVisible(actorUserId, response.serviceRequestId());
        if (!actorUserId.equals(request.customerUserId())) {
            support.requireProviderManager(actorUserId,
                    support.requireProvider(response.serviceProviderId()));
        }
        return response;
    }

    @Transactional
    public ProviderResponse updateResponse(UUID actorUserId, UUID responseId, ResponseInput in) {
        ProviderResponse existing = repository.findResponse(responseId)
                .orElseThrow(() -> notFound("PROVIDER_RESPONSE_NOT_FOUND"));
        Provider provider = support.requireProvider(existing.serviceProviderId());
        support.requireProviderManager(actorUserId, provider);
        if (!existing.serviceProviderId().equals(in.serviceProviderId())) {
            throw badRequest("RESPONSE_PROVIDER_IMMUTABLE");
        }
        ServiceRequest request = support.requireRequestVisible(actorUserId, existing.serviceRequestId());
        validateResponse(request, provider, in);
        ProviderResponse updated = repository.updateResponse(responseId, in);
        support.notify(request.customerUserId(), "SERVICE_REQUEST_UPDATE", request.id(),
                "service-response-update:" + responseId + ":" + updated.updatedAt());
        return updated;
    }

    @Transactional
    public ProviderResponse withdrawResponse(UUID actorUserId, UUID responseId) {
        ProviderResponse response = repository.findResponse(responseId)
                .orElseThrow(() -> notFound("PROVIDER_RESPONSE_NOT_FOUND"));
        support.requireProviderManager(actorUserId,
                support.requireProvider(response.serviceProviderId()));
        ProviderResponse updated = transitionResponse(response, "WITHDRAWN");
        ServiceRequest request = support.requireRequest(response.serviceRequestId());
        support.notify(request.customerUserId(), "SERVICE_RESPONSE", request.id(),
                "service-response-withdrawn:" + responseId);
        return updated;
    }

    @Transactional
    public ProviderResponse acceptResponse(UUID actorUserId, UUID responseId) {
        return customerTransition(actorUserId, responseId, "ACCEPTED");
    }

    @Transactional
    public ProviderResponse declineResponse(UUID actorUserId, UUID responseId) {
        return customerTransition(actorUserId, responseId, "DECLINED");
    }

    private ProviderResponse customerTransition(UUID actorUserId, UUID responseId, String status) {
        ProviderResponse response = repository.findResponse(responseId)
                .orElseThrow(() -> notFound("PROVIDER_RESPONSE_NOT_FOUND"));
        ServiceRequest request = support.requireRequestVisible(actorUserId, response.serviceRequestId());
        if (!actorUserId.equals(request.customerUserId())) {
            throw forbidden("REQUEST_OWNER_REQUIRED");
        }
        ProviderResponse updated = transitionResponse(response, status);
        support.notify(response.respondedByUserId(), "SERVICE_RESPONSE", request.id(),
                "service-response-" + status.toLowerCase() + ":" + responseId);
        return updated;
    }

    private ProviderResponse transitionResponse(ProviderResponse response, String nextStatus) {
        if (!"SENT".equals(response.status())
                || !repository.transitionResponse(response.id(), "SENT", nextStatus)) {
            throw conflict("INVALID_RESPONSE_TRANSITION");
        }
        return repository.findResponse(response.id()).orElseThrow();
    }

    /**
     * Grants (or upgrades) one provider's access to one request. The price is
     * the server-configured lead price; a positive price consumes exactly one
     * SERVICE_LEAD_ACCESS billing unit (prepaid lead credit or plan allowance)
     * in the same transaction as the grant, so a failed grant never deducts and
     * a failed deduction never grants. Concurrent or repeated calls for the
     * same provider and request serialise on an advisory lock and the billing
     * idempotency key: the first charges, later ones return or upgrade the
     * existing grant at no extra charge.
     */
    @Transactional
    public LeadAccess accessLead(UUID actorUserId, UUID requestId, LeadInput in) {
        support.requireRequestVisible(actorUserId, requestId);
        Provider provider = support.requireProvider(in.serviceProviderId());
        support.requireProviderManager(actorUserId, provider);
        if (!in.enableChat() && !in.unlockContactDetails()) {
            throw badRequest("LEAD_CAPABILITY_REQUIRED");
        }
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", Object.class,
                requestId + ":" + provider.id());
        ServiceRequest request = requests.findForUpdate(requestId)
                .orElseThrow(() -> notFound("SERVICE_REQUEST_NOT_FOUND"));
        var existing = repository.findLeadForUpdate(requestId, provider.id());
        if (existing.isPresent()) {
            LeadAccess lead = existing.get();
            if (!"ACTIVE".equals(lead.status())) {
                throw conflict("LEAD_ACCESS_REVOKED");
            }
            if (!UPGRADABLE_REQUEST_STATUSES.contains(request.status())) {
                throw conflict("REQUEST_NOT_OPEN");
            }
            support.requireApprovedActiveProvider(provider);
            return withAddress(actorUserId, repository.upgradeLead(lead.id(),
                    in.enableChat(), in.unlockContactDetails()));
        }
        String blocker = purchaseBlocker(actorUserId, request, provider);
        if (blocker != null) {
            throw conflict(blocker);
        }
        UUID usageRecordId = properties.leadPrice().signum() > 0 ? chargeLead(provider, requestId) : null;
        LeadAccess lead = repository.insertLead(UUID.randomUUID(), requestId, provider.id(),
                actorUserId, usageRecordId, properties.leadPrice(), properties.leadCurrency(),
                in.enableChat(), in.unlockContactDetails());
        support.notify(request.customerUserId(), "SERVICE_REQUEST_UPDATE", requestId,
                "service-lead-access:" + lead.id());
        return withAddress(actorUserId, lead);
    }

    /**
     * Non-mutating purchase terms for the confirmation screen: price, whether
     * the provider already holds the lead, and whether a purchase would
     * succeed right now (including the lead-credit balance for paid leads).
     */
    @Transactional
    public LeadQuote leadQuote(UUID actorUserId, UUID requestId, UUID providerId) {
        if (providerId == null) {
            throw badRequest("SERVICE_PROVIDER_REQUIRED");
        }
        ServiceRequest request = support.requireRequestVisible(actorUserId, requestId);
        Provider provider = support.requireProvider(providerId);
        support.requireProviderManager(actorUserId, provider);
        boolean business = provider.ownerUserId() == null;
        var existing = repository.findLead(requestId, providerId);
        if (existing.isPresent()) {
            LeadAccess lead = existing.get();
            boolean active = "ACTIVE".equals(lead.status());
            return new LeadQuote(requestId, providerId, lead.leadPrice(), lead.leadCurrency(),
                    lead.leadPrice().signum() == 0, active, lead.id(), active && lead.chatEnabled(),
                    active && lead.contactDetailsUnlocked(), false,
                    active ? "ALREADY_PURCHASED" : "LEAD_ACCESS_REVOKED", null, null, null, business);
        }
        BigDecimal price = properties.leadPrice();
        boolean free = price.signum() == 0;
        String blocker = purchaseBlocker(actorUserId, request, provider);
        String source = null;
        Long credits = null;
        Long included = null;
        if (!free) {
            ActionEligibility eligibility = billing.preview(provider.ownerUserId(),
                    business ? provider.businessAccountId() : null, LEAD_FEATURE,
                    "SERVICE_REQUEST", requestId, 1);
            source = eligibility.source();
            credits = eligibility.availableCredits();
            included = eligibility.remainingFreeQuota();
            if (blocker == null && !eligibility.allowed()) {
                blocker = "INSUFFICIENT_LEAD_CREDITS";
            }
        }
        return new LeadQuote(requestId, providerId, price, properties.leadCurrency(), free, false,
                null, false, false, blocker == null, blocker == null ? "OK" : blocker, source,
                credits, included, business);
    }

    /** Purchased-lead history for one or all providers the actor manages. */
    public Page<PurchasedLead> purchasedLeads(UUID actorUserId, UUID providerId,
            String encodedCursor, Integer size) {
        List<UUID> providerIds = manageableProviderIds(actorUserId, providerId);
        int limit = ServiceCursor.pageSize(size);
        String fingerprint = ServiceCursor.fingerprint("purchased-leads:" + actorUserId + ":" + providerIds);
        Cursor cursor = ServiceCursor.decode(encodedCursor, "NEWEST", fingerprint);
        List<PurchasedLead> rows = repository.purchasedLeads(providerIds, cursor, limit);
        String next = null;
        if (rows.size() > limit) {
            PurchasedLead last = rows.get(limit - 1);
            next = ServiceCursor.encode(new Cursor("NEWEST", fingerprint,
                    last.accessedAt().toString(), null, last.id()));
        }
        Map<UUID, String> names = new HashMap<>();
        return new Page<>(rows.stream().limit(limit).map(lead -> lead.withCustomerName(
                names.computeIfAbsent(lead.customerUserId(), support::displayName))).toList(), next);
    }

    /** Why a new purchase is not possible right now, or null when it is. */
    private String purchaseBlocker(UUID actorUserId, ServiceRequest request, Provider provider) {
        if (actorUserId.equals(request.customerUserId())
                || request.customerUserId().equals(provider.ownerUserId())) {
            return "CUSTOMER_CANNOT_PURCHASE_OWN_LEAD";
        }
        if (!"APPROVED".equals(provider.onboardingStatus())) {
            return "PROVIDER_ONBOARDING_NOT_APPROVED";
        }
        if (!"ACTIVE".equals(provider.status())) {
            return "PROVIDER_NOT_ACTIVE";
        }
        if (!"OPEN".equals(request.status())
                || (request.expiresAt() != null && !request.expiresAt().isAfter(Instant.now()))) {
            return "REQUEST_NOT_OPEN";
        }
        if (!providers.providerOwnsCategory(provider.id(), request.serviceCategoryId())) {
            return "PROVIDER_CATEGORY_MISMATCH";
        }
        if (!providers.servesRequestLocation(provider.id(), request.id())) {
            return "PROVIDER_OUT_OF_SERVICE_AREA";
        }
        if (!repository.hasProviderEngagement(request.id(), provider.id())
                && repository.engagedProviderCount(request.id()) >= properties.maxProvidersPerRequest()) {
            return "SERVICE_PROVIDER_CAPACITY_REACHED";
        }
        return null;
    }

    /**
     * Deducts one lead credit / allowance unit from the provider's billing
     * account. Billing denials (no credits left, or no lead-credit
     * configuration for the account) surface as 402 INSUFFICIENT_LEAD_CREDITS;
     * the surrounding transaction rolls back, so nothing is granted.
     */
    private UUID chargeLead(Provider provider, UUID requestId) {
        try {
            return billing.consume(new ConsumptionCommand(provider.ownerUserId(),
                    provider.ownerUserId() == null ? provider.businessAccountId() : null,
                    LEAD_FEATURE, 1, "SERVICE_REQUEST", requestId,
                    "service-lead-access:" + requestId + ":" + provider.id())).usageRecordId();
        } catch (ResponseStatusException e) {
            if (CREDIT_DENIALS.contains(e.getReason())) {
                throw new ResponseStatusException(HttpStatus.PAYMENT_REQUIRED, "INSUFFICIENT_LEAD_CREDITS");
            }
            throw e;
        }
    }

    private List<UUID> manageableProviderIds(UUID actorUserId, UUID providerId) {
        support.requireActive(actorUserId);
        if (providerId == null) {
            return providers.manageableProviderIds(actorUserId, support.manageableBusinessIds(actorUserId));
        }
        support.requireProviderManager(actorUserId, support.requireProvider(providerId));
        return List.of(providerId);
    }

    public LeadAccess getLead(UUID actorUserId, UUID leadId) {
        LeadAccess lead = repository.findLead(leadId).orElseThrow(() -> notFound("LEAD_ACCESS_NOT_FOUND"));
        ServiceRequest request = support.requireRequest(lead.serviceRequestId());
        if (!actorUserId.equals(request.customerUserId())) {
            support.requireProviderManager(actorUserId, support.requireProvider(lead.serviceProviderId()));
        }
        return withAddress(actorUserId, lead);
    }

    public LeadAccess getRequestLead(UUID actorUserId, UUID requestId, UUID providerId) {
        if (providerId == null) {
            throw badRequest("SERVICE_PROVIDER_REQUIRED");
        }
        ServiceRequest request = support.requireRequestVisible(actorUserId, requestId);
        LeadAccess lead = repository.findLead(requestId, providerId)
                .orElseThrow(() -> notFound("LEAD_ACCESS_NOT_FOUND"));
        if (!actorUserId.equals(request.customerUserId())) {
            support.requireProviderManager(actorUserId, support.requireProvider(providerId));
        }
        return withAddress(actorUserId, lead);
    }

    private LeadAccess withAddress(UUID actorUserId, LeadAccess lead) {
        if (!lead.contactDetailsUnlocked() || !"ACTIVE".equals(lead.status())) {
            return lead;
        }
        return lead.withAddress(repository.requestAddress(lead.serviceRequestId()).orElse(null));
    }

    private void ensureCapacity(UUID requestId, UUID providerId) {
        if (!repository.hasProviderEngagement(requestId, providerId)
                && repository.engagedProviderCount(requestId) >= properties.maxProvidersPerRequest()) {
            throw conflict("SERVICE_PROVIDER_CAPACITY_REACHED");
        }
    }

    private void validateResponse(ServiceRequest request, Provider provider, ResponseInput in) {
        if (!"OPEN".equals(request.status())) {
            throw conflict("REQUEST_NOT_OPEN");
        }
        support.requireApprovedActiveProvider(provider);
        if (request.customerUserId().equals(provider.ownerUserId())) {
            throw conflict("CUSTOMER_CANNOT_RESPOND_TO_OWN_REQUEST");
        }
        if (!providers.providerOwnsCategory(provider.id(), request.serviceCategoryId())) {
            throw conflict("PROVIDER_CATEGORY_MISMATCH");
        }
        if (in == null || !RESPONSE_TYPES.contains(in.responseType())
                || in.message() == null || in.message().isBlank() || in.message().length() > 4000) {
            throw badRequest("INVALID_PROVIDER_RESPONSE");
        }
        if (in.quotedAmount() != null || in.currencyCode() != null) {
            throw badRequest("USE_STRUCTURED_QUOTES");
        }
    }

    private String nextResponse(List<ProviderResponse> rows, int limit, String fingerprint) {
        if (rows.size() <= limit) {
            return null;
        }
        ProviderResponse last = rows.get(limit - 1);
        return ServiceCursor.encode(new Cursor("NEWEST", fingerprint,
                last.createdAt().toString(), null, last.id()));
    }
}
