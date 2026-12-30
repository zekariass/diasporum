package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.BillingApi;
import java.sql.Timestamp;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.temporal.TemporalAdjusters;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/** JDBC entitlement resolver with durable grant and quota usage accounting. */
@Service
public class BillingService implements BillingApi {

    private static final String IN_GOOD_STANDING = "s.status IN ('ACTIVE','TRIALING')"
            + " AND (s.current_period_end IS NULL OR s.current_period_end>now())";

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public BillingService(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Override
    @Transactional(readOnly = true)
    public FeatureAccess personalAccess(UUID userId, String featureKey) {
        return access("user_id", "FREE", userId, featureKey);
    }

    @Override
    @Transactional(readOnly = true)
    public FeatureAccess businessAccess(UUID businessAccountId, String featureKey) {
        return access("business_account_id", "BUSINESS_FREE", businessAccountId, featureKey);
    }

    private FeatureAccess access(String ownerColumn, String freePlanKey, UUID ownerId, String featureKey) {
        if (ownerId == null || featureKey == null) {
            return FeatureAccess.NONE;
        }
        return jdbc.query("SELECT e.quantity_limit,e.config::text FROM billing_plan_entitlements e"
                        + " JOIN billing_features f ON f.id=e.feature_id AND f.is_active AND f.feature_key=?"
                        + " WHERE e.enabled AND e.plan_id=COALESCE((SELECT s.plan_id FROM billing_subscriptions s"
                        + " JOIN billing_plans p ON p.id=s.plan_id AND p.is_active WHERE s." + ownerColumn + "=? AND "
                        + IN_GOOD_STANDING + " ORDER BY s.created_at DESC LIMIT 1),"
                        + "(SELECT id FROM billing_plans WHERE plan_key=? AND is_active))",
                (rs, i) -> new FeatureAccess(true, rs.getObject("quantity_limit", Long.class),
                        config(rs.getString("config"))), featureKey, ownerId, freePlanKey)
                .stream().findFirst().orElse(FeatureAccess.NONE);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> config(String value) {
        return value == null ? Map.of() : json.readValue(value, Map.class);
    }

    @Override
    @Transactional(readOnly = true)
    public Set<UUID> premiumBadgeHolders(Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Set.of();
        }
        return new HashSet<>(jdbc.queryForList("SELECT DISTINCT s.user_id FROM billing_subscriptions s"
                        + " JOIN billing_plans p ON p.id=s.plan_id AND p.is_active AND NOT p.is_free"
                        + " JOIN billing_plan_entitlements e ON e.plan_id=p.id AND e.enabled"
                        + " JOIN billing_features f ON f.id=e.feature_id AND f.is_active"
                        + " AND f.feature_key='PREMIUM_BADGE'"
                        + " JOIN user_privacy_settings ps ON ps.user_id=s.user_id AND ps.show_premium_badge"
                        + " WHERE s.user_id=ANY(?) AND " + IN_GOOD_STANDING,
                UUID.class, (Object) userIds.toArray(new UUID[0])));
    }

    @Override
    public boolean hasActivePremium(UUID userId) {
        if (userId == null) {
            return false;
        }
        return exists("SELECT 1 FROM billing_subscriptions s"
                + " JOIN billing_plans p ON p.id=s.plan_id"
                + " WHERE s.user_id=? AND s.status IN ('ACTIVE','TRIALING')"
                + " AND p.account_type='PERSONAL' AND p.is_free=false"
                + " AND (s.current_period_end IS NULL OR s.current_period_end > now())", userId);
    }

    @Override
    @Transactional
    public void consumePersonalFeature(UUID userId, String featureKey, String idempotencyKey) {
        if (userId == null || featureKey == null || idempotencyKey == null) {
            throw badRequest();
        }
        if (exists("SELECT 1 FROM billing_usage_records WHERE user_id=?"
                + " AND idempotency_key=?", userId, idempotencyKey)) {
            return;
        }
        Feature feature = jdbc.query("SELECT id FROM billing_features"
                        + " WHERE feature_key=? AND is_active=true",
                (rs, i) -> new Feature(rs.getObject("id", UUID.class)), featureKey)
                .stream().findFirst().orElseThrow(() -> denied("FEATURE_NOT_ENTITLED"));
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", rs -> null,
                userId + ":" + featureKey);

        Subscription subscription = jdbc.query("SELECT plan_id,current_period_start"
                        + " FROM billing_subscriptions WHERE user_id=?"
                        + " AND status IN ('TRIALING','ACTIVE','PAST_DUE','PAUSED')"
                        + " ORDER BY created_at DESC LIMIT 1",
                (rs, i) -> new Subscription(rs.getObject("plan_id", UUID.class),
                        rs.getTimestamp("current_period_start") == null ? null
                                : rs.getTimestamp("current_period_start").toInstant()), userId)
                .stream().findFirst().orElse(null);
        UUID planId = subscription == null ? freePlanId() : subscription.planId();
        Entitlement entitlement = jdbc.query("SELECT enabled,quantity_limit,reset_period"
                        + " FROM billing_plan_entitlements WHERE plan_id=? AND feature_id=?",
                (rs, i) -> new Entitlement(rs.getBoolean("enabled"),
                        rs.getObject("quantity_limit", Long.class),
                        rs.getString("reset_period")), planId, feature.id())
                .stream().findFirst().orElse(null);

        if (entitlement != null && entitlement.enabled()) {
            if (entitlement.quantityLimit() == null
                    || used(entitlement, subscription, userId, feature.id())
                    < entitlement.quantityLimit()) {
                insertUsage(userId, feature.id(), idempotencyKey);
                return;
            }
        }
        if (consumeGrant(userId, feature.id(), idempotencyKey)) {
            return;
        }
        if (entitlement != null && entitlement.enabled()
                && entitlement.quantityLimit() != null) {
            throw denied("FEATURE_QUOTA_EXCEEDED");
        }
        throw denied("FEATURE_NOT_ENTITLED");
    }

    private UUID freePlanId() {
        return jdbc.query("SELECT id FROM billing_plans"
                        + " WHERE plan_key='FREE' AND account_type='PERSONAL'",
                (rs, i) -> rs.getObject("id", UUID.class)).stream().findFirst()
                .orElseThrow(() -> denied("FEATURE_NOT_ENTITLED"));
    }

    private UUID personalFreePlanId() {
        return jdbc.query("SELECT id FROM billing_plans"
                        + " WHERE plan_key='FREE' AND account_type='PERSONAL' AND is_active=true",
                (rs, i) -> rs.getObject("id", UUID.class)).stream().findFirst().orElse(null);
    }

    private UUID businessFreePlanId() {
        return jdbc.query("SELECT id FROM billing_plans"
                        + " WHERE plan_key='BUSINESS_FREE' AND account_type='BUSINESS' AND is_active=true",
                (rs, i) -> rs.getObject("id", UUID.class)).stream().findFirst().orElse(null);
    }

    private long used(Entitlement entitlement, Subscription subscription,
            UUID userId, UUID featureId) {
        Instant start = periodStart(entitlement.resetPeriod(), subscription);
        if (start == null) {
            Long count = jdbc.queryForObject("SELECT COALESCE(sum(quantity),0) FROM billing_usage_records"
                    + " WHERE user_id=? AND feature_id=? AND reversed_at IS NULL",
                    Long.class, userId, featureId);
            return count == null ? 0 : count;
        }
        Long count = jdbc.queryForObject("SELECT COALESCE(sum(quantity),0) FROM billing_usage_records"
                        + " WHERE user_id=? AND feature_id=? AND occurred_at>=?"
                        + " AND reversed_at IS NULL",
                Long.class, userId, featureId, java.sql.Timestamp.from(start));
        return count == null ? 0 : count;
    }

    private Instant periodStart(String period, Subscription subscription) {
        if (period == null || "NEVER".equals(period)) {
            return null;
        }
        if ("SUBSCRIPTION_PERIOD".equals(period)) {
            return subscription == null ? null : subscription.currentPeriodStart();
        }
        ZonedDateTime now = Instant.now().atZone(ZoneOffset.UTC);
        return switch (period) {
            case "DAY" -> now.toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant();
            case "WEEK" -> now.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
                    .toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant();
            case "MONTH" -> now.withDayOfMonth(1).toLocalDate()
                    .atStartOfDay(ZoneOffset.UTC).toInstant();
            case "YEAR" -> now.withDayOfYear(1).toLocalDate()
                    .atStartOfDay(ZoneOffset.UTC).toInstant();
            default -> throw denied("FEATURE_NOT_ENTITLED");
        };
    }

    private boolean consumeGrant(UUID userId, UUID featureId, String idempotencyKey) {
        List<UUID> grants = jdbc.query("SELECT id FROM billing_entitlement_grants"
                        + " WHERE user_id=? AND feature_id=? AND status='ACTIVE'"
                        + " AND starts_at<=now() AND (expires_at IS NULL OR expires_at>now())"
                        + " ORDER BY created_at,id FOR UPDATE",
                (rs, i) -> rs.getObject("id", UUID.class), userId, featureId);
        for (UUID grantId : grants) {
            int updated = jdbc.update("UPDATE billing_entitlement_grants SET"
                    + " quantity_used=quantity_used+1,"
                    + " status=CASE WHEN quantity_granted IS NOT NULL"
                    + " AND quantity_used+1>=quantity_granted THEN 'EXHAUSTED' ELSE status END"
                    + " WHERE id=? AND (quantity_granted IS NULL OR quantity_used<quantity_granted)",
                    grantId);
            if (updated == 1) {
                insertUsage(userId, featureId, idempotencyKey);
                return true;
            }
        }
        return false;
    }

    private void insertUsage(UUID userId, UUID featureId, String idempotencyKey) {
        jdbc.update("INSERT INTO billing_usage_records(feature_id,user_id,quantity,idempotency_key)"
                + " VALUES(?,?,1,?) ON CONFLICT(user_id,idempotency_key) DO NOTHING",
                featureId, userId, idempotencyKey);
    }

    private boolean exists(String sql, Object... args) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(" + sql + ")",
                Boolean.class, args));
    }

    private static ResponseStatusException denied(String reason) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, reason);
    }

    private static ResponseStatusException badRequest() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_BILLING_COMMAND");
    }

    private record Feature(UUID id) {
    }

    private record Subscription(UUID planId, Instant currentPeriodStart) {
    }

    private record Entitlement(boolean enabled, Long quantityLimit, String resetPeriod) {
    }

    @Override
    @Transactional
    public EntitlementDecision consumePersonalQuota(UUID userId,
            String featureKey, String targetType, UUID targetId,
            String idempotencyKey) {
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
                Object.class, userId + ":" + featureKey);
        UUID previousTarget = jdbc.query("SELECT target_id FROM billing_usage_records"
                        + " WHERE user_id=? AND idempotency_key=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null,
                userId, idempotencyKey);
        if (previousTarget != null) {
            return new EntitlementDecision(previousTarget.equals(targetId),
                    previousTarget.equals(targetId) ? "OK" : "IDEMPOTENCY_CONFLICT", 0);
        }

        Subscription subscription = jdbc.query("SELECT s.plan_id,s.current_period_start "
                        + "FROM billing_subscriptions s JOIN billing_plans p ON p.id=s.plan_id "
                        + "AND p.is_active=true AND p.account_type='PERSONAL' "
                        + "WHERE s.user_id=? AND s.status IN ('TRIALING','ACTIVE') "
                        + "ORDER BY s.created_at DESC LIMIT 1",
                (rs, i) -> new Subscription(rs.getObject("plan_id", UUID.class),
                        rs.getTimestamp("current_period_start") == null ? null
                                : rs.getTimestamp("current_period_start").toInstant()), userId)
                .stream().findFirst().orElse(null);
        // Users without a billing subscription resolve against the FREE plan, the
        // same fallback consumePersonalFeature applies for feature consumption.
        UUID planId = subscription != null ? subscription.planId() : personalFreePlanId();
        if (planId == null) {
            return new EntitlementDecision(false, "ENTITLEMENT_NOT_CONFIGURED", 0);
        }
        Config config = jdbc.query("SELECT f.id AS feature_id,f.quota_scope,bpe.quantity_limit,"
                        + "bpe.reset_period FROM billing_plan_entitlements bpe "
                        + "JOIN billing_features f ON f.id=bpe.feature_id AND f.is_active=true "
                        + "WHERE bpe.plan_id=? AND f.feature_key=? AND bpe.enabled=true",
                (rs, i) -> new Config(rs.getObject("feature_id", UUID.class),
                        rs.getString("quota_scope"), rs.getObject("quantity_limit", Long.class),
                        rs.getString("reset_period"),
                        subscription == null ? null : subscription.currentPeriodStart()),
                planId, featureKey).stream().findFirst().orElse(null);
        if (config == null) {
            return new EntitlementDecision(false, "ENTITLEMENT_NOT_CONFIGURED", 0);
        }
        if (config.limit() == null || config.resetPeriod() == null) {
            return new EntitlementDecision(false, "ENTITLEMENT_NOT_CONFIGURED", 0);
        }
        Instant from = periodStart(config.resetPeriod(), config.subscriptionStart());
        if (from == null) {
            return new EntitlementDecision(false, "ENTITLEMENT_NOT_CONFIGURED", 0);
        }
        var usageSql = new StringBuilder("SELECT COALESCE(SUM(quantity),0) "
                + "FROM billing_usage_records WHERE user_id=? AND feature_id=? "
                + "AND occurred_at>=? AND reversed_at IS NULL");
        var usageArgs = new java.util.ArrayList<>();
        usageArgs.add(userId);
        usageArgs.add(config.featureId());
        usageArgs.add(Timestamp.from(from));
        if (!"ACCOUNT".equals(config.quotaScope())) {
            if (targetType == null || targetId == null) {
                return new EntitlementDecision(false, "BILLING_TARGET_REQUIRED", 0);
            }
            usageSql.append(" AND target_type=? AND target_id=?");
            usageArgs.add(targetType);
            usageArgs.add(targetId);
        }
        long used = jdbc.queryForObject(usageSql.toString(), Long.class, usageArgs.toArray());
        if (used >= config.limit()) {
            return new EntitlementDecision(false, "QUOTA_EXCEEDED", 0);
        }
        jdbc.update("INSERT INTO billing_usage_records(feature_id,user_id,quantity,"
                + "target_type,target_id,idempotency_key) VALUES(?,?,1,?,?,?)",
                config.featureId(), userId, targetType, targetId, idempotencyKey);
        return new EntitlementDecision(true, "OK", config.limit() - used - 1);
    }

    private Instant periodStart(String resetPeriod, Instant subscriptionStart) {
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        return switch (resetPeriod) {
            case "DAY" -> today.atStartOfDay().toInstant(ZoneOffset.UTC);
            case "WEEK" -> today.with(DayOfWeek.MONDAY).atStartOfDay()
                    .toInstant(ZoneOffset.UTC);
            case "MONTH" -> today.withDayOfMonth(1).atStartOfDay()
                    .toInstant(ZoneOffset.UTC);
            case "YEAR" -> today.withDayOfYear(1).atStartOfDay()
                    .toInstant(ZoneOffset.UTC);
            case "NEVER" -> Instant.EPOCH;
            case "SUBSCRIPTION_PERIOD" -> subscriptionStart;
            default -> null;
        };
    }

    private record Config(UUID featureId, String quotaScope, Long limit, String resetPeriod,
            Instant subscriptionStart) {
    }

    private record Grant(UUID id, Long granted, long used) {
    }

    @Override
    @Transactional
    public ConsumptionResult consume(UUID userId, UUID businessAccountId,
            String featureKey, String targetType, UUID targetId,
            String idempotencyKey) {
        if ((userId == null) == (businessAccountId == null)) {
            throw new IllegalArgumentException("Exactly one billing owner is required");
        }
        String ownerColumn = userId == null ? "business_account_id" : "user_id";
        UUID ownerId = userId == null ? businessAccountId : userId;
        var featureIds = jdbc.queryForList(
                "SELECT id FROM billing_features WHERE feature_key=? AND is_active",
                UUID.class, featureKey);
        if (featureIds.isEmpty()) {
            return ConsumptionResult.NOT_CONFIGURED;
        }
        UUID featureId = featureIds.get(0);
        Integer prior = jdbc.queryForObject("SELECT count(*) FROM billing_usage_records"
                + " WHERE " + ownerColumn + "=? AND idempotency_key=?",
                Integer.class, ownerId, idempotencyKey);
        if (prior != null && prior > 0) {
            return ConsumptionResult.ALREADY_CONSUMED;
        }

        List<Grant> grants = jdbc.query("SELECT id,quantity_granted,quantity_used"
                        + " FROM billing_entitlement_grants WHERE feature_id=? AND "
                        + ownerColumn + "=? AND status='ACTIVE' AND starts_at<=now()"
                        + " AND (expires_at IS NULL OR expires_at>now())"
                        + " AND (quantity_granted IS NULL OR quantity_used<quantity_granted)"
                        + " ORDER BY expires_at NULLS LAST,created_at,id FOR UPDATE",
                (rs, i) -> new Grant(rs.getObject("id", UUID.class),
                        rs.getObject("quantity_granted", Long.class),
                        rs.getLong("quantity_used")), featureId, ownerId);
        if (grants.isEmpty()) {
            return isConfigured(featureId, ownerColumn, ownerId)
                    ? ConsumptionResult.ENTITLEMENT_REQUIRED
                    : ConsumptionResult.NOT_CONFIGURED;
        }

        Grant grant = grants.get(0);
        jdbc.update("UPDATE billing_entitlement_grants SET quantity_used=quantity_used+1,"
                + "status=CASE WHEN quantity_granted IS NOT NULL"
                + " AND quantity_used+1>=quantity_granted THEN 'EXHAUSTED'"
                + " ELSE status END WHERE id=?", grant.id());
        jdbc.update("INSERT INTO billing_usage_records(id,feature_id," + ownerColumn
                        + ",quantity,target_type,target_id,idempotency_key)"
                        + " VALUES(?,?,?,1,?,?,?)", UUID.randomUUID(), featureId,
                ownerId, targetType, targetId, idempotencyKey);
        return ConsumptionResult.CONSUMED;
    }

    private boolean isConfigured(UUID featureId, String ownerColumn, UUID ownerId) {
        Integer grants = jdbc.queryForObject("SELECT count(*)"
                + " FROM billing_entitlement_grants WHERE feature_id=? AND "
                + ownerColumn + "=? AND status IN ('ACTIVE','EXHAUSTED')",
                Integer.class, featureId, ownerId);
        if (grants != null && grants > 0) {
            return true;
        }
        Integer plans = jdbc.queryForObject("SELECT count(*)"
                + " FROM billing_plan_entitlements e"
                + " JOIN billing_subscriptions s ON s.plan_id=e.plan_id"
                + " WHERE e.feature_id=? AND e.enabled AND s." + ownerColumn
                + "=? AND s.status IN ('TRIALING','ACTIVE','PAST_DUE','PAUSED')",
                Integer.class, featureId, ownerId);
        return plans != null && plans > 0;
    }

    // ---- command-based preview, consumption and reversal ----

    private record VFeature(UUID id, String quotaScope) {
    }

    private record VUsage(UUID id, UUID featureId, long quantity, String targetType,
            UUID targetId, UUID grantId, Instant reversedAt) {
    }

    private record VGrant(UUID id, Long quantityGranted, long quantityUsed) {
        Long remaining() {
            return quantityGranted == null ? null : quantityGranted - quantityUsed;
        }
    }

    private record VSubscription(UUID planId, Instant currentPeriodStart) {
    }

    private record VEntitlement(Long quantityLimit, String resetPeriod,
            Instant subscriptionPeriodStart) {
    }

    private record VAllowance(VGrant grant, VEntitlement entitlement, long used) {
        boolean enabled() {
            return grant != null || entitlement != null;
        }

        boolean canConsume(long quantity) {
            if (grant != null) {
                return grant.remaining() == null || grant.remaining() >= quantity;
            }
            return entitlement != null && (entitlement.quantityLimit() == null
                    || used + quantity <= entitlement.quantityLimit());
        }

        Long remainingFreeQuota(long quantity) {
            if (grant != null || entitlement == null || entitlement.quantityLimit() == null) {
                return null;
            }
            return Math.max(0, entitlement.quantityLimit() - used);
        }
    }

    @Override
    @Transactional
    public ActionEligibility previewPersonalFeature(UUID userId, String featureKey,
            String targetType, UUID targetId) {
        if (userId == null || featureKey == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "INVALID_CONSUMPTION_REQUEST");
        }
        String key = featureKey.trim().toUpperCase(Locale.ROOT);
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
                Object.class, userId + ":" + key);
        VFeature feature = feature(key);
        if (feature == null) {
            return ActionEligibility.denied("ENTITLEMENT_NOT_CONFIGURED");
        }
        if (!validTarget(feature, targetType, targetId)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "BILLING_TARGET_REQUIRED");
        }
        VAllowance allowance = resolveAllowance(feature, true, userId,
                targetType, targetId, 1, true);
        if (!allowance.enabled()) {
            return ActionEligibility.denied("ENTITLEMENT_NOT_CONFIGURED");
        }
        boolean allowed = allowance.canConsume(1);
        if (allowance.grant() != null) {
            return new ActionEligibility(allowed, true, true, 1, null,
                    allowance.grant().remaining(), "CREDIT_GRANT",
                    allowed ? "OK" : "ENTITLEMENT_QUOTA_EXCEEDED");
        }
        return new ActionEligibility(allowed, false, true, 1,
                allowance.remainingFreeQuota(1), null, "PLAN_ENTITLEMENT",
                allowed ? "OK" : "ENTITLEMENT_QUOTA_EXCEEDED");
    }

    @Override
    @Transactional
    public ActionEligibility preview(UUID userId, UUID businessAccountId, String featureKey,
            String targetType, UUID targetId, long quantity) {
        if ((userId == null) == (businessAccountId == null) || featureKey == null
                || !featureKey.matches("[A-Za-z0-9_]+") || quantity <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "INVALID_CONSUMPTION_REQUEST");
        }
        String key = featureKey.trim().toUpperCase(Locale.ROOT);
        VFeature feature = jdbc.query("SELECT id,quota_scope FROM billing_features "
                        + "WHERE feature_key=? AND is_active",
                (rs, i) -> new VFeature(rs.getObject("id", UUID.class),
                        rs.getString("quota_scope")), key)
                .stream().findFirst().orElse(null);
        if (feature == null) {
            return ActionEligibility.denied("ENTITLEMENT_NOT_CONFIGURED");
        }
        if (!validTarget(feature, targetType, targetId)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "BILLING_TARGET_REQUIRED");
        }
        boolean personal = userId != null;
        VAllowance allowance;
        try {
            allowance = resolveAllowance(feature, personal, personal ? userId : businessAccountId,
                    targetType, targetId, quantity, false);
        } catch (ResponseStatusException e) {
            return ActionEligibility.denied("ENTITLEMENT_NOT_CONFIGURED");
        }
        if (!allowance.enabled()) {
            return ActionEligibility.denied("ENTITLEMENT_NOT_CONFIGURED");
        }
        boolean allowed = allowance.canConsume(quantity);
        String reason = allowed ? "OK" : "ENTITLEMENT_QUOTA_EXCEEDED";
        if (allowance.grant() != null) {
            String accountColumn = personal ? "user_id" : "business_account_id";
            // The balance shown to the account is every active grant, not only
            // the one the next unit would be taken from. NULL = unlimited.
            Long balance = jdbc.queryForObject("SELECT CASE WHEN bool_or(quantity_granted IS NULL) "
                    + "THEN NULL ELSE COALESCE(sum(quantity_granted-quantity_used),0) END "
                    + "FROM billing_entitlement_grants WHERE feature_id=? AND " + accountColumn
                    + "=? AND status='ACTIVE' AND starts_at<=now() "
                    + "AND (expires_at IS NULL OR expires_at>now())", Long.class, feature.id(),
                    personal ? userId : businessAccountId);
            return new ActionEligibility(allowed, true, true, quantity, null,
                    balance, "CREDIT_GRANT", reason);
        }
        return new ActionEligibility(allowed, false, true, quantity,
                allowance.remainingFreeQuota(quantity), null, "PLAN_ENTITLEMENT", reason);
    }

    @Override
    @Transactional
    public QuotaConsumption consume(ConsumptionCommand command) {
        validateCommand(command);
        String featureKey = command.featureKey().trim().toUpperCase(Locale.ROOT);
        boolean personal = command.userId() != null;
        UUID accountId = personal ? command.userId() : command.businessAccountId();
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
                Object.class, accountId + ":" + featureKey);
        VFeature feature = feature(featureKey);
        if (feature == null) {
            throw notConfigured();
        }
        if (!validTarget(feature, command.targetType(), command.targetId())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "BILLING_TARGET_REQUIRED");
        }
        VUsage existing = findUsage(personal, accountId, command.idempotencyKey());
        if (existing != null) {
            verifyReplay(existing, feature.id(), command);
            return new QuotaConsumption(existing.id(), true);
        }
        VAllowance allowance = resolveAllowance(feature, personal, accountId,
                command.targetType(), command.targetId(), command.quantity(), true);
        if (!allowance.enabled()) {
            throw notConfigured();
        }
        if (!allowance.canConsume(command.quantity())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "ENTITLEMENT_QUOTA_EXCEEDED");
        }
        UUID grantId = allowance.grant() == null ? null : allowance.grant().id();
        if (allowance.grant() != null && allowance.grant().quantityGranted() != null) {
            int updated = jdbc.update("UPDATE billing_entitlement_grants "
                            + "SET quantity_used=quantity_used+?,"
                            + "status=CASE WHEN quantity_used+?>=quantity_granted "
                            + "THEN 'EXHAUSTED' ELSE status END WHERE id=? "
                            + "AND quantity_used+?<=quantity_granted",
                    command.quantity(), command.quantity(), grantId, command.quantity());
            if (updated != 1) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "ENTITLEMENT_QUOTA_EXCEEDED");
            }
        }

        UUID usageId = UUID.randomUUID();
        jdbc.update("INSERT INTO billing_usage_records(id,feature_id,user_id,"
                        + "business_account_id,quantity,target_type,target_id,idempotency_key,grant_id) "
                        + "VALUES(?,?,?,?,?,?,?,?,?)",
                usageId, feature.id(), command.userId(), command.businessAccountId(),
                command.quantity(), command.targetType(), command.targetId(),
                command.idempotencyKey(), grantId);
        return new QuotaConsumption(usageId, false);
    }

    private VFeature feature(String featureKey) {
        return jdbc.query("SELECT id,quota_scope FROM billing_features "
                        + "WHERE feature_key=? AND is_active FOR UPDATE",
                (rs, i) -> new VFeature(rs.getObject("id", UUID.class),
                        rs.getString("quota_scope")), featureKey)
                .stream().findFirst().orElse(null);
    }

    private static boolean validTarget(VFeature feature, String targetType, UUID targetId) {
        return "ACCOUNT".equals(feature.quotaScope())
                || (targetType != null && !targetType.isBlank() && targetId != null);
    }

    private VAllowance resolveAllowance(VFeature feature, boolean personal, UUID accountId,
            String targetType, UUID targetId, long quantity, boolean lock) {
        String accountColumn = personal ? "user_id" : "business_account_id";
        List<VGrant> grants = jdbc.query("SELECT id,quantity_granted,quantity_used "
                        + "FROM billing_entitlement_grants WHERE feature_id=? AND "
                        + accountColumn + "=? AND status='ACTIVE' AND starts_at<=now() "
                        + "AND (expires_at IS NULL OR expires_at>now()) "
                        + "ORDER BY expires_at NULLS LAST,created_at,id" + (lock ? " FOR UPDATE" : ""),
                (rs, i) -> new VGrant(rs.getObject("id", UUID.class),
                        rs.getObject("quantity_granted", Long.class),
                        rs.getLong("quantity_used")), feature.id(), accountId);
        var selected = grants.stream().filter(g -> g.remaining() == null
                || g.remaining() >= quantity).findFirst();
        if (selected.isPresent()) {
            return new VAllowance(selected.get(), null, 0);
        }

        VSubscription subscription = jdbc.query("SELECT plan_id,current_period_start "
                        + "FROM billing_subscriptions WHERE " + accountColumn + "=? "
                        + "AND status IN ('ACTIVE','TRIALING','PAST_DUE','PAUSED') "
                        + "ORDER BY created_at DESC LIMIT 1",
                (rs, i) -> new VSubscription(rs.getObject("plan_id", UUID.class),
                        rs.getTimestamp("current_period_start") == null ? null
                                : rs.getTimestamp("current_period_start").toInstant()), accountId)
                .stream().findFirst().orElse(null);
        UUID planId = subscription != null ? subscription.planId()
                : personal ? personalFreePlanId() : businessFreePlanId();
        if (planId == null) {
            return new VAllowance(null, null, 0);
        }
        VEntitlement entitlement = jdbc.query("SELECT e.quantity_limit,e.reset_period "
                        + "FROM billing_plan_entitlements e JOIN billing_plans p ON p.id=e.plan_id "
                        + "WHERE e.plan_id=? AND e.feature_id=? AND e.enabled AND p.is_active",
                (rs, i) -> new VEntitlement(rs.getObject("quantity_limit", Long.class),
                        rs.getString("reset_period"),
                        subscription == null ? null : subscription.currentPeriodStart()),
                planId, feature.id()).stream().findFirst().orElse(null);
        if (entitlement == null) {
            return new VAllowance(null, null, 0);
        }
        if (entitlement.quantityLimit() == null) {
            return new VAllowance(null, entitlement, 0);
        }
        Instant windowStart = windowStart(entitlement);
        if (entitlement.resetPeriod() == null || ("SUBSCRIPTION_PERIOD".equals(
                entitlement.resetPeriod()) && windowStart == null)) {
            throw notConfigured();
        }
        var sql = new StringBuilder("SELECT COALESCE(sum(quantity),0) "
                + "FROM billing_usage_records WHERE feature_id=? AND " + accountColumn
                + "=? AND reversed_at IS NULL");
        var args = new java.util.ArrayList<>();
        args.add(feature.id());
        args.add(accountId);
        if (windowStart != null) {
            sql.append(" AND occurred_at>=?");
            args.add(Timestamp.from(windowStart));
        }
        if (!"ACCOUNT".equals(feature.quotaScope())) {
            sql.append(" AND target_type=? AND target_id=?");
            args.add(targetType);
            args.add(targetId);
        }
        Long used = jdbc.queryForObject(sql.toString(), Long.class, args.toArray());
        return new VAllowance(null, entitlement, used == null ? 0 : used);
    }

    private static Instant windowStart(VEntitlement entitlement) {
        if (entitlement.resetPeriod() == null || "NEVER".equals(entitlement.resetPeriod())) {
            return null;
        }
        if ("SUBSCRIPTION_PERIOD".equals(entitlement.resetPeriod())) {
            return entitlement.subscriptionPeriodStart();
        }
        var now = Instant.now().atZone(ZoneOffset.UTC);
        return switch (entitlement.resetPeriod()) {
            case "DAY" -> now.truncatedTo(java.time.temporal.ChronoUnit.DAYS).toInstant();
            case "WEEK" -> now.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
                    .truncatedTo(java.time.temporal.ChronoUnit.DAYS).toInstant();
            case "MONTH" -> now.withDayOfMonth(1)
                    .truncatedTo(java.time.temporal.ChronoUnit.DAYS).toInstant();
            case "YEAR" -> now.withDayOfYear(1)
                    .truncatedTo(java.time.temporal.ChronoUnit.DAYS).toInstant();
            default -> throw notConfigured();
        };
    }

    private VUsage findUsage(boolean personal, UUID accountId, String idempotencyKey) {
        String accountColumn = personal ? "user_id" : "business_account_id";
        return jdbc.query("SELECT id,feature_id,quantity,target_type,target_id,grant_id,reversed_at "
                        + "FROM billing_usage_records WHERE " + accountColumn
                        + "=? AND idempotency_key=?",
                (rs, i) -> new VUsage(rs.getObject("id", UUID.class),
                        rs.getObject("feature_id", UUID.class), rs.getLong("quantity"),
                        rs.getString("target_type"), rs.getObject("target_id", UUID.class),
                        rs.getObject("grant_id", UUID.class),
                        rs.getTimestamp("reversed_at") == null ? null
                                : rs.getTimestamp("reversed_at").toInstant()),
                accountId, idempotencyKey).stream().findFirst().orElse(null);
    }

    @Override
    @Transactional
    public void reverseUsage(UUID usageRecordId, UUID actorUserId, String reason) {
        if (usageRecordId == null || reason == null || reason.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_REVERSAL_REQUEST");
        }
        VUsage usage = jdbc.query("SELECT id,feature_id,quantity,target_type,target_id,"
                        + "grant_id,reversed_at FROM billing_usage_records WHERE id=? FOR UPDATE",
                (rs, i) -> new VUsage(rs.getObject("id", UUID.class),
                        rs.getObject("feature_id", UUID.class), rs.getLong("quantity"),
                        rs.getString("target_type"), rs.getObject("target_id", UUID.class),
                        rs.getObject("grant_id", UUID.class),
                        rs.getTimestamp("reversed_at") == null ? null
                                : rs.getTimestamp("reversed_at").toInstant()), usageRecordId)
                .stream().findFirst().orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "USAGE_RECORD_NOT_FOUND"));
        if (usage.reversedAt() != null) {
            return;
        }
        jdbc.update("UPDATE billing_usage_records SET reversed_at=now(),reversal_reason=?,"
                + "reversed_by=? WHERE id=? AND reversed_at IS NULL",
                reason.trim(), actorUserId, usageRecordId);
        if (usage.grantId() != null) {
            jdbc.update("UPDATE billing_entitlement_grants SET "
                    + "quantity_used=GREATEST(0,quantity_used-?),"
                    + "status=CASE WHEN status='EXHAUSTED' THEN 'ACTIVE' ELSE status END "
                    + "WHERE id=? AND quantity_granted IS NOT NULL", usage.quantity(), usage.grantId());
        }
        jdbc.update("INSERT INTO billing_audit_events(actor_user_id,action_key,target_type,"
                + "target_id,metadata) VALUES(?,'BILLING_USAGE_REVERSED','BILLING_USAGE',?,"
                + "jsonb_build_object('reason',?))", actorUserId, usageRecordId, reason.trim());
    }

    private static void verifyReplay(VUsage existing, UUID featureId,
            ConsumptionCommand command) {
        if (!existing.featureId().equals(featureId) || existing.quantity() != command.quantity()
                || !java.util.Objects.equals(existing.targetType(), command.targetType())
                || !java.util.Objects.equals(existing.targetId(), command.targetId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "IDEMPOTENCY_KEY_REUSED");
        }
    }

    private static void validateCommand(ConsumptionCommand command) {
        if (command == null || (command.userId() == null) == (command.businessAccountId() == null)
                || command.featureKey() == null
                || !command.featureKey().matches("[A-Za-z0-9_]+")
                || command.quantity() <= 0 || command.idempotencyKey() == null
                || command.idempotencyKey().isBlank() || command.idempotencyKey().length() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "INVALID_CONSUMPTION_REQUEST");
        }
    }

    private static ResponseStatusException notConfigured() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN,
                "ENTITLEMENT_NOT_CONFIGURED");
    }
}
