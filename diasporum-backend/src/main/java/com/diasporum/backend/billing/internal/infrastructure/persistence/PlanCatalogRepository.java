package com.diasporum.backend.billing.internal.infrastructure.persistence;

import com.diasporum.backend.billing.internal.application.PlanCatalogService.BusinessPlanView;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.ObjectMapper;

/** Plans, their entitlements and current prices. */
@Repository
public class PlanCatalogRepository {

    private static final String LIVE = "status IN ('TRIALING','ACTIVE','PAST_DUE','PAUSED')";
    private static final String BUSINESS_SELECT = "SELECT a.id,a.account_name,p.plan_key,p.display_name,"
            + "s.current_period_end FROM business_accounts a"
            + " LEFT JOIN billing_subscriptions s ON s.business_account_id=a.id AND s." + LIVE
            + " JOIN billing_plans p ON p.id=COALESCE(s.plan_id,"
            + "(SELECT id FROM billing_plans WHERE plan_key='BUSINESS_FREE'))";

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public PlanCatalogRepository(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public record PlanRow(UUID id, String planKey, String accountType, String displayName,
            String description, boolean free, boolean onSale) {
    }

    public record EntitlementRow(String displayName, String description, String quotaScope,
            boolean active, boolean enabled, Long quantityLimit, String resetPeriod,
            Map<String, Object> config) {
    }

    public record PriceRow(UUID id, UUID countryId, String countryName, String currencyCode,
            BigDecimal amount, String billingInterval, int intervalCount, String billingArrangement,
            String storeProductId) {
    }

    public List<PlanRow> plans() {
        return jdbc.query("SELECT id,plan_key,account_type,display_name,description,is_free,is_purchasable"
                        + " FROM billing_plans WHERE is_active"
                        + " ORDER BY account_type DESC,sort_order,plan_key",
                (rs, i) -> new PlanRow(rs.getObject("id", UUID.class), rs.getString("plan_key"),
                        rs.getString("account_type"), rs.getString("display_name"),
                        rs.getString("description"), rs.getBoolean("is_free"),
                        rs.getBoolean("is_purchasable")));
    }

    public void updatePlan(UUID id, String displayName, String description, boolean onSale) {
        jdbc.update("UPDATE billing_plans SET display_name=?,description=?,is_purchasable=? WHERE id=?",
                displayName, description, onSale, id);
    }

    /** Every feature by key; ones the plan has no row for come back as not enabled. */
    @SuppressWarnings("unchecked")
    public Map<String, EntitlementRow> entitlements(UUID planId) {
        var rows = new HashMap<String, EntitlementRow>();
        jdbc.query("SELECT f.feature_key,f.display_name,f.description,f.quota_scope,f.is_active,"
                        + "COALESCE(e.enabled,false) AS enabled,e.quantity_limit,e.reset_period,"
                        + "COALESCE(e.config,'{}'::jsonb)::text AS config FROM billing_features f"
                        + " LEFT JOIN billing_plan_entitlements e ON e.feature_id=f.id AND e.plan_id=?",
                rs -> {
                    rows.put(rs.getString("feature_key"), new EntitlementRow(rs.getString("display_name"),
                            rs.getString("description"), rs.getString("quota_scope"),
                            rs.getBoolean("is_active"), rs.getBoolean("enabled"),
                            rs.getObject("quantity_limit", Long.class), rs.getString("reset_period"),
                            json.readValue(rs.getString("config"), Map.class)));
                }, planId);
        return rows;
    }

    public void upsertEntitlement(UUID planId, String featureKey, boolean enabled, Long limit,
            String period, Map<String, Object> config) {
        jdbc.update("INSERT INTO billing_plan_entitlements(plan_id,feature_id,enabled,quantity_limit,"
                        + "reset_period,config) SELECT ?,id,?,?,?,?::jsonb FROM billing_features WHERE feature_key=?"
                        + " ON CONFLICT(plan_id,feature_id) DO UPDATE SET enabled=EXCLUDED.enabled,"
                        + "quantity_limit=EXCLUDED.quantity_limit,reset_period=EXCLUDED.reset_period,"
                        + "config=EXCLUDED.config",
                planId, enabled, limit, period, json.writeValueAsString(config), featureKey);
    }

    public long subscribers(UUID planId) {
        Long n = jdbc.queryForObject("SELECT count(*) FROM billing_subscriptions WHERE plan_id=? AND " + LIVE,
                Long.class, planId);
        return n == null ? 0 : n;
    }

    /** One row per country, currency and term: the newest price, which is the one being sold. */
    public List<PriceRow> currentPrices(UUID planId) {
        return jdbc.query("SELECT * FROM (SELECT DISTINCT ON (pr.country_id,pr.currency_code,pr.billing_interval,"
                        + "pr.interval_count,pr.billing_arrangement) pr.id,pr.country_id,c.name AS country_name,"
                        + "pr.currency_code,pr.amount,pr.billing_interval,pr.interval_count,"
                        + "pr.billing_arrangement,pr.provider_price_id FROM billing_plan_prices pr"
                        + " LEFT JOIN countries c ON c.id=pr.country_id WHERE pr.plan_id=? AND pr.is_active"
                        + " AND (pr.effective_until IS NULL OR pr.effective_until>now())"
                        + " ORDER BY pr.country_id,pr.currency_code,pr.billing_interval,pr.interval_count,"
                        + "pr.billing_arrangement,pr.effective_from DESC) q"
                        + " ORDER BY country_name NULLS FIRST,currency_code,billing_interval,interval_count",
                (rs, i) -> new PriceRow(rs.getObject("id", UUID.class), rs.getObject("country_id", UUID.class),
                        rs.getString("country_name"), rs.getString("currency_code"), rs.getBigDecimal("amount"),
                        rs.getString("billing_interval"), rs.getInt("interval_count"),
                        rs.getString("billing_arrangement"), rs.getString("provider_price_id")), planId);
    }

    // ---- business accounts ----

    public List<BusinessPlanView> businesses(String query, int limit) {
        return jdbc.query(BUSINESS_SELECT + " WHERE a.status<>'CLOSED' AND (strpos(lower(a.account_name),lower(?))>0 OR ?='')"
                + " ORDER BY a.account_name,a.id LIMIT ?", PlanCatalogRepository::business, query, query, limit);
    }

    public BusinessPlanView business(UUID id) {
        return jdbc.queryForObject(BUSINESS_SELECT + " WHERE a.id=?", PlanCatalogRepository::business, id);
    }

    public Optional<UUID> lockBusiness(UUID id) {
        return jdbc.query("SELECT id FROM business_accounts WHERE id=? FOR UPDATE",
                (rs, i) -> rs.getObject(1, UUID.class), id).stream().findFirst();
    }

    public void endBusinessSubscriptions(UUID businessAccountId) {
        jdbc.update("UPDATE billing_subscriptions SET status='CANCELED',canceled_at=now(),updated_at=now()"
                + " WHERE business_account_id=? AND " + LIVE, businessAccountId);
    }

    /** PREPAID, so the regular job expires it when the end date passes. */
    public void grantBusinessPlan(UUID businessAccountId, UUID planId, Instant endsAt) {
        jdbc.update("INSERT INTO billing_subscriptions(plan_id,business_account_id,status,billing_arrangement,"
                        + "source_type,current_period_start,current_period_end)"
                        + " VALUES(?,?,'ACTIVE','PREPAID','ADMIN_GRANT',now(),?)",
                planId, businessAccountId, endsAt == null ? null : Timestamp.from(endsAt));
    }

    private static BusinessPlanView business(ResultSet rs, int i) throws SQLException {
        Timestamp end = rs.getTimestamp("current_period_end");
        return new BusinessPlanView(rs.getObject("id", UUID.class), rs.getString("account_name"),
                rs.getString("plan_key"), rs.getString("display_name"), end == null ? null : end.toInstant());
    }
}
