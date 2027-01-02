package com.diasporum.backend.events;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.events.internal.application.EventService;
import com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService;
import com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.PromoCodeCommand;
import com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.SettingsCommand;
import com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.TicketTypeCommand;
import com.diasporum.backend.events.internal.application.ticketing.OrganiserPayoutService;
import com.diasporum.backend.events.internal.application.ticketing.PayoutAccountService;
import com.diasporum.backend.events.internal.application.ticketing.PayoutAccountService.AccountCommand;
import com.diasporum.backend.events.internal.application.ticketing.TicketCheckInService;
import com.diasporum.backend.events.internal.application.ticketing.TicketCheckInService.Scan;
import com.diasporum.backend.events.internal.application.ticketing.TicketOrderService;
import com.diasporum.backend.events.internal.application.ticketing.TicketOrderService.OrderView;
import com.diasporum.backend.events.internal.application.ticketing.TicketPaymentGateway;
import com.diasporum.backend.events.internal.application.ticketing.TicketRefundService;
import com.diasporum.backend.events.internal.application.ticketing.TicketReservationService;
import com.diasporum.backend.events.internal.application.ticketing.TicketingJobs;
import com.diasporum.backend.events.internal.infrastructure.stripe.StripeWebhookVerifier;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * Event ticketing on real migrated PostgreSQL (V31 schema + V38): oversell race,
 * free and paid checkout, signed webhook dedup, fee models → ledger, refunds →
 * ledger adjustments, payout eligibility and approve→complete, check-in
 * idempotency + offline sync, expiry worker, promo validation, payout account
 * encryption. The Stripe gateway is an in-memory fake; signatures are real HMAC.
 */
@SpringBootTest(properties = {
    "diasporum.events.ticketing.stripe.webhook-secret=" + TicketingIntegrationTest.WEBHOOK_SECRET,
    "diasporum.events.ticketing.payout-data-key=" + TicketingIntegrationTest.PAYOUT_KEY,
    "diasporum.events.ticketing.expiry-interval=PT24H"
})
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class TicketingIntegrationTest {

    static final String WEBHOOK_SECRET = "whsec_test_ticketing";
    static final String PAYOUT_KEY = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";
    private static final String ISSUER = "http://localhost:8081/realms/diasporum";

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @TestConfiguration
    static class FakeGatewayConfig {
        @Bean
        @Primary
        FakeTicketPaymentGateway fakeTicketPaymentGateway() {
            return new FakeTicketPaymentGateway();
        }
    }

    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired EventService events;
    @Autowired com.diasporum.backend.events.EventsApi eventsApi;
    @Autowired CommunityService communities;
    @Autowired EventTicketingSetupService setup;
    @Autowired TicketReservationService reservations;
    @Autowired TicketOrderService orders;
    @Autowired TicketRefundService refunds;
    @Autowired TicketCheckInService checkIns;
    @Autowired PayoutAccountService payoutAccounts;
    @Autowired com.diasporum.backend.events.internal.application.ticketing.TicketOrderDeskService desk;
    @Autowired com.diasporum.backend.events.internal.application.ticketing.EventMoneyService eventMoney;
    @Autowired com.diasporum.backend.events.internal.application.ticketing.EventReportService eventReports;
    @Autowired OrganiserPayoutService payouts;
    @Autowired TicketingJobs jobs;
    @Autowired com.diasporum.backend.events.internal.application.ticketing.TicketSalesReportService salesReport;
    @Autowired TicketPaymentGateway gateway;
    @Autowired com.diasporum.backend.businessaccounts.internal.application.BusinessAccountService businessService;
    @Autowired org.springframework.transaction.PlatformTransactionManager txManager;

    private FakeTicketPaymentGateway fake;
    private UUID dest, community, categoryId;
    private UUID organizer, buyer, buyer2, outsider, admin;
    private UUID eventId;

    @BeforeEach
    void setup() {
        fake = (FakeTicketPaymentGateway) gateway;
        fake.reset();
        jdbc.execute("TRUNCATE ticket_payment_events,ticket_check_ins,ticket_refunds,"
                + "ticket_organiser_ledger,ticket_organiser_payouts,issued_tickets,"
                + "ticket_order_status_history,ticket_order_items,ticket_orders,ticket_reservations,"
                + "event_ticket_promo_codes,event_ticket_types,event_organiser_payout_accounts,"
                + "ticket_fee_configurations,payout_account_field_requirements,notifications,"
                + "event_rsvps,events CASCADE");
        jdbc.update("DELETE FROM global_user_roles");
        for (String t : new String[]{"community_memberships", "external_identities", "profiles",
            "communities", "airports", "countries"}) {
            jdbc.update("DELETE FROM " + t);
        }
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('Ethiopia','ET','ETH'),"
                + "('Germany','DE','DEU')");
        UUID origin = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='ET'", UUID.class);
        dest = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='DE'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('ET in DE','et-in-de',?,?)", origin, dest);
        community = jdbc.queryForObject("SELECT id FROM communities", UUID.class);
        categoryId = jdbc.queryForObject("SELECT id FROM event_categories WHERE"
                + " category_key='WORKSHOP' AND country_id IS NULL", UUID.class);
        organizer = user("tk-organizer");
        buyer = user("tk-buyer");
        buyer2 = user("tk-buyer2");
        outsider = user("tk-outsider");
        admin = user("tk-admin");
        for (UUID u : new UUID[]{organizer, buyer, buyer2, outsider}) {
            jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=? WHERE id=?",
                    origin, dest, u);
        }
        for (UUID u : new UUID[]{organizer, buyer, buyer2}) {
            communities.join(u, community);
        }
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type)"
                + " VALUES(?,'PLATFORM_ADMIN','GLOBAL')", admin);
        // Settlement rule for DE: 10% + €0.50 per ticket, buyer pays, €10 minimum, 3-day delay.
        jdbc.update("INSERT INTO ticket_fee_configurations(country_id,commission_rate_bps,"
                + "fixed_fee_minor,currency_code,fee_model,min_payout_amount,payout_delay_days)"
                + " VALUES(?,1000,50,'EUR','BUYER_PAYS',10.00,3)", dest);
        jdbc.update("INSERT INTO payout_account_field_requirements(country_id,payout_method,"
                + "required_fields,optional_fields,field_patterns) VALUES(?,'BANK_ACCOUNT',"
                + "ARRAY['iban'],ARRAY['swift_code'],'{\"iban\":\"^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$\"}')",
                dest);
        eventId = events.create(organizer, community, "COMMUNITY", null, categoryId, null, "Gala night",
                "Ticketed integration event", "IN_PERSON", inHours(72), inHours(76),
                "Europe/Berlin", "Hall", null, null, null, null, false).event().id();
        setup.updateSettings(organizer, eventId,
                new SettingsCommand(true, "EUR", null, "ORGANISER_DISCRETION", null));
    }

    // =================== buyer screen data ===================

    @Test
    void listAndDetailCarryTicketSummaryAndFreeFilter() throws Exception {
        UUID paid = ticketType("20.00", 10);
        var listed = events.discover(buyer, null, null, null, null, null, null, null, null,
                null, null, 20).items().get(0);
        assertEquals("ET in DE", listed.communityName());
        assertMoney("20.00", listed.tickets().priceFrom());
        assertEquals("EUR", listed.tickets().currencyCode());
        assertFalse(listed.tickets().fewLeft());
        assertNull(listed.tickets().refundUntil());
        assertTrue(events.discover(buyer, null, null, null, null, null, null, null, null,
                null, true, null, 20).items().isEmpty());

        UUID free = ticketType("0", 5);
        assertEquals(1, events.discover(buyer, null, null, null, null, null, null, null, null,
                null, true, null, 20).items().size());
        assertMoney("0", events.detail(buyer, eventId).tickets().priceFrom());

        // A sold-out cheap type no longer sets the "from" price; 3 of 15 left is "few".
        jdbc.update("UPDATE event_ticket_types SET quantity_sold=quantity_total WHERE id=?", free);
        jdbc.update("UPDATE event_ticket_types SET quantity_sold=7 WHERE id=?", paid);
        var after = events.detail(buyer, eventId).tickets();
        assertMoney("20.00", after.priceFrom());
        assertTrue(after.fewLeft());

        mvc.perform(get("/api/v1/events/" + eventId).with(as(buyer)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.communityName").value("ET in DE"))
                .andExpect(jsonPath("$.organizerStats.publishedEvents").value(1))
                .andExpect(jsonPath("$.organizerStats.followed").value(false));
        mvc.perform(get("/api/v1/events/" + eventId).with(as(organizer)))
                .andExpect(jsonPath("$.organizerStats.followed").doesNotExist());
    }

    @Test
    void refundDeadlineFollowsTheCutoffPolicy() {
        ticketType("20.00", 10);
        setup.updateSettings(organizer, eventId,
                new SettingsCommand(true, "EUR", null, "REFUND_UNTIL_CUTOFF", 24));
        var item = events.detail(buyer, eventId);
        assertEquals(item.event().startsAt().minus(24, ChronoUnit.HOURS),
                item.tickets().refundUntil());
    }

    @Test
    void quoteMatchesTheOrderTotalAndHoldsNothing() throws Exception {
        UUID type = ticketType("20.00", 10);
        var quote = orders.quote(eventId, type, 2);
        // 10% + €0.50 per ticket, buyer pays.
        assertMoney("40.00", quote.subtotalAmount());
        assertMoney("5.00", quote.platformFeeAmount());
        assertMoney("45.00", quote.totalAmount());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM ticket_reservations", Integer.class));
        assertMoney("45.00", buy(buyer, type, 2, null).totalAmount());
        mvc.perform(get("/api/v1/events/" + eventId + "/tickets/quote?ticketTypeId=" + type
                        + "&quantity=6").with(as(buyer)))
                .andExpect(status().isBadRequest());
    }

    @Test
    void ticketTypesAndQuoteAreHiddenFromPeopleWhoCannotSeeTheEvent() throws Exception {
        UUID type = ticketType("20.00", 10);
        mvc.perform(get("/api/v1/events/" + eventId + "/ticket-types").with(as(buyer)))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/events/" + eventId + "/ticket-types").with(as(outsider)))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/events/" + eventId + "/tickets/quote?ticketTypeId=" + type
                        + "&quantity=1").with(as(outsider)))
                .andExpect(status().isNotFound());
    }

    @Test
    void attendingCountsEveryTicketAndEachGoingRsvpOnce() throws Exception {
        UUID type = ticketType("0.00", 10);
        OrderView order = buy(buyer, type, 2, null);
        events.setRsvp(buyer, eventId, "GOING");     // already counted by the tickets
        events.setRsvp(buyer2, eventId, "GOING");

        var counts = events.detail(buyer, eventId).counts();
        assertEquals(2, counts.going());
        assertEquals(3, counts.attending());
        assertEquals(3, events.discover(buyer, null, null, null, null, null, null, null, null,
                null, null, 20).items().get(0).counts().attending());
        assertEquals(3, eventsApi.eventSummaries(List.of(eventId)).get(0).attendingCount());
        mvc.perform(get("/api/v1/events/" + eventId).with(as(buyer)))
                .andExpect(jsonPath("$.counts.attending").value(3));

        jdbc.update("UPDATE issued_tickets SET status='CANCELLED' WHERE id=?",
                order.tickets().get(0).id());
        assertEquals(2, events.counts(eventId).attending());
    }

    // =================== helpers ===================

    private UUID user(String sub) {
        return IdentityTestSupport.provision(ctx, ISSUER, sub);
    }

    private static Instant inHours(long h) {
        return Instant.now().plus(h, ChronoUnit.HOURS).truncatedTo(ChronoUnit.MINUTES);
    }

    private RequestPostProcessor as(UUID userId) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(userId, UUID.randomUUID(), userId + "@example.org",
                        List.of()), null, List.of()));
    }

    private UUID ticketType(String price, int quantity) {
        return setup.createTicketType(organizer, eventId, new TicketTypeCommand("Type " + price,
                null, new BigDecimal(price), "EUR", quantity, 5, null, null, null, null)).id();
    }

    private OrderView buy(UUID who, UUID typeId, int qty, String promo) {
        var r = reservations.reserve(who, eventId, typeId, qty);
        return orders.create(who, r.id(), promo, UUID.randomUUID().toString());
    }

    private String webhook(String eventType, String objectId, boolean expectOk) throws Exception {
        String payload = "{\"id\":\"evt_" + UUID.randomUUID() + "\",\"type\":\"" + eventType
                + "\",\"data\":{\"object\":{\"id\":\"" + objectId + "\"}}}";
        return deliver(payload, expectOk);
    }

    private String deliver(String payload, boolean expectOk) throws Exception {
        String sig = StripeWebhookVerifier.signatureHeader(WEBHOOK_SECRET,
                Instant.now().getEpochSecond(), payload);
        var res = mvc.perform(post("/api/v1/webhooks/ticket-payments")
                .contentType(MediaType.APPLICATION_JSON).header("Stripe-Signature", sig)
                .content(payload));
        if (expectOk) {
            res.andExpect(status().isOk());
        }
        return res.andReturn().getResponse().getContentAsString();
    }

    private BigDecimal ledgerSum(String type, String column) {
        return jdbc.queryForObject("SELECT coalesce(sum(" + column + "),0) FROM ticket_organiser_ledger"
                + " WHERE event_id=? AND entry_type=?", BigDecimal.class, eventId, type);
    }

    private BigDecimal balance() {
        return jdbc.queryForObject("SELECT coalesce(sum(credit_amount-debit_amount),0)"
                + " FROM ticket_organiser_ledger WHERE event_id=?", BigDecimal.class, eventId);
    }

    private static void assertMoney(String expected, BigDecimal actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual),
                "expected " + expected + " but was " + actual);
    }

    private static String code(Runnable r) {
        return assertThrows(ResponseStatusException.class, r::run).getReason();
    }

    private OrderView payViaWebhook(OrderView order) throws Exception {
        String pi = jdbc.queryForObject("SELECT payment_provider_id FROM ticket_orders WHERE id=?",
                String.class, order.id());
        fake.setStatus(pi, "succeeded");
        webhook("payment_intent.succeeded", pi, true);
        return orders.order(jdbc.queryForObject("SELECT buyer_user_id FROM ticket_orders WHERE id=?",
                UUID.class, order.id()), order.id());
    }

    // =================== inventory ===================

    @Test
    void concurrentReservesNeverOversellTheLastTicket() throws Exception {
        UUID type = ticketType("15.00", 1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try {
            List<Callable<String>> tasks = List.of(buyer, buyer2).stream()
                    .<Callable<String>>map(u -> () -> {
                        ready.countDown();
                        start.await();
                        try {
                            reservations.reserve(u, eventId, type, 1);
                            return "OK";
                        } catch (ResponseStatusException e) {
                            return e.getReason();
                        }
                    }).toList();
            List<Future<String>> futures = tasks.stream().map(pool::submit).toList();
            assertTrue(ready.await(5, TimeUnit.SECONDS));
            start.countDown();
            List<String> results = futures.stream().map(f -> {
                try {
                    return f.get(10, TimeUnit.SECONDS);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }).sorted().toList();
            assertEquals(List.of("OK", "TICKETS_SOLD_OUT"), results);
        } finally {
            pool.shutdownNow();
        }
        assertEquals(1, jdbc.queryForObject("SELECT quantity_reserved FROM event_ticket_types"
                + " WHERE id=?", Integer.class, type));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM ticket_reservations"
                + " WHERE ticket_type_id=? AND status='ACTIVE'", Integer.class, type));
    }

    @Test
    void organiserSetupIsAuthorizedAndValidated() {
        assertEquals("NOT_EVENT_ORGANIZER", code(() -> setup.createTicketType(buyer, eventId,
                new TicketTypeCommand("X", null, BigDecimal.TEN, "EUR", 5, 2, null, null, null, null))));
        assertEquals("TICKET_CURRENCY_MISMATCH", code(() -> setup.createTicketType(organizer, eventId,
                new TicketTypeCommand("X", null, BigDecimal.TEN, "USD", 5, 2, null, null, null, null))));
        UUID type = ticketType("10.00", 3);
        assertEquals("MAX_PER_ORDER_EXCEEDED", code(() -> reservations.reserve(buyer, eventId, type, 6)));
        reservations.reserve(buyer, eventId, type, 2);
        assertEquals("TICKET_QUANTITY_BELOW_SOLD", code(() -> setup.updateTicketType(organizer,
                eventId, type, new TicketTypeCommand(null, null, null, null, 1, null, null, null,
                        null, null))));
        assertEquals("TICKET_CURRENCY_LOCKED", code(() -> setup.updateSettings(organizer, eventId,
                new SettingsCommand(true, "USD", null, null, null))));
        // outsider cannot even see the community event
        assertEquals("EVENT_NOT_FOUND", code(() -> reservations.reserve(outsider, eventId, type, 1)));
    }

    // =================== checkout ===================

    @Test
    void oneBuyerCannotHoardTicketsWithUnpaidCheckouts() {
        UUID type = ticketType("25.00", 50); // max 5 per order
        buy(buyer, type, 3, null); // unpaid order holding 3
        assertEquals("TICKET_HOLD_LIMIT_REACHED", code(() -> reservations.reserve(buyer, eventId, type, 3)));
        buy(buyer, type, 2, null); // still within one order's worth
        UUID other = ticketType("30.00", 50);
        assertEquals("TOO_MANY_UNPAID_ORDERS", code(() -> reservations.reserve(buyer, eventId, other, 1)));
        // Another buyer is unaffected.
        assertEquals("PAYMENT_PENDING", buy(buyer2, type, 5, null).status());
    }

    @Test
    void paidOrdersAreRoutedByCountryAndASuspendedProviderSellsNothing() {
        UUID paid = ticketType("25.00", 50);
        UUID country = jdbc.queryForObject("SELECT country_id FROM events WHERE id=?", UUID.class, eventId);
        // A country route to a provider without a ticket adapter is skipped; the global route applies.
        jdbc.update("INSERT INTO ticket_payment_routes(country_id,provider_key,priority) VALUES(?,'ARIFPAY',1)",
                country);
        try {
            OrderView order = buy(buyer, paid, 1, null);
            assertEquals("STRIPE", order.paymentProvider());

            jdbc.update("UPDATE payment_providers SET operational_status='SUSPENDED' WHERE provider_key='STRIPE'");
            assertEquals("PAYMENT_PROVIDER_UNAVAILABLE", code(() -> buy(buyer2, paid, 1, null)));
        } finally {
            jdbc.update("UPDATE payment_providers SET operational_status='OPERATIONAL' WHERE provider_key='STRIPE'");
            jdbc.update("DELETE FROM ticket_payment_routes WHERE provider_key='ARIFPAY'");
        }
    }

    @Test
    void onlyAllowListedCurrenciesCanBeChosenForTicketSales() {
        // A fresh event with no currency yet: unverified currencies are refused, listed ones work.
        UUID fresh = jdbc.queryForObject("INSERT INTO events(country_id,community_id,visibility_scope,"
                + "organizer_id,event_category_id,title,description,event_mode,starts_at,timezone,"
                + "location_name,status,owner_user_id,created_by_user_id,published_at)"
                + " SELECT country_id,community_id,visibility_scope,organizer_id,event_category_id,'Currency test',"
                + "description,event_mode,starts_at,timezone,location_name,status,owner_user_id,"
                + "created_by_user_id,published_at FROM events WHERE id=? RETURNING id", UUID.class, eventId);
        for (String unverified : new String[] {"ISK", "UGX", "ETB", "JPY"}) {
            assertEquals("TICKET_CURRENCY_NOT_SUPPORTED", code(() -> setup.updateSettings(organizer, fresh,
                    new SettingsCommand(true, unverified, null, null, null))), unverified);
        }
        assertEquals("CURRENCY_INVALID", code(() -> setup.updateSettings(organizer, fresh,
                new SettingsCommand(true, "XXQ", null, null, null))));
        // Saving it while ticketing is off is refused too, or it could be switched on afterwards.
        assertEquals("TICKET_CURRENCY_NOT_SUPPORTED", code(() -> setup.updateSettings(organizer, fresh,
                new SettingsCommand(false, "ISK", null, null, null))));
        var saved = setup.updateSettings(organizer, fresh, new SettingsCommand(true, "gbp", null, null, null));
        assertEquals("GBP", saved.currencyCode());
        assertEquals(List.of("AUD", "CAD", "EUR", "GBP", "USD"), saved.allowedCurrencies());
        // Turning ticketing off never needs an allowed currency.
        assertEquals(false, setup.updateSettings(organizer, fresh,
                new SettingsCommand(false, null, null, null, null)).ticketed());
    }

    @Test
    void paidCheckoutIsRefusedInACurrencyOutsideTheAllowListButFreeTicketsStillWork() {
        UUID paid = ticketType("25.00", 10);
        UUID free = ticketType("0.00", 10);
        // An event that chose a currency before the list narrowed (or by direct data change).
        jdbc.update("UPDATE events SET ticket_currency_code='ISK' WHERE id=?", eventId);
        assertEquals("TICKET_CURRENCY_NOT_SUPPORTED", code(() -> buy(buyer, paid, 1, null)));
        assertEquals(0, fake.createCalls.get());
        assertEquals("PAID", buy(buyer, free, 1, null).status());
    }

    @Test
    void paidTicketsAreNotSoldInAMarketWithoutFeeConfiguration() {
        jdbc.update("DELETE FROM ticket_fee_configurations");
        UUID paid = ticketType("25.00", 10);
        assertEquals("TICKET_FEES_NOT_CONFIGURED", code(() -> buy(buyer, paid, 1, null)));
        assertEquals(0, fake.createCalls.get());
        // Free tickets do not depend on fee configuration.
        assertEquals("PAID", buy(buyer, ticketType("0.00", 10), 1, null).status());
    }

    @Test
    void adminPublishesAFeeRuleThatReplacesTheMarketsActiveRule() throws Exception {
        jdbc.update("DELETE FROM ticket_fee_configurations");
        UUID paid = ticketType("25.00", 10);
        assertEquals("TICKET_FEES_NOT_CONFIGURED", code(() -> buy(buyer, paid, 1, null)));

        String rule = "{\"countryId\":\"" + dest + "\",\"commissionRateBps\":%d,\"fixedFeeMinor\":0,"
                + "\"currencyCode\":\"eur\",\"feeModel\":\"BUYER_PAYS\",\"payoutDelayDays\":3}";
        // Only platform admins manage fee rules.
        mvc.perform(post("/api/v1/admin/ticketing/fee-rules").with(as(organizer))
                .contentType(MediaType.APPLICATION_JSON).content(rule.formatted(500)))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/ticketing/fee-rules").with(as(admin))
                .contentType(MediaType.APPLICATION_JSON).content(rule.formatted(500)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.countryCode").value("DE"))
                .andExpect(jsonPath("$.currencyCode").value("EUR"))
                .andExpect(jsonPath("$.active").value(true));
        OrderView first = buy(buyer, paid, 1, null);
        assertEquals(0, new BigDecimal("1.25").compareTo(first.platformFeeAmount()));

        // Publishing again for the same scope replaces the rule instead of failing on the unique index.
        mvc.perform(post("/api/v1/admin/ticketing/fee-rules").with(as(admin))
                .contentType(MediaType.APPLICATION_JSON).content(rule.formatted(1000)))
                .andExpect(status().isCreated());
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM ticket_fee_configurations", Integer.class));
        assertEquals(1, jdbc.queryForObject(
                "SELECT count(*) FROM ticket_fee_configurations WHERE is_active", Integer.class));
        assertEquals(1000, jdbc.queryForObject(
                "SELECT commission_rate_bps FROM ticket_fee_configurations WHERE is_active", Integer.class));
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM audit_logs"
                + " WHERE action_key='TICKET_FEE_RULE_PUBLISHED' AND actor_user_id=?", Integer.class, admin));
        mvc.perform(get("/api/v1/admin/ticketing/fee-rules").with(as(admin)).param("includeInactive", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2));

        // Invalid rules are refused with a reason.
        mvc.perform(post("/api/v1/admin/ticketing/fee-rules").with(as(admin))
                .contentType(MediaType.APPLICATION_JSON).content("{\"commissionRateBps\":100,"
                        + "\"fixedFeeMinor\":0,\"currencyCode\":\"EUR\",\"feeModel\":\"SPLIT\","
                        + "\"payoutDelayDays\":3}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("TICKET_FEE_SPLIT_INVALID"));

        // Deactivating the market's only rule stops paid sales there again.
        UUID active = jdbc.queryForObject("SELECT id FROM ticket_fee_configurations WHERE is_active", UUID.class);
        mvc.perform(post("/api/v1/admin/ticketing/fee-rules/{id}/deactivate", active).with(as(admin)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.active").value(false));
        assertEquals("TICKET_FEES_NOT_CONFIGURED", code(() -> buy(buyer2, paid, 1, null)));
    }

    @Test
    void freeTicketsArePaidAndIssuedWithoutPayment() {
        UUID type = ticketType("0.00", 10);
        OrderView order = buy(buyer, type, 2, null);
        assertEquals("PAID", order.status());
        assertMoney("0", order.totalAmount());
        assertEquals(2, order.tickets().size());
        assertEquals(0, fake.createCalls.get());
        assertNull(order.paymentProvider());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM ticket_organiser_ledger",
                Integer.class));
        assertEquals(2, jdbc.queryForObject("SELECT quantity_sold FROM event_ticket_types WHERE id=?",
                Integer.class, type));
        assertEquals(0, jdbc.queryForObject("SELECT quantity_reserved FROM event_ticket_types"
                + " WHERE id=?", Integer.class, type));
        assertEquals("CONFIRMED", jdbc.queryForObject("SELECT status FROM ticket_reservations"
                + " WHERE confirmed_order_id=?", String.class, order.id()));
        order.tickets().forEach(t -> {
            assertTrue(t.ticketCode().startsWith("TK-"));
            assertTrue(t.qrPayload().length() >= 43);
            assertEquals("VALID", t.status());
        });
        assertEquals(2, orders.myTickets(buyer, eventId, "VALID").size());
    }

    @Test
    void orderCreationIsIdempotentPerBuyerKey() {
        UUID type = ticketType("0.00", 10);
        var r = reservations.reserve(buyer, eventId, type, 1);
        OrderView first = orders.create(buyer, r.id(), null, "key-1");
        OrderView again = orders.create(buyer, r.id(), null, "key-1");
        assertEquals(first.id(), again.id());
        var r2 = reservations.reserve(buyer, eventId, ticketType("0.00", 5), 1);
        assertEquals("IDEMPOTENCY_KEY_REUSED", code(() -> orders.create(buyer, r2.id(), null, "key-1")));
        // the same raw key from another buyer is a different namespace
        var r3 = reservations.reserve(buyer2, eventId, type, 1);
        assertTrue(!orders.create(buyer2, r3.id(), null, "key-1").id().equals(first.id()));
    }

    @Test
    void unfinishedCheckoutIsResumable() throws Exception {
        UUID type = ticketType("20.00", 10);

        // Nothing in flight for a buyer who never reserved.
        var empty = reservations.resumeState(buyer, eventId);
        assertNull(empty.reservation());
        assertNull(empty.orderId());

        // A bare hold: resumable, no order yet.
        var r = reservations.reserve(buyer, eventId, type, 2);
        var hold = reservations.resumeState(buyer, eventId);
        assertEquals(r.id(), hold.reservation().id());
        assertNull(hold.orderId());

        // Once the hold becomes an order, resumeState points at that order and
        // orders.resume returns it PAYMENT_PENDING with a client secret — the
        // same intent, not a new one.
        OrderView order = orders.create(buyer, r.id(), null, "resume-key");
        assertEquals("PAYMENT_PENDING", order.status());
        var inCheckout = reservations.resumeState(buyer, eventId);
        assertEquals(order.id(), inCheckout.orderId());
        assertEquals(r.id(), inCheckout.reservation().id());
        OrderView resumed = orders.resume(buyer, order.id());
        assertEquals(order.id(), resumed.id());
        assertEquals("PAYMENT_PENDING", resumed.status());
        assertNotNull(resumed.clientSecret());
        assertEquals(1, fake.createCalls.get());
        assertEquals("ORDER_NOT_FOUND", code(() -> orders.resume(buyer2, order.id())));

        mvc.perform(get("/api/v1/events/{eventId}/tickets/resume", eventId).with(as(buyer)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reservation.id").value(r.id().toString()))
                .andExpect(jsonPath("$.orderId").value(order.id().toString()));

        // After the order expires there is nothing to resume.
        jdbc.update("UPDATE ticket_orders SET expires_at=now()-interval '1 second' WHERE id=?",
                order.id());
        jobs.run();
        var closed = reservations.resumeState(buyer, eventId);
        assertNull(closed.reservation());
        assertNull(closed.orderId());
    }

    @Test
    void paidCheckoutConfirmedBySignedWebhookUnderEachFeeModel() throws Exception {
        UUID type = ticketType("20.00", 50);

        // BUYER_PAYS: fee 10% of 20 + 0.50 = 2.50 per ticket, charged to the buyer.
        OrderView order = buy(buyer, type, 2, null);
        assertEquals("PAYMENT_PENDING", order.status());
        assertNotNull(order.clientSecret());
        assertMoney("40.00", order.subtotalAmount());
        assertMoney("5.00", order.platformFeeAmount());
        assertMoney("45.00", order.totalAmount());
        String pi = jdbc.queryForObject("SELECT payment_provider_id FROM ticket_orders WHERE id=?",
                String.class, order.id());
        assertEquals(4500, fake.retrieve(pi).amountMinor());
        fake.setStatus(pi, "succeeded");
        String payload = "{\"id\":\"evt_paid_1\",\"type\":\"payment_intent.succeeded\","
                + "\"data\":{\"object\":{\"id\":\"" + pi + "\",\"amount\":1}}}";
        assertTrue(deliver(payload, true).contains("PROCESSED"));
        OrderView paid = orders.order(buyer, order.id());
        assertEquals("PAID", paid.status());
        assertEquals(2, paid.tickets().size());
        assertMoney("40.00", ledgerSum("TICKET_SALE", "credit_amount"));
        assertMoney("0", ledgerSum("PLATFORM_FEE", "debit_amount"));
        assertEquals("20.00", jdbc.queryForObject("SELECT unit_price::text FROM ticket_order_items"
                + " WHERE order_id=?", String.class, order.id()));

        // duplicate delivery: IGNORED, nothing posted twice
        assertTrue(deliver(payload, true).contains("IGNORED"));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM ticket_payment_events",
                Integer.class));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM ticket_organiser_ledger"
                + " WHERE entry_type='TICKET_SALE'", Integer.class));
        assertTrue(jdbc.queryForObject("SELECT signature_verified FROM ticket_payment_events",
                Boolean.class));

        // ORGANISER_ABSORBS: buyer pays 40, organiser is debited the 5.00 fee.
        setup.updateSettings(organizer, eventId,
                new SettingsCommand(true, "EUR", "ORGANISER_ABSORBS", null, null));
        OrderView absorbed = buy(buyer2, type, 2, null);
        assertMoney("40.00", absorbed.totalAmount());
        assertMoney("0", absorbed.platformFeeAmount());
        assertEquals("ORGANISER_ABSORBS", absorbed.feePaidBy());
        payViaWebhook(absorbed);
        assertMoney("5.00", ledgerSum("PLATFORM_FEE", "debit_amount"));

        // SPLIT 50/50: 1.25 each per ticket.
        jdbc.update("UPDATE ticket_fee_configurations SET fee_model='SPLIT',organiser_split_bps=5000");
        setup.updateSettings(organizer, eventId, new SettingsCommand(true, "EUR", "SPLIT", null, null));
        OrderView split = buy(buyer, type, 2, null);
        assertMoney("42.50", split.totalAmount());
        assertMoney("2.50", split.platformFeeAmount());
        payViaWebhook(split);
        assertMoney("7.50", ledgerSum("PLATFORM_FEE", "debit_amount"));
        assertMoney("120.00", ledgerSum("TICKET_SALE", "credit_amount"));
        assertMoney("112.50", balance());
    }

    @Test
    void webhookRejectsBadSignaturesAndPersistsNothing() throws Exception {
        String payload = "{\"id\":\"evt_forged\",\"type\":\"payment_intent.succeeded\","
                + "\"data\":{\"object\":{\"id\":\"pi_x\"}}}";
        mvc.perform(post("/api/v1/webhooks/ticket-payments").contentType(MediaType.APPLICATION_JSON)
                .header("Stripe-Signature", "t=" + Instant.now().getEpochSecond() + ",v1=deadbeef")
                .content(payload)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("WEBHOOK_SIGNATURE_INVALID"));
        // valid signature for a different body (tampered payload)
        String sig = StripeWebhookVerifier.signatureHeader(WEBHOOK_SECRET,
                Instant.now().getEpochSecond(), payload);
        mvc.perform(post("/api/v1/webhooks/ticket-payments").contentType(MediaType.APPLICATION_JSON)
                .header("Stripe-Signature", sig).content(payload.replace("pi_x", "pi_y")))
                .andExpect(status().isBadRequest());
        // missing header, and a stale timestamp outside the tolerance
        mvc.perform(post("/api/v1/webhooks/ticket-payments").contentType(MediaType.APPLICATION_JSON)
                .content(payload)).andExpect(status().isBadRequest());
        String stale = StripeWebhookVerifier.signatureHeader(WEBHOOK_SECRET,
                Instant.now().minusSeconds(3600).getEpochSecond(), payload);
        mvc.perform(post("/api/v1/webhooks/ticket-payments").contentType(MediaType.APPLICATION_JSON)
                .header("Stripe-Signature", stale).content(payload)).andExpect(status().isBadRequest());
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM ticket_payment_events",
                Integer.class));
        // a verified but unknown event type is stored and IGNORED
        assertTrue(webhook("customer.created", "cus_1", true).contains("IGNORED"));
        assertEquals("IGNORED", jdbc.queryForObject("SELECT status FROM ticket_payment_events",
                String.class));
    }

    @Test
    void promoCodesAreValidatedAtOrderTime() {
        UUID vip = ticketType("40.00", 20);
        UUID general = ticketType("10.00", 20);
        setup.createPromoCode(organizer, eventId, new PromoCodeCommand("vip50", "PERCENTAGE",
                new BigDecimal("50"), 2, 1, List.of(vip), null, null, null));
        setup.createPromoCode(organizer, eventId, new PromoCodeCommand("LATE", "FIXED_AMOUNT",
                new BigDecimal("5"), null, null, null, Instant.now().minusSeconds(7200),
                Instant.now().minusSeconds(3600), null));

        assertEquals("PROMO_CODE_NOT_APPLICABLE", code(() -> buy(buyer, general, 1, "VIP50")));
        assertEquals("PROMO_CODE_INVALID", code(() -> buy(buyer, vip, 1, "LATE")));
        assertEquals("PROMO_CODE_INVALID", code(() -> buy(buyer, vip, 1, "NOPE")));

        OrderView discounted = buy(buyer, vip, 2, "vip50");
        assertMoney("80.00", discounted.subtotalAmount());
        assertMoney("40.00", discounted.discountAmount());
        // fee on the discounted price: 10% of 20 + 0.50 = 2.50 per ticket
        assertMoney("45.00", discounted.totalAmount());
        assertEquals("PROMO_USER_LIMIT_REACHED", code(() -> buy(buyer, vip, 1, "VIP50")));
        buy(buyer2, vip, 1, "VIP50");
        UUID third = user("tk-third");
        jdbc.update("UPDATE profiles SET current_country_id=? WHERE id=?", dest, third);
        communities.join(third, community);
        assertEquals("PROMO_CODE_EXHAUSTED", code(() -> buy(third, vip, 1, "VIP50")));
        assertEquals(2, jdbc.queryForObject("SELECT used_count FROM event_ticket_promo_codes"
                + " WHERE code='VIP50'", Integer.class));
    }

    @Test
    void aPromoCodeCanLoseItsLimitsAndItsUseIsReportedPerDay() throws Exception {
        UUID vip = ticketType("40.00", 20);
        UUID general = ticketType("10.00", 20);
        Instant until = Instant.now().plusSeconds(7200);
        var half = setup.createPromoCode(organizer, eventId, new PromoCodeCommand("HALF", "PERCENTAGE",
                new BigDecimal("50"), 5, 1, List.of(vip), null, until, null));
        setup.createPromoCode(organizer, eventId, new PromoCodeCommand("UNUSED", "FIXED_AMOUNT",
                new BigDecimal("5"), null, null, null, null, null, null));
        payViaWebhook(buy(buyer, vip, 2, "HALF"));
        payViaWebhook(buy(buyer2, general, 1, null));
        buy(buyer2, vip, 1, "HALF"); // never paid

        var report = eventReports.promoCodes(organizer, eventId, 7, "Europe/London");
        assertEquals("EUR", report.currencyCode());
        assertEquals(2, report.exponent());
        assertEquals(2, report.tickets().total());
        assertEquals(4000, report.moneyOff().total());
        assertEquals(List.of(new com.diasporum.backend.events.internal.application.ticketing.EventReportService
                .PromoCodeUse(half.id(), "HALF", 1, 4000, 4000)), report.codes());
        jdbc.update("UPDATE ticket_orders SET paid_at=now()-interval '10 days' WHERE paid_at IS NOT NULL");
        var later = eventReports.promoCodes(organizer, eventId, 7, "UTC");
        assertEquals(0, later.tickets().total());
        assertEquals(2, later.tickets().previousTotal());
        assertEquals(0, later.codes().get(0).orders());
        assertEquals(4000, later.codes().get(0).sold());
        assertEquals("NOT_EVENT_ORGANIZER", code(() -> eventReports.promoCodes(buyer, eventId, 7, "UTC")));

        // What PATCH leaves out stays; what PUT leaves out goes, but never the code's start or whether it is on.
        var nothing = new PromoCodeCommand(null, null, null, null, null, null, null, null, null);
        setup.updatePromoCode(organizer, eventId, half.id(), new PromoCodeCommand(null, null, null, null, null, null,
                null, null, false));
        var kept = setup.updatePromoCode(organizer, eventId, half.id(), nothing);
        assertEquals(5, kept.maxUses());
        assertEquals(1, kept.maxUsesPerUser());
        assertEquals(List.of(vip), kept.applicableTicketTypeIds());
        assertNotNull(kept.validUntil());
        assertEquals("PROMO_MAX_USES_BELOW_USED", code(() -> setup.replacePromoCode(organizer, eventId, half.id(),
                new PromoCodeCommand(null, null, null, 1, null, null, null, null, null))));
        mvc.perform(put("/api/v1/events/{eventId}/ticketing/promo-codes/{promoId}", eventId, half.id()).with(as(organizer))
                .contentType(MediaType.APPLICATION_JSON).content("{\"discountValue\":25}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.discountValue").value(25))
                .andExpect(jsonPath("$.maxUses").doesNotExist())
                .andExpect(jsonPath("$.maxUsesPerUser").doesNotExist())
                .andExpect(jsonPath("$.applicableTicketTypeIds").doesNotExist())
                .andExpect(jsonPath("$.validUntil").doesNotExist())
                .andExpect(jsonPath("$.validFrom").exists())
                .andExpect(jsonPath("$.active").value(false));
        mvc.perform(get("/api/v1/events/{eventId}/reports/promo-codes", eventId).with(as(organizer)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.codes[0].code").value("HALF"));
    }

    // =================== refunds ===================

    @Test
    void refundsAppendLedgerAdjustmentsAndNeverMutateRows() throws Exception {
        setup.updateSettings(organizer, eventId,
                new SettingsCommand(true, "EUR", "ORGANISER_ABSORBS", null, null));
        UUID type = ticketType("20.00", 10);
        OrderView order = payViaWebhook(buy(buyer, type, 2, null));
        assertEquals("PAID", order.status());
        assertMoney("35.00", balance()); // 40 sale − 5 organiser-borne fee

        UUID first = order.tickets().get(0).id();
        UUID second = order.tickets().get(1).id();
        var requested = refunds.requestByBuyer(buyer, order.id(), List.of(first), "Can't attend");
        assertEquals("PENDING", requested.get(0).status());
        assertMoney("20.00", requested.get(0).refundAmount()); // booking fee not returned to buyer
        assertEquals("REFUND_REQUESTED", orders.order(buyer, order.id()).status());
        assertEquals("NOT_EVENT_FINANCE_MANAGER",
                code(() -> refunds.approve(buyer2, requested.get(0).id())));
        assertEquals("REFUND_ALREADY_REQUESTED",
                code(() -> refunds.requestByBuyer(buyer, order.id(), List.of(first), "again")));

        var processed = refunds.approve(organizer, requested.get(0).id());
        assertEquals("PROCESSED", processed.status());
        assertNotNull(processed.providerRefundId());
        assertMoney("20.00", ledgerSum("REFUND_DEDUCTION", "debit_amount"));
        assertMoney("2.50", ledgerSum("FEE_REFUND", "credit_amount"));
        assertMoney("17.50", balance());
        assertEquals("REFUNDED", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, first));
        assertEquals("PARTIALLY_REFUNDED", orders.order(buyer, order.id()).status());
        assertEquals(1, jdbc.queryForObject("SELECT quantity_sold FROM event_ticket_types WHERE id=?",
                Integer.class, type));

        // organiser-initiated refund that settles asynchronously via refund.updated webhook
        fake.nextRefundStatus = "PENDING";
        var pending = refunds.createByOrganiser(organizer, eventId, order.id(), List.of(second),
                "ORGANISER_INITIATED", "Venue change");
        assertEquals("PROCESSING", pending.get(0).status());
        fake.setRefundStatus(pending.get(0).providerRefundId(), "SUCCEEDED");
        webhook("refund.updated", pending.get(0).providerRefundId(), true);
        assertEquals("PROCESSED", refunds.view(pending.get(0).id()).status());
        webhook("refund.updated", pending.get(0).providerRefundId(), true); // replay: no double post
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM ticket_organiser_ledger"
                + " WHERE entry_type='REFUND_DEDUCTION'", Integer.class));
        assertEquals("REFUNDED", orders.order(buyer, order.id()).status());
        assertMoney("0", balance());

        // the ledger is append-only at the database level
        assertThrows(Exception.class, () -> jdbc.update(
                "UPDATE ticket_organiser_ledger SET credit_amount=credit_amount+1"));
        assertThrows(Exception.class, () -> jdbc.update("DELETE FROM ticket_organiser_ledger"));
    }

    @Test
    void theDashboardShowsOrdersRefundRequestsAndTheMoneyPerDay() throws Exception {
        setup.updateSettings(organizer, eventId,
                new SettingsCommand(true, "EUR", "ORGANISER_ABSORBS", null, null));
        UUID type = ticketType("20.00", 10);
        OrderView two = payViaWebhook(buy(buyer, type, 2, null));
        OrderView one = payViaWebhook(buy(buyer2, type, 1, null));
        buy(buyer2, type, 1, null); // never paid: not an order yet
        refunds.requestByBuyer(buyer, two.id(), null, "Can't attend");

        var page = desk.orders(organizer, eventId, null, 0, 20);
        assertEquals(2, page.total());
        assertEquals(List.of(one.id(), two.id()), page.items().stream().map(o -> o.id()).toList());
        assertEquals(List.of("PENDING", "PENDING"),
                page.items().get(1).tickets().stream().map(t -> t.refundStatus()).toList());
        assertNull(page.items().get(0).tickets().get(0).refundStatus());
        assertMoney("20.00", page.items().get(0).tickets().get(0).amount());
        assertEquals(List.of(one.id()), desk.orders(organizer, eventId, one.orderNumber().toLowerCase(), 0, 20)
                .items().stream().map(o -> o.id()).toList());
        assertEquals(0, desk.orders(organizer, eventId, "%", 0, 20).total());

        // Two tickets handed back together are one request.
        var request = desk.requests(organizer, eventId);
        assertEquals(1, request.size());
        assertEquals(2, request.get(0).refundIds().size());
        assertMoney("40.00", request.get(0).amount());
        assertEquals("Can't attend", request.get(0).reason());
        var daily = eventReports.daily(organizer, null, 7, "UTC");
        assertEquals(1, daily.refundRequests());
        assertEquals(eventId, daily.refundEventId());

        for (UUID id : request.get(0).refundIds()) {
            refunds.approve(organizer, id);
        }
        assertTrue(desk.requests(organizer, eventId).isEmpty());
        assertEquals(0, eventReports.daily(organizer, null, 7, "UTC").refundRequests());
        var report = desk.report(organizer, eventId, 7, "UTC");
        assertEquals("EUR", report.currencyCode());
        assertEquals(4000, report.amount().total());
        assertEquals(2, report.tickets().total());

        var money = eventMoney.events(organizer, null, 0, 10);
        assertEquals(1, money.total());
        assertMoney("17.50", money.items().get(0).payout().ledgerBalance());
        var earned = eventMoney.report(organizer, null, 7, "UTC").currencies();
        assertEquals(1, earned.size());
        assertEquals(1750, earned.get(0).earned().total()); // 60 sold, 40 back, 2.50 fee on the ticket left
        assertEquals(0, earned.get(0).paidOut().total());

        assertEquals("NOT_EVENT_ORGANIZER", code(() -> desk.orders(buyer, eventId, null, 0, 20)));
        assertEquals("NOT_EVENT_ORGANIZER", code(() -> desk.requests(buyer, eventId)));
        assertEquals("NOT_EVENT_ORGANIZER", code(() -> desk.report(buyer, eventId, 7, "UTC")));
        assertEquals(0, eventMoney.events(buyer, null, 0, 10).total());
        assertEquals("NOT_EVENT_FINANCE_MANAGER", code(() -> eventMoney.events(buyer, UUID.randomUUID(), 0, 10)));
        assertEquals("NOT_EVENT_FINANCE_MANAGER", code(() -> eventMoney.report(buyer, UUID.randomUUID(), 7, "UTC")));
    }

    @Test
    void refundPolicyIsEnforcedForBuyers() throws Exception {
        // The event starts in 72h; a 96h cutoff has already passed.
        setup.updateSettings(organizer, eventId, new SettingsCommand(true, "EUR", null,
                "REFUND_UNTIL_CUTOFF", 96));
        UUID type = ticketType("20.00", 10);
        OrderView order = payViaWebhook(buy(buyer, type, 1, null));
        assertEquals("REFUND_WINDOW_CLOSED",
                code(() -> refunds.requestByBuyer(buyer, order.id(), null, "please")));
        // Buyers keep the terms they bought under: the policy cannot change after a sale.
        assertEquals("REFUND_POLICY_LOCKED", code(() -> setup.updateSettings(organizer, eventId,
                new SettingsCommand(true, "EUR", null, "NO_REFUNDS", null))));
        // admin override bypasses the policy and also returns the buyer's booking fee
        var r = refunds.createByAdmin(admin, order.id(), null, "Goodwill");
        assertEquals("PROCESSED", r.get(0).status());
        assertMoney("22.50", r.get(0).refundAmount());
        assertMoney("2.50", r.get(0).platformFeeRefund());
        assertEquals("PLATFORM_ADMIN_REQUIRED",
                code(() -> refunds.createByAdmin(organizer, order.id(), null, "x")));
    }

    @Test
    void cancelledEventRefundsEveryBuyerAndHoldsPayoutsUntilSettled() throws Exception {
        if ("DRAFT".equals(jdbc.queryForObject("SELECT status FROM events WHERE id=?", String.class, eventId))) {
            events.publish(organizer, eventId);
        }
        UUID type = ticketType("20.00", 10);
        OrderView first = payViaWebhook(buy(buyer, type, 2, null));
        OrderView second = payViaWebhook(buy(buyer2, type, 1, null));
        var account = payoutAccounts.create(organizer, new AccountCommand(null, "BANK_ACCOUNT",
                dest, "EUR", "Gala Org", null, "DE89370400440532013000", null,
                Map.of("swift_code", "COBADEFFXXX"), null, null, null, true));

        // Sold tickets: the event can be cancelled, never deleted out from under buyers.
        assertEquals("EVENT_HAS_TICKETS", code(() -> events.delete(organizer, eventId)));

        events.cancel(organizer, eventId, "Venue flooded");
        assertEquals("PAYOUT_BLOCKED_EVENT_CANCELLED",
                code(() -> payouts.request(organizer, eventId, account.id(), "after-cancel")));

        // A buyer asking on a cancelled event is refunded at once, booking fee included.
        var own = refunds.requestByBuyer(buyer2, second.id(), null, null);
        assertEquals(1, own.size());
        assertEquals("EVENT_CANCELLED", own.get(0).refundType());
        assertEquals("PROCESSED", own.get(0).status());
        assertMoney("22.50", own.get(0).refundAmount());

        // The worker refunds everyone else; running it again changes nothing.
        jobs.run();
        jobs.run();
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM issued_tickets WHERE event_id=?"
                + " AND status='VALID'", Integer.class, eventId));
        assertEquals(3, jdbc.queryForObject("SELECT count(*) FROM ticket_refunds"
                + " WHERE refund_type='EVENT_CANCELLED' AND status='PROCESSED'", Integer.class));
        assertEquals("REFUNDED", orders.order(buyer, first.id()).status());

        // Nothing is owed any more, so the cancellation no longer blocks; the empty balance does.
        String reason = code(() -> payouts.request(organizer, eventId, account.id(), "settled"));
        assertNotEquals("PAYOUT_BLOCKED_EVENT_CANCELLED", reason);
    }

    @Test
    void cancellingAnEventPaysBuyersWhoHadAlreadyAskedInFullToo() throws Exception {
        if ("DRAFT".equals(jdbc.queryForObject("SELECT status FROM events WHERE id=?", String.class, eventId))) {
            events.publish(organizer, eventId);
        }
        UUID type = ticketType("20.00", 10);
        OrderView first = payViaWebhook(buy(buyer, type, 2, null));
        OrderView second = payViaWebhook(buy(buyer2, type, 1, null));
        OrderView third = payViaWebhook(buy(buyer2, type, 1, null));
        UUID asked = refunds.requestByBuyer(buyer, first.id(), List.of(first.tickets().get(0).id()), "Ill").get(0).id();
        UUID answered = refunds.requestByBuyer(buyer2, second.id(), null, "Ill").get(0).id();
        assertMoney("20.00", refunds.view(asked).refundAmount());
        events.cancel(organizer, eventId, "Venue flooded");

        // Said yes to, or refunded by hand, after the cancellation: with the booking fee.
        var approved = refunds.approve(organizer, answered);
        assertEquals("PROCESSED", approved.status());
        assertMoney("22.50", approved.refundAmount());
        assertMoney("2.50", approved.platformFeeRefund());
        assertMoney("22.50", refunds.createByOrganiser(organizer, eventId, third.id(), null,
                "ORGANISER_INITIATED", "Cancelled").get(0).refundAmount());

        // Not answered: the worker doesn't wait for the organiser, and pays each ticket once.
        int sent = fake.refundCalls.get();
        jobs.run();
        jobs.run();
        assertEquals(sent + 2, fake.refundCalls.get());
        assertEquals("PROCESSED", refunds.view(asked).status());
        assertMoney("22.50", refunds.view(asked).refundAmount());
        assertEquals("REFUNDED", orders.order(buyer, first.id()).status());
        assertMoney("90.00", jdbc.queryForObject("SELECT sum(refund_amount) FROM ticket_refunds"
                + " WHERE status='PROCESSED'", java.math.BigDecimal.class));
    }

    @Test
    void aRefundTheBankReturnsAfterItWasPaidIsReopenedForAManualPayout() throws Exception {
        UUID type = ticketType("20.00", 10);
        OrderView order = payViaWebhook(buy(buyer, type, 2, null));
        UUID ticket = order.tickets().get(0).id();
        var paid = refunds.createByOrganiser(organizer, eventId, order.id(), List.of(ticket),
                "ORGANISER_INITIATED", "Goodwill").get(0);
        assertEquals("PROCESSED", paid.status());
        var balanceAfterRefund = balance();
        var available = payouts.summary(organizer, eventId).payout().availableBalance();
        int providerRefunds = fake.refundCalls.get();

        fake.setRefundStatus(paid.providerRefundId(), "FAILED");
        webhook("refund.failed", paid.providerRefundId(), true);
        webhook("refund.updated", paid.providerRefundId(), true); // replay changes nothing
        var reopened = refunds.view(paid.id());
        assertEquals("PROCESSING", reopened.status());
        assertNotNull(reopened.providerFailedAt());
        assertEquals("REFUND_REQUESTED", orders.order(buyer, order.id()).status());

        // The organiser was debited once, the ticket stays void, and nothing is held back twice.
        assertMoney(balanceAfterRefund.toPlainString(), balance());
        assertMoney(available.toPlainString(),
                payouts.summary(organizer, eventId).payout().availableBalance());
        assertEquals("REFUNDED", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, ticket));

        // The worker never sends it to the provider again; an admin sees it and pays by hand.
        jdbc.update("UPDATE ticket_refunds SET created_at=now()-interval '1 hour',"
                + "approved_at=now()-interval '1 hour' WHERE id=?", paid.id());
        jobs.run();
        assertEquals(providerRefunds, fake.refundCalls.get());
        assertEquals("PROCESSING", refunds.view(paid.id()).status());
        assertEquals("PLATFORM_ADMIN_REQUIRED",
                code(() -> refunds.completeManually(organizer, paid.id(), "BANK-1")));
        assertEquals(List.of(paid.id()), refunds.awaitingManualPayout(admin).stream()
                .map(r -> r.id()).toList());
        var queued = refunds.manualPayoutQueue(admin).get(0);
        assertEquals(order.orderNumber(), queued.orderNumber());
        assertEquals(eventId, queued.eventId());
        assertNotNull(queued.buyerName());
        assertNotNull(queued.providerFailedAt());
        assertEquals("PLATFORM_ADMIN_REQUIRED", code(() -> refunds.manualPayoutQueue(organizer)));
        var done = refunds.completeManually(admin, paid.id(), "BANK-1");
        assertEquals("PROCESSED", done.status());
        assertEquals("manual:BANK-1", done.providerRefundId());
        assertEquals(paid.processedAt(), done.processedAt());
        assertMoney(balanceAfterRefund.toPlainString(), balance());
        assertEquals("PARTIALLY_REFUNDED", orders.order(buyer, order.id()).status());
        assertTrue(refunds.awaitingManualPayout(admin).isEmpty());
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM notifications WHERE recipient_user_id=?"
                + " AND title LIKE '%was returned'", Integer.class, buyer));
        assertEquals("REFUND_NOT_AWAITING_MANUAL_PAYOUT",
                code(() -> refunds.completeManually(admin, paid.id(), "BANK-2")));
    }

    @Test
    void aRefundApprovedDaysAfterItWasAskedForIsStillResentAfterAnOutage() throws Exception {
        UUID type = ticketType("20.00", 10);
        OrderView order = payViaWebhook(buy(buyer, type, 1, null));
        UUID asked = refunds.requestByBuyer(buyer, order.id(), null, "Can't attend").get(0).id();
        int sent = fake.refundCalls.get();

        // Approved while the provider was down, so it was never given a provider id. A day on, the
        // provider may no longer know the key, and a resend could pay twice: it waits for a person.
        jdbc.update("UPDATE ticket_refunds SET status='PROCESSING',created_at=now()-interval '4 days',"
                + "approved_at=now()-interval '21 hours' WHERE id=?", asked);
        jobs.run();
        assertEquals(sent, fake.refundCalls.get());
        assertEquals("PROCESSING", refunds.view(asked).status());

        // Approved ten minutes ago: sent again, however long ago the buyer asked.
        jdbc.update("UPDATE ticket_refunds SET approved_at=now()-interval '10 minutes' WHERE id=?", asked);
        jobs.run();
        assertEquals(sent + 1, fake.refundCalls.get());
        assertEquals("PROCESSED", refunds.view(asked).status());
    }

    private void disputeWebhook(String type, String disputeId, String paymentIntent, String status)
            throws Exception {
        deliver("{\"id\":\"evt_" + UUID.randomUUID() + "\",\"type\":\"" + type + "\",\"data\":"
                + "{\"object\":{\"id\":\"" + disputeId + "\",\"payment_intent\":\"" + paymentIntent
                + "\",\"amount\":2250,\"currency\":\"eur\",\"reason\":\"fraudulent\","
                + "\"status\":\"" + status + "\"}}}", true);
    }

    @Test
    void chargebackCancelsTicketsDebitsTheOrganiserAndHoldsPayouts() throws Exception {
        UUID type = ticketType("20.00", 10);
        OrderView order = payViaWebhook(buy(buyer, type, 1, null));
        String pi = jdbc.queryForObject("SELECT payment_provider_id FROM ticket_orders WHERE id=?",
                String.class, order.id());
        var account = payoutAccounts.create(organizer, new AccountCommand(null, "BANK_ACCOUNT",
                dest, "EUR", "Gala Org", null, "DE89370400440532013000", null,
                Map.of("swift_code", "COBADEFFXXX"), null, null, null, true));
        moveEventEnd(4);
        BigDecimal before = balance();

        disputeWebhook("charge.dispute.created", "dp_test_1", pi, "needs_response");
        disputeWebhook("charge.dispute.created", "dp_test_1", pi, "needs_response"); // replay
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, order.tickets().get(0).id()));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM ticket_organiser_ledger"
                + " WHERE entry_type='DISPUTE'", Integer.class));
        assertMoney("0", balance());
        assertEquals("PAYOUT_BLOCKED_OPEN_DISPUTE",
                code(() -> payouts.request(organizer, eventId, account.id(), "during-dispute")));

        disputeWebhook("charge.dispute.closed", "dp_test_1", pi, "won");
        assertEquals("VALID", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, order.tickets().get(0).id()));
        assertMoney(before.toPlainString(), balance());
        assertEquals("WON", jdbc.queryForObject("SELECT status FROM ticket_disputes"
                + " WHERE provider_dispute_id='dp_test_1'", String.class));
        jdbc.update("UPDATE ticket_fee_configurations SET min_payout_amount=100");
        assertEquals("PAYOUT_BELOW_MINIMUM",
                code(() -> payouts.request(organizer, eventId, account.id(), "after-dispute-min")));
    }

    // =================== payouts ===================

    @Test
    void payoutEligibilityAndManualLifecycle() throws Exception {
        UUID type = ticketType("20.00", 10);
        payViaWebhook(buy(buyer, type, 2, null)); // BUYER_PAYS → ledger +40.00
        var account = payoutAccounts.create(organizer, new AccountCommand(null, "BANK_ACCOUNT",
                dest, "EUR", "Gala Org", null, "DE89370400440532013000", null,
                Map.of("swift_code", "COBADEFFXXX"), null, null, null, true));

        // event not over yet
        assertEquals("PAYOUT_NOT_YET_ELIGIBLE",
                code(() -> payouts.request(organizer, eventId, account.id(), "p-1")));
        // ended 2 days ago with a 3-day delay: still held
        moveEventEnd(2);
        assertEquals("PAYOUT_NOT_YET_ELIGIBLE",
                code(() -> payouts.request(organizer, eventId, account.id(), "p-1")));
        moveEventEnd(4);
        jdbc.update("UPDATE ticket_fee_configurations SET min_payout_amount=100");
        assertEquals("PAYOUT_BELOW_MINIMUM",
                code(() -> payouts.request(organizer, eventId, account.id(), "p-1")));
        jdbc.update("UPDATE ticket_fee_configurations SET min_payout_amount=10");
        assertEquals("NOT_EVENT_FINANCE_MANAGER",
                code(() -> payouts.request(buyer, eventId, account.id(), "p-x")));

        // two concurrent requests for the same balance: exactly one payout
        ExecutorService pool = Executors.newFixedThreadPool(2);
        List<String> results;
        try {
            List<Future<String>> fs = List.of("p-a", "p-b").stream().map(k -> pool.submit(() -> {
                try {
                    return payouts.request(organizer, eventId, account.id(), k).status();
                } catch (ResponseStatusException e) {
                    return e.getReason();
                }
            })).toList();
            results = fs.stream().map(f -> {
                try {
                    return f.get(15, TimeUnit.SECONDS);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }).sorted().toList();
        } finally {
            pool.shutdownNow();
        }
        assertEquals(List.of("PAYOUT_BELOW_MINIMUM", "PENDING"), results);
        var payout = payouts.eventPayouts(organizer, eventId).get(0);
        assertMoney("40.00", payout.netPayoutAmount());
        assertMoney("40.00", payout.grossRevenue());
        assertEquals("MANUAL", payout.disbursementMethod());
        assertEquals(organizer, payout.requestedByUserId());
        var summary = payouts.summary(organizer, eventId);
        assertMoney("40.00", summary.payout().ledgerBalance());
        assertMoney("40.00", summary.payout().pendingPayouts());
        assertMoney("0", summary.payout().availableBalance());
        // idempotent replay returns the same payout
        String winningKey = jdbc.queryForObject("SELECT idempotency_key FROM ticket_organiser_payouts",
                String.class).split(":", 2)[1];
        assertEquals(payout.id(), payouts.request(organizer, eventId, account.id(), winningKey).id());

        // admin lifecycle; the DB CHECK rejects completion without approval
        assertEquals("PLATFORM_ADMIN_REQUIRED", code(() -> payouts.approve(organizer, payout.id())));
        assertEquals("PAYOUT_STATE_INVALID",
                code(() -> payouts.complete(admin, payout.id(), "TRX-1")));
        assertEquals("PAYOUT_ACCOUNT_NOT_VERIFIED", code(() -> payouts.approve(admin, payout.id())));
        payoutAccounts.adminVerify(admin, account.id(), true, "IBAN checked");
        var approved = payouts.approve(admin, payout.id());
        assertEquals("PROCESSING", approved.status());
        assertEquals(admin, approved.approvedByUserId());
        assertNotNull(approved.approvedAt());
        var done = payouts.complete(admin, payout.id(), "SEPA-REF-123");
        assertEquals("COMPLETED", done.status());
        assertEquals("SEPA-REF-123", done.transferReference());
        assertEquals(admin, done.transferredByUserId());
        assertNotNull(done.completedAt());
        assertMoney("40.00", ledgerSum("PAYOUT", "debit_amount"));
        assertMoney("0", balance());
        assertEquals("PAYOUT_STATE_INVALID", code(() -> payouts.complete(admin, payout.id(), "again")));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM ticket_organiser_ledger"
                + " WHERE entry_type='PAYOUT'", Integer.class));
        assertEquals("PAYOUT_BELOW_MINIMUM",
                code(() -> payouts.request(organizer, eventId, account.id(), "p-2")));
    }

    private void moveEventEnd(int daysAgo) {
        jdbc.update("UPDATE events SET starts_at=now()-make_interval(days=>?)-interval '4 hours',"
                + "ends_at=now()-make_interval(days=>?) WHERE id=?", daysAgo, daysAgo, eventId);
    }

    @Test
    void payoutCompleteRechecksBalanceAndVerification() throws Exception {
        UUID type = ticketType("20.00", 10);
        OrderView order = payViaWebhook(buy(buyer, type, 2, null)); // ledger +40.00
        var account = payoutAccounts.create(organizer, new AccountCommand(null, "BANK_ACCOUNT",
                dest, "EUR", "Gala Org", null, "DE89370400440532013000", null,
                Map.of("swift_code", "COBADEFFXXX"), null, null, null, true));
        moveEventEnd(4);
        jdbc.update("UPDATE ticket_fee_configurations SET min_payout_amount=10");
        payoutAccounts.adminVerify(admin, account.id(), true, "IBAN checked");

        var payout = payouts.request(organizer, eventId, account.id(), "p-stale");
        assertMoney("40.00", payout.netPayoutAmount());
        payouts.approve(admin, payout.id());

        // refund lands between approval and completion: balance 40 → 20 < payout 40
        refunds.createByAdmin(admin, order.id(), List.of(order.tickets().get(0).id()), "late refund");
        assertMoney("20.00", balance());
        assertEquals("PAYOUT_INSUFFICIENT_BALANCE",
                code(() -> payouts.complete(admin, payout.id(), "TRX-1")));

        // release the stale payout; the remaining 20 can be re-requested
        payouts.reject(admin, payout.id(), "superseded", true);
        var fresh = payouts.request(organizer, eventId, account.id(), "p-fresh");
        assertMoney("20.00", fresh.netPayoutAmount());
        payouts.approve(admin, fresh.id());

        // organiser edits the account after approval → verification resets → completion blocked
        payoutAccounts.update(organizer, account.id(), new AccountCommand(null, "BANK_ACCOUNT",
                dest, "EUR", "Gala Org", null, "FR1420041010050500013M02606", null,
                Map.of("swift_code", "COBADEFFXXX"), null, null, null, true));
        assertEquals("PAYOUT_ACCOUNT_NOT_VERIFIED",
                code(() -> payouts.complete(admin, fresh.id(), "TRX-2")));

        // re-verify and the same payout completes
        payoutAccounts.adminVerify(admin, account.id(), true, "re-checked");
        var done = payouts.complete(admin, fresh.id(), "TRX-2");
        assertEquals("COMPLETED", done.status());
        assertMoney("20.00", ledgerSum("PAYOUT", "debit_amount"));
        assertMoney("0", balance());
    }

    @Test
    void payoutAccountsAreValidatedEncryptedAndMasked() {
        assertEquals("PAYOUT_ACCOUNT_FIELDS_INVALID", code(() -> payoutAccounts.create(organizer,
                new AccountCommand(null, "BANK_ACCOUNT", dest, "EUR", "Org", null, null, "12345678",
                        null, null, null, null, false))));
        assertEquals("PAYOUT_ACCOUNT_FIELDS_INVALID", code(() -> payoutAccounts.create(organizer,
                new AccountCommand(null, "BANK_ACCOUNT", dest, "EUR", "Org", null, "not-an-iban",
                        null, null, null, null, null, false))));
        assertEquals("PAYOUT_METHOD_NOT_SUPPORTED_IN_COUNTRY", code(() -> payoutAccounts.create(
                organizer, new AccountCommand(null, "MOBILE_MONEY", dest, "EUR", "Org", null, null,
                        null, null, "M-Pesa", "+254700000000", null, false))));
        var created = payoutAccounts.create(organizer, new AccountCommand(null, "BANK_ACCOUNT", dest,
                "EUR", "Org", null, "DE89370400440532013000", null, Map.of("swift_code", "COBADEFFXXX"),
                null, null, null, true));
        assertEquals("****3000", created.iban());
        assertEquals("****FXXX", created.bankDetails().get("swift_code"));
        assertTrue(created.masked());
        String stored = jdbc.queryForObject("SELECT iban FROM event_organiser_payout_accounts"
                + " WHERE id=?", String.class, created.id());
        assertTrue(stored.startsWith("v1:"));
        assertFalse(stored.contains("3000"));
        String details = jdbc.queryForObject("SELECT bank_details::text FROM"
                + " event_organiser_payout_accounts WHERE id=?", String.class, created.id());
        assertFalse(details.contains("COBADEFF"));
        assertEquals("DE89370400440532013000", payoutAccounts.adminView(admin, created.id()).iban());
        assertEquals("PLATFORM_ADMIN_REQUIRED",
                code(() -> payoutAccounts.adminView(organizer, created.id())));
        assertEquals("PAYOUT_ACCOUNT_NOT_FOUND", code(() -> payoutAccounts.update(buyer, created.id(),
                new AccountCommand(null, "OTHER", dest, "EUR", "x", null, null, null, null, null,
                        null, Map.of("k", "v"), false))));
    }

    // =================== check-in ===================

    @Test
    void ticketWithARefundInProgressCannotBeCheckedIn() throws Exception {
        UUID type = ticketType("20.00", 10);
        OrderView order = payViaWebhook(buy(buyer, type, 1, null));
        var ticket = order.tickets().get(0);
        var requested = refunds.requestByBuyer(buyer, order.id(), null, "Can't attend");
        assertEquals("PENDING", requested.get(0).status());

        var blocked = checkIns.checkIn(organizer, new Scan(ticket.qrPayload(), null, eventId, "door-1",
                null, null, null, null));
        assertEquals("REFUND_PENDING", blocked.scanResult());
        assertEquals("VALID", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, ticket.id()));

        jdbc.update("UPDATE ticket_orders SET paid_at=now()-interval '3 days' WHERE id=?", order.id());
        refunds.reject(organizer, requested.get(0).id(), "Policy");
        // Paid once, three days ago: saying no to a refund doesn't make it a sale of today.
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM ticket_orders WHERE id=?"
                + " AND status='PAID' AND paid_at<now()-interval '2 days'", Integer.class, order.id()));
        assertEquals("VALID", checkIns.checkIn(organizer, new Scan(ticket.qrPayload(), null, eventId,
                "door-1", null, null, null, null)).scanResult());
    }

    @Test
    void checkInIsIdempotentAndEveryScanIsLogged() {
        UUID type = ticketType("0.00", 10);
        OrderView order = buy(buyer, type, 3, null);
        var t1 = order.tickets().get(0);
        var r1 = checkIns.checkIn(organizer, new Scan(t1.qrPayload(), null, eventId, "door-1",
                null, null, null, null));
        assertEquals("VALID", r1.scanResult());
        var again = checkIns.checkIn(organizer, new Scan(null, t1.ticketCode(), eventId, "door-2",
                null, null, null, null));
        assertEquals("ALREADY_CHECKED_IN", again.scanResult());
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM ticket_check_ins"
                + " WHERE issued_ticket_id=?", Integer.class, t1.id()));
        // Someone who may not scan this event gets the same answer as for a code that does not exist.
        var refused = checkIns.checkIn(buyer,
                new Scan(order.tickets().get(1).qrPayload(), null, null, null, null, null, null, null));
        assertEquals("INVALID", refused.scanResult());
        assertFalse(refused.logged());
        assertNull(refused.ticketId());
        assertEquals("NOT_EVENT_ORGANIZER", code(() -> checkIns.checkIn(buyer,
                new Scan(order.tickets().get(1).qrPayload(), null, eventId, null, null, null, null, null))));
        var unknown = checkIns.checkIn(organizer, new Scan("not-a-real-payload-xxxxxxxx", null,
                eventId, null, null, null, null, null));
        assertEquals("INVALID", unknown.scanResult());
        assertFalse(unknown.logged());

        // offline batch arrives out of order: the earliest device scan wins
        var t2 = order.tickets().get(1);
        Instant early = Instant.now().minusSeconds(600).truncatedTo(ChronoUnit.SECONDS);
        Instant late = early.plusSeconds(120);
        var synced = checkIns.syncOffline(organizer, List.of(
                new Scan(t2.qrPayload(), null, eventId, "door-3", null, null, late, null),
                new Scan(t2.qrPayload(), null, eventId, "door-4", null, null, early, null)));
        assertEquals(List.of("VALID", "ALREADY_CHECKED_IN"),
                synced.stream().map(s -> s.scanResult()).toList());
        assertEquals(early, synced.get(0).checkedInAt());
        assertEquals(2, jdbc.queryForObject("SELECT count(*) FROM ticket_check_ins WHERE"
                + " issued_ticket_id=? AND is_offline_scan AND synced_at IS NOT NULL", Integer.class,
                t2.id()));
    }

    @Test
    void checkInHttpReturnsLoggedResultNotError() throws Exception {
        UUID type = ticketType("0.00", 5);
        var ticket = buy(buyer, type, 1, null).tickets().get(0);
        String body = "{\"qrPayload\":\"" + ticket.qrPayload() + "\"}";
        mvc.perform(post("/api/v1/tickets/check-in").with(as(organizer))
                .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andExpect(jsonPath("$.scanResult").value("VALID"));
        mvc.perform(post("/api/v1/tickets/check-in").with(as(organizer))
                .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.scanResult").value("ALREADY_CHECKED_IN"));
    }

    // =================== expiry worker ===================

    @Test
    void expiryWorkerReleasesHoldsExpiresOrdersAndReconcilesPayments() {
        UUID type = ticketType("20.00", 10);
        // 1. abandoned reservation
        var hold = reservations.reserve(buyer2, eventId, type, 3);
        jdbc.update("UPDATE ticket_reservations SET created_at=now()-interval '1 hour',"
                + "expires_at=now()-interval '1 minute' WHERE id=?", hold.id());
        // 2. unpaid order past its window (intent never paid) with a promo use
        setup.createPromoCode(organizer, eventId, new PromoCodeCommand("TEN", "PERCENTAGE",
                BigDecimal.TEN, 5, null, null, null, null, null));
        OrderView unpaid = buy(buyer, type, 2, "TEN");
        // 3. order whose payment succeeded but whose webhook never arrived
        OrderView missedWebhook = buy(buyer, ticketType("5.00", 5), 1, null);
        String paidPi = jdbc.queryForObject("SELECT payment_provider_id FROM ticket_orders WHERE id=?",
                String.class, missedWebhook.id());
        fake.setStatus(paidPi, "succeeded");
        for (UUID id : List.of(unpaid.id(), missedWebhook.id())) {
            jdbc.update("UPDATE ticket_orders SET expires_at=now()-interval '1 minute' WHERE id=?", id);
            jdbc.update("UPDATE ticket_reservations SET created_at=now()-interval '1 hour',"
                    + "expires_at=now()-interval '1 minute' WHERE id=(SELECT reservation_id"
                    + " FROM ticket_orders WHERE id=?)", id);
        }
        assertEquals(5, jdbc.queryForObject("SELECT quantity_reserved FROM event_ticket_types"
                + " WHERE id=?", Integer.class, type));

        var run = jobs.run();
        assertEquals(1, run.reservationsReleased());
        assertEquals(1, run.ordersExpired());
        assertEquals(1, run.ordersConfirmed());
        assertEquals("RELEASED", jdbc.queryForObject("SELECT status FROM ticket_reservations"
                + " WHERE id=?", String.class, hold.id()));
        assertEquals("EXPIRED", orders.order(buyer, unpaid.id()).status());
        String unpaidPi = jdbc.queryForObject("SELECT payment_provider_id FROM ticket_orders"
                + " WHERE id=?", String.class, unpaid.id());
        assertEquals("canceled", fake.retrieve(unpaidPi).status());
        assertEquals("PAID", orders.order(buyer, missedWebhook.id()).status());
        assertEquals(0, jdbc.queryForObject("SELECT quantity_reserved FROM event_ticket_types"
                + " WHERE id=?", Integer.class, type));
        assertEquals(0, jdbc.queryForObject("SELECT used_count FROM event_ticket_promo_codes"
                + " WHERE code='TEN'", Integer.class));

        // idempotent re-run
        var second = jobs.run();
        assertEquals(0, second.reservationsReleased() + second.ordersExpired() + second.ordersConfirmed());
        assertEquals(0, jdbc.queryForObject("SELECT quantity_reserved FROM event_ticket_types"
                + " WHERE id=?", Integer.class, type));

        // a payment landing after expiry is refunded, never fulfilled
        fake.setStatus(unpaidPi, "succeeded");
        assertEquals("LATE_PAYMENT_REFUND_QUEUED", lateWebhookOutcome(unpaidPi));
        assertEquals("EXPIRED", orders.order(buyer, unpaid.id()).status());
        jdbc.update("UPDATE ticket_refunds SET approved_at=now()-interval '5 minutes'");
        jobs.run();
        assertEquals("PROCESSED", jdbc.queryForObject("SELECT status FROM ticket_refunds"
                + " WHERE order_id=?", String.class, unpaid.id()));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM issued_tickets t JOIN"
                + " ticket_order_items i ON i.id=t.order_item_id WHERE i.order_id=?", Integer.class,
                unpaid.id()));
    }


    // =================== review 2026-12: ticketing hardening ===================

    @Test
    void membersOfASuspendedBusinessLoseTicketingRights() {
        var account = businessService.create(organizer, "Gala Workspace");
        UUID editor = buyer;
        jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,role_key,"
                + "invited_by_user_id,updated_by_user_id,accepted_at) VALUES(?,?,'EDITOR',?,?,now())",
                account.id(), editor, organizer, organizer);
        UUID bizEvent = events.create(organizer, community, "COMMUNITY", null, categoryId, null,
                "Business gala", "Body", "IN_PERSON", inHours(72), inHours(76), "Europe/Berlin",
                "Hall", null, null, null, account.id(), false).event().id();
        setup.updateSettings(organizer, bizEvent,
                new SettingsCommand(true, "EUR", null, "ORGANISER_DISCRETION", null));
        // An editor runs the event but does not own its refund terms (they are finance).
        assertEquals("NOT_EVENT_FINANCE_MANAGER", code(() -> setup.updateSettings(editor, bizEvent,
                new SettingsCommand(true, "EUR", null, "NO_REFUNDS", null))));
        setup.updateSettings(editor, bizEvent,
                new SettingsCommand(true, "EUR", null, "ORGANISER_DISCRETION", null));
        AccountCommand bank = new AccountCommand(account.id(), "BANK_ACCOUNT", dest, "EUR", "Gala Org",
                null, "DE89370400440532013000", null, Map.of("swift_code", "COBADEFFXXX"), null, null,
                null, true);
        var payoutAccount = payoutAccounts.create(organizer, bank);

        jdbc.update("UPDATE business_accounts SET status='SUSPENDED',updated_by_user_id=? WHERE id=?",
                organizer, account.id());
        assertEquals("NOT_EVENT_ORGANIZER", code(() -> setup.createTicketType(organizer, bizEvent,
                new TicketTypeCommand("X", null, BigDecimal.TEN, "EUR", 5, 2, null, null, null, null))));
        assertEquals("NOT_EVENT_ORGANIZER", code(() -> setup.updateSettings(organizer, bizEvent,
                new SettingsCommand(true, "EUR", null, "ORGANISER_DISCRETION", null))));
        assertEquals("BUSINESS_FINANCE_ROLE_REQUIRED",
                code(() -> payoutAccounts.update(organizer, payoutAccount.id(), bank)));
        assertEquals("NOT_EVENT_FINANCE_MANAGER",
                code(() -> payouts.request(organizer, bizEvent, payoutAccount.id(), "k-suspended")));
        assertEquals("NOT_EVENT_ORGANIZER", code(() -> checkIns.checkIn(organizer,
                new Scan("some-code-xxxxxxxxxxxx", null, bizEvent, null, null, null, null, null))));
    }

    @Test
    void aScanThatWinsTheTicketLockStopsARefundFromStarting() throws Exception {
        UUID type = ticketType("20.00", 10);
        OrderView order = payViaWebhook(buy(buyer, type, 1, null));
        UUID ticketId = order.tickets().get(0).id();
        var tx = new org.springframework.transaction.support.TransactionTemplate(txManager);
        ExecutorService pool = Executors.newSingleThreadExecutor();
        java.util.concurrent.atomic.AtomicReference<Future<String>> refund =
                new java.util.concurrent.atomic.AtomicReference<>();
        try {
            tx.executeWithoutResult(s -> {
                // The scan is mid-flight: the ticket row is locked and about to be CHECKED_IN.
                jdbc.update("UPDATE issued_tickets SET status='CHECKED_IN',checked_in_at=now()"
                        + " WHERE id=?", ticketId);
                refund.set(pool.submit(() -> {
                    try {
                        refunds.requestByBuyer(buyer, order.id(), List.of(ticketId), "Changed my mind");
                        return "REFUND_CREATED";
                    } catch (ResponseStatusException e) {
                        return e.getReason();
                    }
                }));
                try {
                    Thread.sleep(800);
                } catch (InterruptedException e) {
                    throw new IllegalStateException(e);
                }
                assertFalse(refund.get().isDone(), "the refund waits for the scan");
            });
            assertEquals("TICKET_NOT_REFUNDABLE", refund.get().get(15, TimeUnit.SECONDS));
        } finally {
            pool.shutdownNow();
        }
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM ticket_refunds", Integer.class));
        assertEquals("CHECKED_IN", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, ticketId));
    }

    @Test
    void scansNeverRevealWhichCodesExistAndScopeTheLookupToTheEvent() {
        UUID mine = ticketType("0.00", 10);
        // Another organiser's event with a ticket of its own.
        UUID organizer2 = user("tk-organizer2");
        jdbc.update("UPDATE profiles SET origin_country_id=(SELECT id FROM countries WHERE iso2='ET'),"
                + "current_country_id=? WHERE id=?", dest, organizer2);
        communities.join(organizer2, community);
        UUID other = events.create(organizer2, community, "COMMUNITY", null, categoryId, null,
                "Other night", "Body", "IN_PERSON", inHours(72), inHours(76), "Europe/Berlin",
                "Hall", null, null, null, null, false).event().id();
        setup.updateSettings(organizer2, other,
                new SettingsCommand(true, "EUR", null, "ORGANISER_DISCRETION", null));
        UUID otherType = setup.createTicketType(organizer2, other, new TicketTypeCommand("Free", null,
                BigDecimal.ZERO, "EUR", 5, 5, null, null, null, null)).id();
        var foreign = orders.create(buyer, reservations.reserve(buyer, other, otherType, 1).id(), null,
                UUID.randomUUID().toString()).tickets().get(0);

        // Neither a scan naming my event nor one naming none can tell a foreign code from a made-up one.
        for (UUID named : new UUID[]{eventId, null}) {
            var foreignScan = checkIns.checkIn(organizer, new Scan(foreign.qrPayload(), null, named,
                    null, null, null, null, null));
            var unknownScan = checkIns.checkIn(organizer, new Scan("zzzz-not-a-code-zzzzzzzz", null,
                    named, null, null, null, null, null));
            assertEquals(unknownScan.scanResult(), foreignScan.scanResult());
            assertEquals("INVALID", foreignScan.scanResult());
            assertEquals(unknownScan.logged(), foreignScan.logged());
            assertNull(foreignScan.ticketId());
            assertNull(foreignScan.ticketCode());
        }
        assertEquals("VALID", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, foreign.id()));
        assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM ticket_check_ins", Integer.class));
        // The foreign organiser still scans their own ticket (also by its short code).
        assertEquals("VALID", checkIns.checkIn(organizer2, new Scan(null, foreign.ticketCode(), other,
                null, null, null, null, null)).scanResult());
    }

    @Test
    void anOfflineBatchSentAgainAnswersWithTheOriginalResultsAndLogsNothingTwice() {
        UUID type = ticketType("0.00", 10);
        OrderView order = buy(buyer, type, 2, null);
        var t1 = order.tickets().get(0);
        var t2 = order.tickets().get(1);
        Instant at = Instant.now().minusSeconds(300).truncatedTo(ChronoUnit.MILLIS);
        List<Scan> batch = List.of(
                new Scan(t1.qrPayload(), null, eventId, "door-7", null, null, at, null),
                new Scan(t1.qrPayload(), null, eventId, "door-8", null, null, at.plusSeconds(5), null),
                new Scan("   ", null, eventId, "door-7", null, null, at, null),
                new Scan(t2.qrPayload(), null, eventId, "door-7", null, null,
                        Instant.now().plusSeconds(3600), null));
        var first = checkIns.syncOffline(organizer, batch);
        // applied in device-time order: the unreadable scan carries the first scan's time
        assertEquals(List.of("VALID", "INVALID", "ALREADY_CHECKED_IN", "VALID"),
                first.stream().map(r -> r.scanResult()).toList());
        // A device clock running ahead never dates a check-in in the future.
        assertFalse(first.get(3).checkedInAt().isAfter(Instant.now().plusSeconds(5)));
        assertEquals("INVALID", first.get(1).scanResult());
        assertFalse(first.get(1).logged());
        int logged = jdbc.queryForObject("SELECT count(*) FROM ticket_check_ins", Integer.class);

        // The response was lost, so the device sends the same batch again.
        var again = checkIns.syncOffline(organizer, batch);
        assertEquals(first.stream().map(r -> r.scanResult()).toList(),
                again.stream().map(r -> r.scanResult()).toList());
        assertEquals(logged, jdbc.queryForObject("SELECT count(*) FROM ticket_check_ins", Integer.class));
        assertEquals("CHECKED_IN", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, t1.id()));
    }

    @Test
    void aChargebackTakesBackOnlyWhatARefundedOrderStillHolds() throws Exception {
        UUID type = ticketType("20.00", 10);
        OrderView order = payViaWebhook(buy(buyer, type, 2, null)); // ledger +40.00
        String pi = jdbc.queryForObject("SELECT payment_provider_id FROM ticket_orders WHERE id=?",
                String.class, order.id());
        UUID first = order.tickets().get(0).id();
        UUID second = order.tickets().get(1).id();
        var firstRefund = refunds.requestByBuyer(buyer, order.id(), List.of(first), "Can't attend");
        refunds.approve(organizer, firstRefund.get(0).id());
        assertMoney("20.00", balance());
        var pending = refunds.requestByBuyer(buyer, order.id(), List.of(second), "Me neither");
        assertEquals("REFUND_REQUESTED", orders.order(buyer, order.id()).status());

        disputeWebhook("charge.dispute.created", "dp_partial", pi, "needs_response");
        // Only the 20.00 the order still holds for the organiser is taken back, not the whole 40.00.
        assertMoney("20.00", ledgerSum("DISPUTE", "debit_amount"));
        assertMoney("0", balance());
        // The refund that never left is closed: the buyer took the money back through the bank.
        assertEquals("REJECTED", refunds.view(pending.get(0).id()).status());
        assertEquals("PARTIALLY_REFUNDED", orders.order(buyer, order.id()).status());
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, second));

        disputeWebhook("charge.dispute.closed", "dp_partial", pi, "won");
        assertMoney("20.00", balance());
        assertEquals("VALID", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, second));
        assertEquals("REFUNDED", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, first));
    }

    @Test
    void refundTermsLockWhileAnyCheckoutIsOpenAndFreeTicketsCanAlwaysBeHandedBack() {
        setup.updateSettings(organizer, eventId,
                new SettingsCommand(true, "EUR", null, "NO_REFUNDS", null));
        UUID paid = ticketType("20.00", 10);
        // A checkout in flight already counts as buying under the current terms.
        buy(buyer, paid, 1, null);
        assertEquals("REFUND_POLICY_LOCKED", code(() -> setup.updateSettings(organizer, eventId,
                new SettingsCommand(true, "EUR", null, "REFUND_UNTIL_EVENT", null))));

        // A free ticket has no money to protect: it can go back whatever the policy says.
        UUID free = ticketType("0.00", 10);
        OrderView order = buy(buyer2, free, 2, null);
        assertEquals(2, jdbc.queryForObject("SELECT quantity_sold FROM event_ticket_types WHERE id=?",
                Integer.class, free));
        var back = refunds.requestByBuyer(buyer2, order.id(), List.of(order.tickets().get(0).id()),
                "Plans changed");
        assertEquals(0, back.size()); // nothing to refund: the ticket is released directly
        assertEquals(1, jdbc.queryForObject("SELECT quantity_sold FROM event_ticket_types WHERE id=?",
                Integer.class, free));
        assertEquals("CANCELLED", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?",
                String.class, order.tickets().get(0).id()));
        assertEquals("PARTIALLY_REFUNDED", orders.order(buyer2, order.id()).status());
        var view = orders.order(buyer2, order.id());
        assertEquals(Boolean.TRUE, view.refundRequestable());
    }

    @Test
    void oneAccountCannotTakeMoreFreeTicketsThanOneOrderAllowsAndNothingSellsAfterTheEvent() {
        UUID free = ticketType("0.00", 50); // max 5 per order
        buy(buyer, free, 3, null);
        buy(buyer, free, 2, null);
        assertEquals("FREE_TICKET_LIMIT_REACHED", code(() -> reservations.reserve(buyer, eventId, free, 1)));
        assertEquals("PAID", orders.myOrders(buyer, null, 5).items().get(0).status());
        // Someone else is unaffected.
        assertEquals("PAID", buy(buyer2, free, 5, null).status());

        UUID paid = ticketType("20.00", 10);
        jdbc.update("UPDATE events SET starts_at=now()-interval '30 hours',ends_at=now()-interval '2 hours'"
                + " WHERE id=?", eventId);
        assertEquals("EVENT_ENDED", code(() -> reservations.reserve(buyer2, eventId, paid, 1)));
        assertEquals("EVENT_ENDED", code(() -> orders.quote(eventId, paid, 1)));
    }

    @Test
    void quoteShowsAPromoDiscountWithoutUsingTheCodeAndTheOrderViewsSayWhatToDoNext() {
        UUID vip = ticketType("40.00", 20);
        setup.createPromoCode(organizer, eventId, new PromoCodeCommand("HALF", "PERCENTAGE",
                new BigDecimal("50"), 1, 1, List.of(vip), null, null, null));
        setup.updateSettings(organizer, eventId,
                new SettingsCommand(true, "EUR", null, "REFUND_UNTIL_CUTOFF", 24));

        var plain = orders.quote(buyer, eventId, vip, 2, null);
        assertMoney("0", plain.discountAmount());
        assertNull(plain.promoCode());
        assertEquals("REFUND_UNTIL_CUTOFF", plain.refundPolicy());
        assertEquals(plain.refundableUntil(), events.detail(buyer, eventId).tickets().refundUntil());
        assertEquals(20, plain.available());

        var quote = orders.quote(buyer, eventId, vip, 2, "half");
        assertEquals("HALF", quote.promoCode());
        assertMoney("80.00", quote.subtotalAmount());
        assertMoney("40.00", quote.discountAmount());
        // fee on the discounted price: 10% of 20 + 0.50 per ticket = 2.50 → 45.00 in all
        assertMoney("45.00", quote.totalAmount());
        assertEquals("PROMO_CODE_INVALID", code(() -> orders.quote(buyer, eventId, vip, 2, "nope")));
        assertEquals(0, jdbc.queryForObject("SELECT used_count FROM event_ticket_promo_codes", Integer.class));
        OrderView order = buy(buyer, vip, 2, "HALF");
        assertMoney(quote.totalAmount().toPlainString(), order.totalAmount());
        // used up now: the quote says so before the buyer holds anything
        assertEquals("PROMO_CODE_EXHAUSTED", code(() -> orders.quote(buyer2, eventId, vip, 1, "HALF")));

        assertEquals("PAY", order.nextAction());
        assertNull(order.buyerName());
        assertNull(order.refundRequestable()); // only on the single-order view
        assertEquals("PAY", orders.myOrders(buyer, null, 5).items().get(0).nextAction());
        var detail = orders.order(buyer, order.id());
        assertEquals("PAY", detail.nextAction());
        assertEquals(Boolean.FALSE, detail.refundRequestable()); // unpaid

        try {
            OrderView paid = payViaWebhook(order);
            assertEquals("VIEW_TICKETS", paid.nextAction());
            assertEquals(Boolean.TRUE, paid.refundRequestable());
            assertEquals("REFUND_UNTIL_CUTOFF", paid.refundPolicy());
            assertNotNull(paid.refundableUntil());
            var requested = refunds.requestByBuyer(buyer, paid.id(),
                    List.of(paid.tickets().get(0).id()), "Plans changed");
            assertEquals("AWAIT_REFUND", orders.order(buyer, paid.id()).nextAction());
            // the other ticket of the order can still be handed back
            assertEquals(Boolean.TRUE, orders.order(buyer, paid.id()).refundRequestable());
            refunds.reject(organizer, requested.get(0).id(), "No");
            assertEquals("VIEW_TICKETS", orders.order(buyer, paid.id()).nextAction());
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        // The organiser's list names the buyer (display name), the buyer's own list does not.
        var organiserPage = orders.eventOrders(organizer, eventId, null, 10);
        assertNotNull(organiserPage.items().get(0).buyerName());
        assertNull(orders.myOrders(buyer, null, 5).items().get(0).buyerName());
    }

    @Test
    void salesBreakdownCountsEachTypeAndDay() throws Exception {
        UUID vip = ticketType("40.00", 20);
        UUID general = ticketType("10.00", 20);
        payViaWebhook(buy(buyer, vip, 2, null));
        OrderView second = payViaWebhook(buy(buyer2, general, 3, null));
        buy(buyer, general, 1, null); // unpaid: holds stock, sells nothing
        checkIns.checkIn(organizer, new Scan(second.tickets().get(0).qrPayload(), null, eventId, null,
                null, null, null, null));
        refunds.createByAdmin(admin, second.id(), List.of(second.tickets().get(1).id()), "Goodwill");

        var report = salesReport.breakdown(organizer, eventId);
        assertEquals("EUR", report.currencyCode());
        var vipRow = report.byType().stream().filter(t -> t.ticketTypeId().equals(vip)).findFirst().get();
        var generalRow = report.byType().stream().filter(t -> t.ticketTypeId().equals(general)).findFirst().get();
        assertEquals(2, vipRow.quantitySold());
        assertMoney("80.00", vipRow.grossRevenue());
        assertEquals(2, generalRow.quantitySold()); // 3 sold, 1 refunded
        assertEquals(1, generalRow.quantityReserved());
        assertEquals(17, generalRow.quantityAvailable());
        assertEquals(1, generalRow.checkedIn());
        assertEquals(1, generalRow.refunded());
        assertMoney("30.00", generalRow.grossRevenue());
        assertEquals(1, report.byDay().size());
        assertEquals(2, report.byDay().get(0).orders());
        assertEquals(5, report.byDay().get(0).tickets());
        assertMoney("110.00", report.byDay().get(0).grossRevenue());
        assertEquals("NOT_EVENT_ORGANIZER", code(() -> salesReport.breakdown(buyer, eventId)));
    }

    @Test
    void aWebhookClaimIsTakenOverOnlyWhenTheClaimItselfIsStale() throws Exception {
        String payload = "{\"id\":\"evt_fixed_claim\",\"type\":\"ping.ignored\",\"data\":{\"object\":{\"id\":\"x\"}}}";
        assertEquals("{\"status\":\"IGNORED\"}", deliver(payload, true));
        // First delivery long ago, but another delivery claimed it just now and is still working.
        jdbc.update("UPDATE ticket_payment_events SET status='PROCESSING',"
                + "received_at=now()-interval '2 hours',claimed_at=now() WHERE provider_event_id='evt_fixed_claim'");
        deliver(payload, true);
        assertEquals("PROCESSING", jdbc.queryForObject("SELECT status FROM ticket_payment_events"
                + " WHERE provider_event_id='evt_fixed_claim'", String.class));
        // A claim that has been stuck for a while is taken over.
        jdbc.update("UPDATE ticket_payment_events SET claimed_at=now()-interval '30 minutes'"
                + " WHERE provider_event_id='evt_fixed_claim'");
        deliver(payload, true);
        assertEquals("IGNORED", jdbc.queryForObject("SELECT status FROM ticket_payment_events"
                + " WHERE provider_event_id='evt_fixed_claim'", String.class));
    }

    @Test
    void aPayoutIsNotCompletedWhileBuyersAreOwedMoreThanTheRest() throws Exception {
        UUID type = ticketType("20.00", 10);
        OrderView order = payViaWebhook(buy(buyer, type, 2, null)); // ledger +40.00
        var account = payoutAccounts.create(organizer, new AccountCommand(null, "BANK_ACCOUNT",
                dest, "EUR", "Gala Org", null, "DE89370400440532013000", null,
                Map.of("swift_code", "COBADEFFXXX"), null, null, null, true));
        moveEventEnd(4);
        jdbc.update("UPDATE ticket_fee_configurations SET min_payout_amount=10");
        payoutAccounts.adminVerify(admin, account.id(), true, "IBAN checked");
        var payout = payouts.request(organizer, eventId, account.id(), "p-owed");
        payouts.approve(admin, payout.id());
        // A buyer asks for a refund after the payout was approved: that money is not the organiser's.
        refunds.requestByBuyer(buyer, order.id(), List.of(order.tickets().get(0).id()), "Ill");
        assertEquals("PAYOUT_INSUFFICIENT_BALANCE",
                code(() -> payouts.complete(admin, payout.id(), "TRX-9")));
    }

    private String lateWebhookOutcome(String pi) {
        try {
            webhook("payment_intent.succeeded", pi, true);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        return jdbc.queryForObject("SELECT error_detail FROM ticket_payment_events"
                + " ORDER BY received_at DESC LIMIT 1", String.class);
    }
}
