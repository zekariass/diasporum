package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.FINANCE;
import static com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.ORDERS;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.forbidden;

import com.diasporum.backend.platform.DailySeries;
import com.diasporum.backend.platform.ReportPeriod;
import com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.Access;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Money;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sales figures of one shop for the web dashboard. An order counts on the day it was placed, by the
 * same rule as the dashboard's 30-day totals: paid for and not cancelled, goods less discounts plus
 * delivery, before tax, fees and refunds. Money is only shown to members who may see the shop's finances.
 */
@Service
public class SellerReportService {
    private static final String SOLD = " so.shop_id=? AND so.status NOT IN ('PAYMENT_PENDING','CANCELLED')";
    private static final String COUNTED = SOLD + " AND so.created_at>=? AND so.created_at<?";
    /** The shop's own orders a discount code was used for; an order has at most one code per shop. */
    private static final String WITH_CODE = " FROM discount_codes d JOIN discount_redemptions r ON r.discount_code_id=d.id"
            + " JOIN seller_orders so ON so.order_id=r.order_id AND so.shop_id=d.shop_id WHERE";
    private static final int TOP = 5;

    private final JdbcTemplate jdbc;
    private final SellerAccessPolicy policy;

    public SellerReportService(JdbcTemplate jdbc, SellerAccessPolicy policy) {
        this.jdbc = jdbc;
        this.policy = policy;
    }

    public record CurrencySales(String currencyCode, int exponent, DailySeries sales) {
    }

    /** {@code sales} has one entry per currency sold in, largest first; empty when not {@code financeVisible}. */
    public record ShopDailyReport(int days, LocalDate from, LocalDate to, String timezone,
            boolean financeVisible, DailySeries orders, List<CurrencySales> sales) {
    }

    /** {@code sales} is null when the member may not see money. */
    public record SoldRow(UUID id, String name, long units, Money sales) {
    }

    public record ShopProductReport(int days, LocalDate from, LocalDate to, String currencyCode,
            List<SoldRow> products, List<SoldRow> categories) {
    }

    public record ReasonCount(String reasonCode, long count) {
    }

    /** {@code refunded} has one entry per currency, largest first; empty when not {@code financeVisible}. */
    public record ShopReturnReport(int days, LocalDate from, LocalDate to, String timezone, boolean financeVisible,
            DailySeries requested, DailySeries problems, List<CurrencySales> refunded, List<ReasonCount> reasons) {
    }

    /** Published reviews so far; {@code distribution}: how many gave each number of stars, 1 to 5. */
    public record Ratings(Double averageRating, long reviewCount, Map<Integer, Long> distribution) {
    }

    public record ProductRating(UUID id, String name, double averageRating, long reviewCount) {
    }

    /** {@code received}: published reviews of the shop and its products, by day. {@code mostReviewed}: since the start. */
    public record ShopReviewReport(int days, LocalDate from, LocalDate to, String timezone, Ratings shop, Ratings products,
            long unanswered, DailySeries received, List<ProductRating> mostReviewed) {
    }

    /** What the orders with a code came to, and what the code took off them. */
    public record CodeTotal(Money sold, Money moneyOff) {
    }

    /** {@code orders}: in the period. {@code totals}: since the code was made, per currency; empty when not {@code financeVisible}. */
    public record CodeUse(UUID id, String code, long orders, List<CodeTotal> totals) {
    }

    /** {@code codes}: those with at least one order so far, most used in the period first. Free delivery takes 0 off. */
    public record ShopCodeReport(int days, LocalDate from, LocalDate to, String timezone, boolean financeVisible,
            DailySeries orders, List<CurrencySales> moneyOff, List<CodeUse> codes) {
    }

    /**
     * {@code earned}: what the shop keeps of its orders after fees, refunds and chargebacks, by the day they were placed. {@code paidOut}:
     * what left for the seller, by day; it covers every shop of the seller, like the seller's balances.
     */
    public record ShopMoneyReport(int days, LocalDate from, LocalDate to, String timezone,
            List<CurrencySales> earned, List<CurrencySales> paidOut) {
    }

    @Transactional(readOnly = true)
    public ShopMoneyReport money(UUID actor, UUID shopId, Integer days, String timezone) {
        Access access = policy.requireShop(actor, shopId, FINANCE);
        ReportPeriod period = ReportPeriod.of(days, timezone);
        String zone = period.zone().getId();
        List<CurrencySales> earned = byCurrency(period, "SELECT (so.created_at AT TIME ZONE ?)::date,so.currency_code,"
                + "sum(so.seller_net_amount_minor-" + OrderLifecycleService.REFUND_SHARE_SQL + "-" + OrderLifecycleService.CHARGEBACK_SHARE_SQL
                + ") FROM seller_orders so WHERE" + COUNTED + " GROUP BY 1,2 ORDER BY 2",
                zone, shopId, period.previousStart(), period.end());
        // The same entries as EarningsService.balances adds up for "paid out".
        List<CurrencySales> paidOut = byCurrency(period, "SELECT (COALESCE(t.posted_at,t.created_at) AT TIME ZONE ?)::date,e.currency_code,"
                + "sum(CASE WHEN e.entry_side='DEBIT' THEN e.amount_minor ELSE -e.amount_minor END) "
                + "FROM marketplace_ledger_entries e JOIN marketplace_ledger_transactions t ON t.id=e.ledger_transaction_id "
                + "WHERE e.seller_id=? AND (t.event_type IN ('SELLER_TRANSFER','PAYOUT_COMPLETED') AND e.entry_side='DEBIT' "
                + "OR t.event_type='TRANSFER_REVERSAL' AND e.entry_side='CREDIT') "
                + "AND COALESCE(t.posted_at,t.created_at)>=? AND COALESCE(t.posted_at,t.created_at)<? GROUP BY 1,2 ORDER BY 2",
                zone, access.sellerId(), period.previousStart(), period.end());
        return new ShopMoneyReport(period.days(), period.from(), period.to(), zone, earned, paidOut);
    }

    /** {@code sql} gives day, currency and amount; one series per currency, largest first. */
    private List<CurrencySales> byCurrency(ReportPeriod period, String sql, Object... args) {
        Map<String, Map<LocalDate, Long>> amounts = new LinkedHashMap<>();
        jdbc.query(sql, rs -> {
            amounts.computeIfAbsent(rs.getString(2).trim(), k -> new HashMap<>())
                    .put(rs.getObject(1, LocalDate.class), rs.getLong(3));
        }, args);
        List<CurrencySales> out = new ArrayList<>();
        amounts.forEach((currency, byDay) -> out.add(
                new CurrencySales(currency, Money.exponent(currency), period.series(byDay))));
        out.sort(Comparator.comparingLong((CurrencySales s) -> s.sales().total()).reversed());
        return out;
    }

    @Transactional(readOnly = true)
    public ShopDailyReport daily(UUID actor, UUID shopId, Integer days, String timezone) {
        boolean finance = require(actor, shopId);
        ReportPeriod period = ReportPeriod.of(days, timezone);
        Map<LocalDate, Long> orders = new HashMap<>();
        Map<String, Map<LocalDate, Long>> sales = new LinkedHashMap<>();
        jdbc.query("SELECT (so.created_at AT TIME ZONE ?)::date,so.currency_code,count(*),"
                + "sum(so.subtotal_amount_minor-so.discount_amount_minor+so.shipping_amount_minor) "
                + "FROM seller_orders so WHERE" + COUNTED + " GROUP BY 1,2 ORDER BY 2", rs -> {
                    LocalDate day = rs.getObject(1, LocalDate.class);
                    orders.merge(day, rs.getLong(3), Long::sum);
                    sales.computeIfAbsent(rs.getString(2).trim(), k -> new HashMap<>()).put(day, rs.getLong(4));
                }, period.zone().getId(), shopId, period.previousStart(), period.end());
        List<CurrencySales> money = new ArrayList<>();
        if (finance) {
            sales.forEach((currency, byDay) -> money.add(
                    new CurrencySales(currency, Money.exponent(currency), period.series(byDay))));
            money.sort(Comparator.comparingLong((CurrencySales s) -> s.sales().total()).reversed());
        }
        return new ShopDailyReport(period.days(), period.from(), period.to(), period.zone().getId(), finance,
                period.series(orders), money);
    }

    /** What sold best, in {@code currency} or else in the one most was sold in; by units without finance access. */
    @Transactional(readOnly = true)
    public ShopProductReport products(UUID actor, UUID shopId, Integer days, String timezone, String currency) {
        boolean finance = require(actor, shopId);
        ReportPeriod period = ReportPeriod.of(days, timezone);
        String code = currency == null || currency.isBlank() ? null : currency.trim().toUpperCase();
        if (code != null && !code.matches("[A-Z]{3}")) {
            throw badRequest("INVALID_CURRENCY");
        }
        if (finance && code == null) {
            code = jdbc.query("SELECT so.currency_code FROM seller_orders so WHERE" + COUNTED
                    + " GROUP BY 1 ORDER BY sum(so.subtotal_amount_minor) DESC,1 LIMIT 1",
                    rs -> rs.next() ? rs.getString(1).trim() : null, shopId, period.start(), period.end());
        }
        String shown = finance ? code : null;
        return new ShopProductReport(period.days(), period.from(), period.to(), shown,
                // Lines of a product removed since keep only the name they were sold under.
                sold("oi.product_id", "CASE WHEN oi.product_id IS NULL THEN oi.product_name_snapshot END",
                        "max(oi.product_name_snapshot)", "", shopId, period, shown, finance),
                sold("p.category_id", "p.category_id", "max(COALESCE(ct.name,c.category_key))",
                        " JOIN products p ON p.id=oi.product_id JOIN product_categories c ON c.id=p.category_id"
                                + " LEFT JOIN product_category_translations ct ON ct.category_id=c.id"
                                + " AND ct.language_code='en'", shopId, period, shown, finance));
    }

    /**
     * Returns and buyer problems by the day they were opened, the money given back for returns by the
     * day it was refunded, and why the returns of this period were asked for (most often first).
     */
    @Transactional(readOnly = true)
    public ShopReturnReport returns(UUID actor, UUID shopId, Integer days, String timezone) {
        boolean finance = require(actor, shopId);
        ReportPeriod period = ReportPeriod.of(days, timezone);
        String zone = period.zone().getId();
        Map<LocalDate, Long> requested = new HashMap<>();
        jdbc.query("SELECT (rr.requested_at AT TIME ZONE ?)::date,count(*) FROM return_requests rr JOIN seller_orders so "
                + "ON so.id=rr.seller_order_id WHERE so.shop_id=? AND rr.requested_at>=? AND rr.requested_at<? GROUP BY 1",
                rs -> {
                    requested.put(rs.getObject(1, LocalDate.class), rs.getLong(2));
                }, zone, shopId, period.previousStart(), period.end());
        Map<LocalDate, Long> problems = new HashMap<>();
        jdbc.query("SELECT (d.created_at AT TIME ZONE ?)::date,count(*) FROM marketplace_disputes d JOIN seller_orders so "
                + "ON so.id=d.seller_order_id WHERE so.shop_id=? AND d.dispute_type='BUYER_SELLER_CASE' "
                + "AND d.created_at>=? AND d.created_at<? GROUP BY 1", rs -> {
                    problems.put(rs.getObject(1, LocalDate.class), rs.getLong(2));
                }, zone, shopId, period.previousStart(), period.end());
        List<CurrencySales> refunded = !finance ? List.of()
                : byCurrency(period, "SELECT (r.created_at AT TIME ZONE ?)::date,r.currency_code,sum(r.amount_minor) "
                        + "FROM marketplace_refunds r JOIN seller_orders so ON so.id=r.seller_order_id WHERE so.shop_id=? "
                        + "AND r.reason LIKE 'RETURN:%' AND r.status IN ('REQUESTED','PENDING','SUCCEEDED') "
                        + "AND r.created_at>=? AND r.created_at<? GROUP BY 1,2 ORDER BY 2",
                        zone, shopId, period.previousStart(), period.end());
        List<ReasonCount> reasons = jdbc.query("SELECT rr.reason_code,count(*) FROM return_requests rr JOIN seller_orders so "
                + "ON so.id=rr.seller_order_id WHERE so.shop_id=? AND rr.requested_at>=? AND rr.requested_at<? "
                + "GROUP BY 1 ORDER BY 2 DESC,1", (rs, i) -> new ReasonCount(rs.getString(1), rs.getLong(2)), shopId,
                period.start(), period.end());
        return new ShopReturnReport(period.days(), period.from(), period.to(), zone, finance, period.series(requested),
                period.series(problems), refunded, reasons);
    }

    /** What buyers think of the shop and its products. Like the reviews themselves, every member of the shop may see it. */
    @Transactional(readOnly = true)
    public ShopReviewReport reviews(UUID actor, UUID shopId, Integer days, String timezone) {
        policy.requireShop(actor, shopId, null);
        ReportPeriod period = ReportPeriod.of(days, timezone);
        String zone = period.zone().getId();
        String ofProducts = "FROM product_reviews r JOIN products p ON p.id=r.product_id WHERE p.shop_id=? AND r.status='PUBLISHED'";
        String ofShop = "FROM shop_reviews r WHERE r.shop_id=? AND r.status='PUBLISHED'";
        Map<LocalDate, Long> received = new HashMap<>();
        jdbc.query("SELECT (x.created_at AT TIME ZONE ?)::date,count(*) FROM (SELECT r.created_at " + ofShop
                + " UNION ALL SELECT r.created_at " + ofProducts + ") x WHERE x.created_at>=? AND x.created_at<? GROUP BY 1", rs -> {
                    received.put(rs.getObject(1, LocalDate.class), rs.getLong(2));
                }, zone, shopId, shopId, period.previousStart(), period.end());
        Long unanswered = jdbc.queryForObject("SELECT count(*) " + ofShop + " AND r.seller_response IS NULL", Long.class, shopId);
        List<ProductRating> mostReviewed = jdbc.query("SELECT p.id,p.name,avg(r.rating),count(*) " + ofProducts
                + " GROUP BY p.id,p.name ORDER BY 4 DESC,3,p.name LIMIT " + TOP, (rs, i) -> new ProductRating(
                        rs.getObject(1, UUID.class), rs.getString(2), oneDecimal(rs.getDouble(3)), rs.getLong(4)), shopId);
        return new ShopReviewReport(period.days(), period.from(), period.to(), zone, ratings(ofShop, shopId),
                ratings(ofProducts, shopId), unanswered == null ? 0 : unanswered, period.series(received), mostReviewed);
    }

    private Ratings ratings(String from, UUID shopId) {
        Map<Integer, Long> stars = new LinkedHashMap<>();
        for (int n = 1; n <= 5; n++) {
            stars.put(n, 0L);
        }
        jdbc.query("SELECT r.rating,count(*) " + from + " GROUP BY 1", rs -> {
            stars.put(rs.getInt(1), rs.getLong(2));
        }, shopId);
        long count = stars.values().stream().mapToLong(Long::longValue).sum();
        long sum = stars.entrySet().stream().mapToLong(e -> e.getKey() * e.getValue()).sum();
        return new Ratings(count == 0 ? null : oneDecimal((double) sum / count), count, stars);
    }

    private static double oneDecimal(double value) {
        return Math.round(value * 10) / 10.0;
    }

    /** How the shop's discount codes are used, by the day of the orders. */
    @Transactional(readOnly = true)
    public ShopCodeReport codes(UUID actor, UUID shopId, Integer days, String timezone) {
        boolean finance = require(actor, shopId);
        ReportPeriod period = ReportPeriod.of(days, timezone);
        String zone = period.zone().getId();
        Map<LocalDate, Long> orders = new HashMap<>();
        jdbc.query("SELECT (so.created_at AT TIME ZONE ?)::date,count(*)" + WITH_CODE + COUNTED + " GROUP BY 1", rs -> {
            orders.put(rs.getObject(1, LocalDate.class), rs.getLong(2));
        }, zone, shopId, period.previousStart(), period.end());
        List<CurrencySales> moneyOff = !finance ? List.of()
                : byCurrency(period, "SELECT (so.created_at AT TIME ZONE ?)::date,so.currency_code,sum(r.amount_minor)"
                        + WITH_CODE + COUNTED + " GROUP BY 1,2 ORDER BY 2", zone, shopId, period.previousStart(), period.end());
        Map<UUID, CodeUse> codes = new LinkedHashMap<>();
        jdbc.query("SELECT d.id,d.code,so.currency_code,count(*) FILTER (WHERE so.created_at>=? AND so.created_at<?),"
                + "sum(so.subtotal_amount_minor-so.discount_amount_minor+so.shipping_amount_minor),sum(r.amount_minor)"
                + WITH_CODE + SOLD + " GROUP BY 1,2,3 ORDER BY 5 DESC,3", rs -> {
                    String currency = rs.getString(3).trim();
                    CodeTotal total = new CodeTotal(Money.of(rs.getLong(5), currency), Money.of(rs.getLong(6), currency));
                    codes.merge(rs.getObject(1, UUID.class),
                            new CodeUse(rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(4), finance ? List.of(total) : List.of()),
                            (a, b) -> new CodeUse(a.id(), a.code(), a.orders() + b.orders(),
                                    Stream.concat(a.totals().stream(), b.totals().stream()).toList()));
                }, period.start(), period.end(), shopId);
        return new ShopCodeReport(period.days(), period.from(), period.to(), zone, finance, period.series(orders), moneyOff,
                codes.values().stream().sorted(Comparator.comparingLong(CodeUse::orders).reversed()
                        .thenComparing(CodeUse::code)).toList());
    }

    private List<SoldRow> sold(String id, String alsoBy, String name, String joins, UUID shopId, ReportPeriod period,
            String currency, boolean finance) {
        List<Object> args = new ArrayList<>(List.of(shopId, period.start(), period.end()));
        if (currency != null) {
            args.add(currency);
        }
        args.add(TOP);
        return jdbc.query("SELECT " + id + "," + name + ",sum(oi.quantity) AS units,"
                + "sum(oi.unit_price_minor*oi.quantity-oi.discount_amount_minor) AS sales FROM order_items oi "
                + "JOIN seller_orders so ON so.id=oi.seller_order_id" + joins + " WHERE" + COUNTED
                + (currency == null ? "" : " AND so.currency_code=?")
                + " GROUP BY " + id + "," + alsoBy
                + " ORDER BY " + (finance ? "sales DESC,units DESC" : "units DESC") + ",2 LIMIT ?",
                (rs, i) -> new SoldRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getLong("units"),
                        currency == null ? null : Money.of(rs.getLong("sales"), currency)), args.toArray());
    }

    private boolean require(UUID actor, UUID shopId) {
        Access access = policy.requireShop(actor, shopId, null);
        if (!access.has(ORDERS) && !access.has(FINANCE)) {
            throw forbidden("SELLER_PERMISSION_REQUIRED");
        }
        return access.has(FINANCE);
    }
}
