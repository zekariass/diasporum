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
    private static final String COUNTED = " so.shop_id=? AND so.status NOT IN ('PAYMENT_PENDING','CANCELLED')"
            + " AND so.created_at>=? AND so.created_at<?";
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
