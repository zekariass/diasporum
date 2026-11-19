package com.diasporum.backend.servicemarketplace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.servicemarketplace.internal.application.ServiceProviderService;
import com.diasporum.backend.servicemarketplace.internal.application.ServiceRequestService;
import com.diasporum.backend.servicemarketplace.internal.application.ServiceResponseService;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.LeadAccess;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.LeadInput;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.LeadQuote;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.Provider;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.ProviderInput;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.RequestInput;
import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.ServiceRequest;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** Positive-price lead billing is isolated from the default free-lead context. */
@SpringBootTest(properties = {
        "diasporum.service-marketplace.lead-price=12.50",
        "diasporum.service-marketplace.lead-currency=EUR"
})
@Testcontainers
class ServiceMarketplacePaidLeadIntegrationTest {
    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @Autowired ServiceProviderService providers;
    @Autowired ServiceRequestService requests;
    @Autowired ServiceResponseService responses;
    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;

    private UUID country;
    private UUID category;
    private UUID customer;
    private UUID providerOwner;

    @BeforeEach
    void setup() {
        jdbc.execute("TRUNCATE service_moderation_actions,service_reports,service_reviews,"
                + "service_lead_access,service_request_responses,service_request_media,service_requests,"
                + "service_provider_services,service_providers,service_category_translations,"
                + "service_categories,notifications,outbox_events,media_processing_jobs,media_objects,"
                + "billing_entitlement_grants,billing_usage_records,billing_subscriptions,"
                + "business_account_audit_events,business_account_members,business_accounts,"
                + "global_user_roles,external_identities,profiles,users,addresses,countries CASCADE");
        jdbc.update("UPDATE billing_plan_entitlements SET enabled=false,quantity_limit=NULL,"
                + "reset_period=NULL WHERE feature_id IN (SELECT id FROM billing_features "
                + "WHERE feature_key IN ('SERVICE_JOB_POST','SERVICE_LEAD_ACCESS'))");
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('Germany','DE','DEU')");
        country = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='DE'", UUID.class);
        jdbc.update("INSERT INTO service_categories(category_key,sort_order) VALUES('PAID_CATEGORY',1)");
        UUID parent = jdbc.queryForObject("SELECT id FROM service_categories WHERE category_key='PAID_CATEGORY'",
                UUID.class);
        jdbc.update("INSERT INTO service_categories(parent_id,category_key,sort_order) VALUES(?,'PAID_SERVICE',1)",
                parent);
        category = jdbc.queryForObject("SELECT id FROM service_categories WHERE category_key='PAID_SERVICE'",
                UUID.class);
        jdbc.update("INSERT INTO service_category_translations(service_category_id,language_id,display_name) "
                + "SELECT ?,id,'Paid test service' FROM languages WHERE language_code='en'", category);
        customer = user("paid-lead-customer");
        providerOwner = user("paid-lead-provider");
    }

    @Test
    void positiveLeadPriceRequiresAndConsumesOneEntitlementPerProviderRequest() {
        Provider provider = approvedProvider(providerOwner);
        entitlement(customer, "SERVICE_JOB_POST", 5);
        ServiceRequest request = openRequest("Paid lead request", null);

        ResponseStatusException denied = assertThrows(ResponseStatusException.class,
                () -> responses.accessLead(providerOwner, request.id(),
                        new LeadInput(provider.id(), true, false)));
        assertEquals(HttpStatus.PAYMENT_REQUIRED, denied.getStatusCode());
        assertEquals("INSUFFICIENT_LEAD_CREDITS", denied.getReason());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM service_lead_access", Integer.class));

        entitlement(providerOwner, "SERVICE_LEAD_ACCESS", 1);
        LeadQuote quote = responses.leadQuote(providerOwner, request.id(), provider.id());
        assertTrue(quote.canPurchase());
        assertEquals("PLAN_ENTITLEMENT", quote.creditSource());
        assertEquals(1L, quote.remainingIncludedLeads());
        var lead = responses.accessLead(providerOwner, request.id(), new LeadInput(provider.id(), true, false));
        assertNotNull(lead.billingUsageRecordId());
        assertEquals(0, new BigDecimal("12.50").compareTo(lead.leadPrice()));
        assertEquals("EUR", lead.leadCurrency());
        var upgraded = responses.accessLead(providerOwner, request.id(),
                new LeadInput(provider.id(), true, true));
        assertEquals(lead.id(), upgraded.id());
        assertEquals(lead.billingUsageRecordId(), upgraded.billingUsageRecordId());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM billing_usage_records "
                + "WHERE user_id=? AND idempotency_key=?", Integer.class, providerOwner,
                "service-lead-access:" + request.id() + ":" + provider.id()));
        assertThrows(DataIntegrityViolationException.class, () -> jdbc.update(
                "UPDATE service_lead_access SET lead_price=0 WHERE id=?", lead.id()));
    }

    @Test
    void prepaidCreditsAreDeductedOnceAndContactDetailsStayProtectedUntilPurchase() {
        Provider provider = approvedProvider(providerOwner);
        entitlement(customer, "SERVICE_JOB_POST", 20);
        ServiceRequest first = openRequest("Fix my sink", privateAddress("Exact private street 7"));
        ServiceRequest second = openRequest("Paint the hallway", null);
        ServiceRequest third = openRequest("Hang shelves", null);
        UUID grant = grantCredits(providerOwner, 2);

        LeadQuote before = responses.leadQuote(providerOwner, first.id(), provider.id());
        assertTrue(before.canPurchase());
        assertEquals("OK", before.reason());
        assertFalse(before.free());
        assertFalse(before.purchased());
        assertEquals(0, new BigDecimal("12.50").compareTo(before.price()));
        assertEquals("EUR", before.currency());
        assertEquals("CREDIT_GRANT", before.creditSource());
        assertEquals(2L, before.availableCredits());
        assertFalse(before.billedToBusiness());
        // Nothing protected is reachable before purchase.
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> responses.getRequestLead(providerOwner, first.id(), provider.id())).getStatusCode());
        assertEquals(0L, used(grant));

        LeadAccess bought = responses.accessLead(providerOwner, first.id(),
                new LeadInput(provider.id(), false, true));
        assertTrue(bought.contactDetailsUnlocked());
        assertEquals("Exact private street 7", bought.contactAddress().addressLine1());
        assertEquals(1L, used(grant));
        // A repeated purchase (double tap, retry after a timeout) returns the same grant for free.
        LeadAccess repeated = responses.accessLead(providerOwner, first.id(),
                new LeadInput(provider.id(), false, true));
        assertEquals(bought.id(), repeated.id());
        LeadAccess withChat = responses.accessLead(providerOwner, first.id(),
                new LeadInput(provider.id(), true, false));
        assertTrue(withChat.chatEnabled());
        assertTrue(withChat.contactDetailsUnlocked());
        assertEquals(1L, used(grant));
        LeadQuote after = responses.leadQuote(providerOwner, first.id(), provider.id());
        assertTrue(after.purchased());
        assertFalse(after.canPurchase());
        assertEquals("ALREADY_PURCHASED", after.reason());
        assertEquals(bought.id(), after.leadAccessId());
        // The purchased state survives a reload: the lead is read back from the database.
        assertEquals("Exact private street 7", responses.getRequestLead(providerOwner, first.id(),
                provider.id()).contactAddress().addressLine1());

        responses.accessLead(providerOwner, second.id(), new LeadInput(provider.id(), true, false));
        assertEquals(2L, used(grant));
        LeadQuote empty = responses.leadQuote(providerOwner, third.id(), provider.id());
        assertFalse(empty.canPurchase());
        assertEquals("INSUFFICIENT_LEAD_CREDITS", empty.reason());

        ResponseStatusException insufficient = assertThrows(ResponseStatusException.class,
                () -> responses.accessLead(providerOwner, third.id(), new LeadInput(provider.id(), true, true)));
        assertEquals(HttpStatus.PAYMENT_REQUIRED, insufficient.getStatusCode());
        assertEquals("INSUFFICIENT_LEAD_CREDITS", insufficient.getReason());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM service_lead_access WHERE service_request_id=?",
                Integer.class, third.id()));
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM billing_usage_records WHERE user_id=?",
                Integer.class, providerOwner));
        assertEquals(2L, used(grant));

        // Topping up lets the provider retry the same lead.
        grantCredits(providerOwner, 5);
        assertEquals(5L, responses.leadQuote(providerOwner, third.id(), provider.id()).availableCredits());
        responses.accessLead(providerOwner, third.id(), new LeadInput(provider.id(), true, true));
        assertEquals(4L, responses.leadQuote(providerOwner, openRequest("Another job", null).id(),
                provider.id()).availableCredits());

        var page = responses.purchasedLeads(providerOwner, null, null, 2);
        assertEquals(2, page.items().size());
        assertNotNull(page.nextCursor());
        assertEquals("Hang shelves", page.items().getFirst().requestTitle());
        assertEquals("Paid test service", page.items().getFirst().categoryDisplayName());
        assertEquals("paid-lead-customer", page.items().getFirst().customerDisplayName());
        var rest = responses.purchasedLeads(providerOwner, provider.id(), page.nextCursor(), 2);
        assertEquals(List.of("Fix my sink"), rest.items().stream().map(l -> l.requestTitle()).toList());
        assertNull(rest.nextCursor());
        UUID outsider = user("paid-lead-outsider");
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> responses.purchasedLeads(outsider, provider.id(), null, 10)).getStatusCode());
        assertTrue(responses.purchasedLeads(outsider, null, null, 10).items().isEmpty());
    }

    @Test
    void closedOrPausedRequestsCannotBeBoughtAndNothingIsDeducted() {
        Provider provider = approvedProvider(providerOwner);
        entitlement(customer, "SERVICE_JOB_POST", 5);
        ServiceRequest request = openRequest("Paused job", null);
        UUID grant = grantCredits(providerOwner, 3);
        requests.pause(customer, request.id());

        LeadQuote quote = responses.leadQuote(providerOwner, request.id(), provider.id());
        assertFalse(quote.canPurchase());
        assertEquals("REQUEST_NOT_OPEN", quote.reason());
        assertEquals(3L, quote.availableCredits());
        ResponseStatusException closed = assertThrows(ResponseStatusException.class,
                () -> responses.accessLead(providerOwner, request.id(), new LeadInput(provider.id(), true, false)));
        assertEquals(HttpStatus.CONFLICT, closed.getStatusCode());
        assertEquals("REQUEST_NOT_OPEN", closed.getReason());
        assertEquals(0L, used(grant));
        // Only the provider's managers may see its purchase terms.
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
                () -> responses.leadQuote(customer, request.id(), provider.id())).getStatusCode());
    }

    @Test
    void concurrentPurchasesNeverOverspendTheCreditBalance() throws Exception {
        Provider provider = approvedProvider(providerOwner);
        entitlement(customer, "SERVICE_JOB_POST", 20);
        ServiceRequest same = openRequest("Concurrent same lead", null);
        UUID grant = grantCredits(providerOwner, 5);

        // Eight simultaneous taps on the same lead: one grant, one credit.
        List<LeadAccess> sameResults = race(8, i -> responses.accessLead(providerOwner, same.id(),
                new LeadInput(provider.id(), true, i % 2 == 0)));
        assertEquals(1, sameResults.stream().map(LeadAccess::id).distinct().count());
        assertEquals(1L, used(grant));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM billing_usage_records WHERE user_id=?",
                Integer.class, providerOwner));

        // Four different leads racing for the remaining... two credits: exactly two succeed.
        jdbc.update("UPDATE billing_entitlement_grants SET quantity_granted=3 WHERE id=?", grant);
        List<ServiceRequest> jobs = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            jobs.add(openRequest("Concurrent job " + i, null));
        }
        List<Object> outcomes = raceOutcomes(4, i -> responses.accessLead(providerOwner, jobs.get(i).id(),
                new LeadInput(provider.id(), true, false)));
        long granted = outcomes.stream().filter(LeadAccess.class::isInstance).count();
        long refused = outcomes.stream().filter(o -> o instanceof ResponseStatusException e
                && "INSUFFICIENT_LEAD_CREDITS".equals(e.getReason())).count();
        assertEquals(2, granted);
        assertEquals(2, refused);
        assertEquals(3L, used(grant));
        assertEquals(3, jdbc.queryForObject("SELECT count(*) FROM service_lead_access", Integer.class));
        assertEquals(3, jdbc.queryForObject("SELECT count(*) FROM billing_usage_records WHERE user_id=? "
                + "AND reversed_at IS NULL", Integer.class, providerOwner));
    }

    // ------------------------------------------------------------------ helpers

    private interface Attempt<T> {
        T run(int index) throws Exception;
    }

    private <T> List<T> race(int threads, Attempt<T> attempt) throws Exception {
        List<T> results = new ArrayList<>();
        for (Object outcome : raceOutcomes(threads, attempt)) {
            if (outcome instanceof Exception e) {
                throw e;
            }
            @SuppressWarnings("unchecked")
            T value = (T) outcome;
            results.add(value);
        }
        return results;
    }

    private List<Object> raceOutcomes(int threads, Attempt<?> attempt) throws InterruptedException {
        CountDownLatch start = new CountDownLatch(1);
        List<Object> outcomes = new ArrayList<>();
        try (var executor = Executors.newFixedThreadPool(threads)) {
            List<Future<Object>> futures = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                int index = i;
                Callable<Object> task = () -> {
                    start.await();
                    return attempt.run(index);
                };
                futures.add(executor.submit(task));
            }
            start.countDown();
            for (Future<Object> future : futures) {
                try {
                    outcomes.add(future.get());
                } catch (ExecutionException e) {
                    outcomes.add(e.getCause());
                }
            }
        }
        return outcomes;
    }

    private Provider approvedProvider(UUID owner) {
        var provider = providers.create(owner, new ProviderInput(null, "Paid lead provider",
                "Paid lead integration provider", 52.52, 13.405, new BigDecimal("50"), List.of(category)));
        jdbc.update("UPDATE service_providers SET onboarding_status='APPROVED',onboarding_reviewed_at=now() "
                + "WHERE id=?", provider.id());
        return provider;
    }

    private ServiceRequest openRequest(String title, UUID addressId) {
        var request = requests.create(customer, new RequestInput(category, country, addressId,
                52.521, 13.41, title, "Request requiring paid lead access", null, null,
                null, null, Instant.now().plus(7, ChronoUnit.DAYS), List.of()));
        return requests.publish(customer, request.id());
    }

    private UUID privateAddress(String line1) {
        UUID addressId = UUID.randomUUID();
        jdbc.update("INSERT INTO addresses(id,country_id,address_line_1,city,owner_user_id,location) "
                + "VALUES(?,?,?,'Berlin',?,ST_SetSRID(ST_MakePoint(13.41,52.521),4326)::geography)",
                addressId, country, line1, customer);
        return addressId;
    }

    private UUID grantCredits(UUID userId, long quantity) {
        return jdbc.queryForObject("INSERT INTO billing_entitlement_grants(feature_id,user_id,source_type,"
                + "quantity_granted) SELECT id,?,'PURCHASE',? FROM billing_features "
                + "WHERE feature_key='SERVICE_LEAD_ACCESS' RETURNING id", UUID.class, userId, quantity);
    }

    private long used(UUID grantId) {
        return jdbc.queryForObject("SELECT quantity_used FROM billing_entitlement_grants WHERE id=?",
                Long.class, grantId);
    }

    private UUID user(String subject) {
        UUID id = IdentityTestSupport.provision(ctx, ISSUER, subject);
        jdbc.update("UPDATE profiles SET username=?,display_name=?,origin_country_id=?,current_country_id=?,"
                + "profile_completed_at=now() WHERE id=?", subject, subject, country, country, id);
        return id;
    }

    private void entitlement(UUID userId, String featureKey, long limit) {
        jdbc.update("UPDATE billing_plan_entitlements SET enabled=true,quantity_limit=?,reset_period='MONTH' "
                + "WHERE plan_id=(SELECT id FROM billing_plans WHERE plan_key='FREE') "
                + "AND feature_id=(SELECT id FROM billing_features WHERE feature_key=?)", limit, featureKey);
        jdbc.update("DELETE FROM billing_subscriptions WHERE user_id=?", userId);
        jdbc.update("INSERT INTO billing_subscriptions(user_id,plan_id,status,current_period_start) "
                + "SELECT ?,id,'ACTIVE',now() FROM billing_plans WHERE plan_key='FREE'", userId);
    }
}
