package com.diasporum.backend.businessaccounts.internal.application;

import com.diasporum.backend.billing.BillingApi;
import com.diasporum.backend.businessaccounts.internal.application.BusinessAccountAuthorization.Capabilities;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Read-only workspace billing view: the account's current subscription, what
 * its plan allows and how much is used, and recent orders. No payment or
 * subscription-mutation flow is fabricated — provider integration is a
 * separate milestone, so this view only reports what is actually stored.
 */
@Service
public class BusinessBillingService {

    private final JdbcTemplate jdbc;
    private final Membership membership;
    private final BillingApi billing;

    public BusinessBillingService(JdbcTemplate jdbc, Membership membership, BillingApi billing) {
        this.jdbc = jdbc;
        this.membership = membership;
        this.billing = billing;
    }

    @Transactional
    public BusinessBillingView billing(UUID actor, UUID accountId) {
        membership.requireCapability(actor, accountId, Capabilities::manageBilling);
        SeatsView seats = seats(accountId);
        return new BusinessBillingView(subscription(accountId), seats, limits(accountId, seats),
                entitlements(accountId), orders(accountId));
    }

    private SubscriptionView subscription(UUID accountId) {
        return jdbc.query("SELECT p.plan_key,p.display_name,s.status,"
                        + "s.current_period_start,s.current_period_end,"
                        + "s.cancel_at_period_end"
                        + " FROM billing_subscriptions s"
                        + " JOIN billing_plans p ON p.id=s.plan_id"
                        + " WHERE s.business_account_id=?"
                        + " ORDER BY s.created_at DESC LIMIT 1",
                (rs, i) -> new SubscriptionView(rs.getString("plan_key"),
                        rs.getString("display_name"), rs.getString("status"),
                        ts(rs, "current_period_start"),
                        ts(rs, "current_period_end"),
                        rs.getBoolean("cancel_at_period_end")),
                accountId).stream().findFirst().orElse(null);
    }

    private SeatsView seats(UUID accountId) {
        long used = jdbc.queryForObject("SELECT count(*)"
                        + " FROM business_account_members"
                        + " WHERE business_account_id=? AND accepted_at IS NOT NULL"
                        + " AND revoked_at IS NULL", Long.class, accountId);
        var plan = billing.businessAccess(accountId, "BUSINESS_TEAM_SEATS");
        return new SeatsView(used, plan.included() ? plan.limit() : null);
    }

    /** What the plan allows and how much of it is used; the free plan answers without a subscription. */
    private List<LimitView> limits(UUID accountId, SeatsView seats) {
        return List.of(new LimitView("BUSINESS_TEAM_SEATS", seats.used(), seats.limit(), false),
                counted(accountId, "BUSINESS_PROFILE_CREATE", "SELECT count(*) FROM business_listings"
                        + " WHERE business_account_id=? AND deleted_at IS NULL AND status<>'DELETED'"),
                counted(accountId, "BUSINESS_LOCATION_CREATE", "SELECT count(*) FROM business_locations bl"
                        + " JOIN business_listings b ON b.id=bl.business_id WHERE b.business_account_id=?"
                        + " AND bl.is_active AND b.deleted_at IS NULL"),
                metered(accountId, "AD_CAMPAIGN_CREATE"), metered(accountId, "BUSINESS_AD_CREDIT"));
    }

    private LimitView counted(UUID accountId, String featureKey, String countSql) {
        var plan = billing.businessAccess(accountId, featureKey);
        Long used = jdbc.queryForObject(countSql, Long.class, accountId);
        return new LimitView(featureKey, used == null ? 0 : used, plan.included() ? plan.limit() : null, false);
    }

    private LimitView metered(UUID accountId, String featureKey) {
        var plan = billing.businessAccess(accountId, featureKey);
        if (!plan.included()) return new LimitView(featureKey, 0, 0L, true);
        if (plan.limit() == null) return new LimitView(featureKey, 0, null, true);
        Long left = billing.preview(null, accountId, featureKey, "BUSINESS_ACCOUNT", accountId, 1)
                .remainingFreeQuota();
        return new LimitView(featureKey, left == null ? 0 : Math.max(0, plan.limit() - left), plan.limit(), true);
    }

    private List<EntitlementView> entitlements(UUID accountId) {
        return jdbc.query("SELECT f.feature_key,f.display_name,f.feature_kind,"
                        + "e.enabled,e.quantity_limit,e.reset_period"
                        + " FROM billing_subscriptions s"
                        + " JOIN billing_plan_entitlements e ON e.plan_id=s.plan_id"
                        + " JOIN billing_features f ON f.id=e.feature_id"
                        + " WHERE s.business_account_id=?"
                        + " AND s.status IN ('TRIALING','ACTIVE','PAST_DUE','PAUSED')"
                        + " ORDER BY f.feature_key",
                (rs, i) -> new EntitlementView(rs.getString("feature_key"),
                        rs.getString("display_name"), rs.getString("feature_kind"),
                        rs.getBoolean("enabled"),
                        rs.getObject("quantity_limit", Long.class),
                        rs.getString("reset_period")),
                accountId);
    }

    private List<OrderView> orders(UUID accountId) {
        return jdbc.query("SELECT id,status,currency_code,total_amount,"
                        + "created_at,paid_at FROM billing_orders"
                        + " WHERE business_account_id=?"
                        + " ORDER BY created_at DESC,id LIMIT 20",
                (rs, i) -> new OrderView(rs.getObject("id", UUID.class),
                        rs.getString("status"), rs.getString("currency_code"),
                        rs.getBigDecimal("total_amount"),
                        ts(rs, "created_at"), ts(rs, "paid_at")),
                accountId);
    }

    private static Instant ts(java.sql.ResultSet rs, String column)
            throws java.sql.SQLException {
        var t = rs.getTimestamp(column);
        return t == null ? null : t.toInstant();
    }

    public record BusinessBillingView(SubscriptionView subscription,
            SeatsView seats, List<LimitView> limits, List<EntitlementView> entitlements,
            List<OrderView> orders) {
    }

    public record SubscriptionView(String planKey, String displayName,
            String status, Instant currentPeriodStart,
            Instant currentPeriodEnd, boolean cancelAtPeriodEnd) {
    }

    public record SeatsView(long used, Long limit) {
    }

    /** {@code limit} null: no limit. {@code monthly}: use counts again each billing period. */
    public record LimitView(String featureKey, long used, Long limit, boolean monthly) {
    }

    public record EntitlementView(String featureKey, String displayName,
            String featureKind, boolean enabled, Long quantityLimit,
            String resetPeriod) {
    }

    public record OrderView(UUID id, String status, String currencyCode,
            java.math.BigDecimal totalAmount, Instant createdAt,
            Instant paidAt) {
    }
}
