package com.diasporum.backend;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.diasporum.backend.identity.IdentityTestSupport;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** The figures behind the web dashboard: right numbers on the right day, and only for who may see them. */
@SpringBootTest(properties = "diasporum.shop.jobs.enabled=false")
@Testcontainers
@AutoConfigureMockMvc
class BusinessDashboardReportsIntegrationTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("postgis/postgis:17-3.5").asCompatibleSubstituteFor("postgres"));

    @Autowired ApplicationContext ctx;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;

    private UUID country;
    private UUID owner;
    private UUID buyer;
    private UUID business;
    private UUID shop;
    private UUID seller;

    @BeforeEach
    void setup() {
        country = jdbc.queryForObject("SELECT id FROM countries WHERE iso2='GB'", UUID.class);
        jdbc.update("INSERT INTO marketplace_country_settings(country_id,market_status,default_currency,"
                + "supported_currencies) VALUES(?,'ACTIVE','GBP',ARRAY['GBP','EUR']) ON CONFLICT DO NOTHING", country);
        owner = user();
        buyer = user();
        business = id("INSERT INTO business_accounts(account_name,created_by_user_id) VALUES('Sheger Market',?)"
                + " RETURNING id", owner);
        seller = id("INSERT INTO marketplace_sellers(seller_type,business_account_id,legal_country_id,legal_name,"
                + "display_name,status) VALUES('BUSINESS',?,?,'Sheger Ltd','Sheger','ACTIVE') RETURNING id",
                business, country);
        shop = id("INSERT INTO shops(seller_id,primary_market_country_id,name,slug,status)"
                + " VALUES(?,?,'Sheger Market',?,'ACTIVE') RETURNING id", seller, country, "shop-" + UUID.randomUUID());
    }

    private UUID user() {
        return IdentityTestSupport.provision(ctx, "http://localhost:8081/realms/diasporum", "r-" + UUID.randomUUID());
    }

    private UUID member(String role) {
        UUID member = user();
        jdbc.update("INSERT INTO business_account_members(business_account_id,user_id,role_key,invited_by_user_id,"
                + "updated_by_user_id,accepted_at) VALUES(?,?,?,?,?,now())", business, member, role, owner, owner);
        return member;
    }

    private UUID id(String sql, Object... args) {
        return jdbc.queryForObject(sql, UUID.class, args);
    }

    private ResultActions as(UUID userId, String path, Object... vars) throws Exception {
        return mvc.perform(get("/api/v1" + path, vars).with(authentication(new UsernamePasswordAuthenticationToken(
                new DiasporumUserPrincipal(userId, UUID.randomUUID(), userId + "@test.invalid", List.of()), null,
                List.of()))));
    }

    private UUID product(String name, String category) {
        UUID categoryId = id("INSERT INTO product_categories(category_key) VALUES(?) ON CONFLICT(category_key)"
                + " DO UPDATE SET updated_at=now() RETURNING id", category);
        return id("INSERT INTO products(shop_id,category_id,name,slug,status) VALUES(?,?,?,?,'PUBLISHED') RETURNING id",
                shop, categoryId, name, "p-" + UUID.randomUUID());
    }

    /** One order of {@code quantity} units at {@code price}, plus 5.00 delivery. */
    private void order(UUID product, String name, int quantity, long price, String currency, String state, String ago) {
        long subtotal = quantity * price;
        UUID session = id("INSERT INTO checkout_sessions(user_id,market_country_id,currency_code) VALUES(?,?,?)"
                + " RETURNING id", buyer, country, currency);
        UUID order = id("INSERT INTO orders(order_number,checkout_session_id,customer_user_id,market_country_id,"
                + "currency_code,subtotal_amount_minor,shipping_amount_minor,total_amount_minor)"
                + " VALUES(?,?,?,?,?,?,500,?) RETURNING id", "O-" + UUID.randomUUID(), session, buyer, country, currency,
                subtotal, subtotal + 500);
        UUID sellerOrder = id("INSERT INTO seller_orders(order_id,seller_id,shop_id,seller_order_number,currency_code,"
                + "subtotal_amount_minor,shipping_amount_minor,seller_net_amount_minor,status,created_at)"
                + " VALUES(?,?,?,?,?,?,500,?,?,now()-?::interval) RETURNING id", order, seller, shop,
                "SO-" + UUID.randomUUID(), currency, subtotal, subtotal + 500, state, ago);
        jdbc.update("INSERT INTO order_items(seller_order_id,product_id,product_name_snapshot,variant_label_snapshot,"
                + "quantity,currency_code,unit_price_minor,line_total_minor) VALUES(?,?,?,'Default',?,?,?,?)",
                sellerOrder, product, name, quantity, currency, price, subtotal);
        jdbc.update("INSERT INTO order_addresses(order_id,seller_order_id,address_type,recipient_name,address_line_1,"
                + "city,country_code) VALUES(?,?,'SHIPPING','Selam B.','1 High St','London','GB')", order, sellerOrder);
    }

    @Test
    void shopSalesCountPaidOrdersPerDayAndCurrency() throws Exception {
        UUID spice = product("Berbere", "food");
        order(spice, "Berbere", 2, 850, "GBP", "PLACED", "0 days");
        order(spice, "Berbere", 1, 850, "GBP", "DELIVERED", "1 day");
        order(spice, "Berbere", 1, 850, "GBP", "CANCELLED", "1 day");
        order(spice, "Berbere", 1, 850, "GBP", "PAYMENT_PENDING", "0 days");
        order(spice, "Berbere", 1, 900, "EUR", "PLACED", "0 days");
        order(spice, "Berbere", 1, 1000, "GBP", "DELIVERED", "8 days");

        as(owner, "/shop/seller/shops/{id}/reports/daily?days=7", shop).andExpect(status().isOk())
                .andExpect(jsonPath("$.orders.byDay", hasSize(7)))
                .andExpect(jsonPath("$.orders.total").value(3))
                .andExpect(jsonPath("$.orders.previousTotal").value(1))
                .andExpect(jsonPath("$.orders.byDay[6].value").value(2))
                .andExpect(jsonPath("$.orders.byDay[5].value").value(1))
                .andExpect(jsonPath("$.sales[*].currencyCode", contains("GBP", "EUR")))
                .andExpect(jsonPath("$.sales[0].exponent").value(2))
                .andExpect(jsonPath("$.sales[0].sales.total").value(2200 + 1350))
                .andExpect(jsonPath("$.sales[0].sales.previousTotal").value(1500))
                .andExpect(jsonPath("$.sales[0].sales.byDay[6].value").value(2200));
        as(owner, "/shop/seller/shops/{id}/reports/daily?days=8", shop).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_REPORT_PERIOD"));
        as(owner, "/shop/seller/shops/{id}/reports/daily?timezone=Nowhere", shop).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_TIMEZONE"));
    }

    @Test
    void bestSellersAreRankedBySalesInOneCurrency() throws Exception {
        UUID spice = product("Berbere", "food");
        UUID dress = product("Dress", "clothing");
        order(spice, "Berbere", 5, 850, "GBP", "PLACED", "0 days");
        order(dress, "Dress", 1, 9500, "GBP", "PLACED", "2 days");
        order(dress, "Dress", 9, 100, "EUR", "PLACED", "2 days");
        order(dress, "Dress", 1, 9500, "GBP", "CANCELLED", "2 days");
        // Items of a product that no longer exists stay apart, under the name they were sold as.
        order(null, "Old scarf", 1, 300, "GBP", "DELIVERED", "3 days");
        order(null, "Old bag", 1, 200, "GBP", "DELIVERED", "3 days");

        as(owner, "/shop/seller/shops/{id}/reports/products", shop).andExpect(status().isOk())
                .andExpect(jsonPath("$.currencyCode").value("GBP"))
                .andExpect(jsonPath("$.products[*].name", contains("Dress", "Berbere", "Old scarf", "Old bag")))
                .andExpect(jsonPath("$.products[0].sales.amountMinor").value(9500))
                .andExpect(jsonPath("$.products[1].units").value(5))
                .andExpect(jsonPath("$.categories[*].name", contains("clothing", "food")));
        as(owner, "/shop/seller/shops/{id}/reports/products?currency=eur", shop).andExpect(status().isOk())
                .andExpect(jsonPath("$.products[*].name", contains("Dress")))
                .andExpect(jsonPath("$.products[0].sales.amountMinor").value(900));
    }

    @Test
    void moneyAndOrdersAreShownByRole() throws Exception {
        UUID spice = product("Berbere", "food");
        order(spice, "Berbere", 1, 850, "GBP", "PLACED", "0 days");
        UUID manager = member("LISTING_MANAGER");
        as(manager, "/shop/seller/shops/{id}/reports/daily", shop).andExpect(status().isOk())
                .andExpect(jsonPath("$.financeVisible").value(false))
                .andExpect(jsonPath("$.orders.total").value(1))
                .andExpect(jsonPath("$.sales", empty()));
        as(manager, "/shop/seller/shops/{id}/reports/products", shop).andExpect(status().isOk())
                .andExpect(jsonPath("$.currencyCode").value(nullValue()))
                .andExpect(jsonPath("$.products[0].units").value(1))
                .andExpect(jsonPath("$.products[0].sales").value(nullValue()));
        as(member("BILLING_MANAGER"), "/shop/seller/shops/{id}/reports/daily", shop).andExpect(status().isOk())
                .andExpect(jsonPath("$.sales[0].sales.total").value(1350));
        as(member("EDITOR"), "/shop/seller/shops/{id}/reports/daily", shop).andExpect(status().isForbidden());
        as(buyer, "/shop/seller/shops/{id}/reports/daily", shop).andExpect(status().isNotFound());
        as(buyer, "/shop/seller/shops/{id}/products/counts", shop).andExpect(status().isNotFound());
    }

    @Test
    void ordersCanBeSearchedAndListedByWhatIsLeftToSend() throws Exception {
        UUID spice = product("Berbere", "food");
        order(spice, "Berbere", 1, 850, "GBP", "ACCEPTED", "0 days");
        order(spice, "Coffee 100%", 1, 850, "GBP", "PROCESSING", "1 day");
        order(spice, "Berbere", 1, 850, "GBP", "DELIVERED", "2 days");
        String orders = "/shop/seller/shops/{id}/orders";
        as(owner, orders + "?filter=TO_SEND", shop).andExpect(jsonPath("$.items[*].status",
                contains("ACCEPTED", "PROCESSING")));
        as(owner, orders + "?q={q}", shop, "berb").andExpect(jsonPath("$.items", hasSize(2)));
        as(owner, orders + "?q={q}", shop, "100%").andExpect(jsonPath("$.items", hasSize(1)));
        as(owner, orders + "?q={q}", shop, "selam").andExpect(jsonPath("$.items", hasSize(3)));
        as(owner, orders + "?q={q}", shop, "%").andExpect(jsonPath("$.items", hasSize(1)));
    }

    @Test
    void productsReportTheirCategoryAndLowStock() throws Exception {
        UUID spice = product("Berbere", "food");
        product("Coffee", "food");
        UUID old = product("Old stock", "food");
        jdbc.update("UPDATE products SET status='ARCHIVED' WHERE id=?", old);
        UUID address = id("INSERT INTO addresses(country_id,city) VALUES(?,'London') RETURNING id", country);
        UUID location = id("INSERT INTO inventory_locations(shop_id,address_id,location_name)"
                + " VALUES(?,?,'Main') RETURNING id", shop, address);
        for (UUID product : List.of(spice, old)) {
            UUID variant = id("INSERT INTO product_variants(product_id,seller_id) VALUES(?,?) RETURNING id", product, seller);
            jdbc.update("INSERT INTO inventory_items(variant_id,inventory_location_id,quantity_on_hand,"
                    + "low_stock_threshold) VALUES(?,?,2,3)", variant, location);
        }
        as(owner, "/shop/seller/shops/{id}/products/counts", shop).andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(3))
                .andExpect(jsonPath("$.lowStock").value(1))
                .andExpect(jsonPath("$.byStatus.PUBLISHED").value(2))
                .andExpect(jsonPath("$.byStatus.ARCHIVED").value(1));
        as(owner, "/shop/seller/shops/{id}/products?lowStock=true", shop).andExpect(status().isOk())
                .andExpect(jsonPath("$.items", hasSize(1)))
                .andExpect(jsonPath("$.items[0].name").value("Berbere"))
                .andExpect(jsonPath("$.items[0].categoryName").value("food"))
                .andExpect(jsonPath("$.items[0].lowStock").value(true));
    }

    private UUID event(String title, UUID businessId, UUID personalOwner, String startsIn) {
        return id("INSERT INTO events(country_id,visibility_scope,organizer_id,event_category_id,title,description,"
                + "event_mode,starts_at,timezone,location_name,status,owner_user_id,business_account_id,is_ticketed,"
                + "ticket_currency_code,published_at) SELECT ?,'COUNTRY',?,c.id,?,'Join us','IN_PERSON',"
                + "now()+?::interval,'Europe/London','Hall','PUBLISHED',?,?,true,'GBP',now() FROM event_categories c"
                + " WHERE c.category_key='OTHER' AND c.country_id IS NULL RETURNING id",
                country, owner, title, startsIn, personalOwner, businessId);
    }

    private void tickets(UUID event, int quantity, String paidAgo) {
        UUID type = id("INSERT INTO event_ticket_types(event_id,name,price_amount,currency_code,quantity_total,"
                + "quantity_sold,sales_start_at,sales_end_at) VALUES(?,?,10,'GBP',200,?,now()-interval '90 days',"
                + "now()+interval '1 day') RETURNING id", event, "T-" + UUID.randomUUID(), quantity);
        UUID order = id("INSERT INTO ticket_orders(event_id,buyer_user_id,order_number,currency_code,subtotal_amount,"
                + "total_amount,fee_paid_by,status,paid_at) VALUES(?,?,?,'GBP',?,?,'BUYER_PAYS',"
                + "CASE WHEN ?::text IS NULL THEN 'PENDING' ELSE 'PAID' END,now()-?::interval) RETURNING id", event, buyer,
                "T-" + UUID.randomUUID(), quantity * 10, quantity * 10, paidAgo, paidAgo);
        jdbc.update("INSERT INTO ticket_order_items(order_id,ticket_type_id,ticket_type_name_snapshot,quantity,"
                + "unit_price,line_total) VALUES(?,?,'General',?,10,?)", order, type, quantity, quantity * 10);
    }

    @Test
    void ticketSalesCoverOneOwnersEventsAndNameTheNextOne() throws Exception {
        UUID next = event("Christmas Market", business, null, "5 days");
        UUID later = event("New Year", business, null, "200 days");
        event("Past", business, null, "-5 days");
        UUID own = event("Own party", null, owner, "2 days");
        tickets(next, 3, "0 days");
        tickets(later, 2, "1 day");
        tickets(later, 4, "31 days");
        tickets(next, 7, null);
        tickets(own, 9, "0 days");

        as(owner, "/me/events/reports/daily?businessAccountId={id}", business).andExpect(status().isOk())
                .andExpect(jsonPath("$.eventCount").value(3))
                .andExpect(jsonPath("$.tickets.total").value(5))
                .andExpect(jsonPath("$.tickets.previousTotal").value(4))
                .andExpect(jsonPath("$.tickets.byDay[29].value").value(3))
                .andExpect(jsonPath("$.nextEvent.title").value("Christmas Market"))
                .andExpect(jsonPath("$.nextEvent.ticketsSold").value(10))
                .andExpect(jsonPath("$.nextEvent.ticketsTotal").value(400));
        as(owner, "/me/events/reports/daily").andExpect(status().isOk())
                .andExpect(jsonPath("$.eventCount").value(1))
                .andExpect(jsonPath("$.tickets.total").value(9));
        as(member("EDITOR"), "/me/events/reports/daily?businessAccountId={id}", business).andExpect(status().isOk());
        as(member("BILLING_MANAGER"), "/me/events/reports/daily?businessAccountId={id}", business)
                .andExpect(status().isForbidden());
        as(buyer, "/me/events/reports/daily?businessAccountId={id}", business).andExpect(status().isForbidden());
    }

    @Test
    void oneAccountsEventsAreListedWithWhatIsAheadFirst() throws Exception {
        UUID soon = event("Christmas Market", business, null, "5 days");
        event("New Year", business, null, "200 days");
        UUID past = event("Past", business, null, "-5 days");
        UUID gone = event("Deleted", business, null, "3 days");
        UUID off = event("Called off", business, null, "4 days");
        event("Own party", null, owner, "2 days");
        jdbc.update("UPDATE events SET status='DELETED' WHERE id=?", gone);
        jdbc.update("UPDATE events SET cancelled_at=now() WHERE id=?", off);
        tickets(soon, 3, "0 days");
        jdbc.update("INSERT INTO event_rsvps(event_id,user_id,status) VALUES(?,?,'GOING')", soon, buyer);

        as(owner, "/me/events/managed?businessAccountId={id}", business).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].title").value(contains("Called off", "Christmas Market", "New Year", "Past")))
                .andExpect(jsonPath("$.total").value(4))
                .andExpect(jsonPath("$.upcoming").value(2))
                .andExpect(jsonPath("$.items[1].ticketTypes").value(1))
                .andExpect(jsonPath("$.items[1].ticketsSold").value(3))
                .andExpect(jsonPath("$.items[1].ticketsTotal").value(200))
                .andExpect(jsonPath("$.items[1].attending").value(1))
                .andExpect(jsonPath("$.items[1].onSale").value(true))
                .andExpect(jsonPath("$.items[2].onSale").value(false));
        jdbc.update("UPDATE event_ticket_types SET is_active=false WHERE event_id=?", soon);
        as(owner, "/me/events/managed?businessAccountId={id}", business)
                .andExpect(jsonPath("$.items[1].onSale").value(false));
        as(owner, "/me/events/managed?businessAccountId={id}&page=1&size=3", business).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].id").value(contains(past.toString())))
                .andExpect(jsonPath("$.total").value(4));
        as(owner, "/me/events/managed?size=1000000&page=-4").andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].title").value(contains("Own party")));
        as(member("EDITOR"), "/me/events/managed?businessAccountId={id}", business).andExpect(status().isOk());
        as(member("BILLING_MANAGER"), "/me/events/managed?businessAccountId={id}", business)
                .andExpect(status().isForbidden());
        as(buyer, "/me/events/managed?businessAccountId={id}", business).andExpect(status().isForbidden());
    }

    @Test
    void oneEventsFiguresStayApartFromTheOthers() throws Exception {
        UUID event = event("Christmas Market", business, null, "5 days");
        UUID other = event("New Year", business, null, "200 days");
        tickets(event, 3, "0 days");
        tickets(event, 2, "31 days");
        tickets(event, 7, null);
        tickets(other, 9, "0 days");
        jdbc.update("INSERT INTO event_rsvps(event_id,user_id,status) VALUES(?,?,'GOING'),(?,?,'INTERESTED'),"
                + "(?,?,'GOING')", event, buyer, event, owner, other, owner);

        as(owner, "/events/{id}/reports/daily?timezone=Europe/London", event).andExpect(status().isOk())
                .andExpect(jsonPath("$.tickets.total").value(3))
                .andExpect(jsonPath("$.tickets.previousTotal").value(2))
                .andExpect(jsonPath("$.tickets.byDay", hasSize(30)))
                .andExpect(jsonPath("$.tickets.byDay[29].value").value(3))
                .andExpect(jsonPath("$.going.total").value(1));
        as(owner, "/events/{id}/reports/daily?days=8", event).andExpect(status().isBadRequest());
        as(member("LISTING_MANAGER"), "/events/{id}/reports/daily", event).andExpect(status().isForbidden());
        as(buyer, "/events/{id}/reports/daily", event).andExpect(status().isForbidden());
        as(owner, "/events/{id}/reports/daily", UUID.randomUUID()).andExpect(status().isNotFound());
    }

    private void guest(UUID event, String name, String... states) {
        tickets(event, states.length, "1 day");
        UUID item = id("SELECT i.id FROM ticket_order_items i JOIN ticket_orders o ON o.id=i.order_id"
                + " WHERE o.event_id=? ORDER BY o.created_at DESC,o.id LIMIT 1", event);
        for (String state : states) {
            jdbc.update("INSERT INTO issued_tickets(order_item_id,ticket_type_id,event_id,holder_user_id,holder_name,"
                    + "ticket_code,qr_payload,status,checked_in_at) SELECT i.id,i.ticket_type_id,?,?,?,?,?,?,"
                    + "CASE WHEN ?='CHECKED_IN' THEN now() END FROM ticket_order_items i WHERE i.id=?", event, buyer, name,
                    "CODE-" + UUID.randomUUID(), "QR-" + UUID.randomUUID(), state, state, item);
        }
    }

    @Test
    void theGuestListNamesTicketHoldersWithoutTheirCodes() throws Exception {
        UUID event = event("Christmas Market", business, null, "5 days");
        guest(event, "selam 50% Haile", "VALID", "CHECKED_IN", "REFUNDED");
        guest(event, "Abel Tesfaye", "VALID");
        guest(event, "Refunded Guest", "REFUNDED");
        guest(event("New Year", business, null, "200 days"), "Someone Else", "VALID");

        as(owner, "/events/{id}/ticketing/guests", event).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].name").value(contains("Abel Tesfaye", "selam 50% Haile")))
                .andExpect(jsonPath("$.items[1].tickets").value(2))
                .andExpect(jsonPath("$.items[1].checkedIn").value(1))
                .andExpect(jsonPath("$.items[1].ticketCode").doesNotExist())
                .andExpect(jsonPath("$.total").value(2))
                .andExpect(jsonPath("$.tickets").value(3))
                .andExpect(jsonPath("$.checkedIn").value(1));
        as(owner, "/events/{id}/ticketing/guests?q={q}", event, "SELAM").andExpect(status().isOk())
                .andExpect(jsonPath("$.items", hasSize(1)));
        as(owner, "/events/{id}/ticketing/guests?q={q}", event, "0%").andExpect(jsonPath("$.total").value(1));
        as(owner, "/events/{id}/ticketing/guests?q={q}", event, "_").andExpect(jsonPath("$.total").value(0));
        as(owner, "/events/{id}/ticketing/guests?size=1&page=1", event).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].name").value(contains("selam 50% Haile")))
                .andExpect(jsonPath("$.total").value(2));
        as(member("BILLING_MANAGER"), "/events/{id}/ticketing/guests", event).andExpect(status().isForbidden());
        as(buyer, "/events/{id}/ticketing/guests", event).andExpect(status().isForbidden());
    }

    @Test
    void adFiguresCoverOneAdvertisersCampaigns() throws Exception {
        String campaign = "INSERT INTO ad_campaigns(business_account_id,individual_user_id,created_by_user_id,name,"
                + "campaign_kind,objective,pricing_model,charge_model,currency_code,fixed_fee_amount_minor,starts_at,"
                + "ends_at) VALUES(?,?,?,'Ad','STANDARD','AWARENESS','FIXED_FEE','FLAT','GBP',100,now(),"
                + "now()+interval '9 days') RETURNING id";
        UUID running = id(campaign, business, null, owner);
        UUID unpaid = id(campaign, business, null, owner);
        UUID own = id(campaign, null, owner, owner);
        jdbc.update("UPDATE ad_campaigns SET status='PENDING_REVIEW' WHERE id=?", unpaid);
        jdbc.update("UPDATE ad_campaigns SET status='PENDING_PAYMENT',reviewed_at=now() WHERE id=?", unpaid);
        for (UUID c : List.of(running, own)) {
            UUID creative = id("INSERT INTO ad_creatives(campaign_id,name,creative_type,created_by_user_id)"
                    + " VALUES(?,'Ad','DEDICATED',?) RETURNING id", c, owner);
            jdbc.update("INSERT INTO ad_campaign_metrics(campaign_id,creative_id,metric_date,impressions_count,"
                    + "clicks_count,currency_code) SELECT ?,?,(now() AT TIME ZONE 'UTC')::date-d,100+d,d,'GBP'"
                    + " FROM unnest(ARRAY[0,2,7]) d", c, creative);
        }
        as(owner, "/ads/reports/daily?days=7&businessAccountId={id}", business).andExpect(status().isOk())
                .andExpect(jsonPath("$.campaignCount").value(2))
                .andExpect(jsonPath("$.waitingForFunds").value(1))
                .andExpect(jsonPath("$.views.total").value(202))
                .andExpect(jsonPath("$.views.previousTotal").value(107))
                .andExpect(jsonPath("$.clicks.byDay[4].value").value(2));
        as(owner, "/ads/reports/daily").andExpect(jsonPath("$.campaignCount").value(1));
        as(member("BILLING_MANAGER"), "/ads/reports/daily?businessAccountId={id}", business)
                .andExpect(status().isForbidden());
    }

    @Test
    void directoryFiguresCoverOneOwnersProfiles() throws Exception {
        String profile = "INSERT INTO business_listings(country_id,business_account_id,owner_user_id,created_by_user_id,"
                + "name,slug,description,visibility_scope,status) VALUES(?,?,?,?,'Shop',?,'A shop','COUNTRY','PUBLISHED')"
                + " RETURNING id";
        UUID listing = id(profile, country, business, null, owner, "b-" + UUID.randomUUID());
        UUID second = id(profile, country, business, null, owner, "b-" + UUID.randomUUID());
        id(profile, country, null, owner, owner, "b-" + UUID.randomUUID());
        jdbc.update("INSERT INTO business_saves(user_id,business_id) VALUES(?,?)", buyer, listing);
        jdbc.update("INSERT INTO business_reviews(business_id,reviewer_user_id,rating,body) VALUES(?,?,5,'Great')",
                listing, buyer);
        for (String ago : List.of("0 days", "1 day", "9 days")) {
            UUID asker = user();
            jdbc.update("INSERT INTO direct_conversations(participant_a_id,participant_a_business_account_id,"
                    + "participant_b_id,context_type,context_id,status,created_by,created_at)"
                    + " VALUES(?,?,?,'BUSINESS_PROFILE',?,'ACCEPTED',?,now()-?::interval)", owner, business, asker, listing,
                    asker, ago);
        }
        as(owner, "/me/businesses/reports/daily?days=7&businessAccountId={id}", business).andExpect(status().isOk())
                .andExpect(jsonPath("$.profileCount").value(2))
                .andExpect(jsonPath("$.unansweredReviews").value(1))
                .andExpect(jsonPath("$.unansweredProfileId").value(listing.toString()))
                .andExpect(jsonPath("$.enquiries.total").value(2))
                .andExpect(jsonPath("$.enquiries.previousTotal").value(1))
                .andExpect(jsonPath("$.enquiries.byDay[6].value").value(1))
                .andExpect(jsonPath("$.saves.byDay[6].value").value(1));
        as(owner, "/me/businesses/reports/daily").andExpect(status().isOk())
                .andExpect(jsonPath("$.profileCount").value(1))
                .andExpect(jsonPath("$.enquiries.total").value(0));
        as(buyer, "/me/businesses/reports/daily").andExpect(status().isOk())
                .andExpect(jsonPath("$.profileCount").value(0));
        as(member("LISTING_MANAGER"), "/me/businesses/reports/daily?businessAccountId={id}", business)
                .andExpect(status().isForbidden());

        as(member("EDITOR"), "/businesses/{id}/reports/daily?days=7", listing).andExpect(status().isOk())
                .andExpect(jsonPath("$.unansweredReviews").value(1))
                .andExpect(jsonPath("$.enquiries.total").value(2))
                .andExpect(jsonPath("$.saves.total").value(1));
        as(owner, "/businesses/{id}/reports/daily", second).andExpect(status().isOk())
                .andExpect(jsonPath("$.unansweredReviews").value(0))
                .andExpect(jsonPath("$.unansweredProfileId").isEmpty())
                .andExpect(jsonPath("$.enquiries.total").value(0))
                .andExpect(jsonPath("$.saves.total").value(0));
        for (UUID other : List.of(buyer, member("LISTING_MANAGER"))) {
            as(other, "/businesses/{id}/reports/daily", listing).andExpect(status().isForbidden());
        }
    }
}
