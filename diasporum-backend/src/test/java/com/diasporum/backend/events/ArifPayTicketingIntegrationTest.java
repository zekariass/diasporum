package com.diasporum.backend.events;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.community.internal.application.CommunityService;
import com.diasporum.backend.events.internal.application.EventService;
import com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService;
import com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.SettingsCommand;
import com.diasporum.backend.events.internal.application.ticketing.EventTicketingSetupService.TicketTypeCommand;
import com.diasporum.backend.events.internal.application.ticketing.TicketOrderService;
import com.diasporum.backend.events.internal.application.ticketing.TicketOrderService.OrderView;
import com.diasporum.backend.events.internal.application.ticketing.TicketRefundService;
import com.diasporum.backend.events.internal.application.ticketing.TicketReservationService;
import com.diasporum.backend.events.internal.application.ticketing.TicketingJobs;
import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.ApplicationContext;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * ArifPay ticket payments (S7) against a local stand-in for ArifPay's API: Ethiopian ETB events
 * are routed to ArifPay's hosted page; an order is confirmed only from ArifPay's API (buyer return,
 * unsigned notify, jobs); a page paid after the order closed is refunded; ArifPay has no refund
 * API, so refunds wait for an admin to pay out by hand and record the reference.
 */
@SpringBootTest(properties = {
    "diasporum.events.ticketing.payout-data-key=MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
    "diasporum.events.ticketing.expiry-interval=PT24H",
    // ETB is off by default until the ArifPay sandbox checklist has passed; this suite enables it.
    "diasporum.events.ticketing.allowed-currencies=ETB,EUR"
})
@Testcontainers
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
class ArifPayTicketingIntegrationTest {

    private static final String ISSUER = "http://localhost:8081/realms/diasporum";
    private static final String RETURN = "https://api.diasporum.test/api/v1/webhooks/ticket-payments/arifpay/return";
    private static final ObjectMapper JSON = new ObjectMapper();

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    static final HttpServer ARIFPAY;
    static final List<JsonNode> CREATED = new CopyOnWriteArrayList<>();
    static final AtomicInteger SESSIONS = new AtomicInteger();
    static volatile String sessionStatus = "PENDING";

    static {
        try {
            ARIFPAY = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        ARIFPAY.createContext("/api/checkout/session", ArifPayTicketingIntegrationTest::handle);
        ARIFPAY.start();
    }

    private static void handle(HttpExchange exchange) throws IOException {
        String body;
        if ("POST".equals(exchange.getRequestMethod())) {
            CREATED.add(JSON.readTree(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)));
            String id = "TS-" + SESSIONS.incrementAndGet();
            body = "{\"error\":false,\"data\":{\"sessionId\":\"" + id
                    + "\",\"paymentUrl\":\"https://checkout.arifpay.test/" + id + "\"}}";
        } else {
            String id = exchange.getRequestURI().getPath().substring("/api/checkout/session/".length());
            JsonNode created = CREATED.isEmpty() ? null : CREATED.getLast();
            String total = created == null ? "0" : created.get("items").get(0).get("price").asString();
            body = "{\"error\":false,\"data\":{\"uuid\":\"" + id + "\",\"totalAmount\":" + total
                    + ",\"transaction\":{\"transactionId\":\"T-" + id + "\",\"transactionStatus\":\""
                    + sessionStatus + "\"}}}";
        }
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(200, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    @AfterAll
    static void stop() {
        ARIFPAY.stop(0);
    }

    @DynamicPropertySource
    static void arifPay(DynamicPropertyRegistry registry) {
        registry.add("diasporum.arifpay.base-url", () -> "http://127.0.0.1:" + ARIFPAY.getAddress().getPort());
        registry.add("diasporum.arifpay.api-key", () -> "test-merchant-key");
        registry.add("diasporum.events.ticketing.arifpay.return-url", () -> RETURN);
        registry.add("diasporum.events.ticketing.arifpay.notify-url",
                () -> "https://api.diasporum.test/api/v1/webhooks/ticket-payments/arifpay");
    }

    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired EventService events;
    @Autowired CommunityService communities;
    @Autowired EventTicketingSetupService setup;
    @Autowired TicketReservationService reservations;
    @Autowired TicketOrderService orders;
    @Autowired TicketRefundService refunds;
    @Autowired TicketingJobs jobs;

    private UUID ethiopia;
    private UUID organizer;
    private UUID buyer;
    private UUID admin;
    private UUID eventId;

    @BeforeEach
    void setup() {
        CREATED.clear();
        sessionStatus = "PENDING";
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
        jdbc.update("INSERT INTO countries(name,iso2,iso3) VALUES('Ethiopia','ET','ETH'),('Germany','DE','DEU')");
        ethiopia = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='ET'", UUID.class);
        UUID germany = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='DE'", UUID.class);
        jdbc.update("INSERT INTO communities(name,slug,origin_country_id,destination_country_id)"
                + " VALUES('DE in ET','de-in-et',?,?)", germany, ethiopia);
        UUID community = jdbc.queryForObject("SELECT id FROM communities", UUID.class);
        UUID category = jdbc.queryForObject("SELECT id FROM event_categories WHERE"
                + " category_key='WORKSHOP' AND country_id IS NULL", UUID.class);
        organizer = IdentityTestSupport.provision(ctx, ISSUER, "ap-organizer");
        buyer = IdentityTestSupport.provision(ctx, ISSUER, "ap-buyer");
        admin = IdentityTestSupport.provision(ctx, ISSUER, "ap-admin");
        for (UUID u : new UUID[]{organizer, buyer}) {
            jdbc.update("UPDATE profiles SET origin_country_id=?,current_country_id=? WHERE id=?", germany,
                    ethiopia, u);
            communities.join(u, community);
        }
        jdbc.update("INSERT INTO global_user_roles(user_id,role_key,scope_type) VALUES(?,'PLATFORM_ADMIN','GLOBAL')",
                admin);
        jdbc.update("INSERT INTO ticket_fee_configurations(country_id,commission_rate_bps,fixed_fee_minor,"
                + "currency_code,fee_model,payout_delay_days) VALUES(?,500,0,'ETB','BUYER_PAYS',3)", ethiopia);
        // V79's Ethiopia route (re-added: countries were recreated above).
        jdbc.update("INSERT INTO ticket_payment_routes(country_id,provider_key,priority) VALUES(?,'ARIFPAY',10)"
                + " ON CONFLICT DO NOTHING", ethiopia);
        eventId = events.create(organizer, community, "COMMUNITY", null, category, null, "Addis meetup",
                "Ticketed", "IN_PERSON", Instant.now().plus(72, ChronoUnit.HOURS).truncatedTo(ChronoUnit.MINUTES),
                Instant.now().plus(76, ChronoUnit.HOURS).truncatedTo(ChronoUnit.MINUTES), "Africa/Addis_Ababa",
                "Hall", null, null, null, null, false).event().id();
        jdbc.update("UPDATE events SET country_id=? WHERE id=?", ethiopia, eventId);
        setup.updateSettings(organizer, eventId, new SettingsCommand(true, "ETB", null, "ORGANISER_DISCRETION", null));
    }

    private OrderView buy(String price) {
        UUID type = setup.createTicketType(organizer, eventId, new TicketTypeCommand("Type " + price, null,
                new BigDecimal(price), "ETB", 20, 5, null, null, null, null)).id();
        var r = reservations.reserve(buyer, eventId, type, 2);
        return orders.create(buyer, r.id(), null, UUID.randomUUID().toString());
    }

    private RequestPostProcessor as(UUID userId) {
        return authentication(new UsernamePasswordAuthenticationToken(new DiasporumUserPrincipal(userId,
                UUID.randomUUID(), userId + "@example.org", List.of()), null, List.of()));
    }

    @Test
    void anEthiopianBirrOrderPaysOnArifPaysPageAndIsConfirmedOnlyFromArifPaysApi() {
        OrderView order = buy("500.00");
        assertEquals("ARIFPAY", order.paymentProvider());
        assertEquals("PAYMENT_PENDING", order.status());
        assertTrue(order.paymentUrl().startsWith("https://checkout.arifpay.test/TS-"));
        assertEquals(RETURN, order.paymentReturnUrlPrefix());
        assertNull(order.clientSecret());
        JsonNode session = CREATED.getLast();
        assertTrue(session.get("nonce").asString().startsWith(order.id().toString()));
        assertEquals(0, order.totalAmount().compareTo(new BigDecimal(session.get("items").get(0).get("price").asString())));
        assertTrue(session.get("successUrl").asString().startsWith(RETURN + "?orderId=" + order.id()));

        // Back from the page, ArifPay has not confirmed: the order stays payable, nothing is issued.
        OrderView pending = orders.resume(buyer, order.id());
        assertEquals("PAYMENT_PENDING", pending.status());
        assertEquals(order.paymentUrl(), pending.paymentUrl());

        sessionStatus = "SUCCESS";
        OrderView paid = orders.resume(buyer, order.id());
        assertEquals("PAID", paid.status());
        assertEquals(2, paid.tickets().size());
        assertNull(paid.paymentUrl());
    }

    @Test
    void theUnsignedNotifyCallbackOnlyTriggersACheckWithArifPay() throws Exception {
        OrderView order = buy("500.00");
        String sessionId = jdbc.queryForObject("SELECT payment_provider_id FROM ticket_orders WHERE id=?",
                String.class, order.id());
        mvc.perform(post("/api/v1/webhooks/ticket-payments/arifpay").contentType(MediaType.APPLICATION_JSON)
                .content("{\"sessionId\":\"" + sessionId + "\",\"transactionStatus\":\"SUCCESS\"}"))
                .andExpect(status().isOk());
        assertEquals("PAYMENT_PENDING", orderStatus(order.id())); // ArifPay still says PENDING

        sessionStatus = "SUCCESS";
        mvc.perform(post("/api/v1/webhooks/ticket-payments/arifpay").contentType(MediaType.APPLICATION_JSON)
                .content("{\"nonce\":\"" + order.id() + ".abcd1234\"}"))
                .andExpect(status().isOk());
        assertEquals("PAID", orderStatus(order.id()));
        mvc.perform(post("/api/v1/webhooks/ticket-payments/arifpay").contentType(MediaType.APPLICATION_JSON)
                .content("{\"sessionId\":\"unknown\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/webhooks/ticket-payments/arifpay/return").param("result", "success"))
                .andExpect(status().isOk());
    }

    @Test
    void aFailedArifPaySessionClosesTheOrderAndFreesTheTickets() {
        OrderView order = buy("500.00");
        sessionStatus = "FAILED";
        assertEquals("EXPIRED", orders.resume(buyer, order.id()).status());
        assertEquals("RELEASED", jdbc.queryForObject("SELECT r.status FROM ticket_reservations r JOIN ticket_orders o"
                + " ON o.reservation_id=r.id WHERE o.id=?", String.class, order.id()));
    }

    @Test
    void aPagePaidAfterCancellingIsRefundedByHandWithARecordedReference() throws Exception {
        OrderView order = buy("500.00");
        assertEquals("CANCELLED", orders.cancel(buyer, order.id()).status());

        // ArifPay cannot cancel the page; the buyer pays on it anyway before it expires.
        sessionStatus = "SUCCESS";
        jobs.run();
        UUID refundId = jdbc.queryForObject("SELECT id FROM ticket_refunds WHERE order_id=?", UUID.class, order.id());
        jdbc.update("UPDATE ticket_refunds SET approved_at=now()-interval '2 minutes' WHERE id=?", refundId);
        jobs.run(); // the refund goes to ArifPay's adapter, which has no refund API
        assertEquals("PROCESSING", refundStatus(refundId));
        assertNull(jdbc.queryForObject("SELECT provider_refund_id FROM ticket_refunds WHERE id=?", String.class,
                refundId));
        jobs.run();
        assertEquals("PROCESSING", refundStatus(refundId)); // waits for a person, not resent

        mvc.perform(get("/api/v1/admin/ticketing/ticket-refunds/manual").with(as(admin)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(refundId.toString()));
        mvc.perform(post("/api/v1/admin/ticketing/ticket-refunds/{id}/complete-manually", refundId)
                .with(as(organizer)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"transferReference\":\"TELEBIRR-1\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/ticketing/ticket-refunds/{id}/complete-manually", refundId)
                .with(as(admin)).contentType(MediaType.APPLICATION_JSON)
                .content("{\"transferReference\":\"TELEBIRR-1\"}"))
                .andExpect(status().isOk());
        assertEquals("PROCESSED", refundStatus(refundId));
        assertEquals("manual:TELEBIRR-1", jdbc.queryForObject("SELECT provider_refund_id FROM ticket_refunds"
                + " WHERE id=?", String.class, refundId));
        assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM audit_logs"
                + " WHERE action_key='TICKET_REFUND_PAID_MANUALLY' AND target_id=?", Integer.class, refundId));
    }

    @Test
    void aRefundOfAPaidArifPayOrderIsCompletedByHandAndVoidsTheTickets() {
        OrderView order = buy("500.00");
        sessionStatus = "SUCCESS";
        OrderView paid = orders.resume(buyer, order.id());
        var created = refunds.createByAdmin(admin, order.id(), List.of(paid.tickets().getFirst().id()),
                "Buyer cannot attend");
        UUID refundId = created.getFirst().id();
        refunds.process(refundId);
        assertEquals("PROCESSING", refundStatus(refundId));
        assertEquals("PROCESSED", refunds.completeManually(admin, refundId, "CBE-778899").status());
        assertEquals("REFUNDED", jdbc.queryForObject("SELECT status FROM issued_tickets WHERE id=?", String.class,
                paid.tickets().getFirst().id()));
        // A completed refund cannot be paid out twice.
        assertEquals("REFUND_NOT_AWAITING_MANUAL_PAYOUT", assertThrows(ResponseStatusException.class,
                () -> refunds.completeManually(admin, refundId, "CBE-778899")).getReason());
    }

    @Test
    void anEventNotPricedInBirrIsNotSentToArifPay() {
        setup.updateSettings(organizer, eventId, new SettingsCommand(true, "EUR", null, "ORGANISER_DISCRETION", null));
        jdbc.update("UPDATE ticket_fee_configurations SET currency_code='EUR'");
        UUID type = setup.createTicketType(organizer, eventId, new TicketTypeCommand("Euro", null,
                new BigDecimal("20.00"), "EUR", 20, 5, null, null, null, null)).id();
        var r = reservations.reserve(buyer, eventId, type, 1);
        // Stripe is not configured in this test, so no provider can collect EUR here.
        assertEquals("PAYMENT_PROVIDER_UNAVAILABLE", assertThrows(ResponseStatusException.class,
                () -> orders.create(buyer, r.id(), null, UUID.randomUUID().toString())).getReason());
        assertTrue(CREATED.isEmpty());
    }

    private String orderStatus(UUID orderId) {
        return jdbc.queryForObject("SELECT status FROM ticket_orders WHERE id=?", String.class, orderId);
    }

    private String refundStatus(UUID refundId) {
        return jdbc.queryForObject("SELECT status FROM ticket_refunds WHERE id=?", String.class, refundId);
    }
}
