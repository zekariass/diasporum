package com.diasporum.backend.shopmarketplace.internal.application;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Resolves the platform commission for a seller order from marketplace_commission_rules.
 *
 * <p>Rules are matched per order line against the line's product category, so a seller order
 * that mixes categories is charged each line's own rate. Precedence for a line: shop+category,
 * shop-only, category-only, global; ties broken by {@code priority}. Shipping is charged at the
 * rate of the best rule that is not category-specific, and a rule's fixed fee applies once per
 * seller order (taken from that same non-category rule). A category rule never leaks onto
 * other categories. A fixed fee is an amount in its rule's currency, so it applies only to orders
 * in that currency (a fee without a currency is never applied: a flat 100 cannot mean 100 USD and
 * 100 JPY at once). Computed on the pre-tax amount, only on the server; integer truncation favours
 * the seller.
 */
@Service
public class CommissionService {
    private final JdbcTemplate jdbc;

    public CommissionService(ShopSupport support) {
        this.jdbc = support.jdbc();
    }

    /** One order line: its product category and its post-discount amount (excluding tax). */
    public record Line(UUID categoryId, long baseMinor) {
    }

    private record Rule(Integer bps, Long fixedFee, String feeCurrency) {
        long rate(long base) {
            return bps == null ? 0 : base * bps / 10000;
        }
    }

    /** Commission in minor units for one seller order. Never exceeds the commissionable base. */
    public long commission(UUID shopId, List<Line> lines, long shippingMinor, String currency) {
        long total = 0;
        long base = shippingMinor;
        for (Line line : lines) {
            Rule rule = rule(shopId, line.categoryId(), currency);
            total += rule == null ? 0 : rule.rate(line.baseMinor());
            base += line.baseMinor();
        }
        Rule orderRule = rule(shopId, null, currency);
        if (orderRule != null) {
            total += orderRule.rate(shippingMinor);
            if (orderRule.fixedFee() != null && currency.equals(orderRule.feeCurrency())) {
                total += orderRule.fixedFee();
            }
        }
        return Math.max(0, Math.min(total, base));
    }

    /** Best rule for (shop, category); {@code categoryId == null} restricts to non-category rules. */
    private Rule rule(UUID shopId, UUID categoryId, String currency) {
        return jdbc.query("SELECT commission_basis_points,fixed_fee_minor,currency_code::text FROM marketplace_commission_rules "
                + "WHERE status='ACTIVE' AND effective_from<=now() AND (effective_until IS NULL OR effective_until>now()) "
                + "AND (shop_id=? OR shop_id IS NULL) AND (currency_code IS NULL OR currency_code=?) "
                + "AND (category_id IS NULL OR category_id=?::uuid) "
                + "ORDER BY (shop_id IS NOT NULL) DESC,(category_id IS NOT NULL) DESC,priority DESC,effective_from DESC "
                + "LIMIT 1",
                rs -> rs.next() ? new Rule(rs.getObject(1, Integer.class), rs.getObject(2, Long.class),
                        rs.getString(3) == null ? null : rs.getString(3).trim()) : null,
                shopId, currency, categoryId);
    }
}
