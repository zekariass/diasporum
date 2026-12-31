package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.SHOP_ADMIN;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.instant;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.trim;

import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.DiscountCode;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.DiscountCodeInput;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Seller-managed discount codes. Codes are scoped to one shop; funding is always SELLER,
 * so a code can never reduce the platform's commission. Redemption is recorded once per
 * order (discount_redemptions unique key) when its payment settles; usage limits also count
 * orders still awaiting payment.
 */
@Service
public class DiscountService {
    /**
     * Uses of a code that count against its limits: settled redemptions, plus orders still awaiting
     * payment whose checkout carries the code (the redemption row is written only when the payment
     * settles). An unpaid order stops counting once it is cancelled, fails or expires, and becomes a
     * redemption in the transaction that marks it paid; one statement reads both, so an order
     * paid meanwhile is counted once. Columns: all uses, the buyer's uses. Parameters: buyer, code
     * id, code id.
     */
    private static final String USES = "SELECT count(*),count(*) FILTER (WHERE u.user_id=?) FROM ("
            + "SELECT r.user_id FROM discount_redemptions r WHERE r.discount_code_id=? "
            + "UNION ALL SELECT o.customer_user_id FROM orders o JOIN discount_codes dc ON dc.id=? "
            + "WHERE o.status='PAYMENT_PENDING' AND EXISTS(SELECT 1 FROM checkout_items ci "
            + "WHERE ci.checkout_session_id=o.checkout_session_id AND ci.shop_id=dc.shop_id "
            + "AND upper(btrim(ci.attributes_snapshot->>'code'))=dc.code) "
            + "AND NOT EXISTS(SELECT 1 FROM discount_redemptions r WHERE r.order_id=o.id AND r.discount_code_id=dc.id)"
            + ") u";

    private final JdbcTemplate jdbc;
    private final SellerAccessPolicy policy;
    private final AmountPrecision precision;

    public DiscountService(ShopSupport support, SellerAccessPolicy policy, AmountPrecision precision) {
        this.precision = precision;
        this.jdbc = support.jdbc();
        this.policy = policy;
    }

    public List<DiscountCode> list(UUID actor, UUID shopId) {
        policy.requireShop(actor, shopId, null);
        return jdbc.query("SELECT d.*,(SELECT count(*) FROM discount_redemptions r WHERE r.discount_code_id=d.id) AS redemptions "
                + "FROM discount_codes d WHERE d.shop_id=? ORDER BY d.created_at DESC LIMIT 200", (rs, i) -> map(rs), shopId);
    }

    private static DiscountCode map(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new DiscountCode(rs.getObject("id", UUID.class), rs.getObject("shop_id", UUID.class), rs.getString("code"),
                rs.getString("discount_type"), rs.getBigDecimal("discount_value"), rs.getString("currency_code") == null ? null
                        : rs.getString("currency_code").trim(),
                rs.getObject("minimum_order_amount_minor", Long.class), rs.getObject("total_usage_limit", Integer.class),
                rs.getObject("per_user_usage_limit", Integer.class), instant(rs, "starts_at"), instant(rs, "ends_at"),
                rs.getString("status"), rs.getLong("redemptions"));
    }

    @Transactional
    public DiscountCode create(UUID actor, UUID shopId, DiscountCodeInput in) {
        // A code is a price decision (up to 100% off): shop administrators only, not catalogue editors.
        policy.requireShop(actor, shopId, SHOP_ADMIN);
        String code = validate(in);
        UUID id = UUID.randomUUID();
        try {
            jdbc.update("INSERT INTO discount_codes(id,shop_id,code,discount_type,discount_value,currency_code,"
                    + "minimum_order_amount_minor,total_usage_limit,per_user_usage_limit,starts_at,ends_at) "
                    + "VALUES(?,?,?,?,?,?,?,?,?,?,?)", id, shopId, code, in.discountType().toUpperCase(), in.discountValue(),
                    in.currencyCode() == null ? null : in.currencyCode().toUpperCase(), in.minimumOrderAmountMinor(),
                    in.totalUsageLimit(), in.perUserUsageLimit(), java.sql.Timestamp.from(in.startsAt()),
                    java.sql.Timestamp.from(in.endsAt()));
        } catch (DuplicateKeyException e) {
            throw conflict("DISCOUNT_CODE_EXISTS");
        }
        return list(actor, shopId).stream().filter(c -> c.id().equals(id)).findFirst().orElseThrow();
    }

    @Transactional
    public DiscountCode setStatus(UUID actor, UUID shopId, UUID codeId, String status) {
        policy.requireShop(actor, shopId, SHOP_ADMIN);
        String target = status == null ? "" : status.toUpperCase();
        if (!List.of("ACTIVE", "PAUSED", "CANCELLED").contains(target)) {
            throw badRequest("INVALID_DISCOUNT_STATUS");
        }
        if (jdbc.update("UPDATE discount_codes SET status=? WHERE id=? AND shop_id=?", target, codeId, shopId) == 0) {
            throw notFound("DISCOUNT_CODE_NOT_FOUND");
        }
        return list(actor, shopId).stream().filter(c -> c.id().equals(codeId)).findFirst().orElseThrow();
    }

    private String validate(DiscountCodeInput in) {
        if (in == null || trim(in.code()) == null) {
            throw badRequest("DISCOUNT_CODE_REQUIRED");
        }
        String code = in.code().trim().toUpperCase(Locale.ROOT);
        if (code.length() < 3 || code.length() > 64 || !code.matches("^[A-Z0-9_-]+$")) {
            throw badRequest("INVALID_DISCOUNT_CODE");
        }
        String type = in.discountType() == null ? "" : in.discountType().toUpperCase();
        if ("FREE_SHIPPING".equals(type)) {
            if (in.discountValue() != null) {
                throw badRequest("FREE_SHIPPING_HAS_NO_VALUE");
            }
        } else if (!List.of("PERCENTAGE", "FIXED_AMOUNT").contains(type)) {
            throw badRequest("INVALID_DISCOUNT_TYPE");
        } else if (in.discountValue() == null || in.discountValue().signum() <= 0) {
            throw badRequest("DISCOUNT_VALUE_REQUIRED");
        }
        if ("PERCENTAGE".equals(type) && in.discountValue().compareTo(BigDecimal.valueOf(100)) > 0) {
            throw badRequest("PERCENTAGE_OVER_100");
        }
        if ("FIXED_AMOUNT".equals(type) && (in.currencyCode() == null || !in.currencyCode().matches("^[A-Za-z]{3}$"))) {
            throw badRequest("FIXED_AMOUNT_REQUIRES_CURRENCY");
        }
        if ("FIXED_AMOUNT".equals(type)) {
            long value;
            try {
                value = in.discountValue().longValueExact(); // minor units: a whole number
            } catch (ArithmeticException e) {
                throw badRequest("INVALID_DISCOUNT_VALUE");
            }
            precision.require(value, in.currencyCode().toUpperCase());
        }
        if (in.startsAt() == null || in.endsAt() == null || !in.endsAt().isAfter(in.startsAt())) {
            throw badRequest("INVALID_DISCOUNT_WINDOW");
        }
        return code;
    }

    /** Resolved, validated code for a shop or null when the code does not apply to this shop. */
    record ApplicableCode(UUID id, String code, String discountType, BigDecimal discountValue, String currencyCode,
            Long minimumOrderAmountMinor) {
    }

    /**
     * Returns the discount in minor units applied to one shop's pre-shipping subtotal.
     * Throws when the code is invalid for this checkout so the customer sees a precise reason.
     */
    public long apply(UUID actor, UUID shopId, String rawCode, long shopSubtotalMinor, String currency) {
        String code = rawCode.trim().toUpperCase(Locale.ROOT);
        Object[] row = jdbc.query("SELECT id,discount_type,discount_value,currency_code,minimum_order_amount_minor,"
                + "total_usage_limit,per_user_usage_limit FROM discount_codes WHERE shop_id=? AND code=? AND status='ACTIVE' "
                + "AND starts_at<=now() AND ends_at>now()", rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class),
                        rs.getString(2), rs.getBigDecimal(3), rs.getString(4), rs.getObject(5, Long.class),
                        rs.getObject(6, Integer.class), rs.getObject(7, Integer.class)} : null, shopId, code);
        if (row == null) {
            throw badRequest("DISCOUNT_CODE_INVALID");
        }
        Long minimum = (Long) row[4];
        if (minimum != null && shopSubtotalMinor < minimum) {
            throw badRequest("DISCOUNT_MINIMUM_NOT_MET");
        }
        // Advisory at quote time; placing the order re-checks under the code's lock.
        requireWithinLimits(actor, (UUID) row[0], (Integer) row[5], (Integer) row[6], false);
        String type = (String) row[1];
        if ("FREE_SHIPPING".equals(type)) {
            return 0; // handled by the shipping step: selected option becomes free
        }
        long discount;
        if ("PERCENTAGE".equals(type)) {
            discount = BigDecimal.valueOf(shopSubtotalMinor).multiply((BigDecimal) row[2])
                    .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP).longValueExact();
            // Rounded down to an amount the card provider can charge (KWD: whole 10 fils), so the
            // buyer never gets more than the advertised percentage.
            discount = precision.down(discount, currency);
        } else {
            String codeCurrency = row[3] == null ? null : ((String) row[3]).trim();
            if (!currency.equals(codeCurrency)) {
                throw badRequest("DISCOUNT_CURRENCY_MISMATCH");
            }
            discount = ((BigDecimal) row[2]).longValueExact();
        }
        return Math.min(discount, shopSubtotalMinor);
    }

    /** True when the code is a FREE_SHIPPING code valid for this shop/checkout. */
    public boolean freeShippingCode(UUID actor, UUID shopId, String rawCode, long shopSubtotalMinor, String currency) {
        try {
            String code = rawCode.trim().toUpperCase(Locale.ROOT);
            String type = jdbc.query("SELECT discount_type FROM discount_codes WHERE shop_id=? AND code=? AND status='ACTIVE' "
                    + "AND starts_at<=now() AND ends_at>now()", rs -> rs.next() ? rs.getString(1) : null, shopId, code);
            if (!"FREE_SHIPPING".equals(type)) {
                return false;
            }
            apply(actor, shopId, rawCode, shopSubtotalMinor, currency); // enforces limits/minimums
            return true;
        } catch (org.springframework.web.server.ResponseStatusException e) {
            throw e;
        }
    }

    private void requireWithinLimits(UUID actor, UUID codeId, Integer totalLimit, Integer perUserLimit,
            boolean placing) {
        if (totalLimit == null && perUserLimit == null) {
            return;
        }
        long[] uses = jdbc.query(USES, rs -> {
            rs.next();
            return new long[] {rs.getLong(1), rs.getLong(2)};
        }, actor, codeId, codeId);
        if (totalLimit != null && uses[0] >= totalLimit) {
            throw placing ? conflict("DISCOUNT_EXHAUSTED") : badRequest("DISCOUNT_EXHAUSTED");
        }
        if (perUserLimit != null && uses[1] >= perUserLimit) {
            throw placing ? conflict("DISCOUNT_ALREADY_USED") : badRequest("DISCOUNT_ALREADY_USED");
        }
    }

    /**
     * Re-checks, as the order is placed, the usage limits of every code its checkout carries.
     * Each limited code row is locked first, so checkouts using the same code are placed one at a
     * time and the later one counts the earlier one's unpaid order. Uses are counted afterwards,
     * in a new statement whose snapshot is taken once the lock is held: under READ COMMITTED a row
     * the other checkout only locked comes back with the locking statement's own older snapshot,
     * which would miss that order. NO KEY UPDATE serialises placements without blocking the
     * redemption insert of an order being paid (its foreign key takes only a KEY SHARE lock).
     */
    void lockAndCheckLimits(UUID actor, UUID checkoutSessionId) {
        List<Object[]> codes = jdbc.query("SELECT dc.id,dc.total_usage_limit,dc.per_user_usage_limit FROM discount_codes dc "
                + "WHERE (dc.total_usage_limit IS NOT NULL OR dc.per_user_usage_limit IS NOT NULL) "
                + "AND EXISTS(SELECT 1 FROM checkout_items ci WHERE ci.checkout_session_id=? AND ci.shop_id=dc.shop_id "
                + "AND upper(btrim(ci.attributes_snapshot->>'code'))=dc.code) ORDER BY dc.id FOR NO KEY UPDATE OF dc",
                (rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, Integer.class),
                        rs.getObject(3, Integer.class)}, checkoutSessionId);
        for (Object[] c : codes) {
            requireWithinLimits(actor, (UUID) c[0], (Integer) c[1], (Integer) c[2], true);
        }
    }

    void redeem(UUID orderId, UUID codeId, UUID userId, long amountMinor, String currency) {
        jdbc.update("INSERT INTO discount_redemptions(discount_code_id,user_id,order_id,amount_minor,currency_code,funding_party) "
                + "VALUES(?,?,?,?,?,'SELLER') ON CONFLICT(discount_code_id,order_id) DO NOTHING", codeId, userId, orderId,
                amountMinor, currency);
    }
}
