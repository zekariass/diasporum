package com.diasporum.backend.payments.internal.application;

import static com.diasporum.backend.payments.internal.application.PaymentsService.error;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

/**
 * Platform-admin configuration of providers, capabilities, provider accounts, routes, corridors,
 * settlement funding routes and payee payout accounts. Every mutation is audited to audit_logs;
 * capability and payout-account histories are additionally written by database triggers.
 *
 * <p>The database is the final guard: enabling an unverified capability, activating an
 * unapproved account/corridor/funding route, or activating a route whose capabilities are not
 * enabled is rejected by constraints/triggers and surfaced here as a 409 with the rule's code.
 */
@Service
public class PaymentsAdminService {
    private static final Pattern RULE = Pattern.compile("(ck_[a-z0-9_]+|ROUTE_[A-Z_]+|PAYOUT_ACCOUNT_OWNER_IMMUTABLE)");
    private static final Set<String> PAYEE_STATUSES = Set.of("PENDING_VERIFICATION", "VERIFIED", "REJECTED", "RESTRICTED",
            "SUSPENDED", "EXPIRED", "REVOKED");

    private final JdbcTemplate jdbc;
    private final PaymentsService payments;
    private final ObjectMapper json;

    public PaymentsAdminService(JdbcTemplate jdbc, PaymentsService payments, ObjectMapper json) {
        this.jdbc = jdbc;
        this.payments = payments;
        this.json = json;
    }

    // ------------------------------------------------------------------ access, audit, helpers

    public void requireAdmin(UUID actor) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM global_user_roles WHERE user_id=? AND role_key='PLATFORM_ADMIN' "
                + "AND scope_type='GLOBAL' AND revoked_at IS NULL", Integer.class, actor);
        if (n == null || n == 0) {
            throw error(HttpStatus.FORBIDDEN, "PLATFORM_ADMIN_REQUIRED");
        }
    }

    private void audit(UUID actor, String action, String targetType, UUID targetId, Map<String, Object> metadata) {
        jdbc.update("INSERT INTO audit_logs(actor_user_id,actor_type,action_key,target_type,target_id,metadata) "
                + "VALUES(?,'ADMIN',?,?,?,?::jsonb)", actor, action, targetType, targetId, json.writeValueAsString(metadata));
    }

    private <T> T guarded(java.util.function.Supplier<T> work) {
        try {
            return work.get();
        } catch (DataAccessException e) {
            Matcher m = RULE.matcher(String.valueOf(e.getMostSpecificCause().getMessage()));
            throw error(HttpStatus.CONFLICT, m.find() ? m.group(1).toUpperCase() : "PAYMENTS_CONFIGURATION_REJECTED");
        }
    }

    private static String camel(String column) {
        StringBuilder out = new StringBuilder();
        boolean up = false;
        for (char c : column.toCharArray()) {
            if (c == '_') {
                up = true;
            } else {
                out.append(up ? Character.toUpperCase(c) : c);
                up = false;
            }
        }
        return out.toString();
    }

    /** Rows with camelCase keys; char(n) values trimmed; SQL arrays as lists so they serialize as JSON. */
    List<Map<String, Object>> rows(String sql, Object... args) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> row : jdbc.queryForList(sql, args)) {
            Map<String, Object> m = new LinkedHashMap<>();
            row.forEach((k, v) -> m.put(camel(k), plain(v)));
            out.add(m);
        }
        return out;
    }

    private static Object plain(Object v) {
        if (v instanceof String s) {
            return s.trim();
        }
        if (v instanceof java.sql.Array array) {
            try {
                List<Object> items = new ArrayList<>();
                for (Object item : (Object[]) array.getArray()) {
                    items.add(item instanceof String s ? s.trim() : item);
                }
                return items;
            } catch (java.sql.SQLException e) {
                throw new IllegalStateException("Could not read SQL array", e);
            }
        }
        return v;
    }

    private static String code(String value, String field) {
        if (value == null || !value.trim().toUpperCase().matches("^[A-Z][A-Z0-9_]*$")) {
            throw error(HttpStatus.BAD_REQUEST, field.toUpperCase() + "_INVALID");
        }
        return value.trim().toUpperCase();
    }

    private static String reference(String value) {
        if (value == null || value.trim().length() < 3) {
            throw error(HttpStatus.BAD_REQUEST, "COMPLIANCE_REFERENCE_REQUIRED");
        }
        return value.trim();
    }

    // ------------------------------------------------------------------ providers

    public List<Map<String, Object>> providers(UUID actor) {
        requireAdmin(actor);
        return rows("SELECT provider_key,display_name,integration_type,is_active,adapter_status,operational_status,"
                + "operational_note,documentation_url,updated_at,(SELECT count(*) FROM payment_provider_capabilities c "
                + "WHERE c.provider_key=p.provider_key AND c.is_enabled) AS enabled_capabilities "
                + "FROM payment_providers p ORDER BY provider_key");
    }

    @Transactional
    public Map<String, Object> updateProvider(UUID actor, String providerKey, Boolean active, String operationalStatus,
            String note) {
        return updateProvider(actor, providerKey, active, operationalStatus, note, null);
    }

    /**
     * Updates a provider's switches and, when {@code config} is given, replaces its adapter
     * configuration (a JSON object such as manual bank-transfer account details per country).
     * The config itself is not copied into the audit log: it can hold account numbers.
     */
    @Transactional
    public Map<String, Object> updateProvider(UUID actor, String providerKey, Boolean active, String operationalStatus,
            String note, Map<String, Object> config) {
        requireAdmin(actor);
        String status = operationalStatus == null ? null : code(operationalStatus, "operational_status");
        String configJson = config == null ? null : json.writeValueAsString(config);
        int n = guarded(() -> jdbc.update("UPDATE payment_providers SET is_active=COALESCE(?,is_active),"
                + "operational_status=COALESCE(?,operational_status),operational_note=COALESCE(?,operational_note),"
                + "config=COALESCE(?::jsonb,config),updated_at=now() WHERE provider_key=?",
                active, status, note, configJson, providerKey));
        if (n == 0) {
            throw error(HttpStatus.NOT_FOUND, "PAYMENT_PROVIDER_NOT_FOUND");
        }
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("providerKey", providerKey);
        meta.put("active", active);
        meta.put("operationalStatus", status);
        meta.put("note", note);
        meta.put("configUpdated", config != null);
        audit(actor, "PAYMENTS_PROVIDER_UPDATED", "PAYMENT_PROVIDER", null, meta);
        return rows("SELECT * FROM payment_providers WHERE provider_key=?", providerKey).getFirst();
    }

    // ------------------------------------------------------------------ capabilities

    public List<Map<String, Object>> capabilities(UUID actor, String providerKey, UUID countryId) {
        requireAdmin(actor);
        return rows("SELECT c.*,pc.iso2 AS platform_country_iso2,cc.iso2 AS country_iso2 FROM payment_provider_capabilities c "
                + "JOIN countries pc ON pc.id=c.platform_country_id JOIN countries cc ON cc.id=c.country_id "
                + "WHERE (?::text IS NULL OR c.provider_key=?) AND (?::uuid IS NULL OR c.country_id=?) "
                + "ORDER BY c.provider_key,cc.iso2,c.capability,c.currency_code,c.payment_method",
                providerKey, providerKey, countryId, countryId);
    }

    public List<Map<String, Object>> capabilityHistory(UUID actor, UUID capabilityId) {
        requireAdmin(actor);
        return rows("SELECT * FROM payment_provider_capability_history WHERE capability_id=? ORDER BY changed_at DESC",
                capabilityId);
    }

    public record CapabilityInput(String providerKey, String capability, UUID platformCountryId, UUID countryId,
            String currencyCode, String paymentMethod, String verificationStatus, String sourceUrl, LocalDate verifiedOn,
            String notes, Long minAmountMinor, Long maxAmountMinor, Boolean enabled) {
    }

    /** Creates or updates the verification record of one capability. */
    @Transactional
    public Map<String, Object> upsertCapability(UUID actor, CapabilityInput in) {
        requireAdmin(actor);
        payments.actor(actor);
        String method = in.paymentMethod() == null || in.paymentMethod().isBlank() ? null : code(in.paymentMethod(), "payment_method");
        UUID id = guarded(() -> jdbc.queryForObject("INSERT INTO payment_provider_capabilities(provider_key,capability,"
                + "platform_country_id,country_id,currency_code,payment_method,verification_status,source_url,verified_on,"
                + "verification_notes,min_amount_minor,max_amount_minor,is_enabled) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) "
                + "ON CONFLICT (provider_key,capability,platform_country_id,country_id,currency_code,payment_method) "
                + "DO UPDATE SET verification_status=EXCLUDED.verification_status,source_url=EXCLUDED.source_url,"
                + "verified_on=EXCLUDED.verified_on,verification_notes=EXCLUDED.verification_notes,"
                + "min_amount_minor=EXCLUDED.min_amount_minor,max_amount_minor=EXCLUDED.max_amount_minor,"
                + "is_enabled=EXCLUDED.is_enabled,updated_at=now() RETURNING id", UUID.class,
                code(in.providerKey(), "provider_key"), code(in.capability(), "capability"), in.platformCountryId(),
                in.countryId(), code(in.currencyCode(), "currency_code"), method,
                code(in.verificationStatus(), "verification_status"), in.sourceUrl(),
                in.verifiedOn() == null ? null : java.sql.Date.valueOf(in.verifiedOn()), in.notes(), in.minAmountMinor(),
                in.maxAmountMinor(), Boolean.TRUE.equals(in.enabled())));
        audit(actor, "PAYMENTS_CAPABILITY_UPSERTED", "PAYMENT_CAPABILITY", id, Map.of("input", in.toString()));
        return rows("SELECT * FROM payment_provider_capabilities WHERE id=?", id).getFirst();
    }

    @Transactional
    public Map<String, Object> setCapabilityEnabled(UUID actor, UUID id, boolean enabled, String reason) {
        requireAdmin(actor);
        payments.actor(actor);
        int n = guarded(() -> jdbc.update("UPDATE payment_provider_capabilities SET is_enabled=?,disabled_reason=?,"
                + "updated_at=now() WHERE id=?", enabled, enabled ? null : reason, id));
        if (n == 0) {
            throw error(HttpStatus.NOT_FOUND, "CAPABILITY_NOT_FOUND");
        }
        audit(actor, enabled ? "PAYMENTS_CAPABILITY_ENABLED" : "PAYMENTS_CAPABILITY_DISABLED", "PAYMENT_CAPABILITY", id,
                reason == null ? Map.of() : Map.of("reason", reason));
        return rows("SELECT * FROM payment_provider_capabilities WHERE id=?", id).getFirst();
    }

    // ------------------------------------------------------------------ provider accounts

    public List<Map<String, Object>> providerAccounts(UUID actor) {
        requireAdmin(actor);
        return rows("SELECT a.*,c.iso2 AS merchant_country_iso2 FROM payment_provider_accounts a "
                + "JOIN countries c ON c.id=a.merchant_country_id ORDER BY a.provider_key,a.environment,a.account_label");
    }

    /**
     * {@code settlementCurrencies}: the currencies the account settles without FX (e.g. a GB Stripe
     * account holding GBP, USD and EUR balances). Null = undeclared, and nothing is checked.
     */
    public record ProviderAccountInput(String providerKey, String accountLabel, UUID merchantCountryId, String environment,
            String secretReference, Map<String, Object> nonSecretConfig, List<String> settlementCurrencies) {
        public ProviderAccountInput(String providerKey, String accountLabel, UUID merchantCountryId, String environment,
                String secretReference, Map<String, Object> nonSecretConfig) {
            this(providerKey, accountLabel, merchantCountryId, environment, secretReference, nonSecretConfig, null);
        }
    }

    /** Upper-cased, de-duplicated ISO codes, each an active currency; null stays null (undeclared). */
    private String[] settlementCurrencies(List<String> in) {
        if (in == null) {
            return null;
        }
        java.util.LinkedHashSet<String> codes = new java.util.LinkedHashSet<>();
        for (String c : in) {
            String code = c == null ? "" : c.trim().toUpperCase();
            if (!code.matches("^[A-Z]{3}$") || !Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM "
                    + "currencies WHERE currency_code=? AND is_active)", Boolean.class, code))) {
                throw error(HttpStatus.BAD_REQUEST, "SETTLEMENT_CURRENCY_INVALID");
            }
            codes.add(code);
        }
        if (codes.isEmpty()) {
            throw error(HttpStatus.BAD_REQUEST, "SETTLEMENT_CURRENCIES_REQUIRED");
        }
        return codes.toArray(new String[0]);
    }

    /**
     * Declares the currencies a provider account settles without FX. Refused (409
     * {@code SETTLEMENT_CURRENCY_IN_USE:<cur>}) while an active collection route of the account
     * collects a currency left out: deactivate that route first.
     */
    @Transactional
    public Map<String, Object> setSettlementCurrencies(UUID actor, UUID id, List<String> currencies) {
        requireAdmin(actor);
        String[] codes = settlementCurrencies(currencies);
        if (codes == null) {
            throw error(HttpStatus.BAD_REQUEST, "SETTLEMENT_CURRENCIES_REQUIRED");
        }
        jdbc.queryForList("SELECT id FROM payment_provider_accounts WHERE id=? FOR UPDATE", UUID.class, id);
        List<String> inUse = jdbc.queryForList("SELECT DISTINCT currency_code::text FROM marketplace_collection_routes "
                + "WHERE provider_account_id=? AND is_active AND NOT (currency_code=ANY(?::char(3)[])) ORDER BY 1",
                String.class, id, codes);
        if (!inUse.isEmpty()) {
            throw error(HttpStatus.CONFLICT, "SETTLEMENT_CURRENCY_IN_USE:" + inUse.getFirst().trim());
        }
        update(guarded(() -> jdbc.update("UPDATE payment_provider_accounts SET settlement_currencies=?::char(3)[],"
                + "updated_at=now() WHERE id=?", codes, id)), "PROVIDER_ACCOUNT_NOT_FOUND");
        audit(actor, "PAYMENTS_PROVIDER_ACCOUNT_SETTLEMENT_CURRENCIES", "PAYMENT_PROVIDER_ACCOUNT", id,
                Map.of("currencies", List.of(codes)));
        return rows("SELECT * FROM payment_provider_accounts WHERE id=?", id).getFirst();
    }

    @Transactional
    public Map<String, Object> createProviderAccount(UUID actor, ProviderAccountInput in) {
        requireAdmin(actor);
        UUID id = guarded(() -> jdbc.queryForObject("INSERT INTO payment_provider_accounts(provider_key,account_label,"
                + "merchant_country_id,environment,secret_reference,non_secret_config,settlement_currencies) "
                + "VALUES(?,?,?,?,?,?::jsonb,?::char(3)[]) RETURNING id",
                UUID.class, code(in.providerKey(), "provider_key"), in.accountLabel(), in.merchantCountryId(),
                code(in.environment(), "environment"), in.secretReference(),
                json.writeValueAsString(in.nonSecretConfig() == null ? Map.of() : in.nonSecretConfig()),
                settlementCurrencies(in.settlementCurrencies())));
        audit(actor, "PAYMENTS_PROVIDER_ACCOUNT_CREATED", "PAYMENT_PROVIDER_ACCOUNT", id,
                Map.of("providerKey", in.providerKey(), "environment", in.environment()));
        return rows("SELECT * FROM payment_provider_accounts WHERE id=?", id).getFirst();
    }

    @Transactional
    public Map<String, Object> approveProviderAccount(UUID actor, UUID id, String complianceReference) {
        requireAdmin(actor);
        String ref = reference(complianceReference);
        update(jdbc.update("UPDATE payment_provider_accounts SET compliance_approved_at=now(),compliance_approved_by_user_id=?,"
                + "compliance_reference=?,updated_at=now() WHERE id=?", actor, ref, id), "PROVIDER_ACCOUNT_NOT_FOUND");
        audit(actor, "PAYMENTS_PROVIDER_ACCOUNT_APPROVED", "PAYMENT_PROVIDER_ACCOUNT", id, Map.of("reference", ref));
        return rows("SELECT * FROM payment_provider_accounts WHERE id=?", id).getFirst();
    }

    @Transactional
    public Map<String, Object> setProviderAccountStatus(UUID actor, UUID id, String status, String reason) {
        requireAdmin(actor);
        String s = code(status, "status");
        update(guarded(() -> jdbc.update("UPDATE payment_provider_accounts SET status=?,status_reason=?,updated_at=now() "
                + "WHERE id=?", s, reason, id)), "PROVIDER_ACCOUNT_NOT_FOUND");
        audit(actor, "PAYMENTS_PROVIDER_ACCOUNT_STATUS", "PAYMENT_PROVIDER_ACCOUNT", id,
                reason == null ? Map.of("status", s) : Map.of("status", s, "reason", reason));
        return rows("SELECT * FROM payment_provider_accounts WHERE id=?", id).getFirst();
    }

    private static void update(int count, String notFound) {
        if (count == 0) {
            throw error(HttpStatus.NOT_FOUND, notFound);
        }
    }

    // ------------------------------------------------------------------ routes

    public List<Map<String, Object>> collectionRoutes(UUID actor, UUID marketCountryId) {
        requireAdmin(actor);
        return rows("SELECT r.*,a.provider_key,a.account_label,a.status AS account_status FROM marketplace_collection_routes r "
                + "JOIN payment_provider_accounts a ON a.id=r.provider_account_id "
                + "WHERE (?::uuid IS NULL OR r.market_country_id=?) ORDER BY r.market_country_id,r.currency_code,r.priority",
                marketCountryId, marketCountryId);
    }

    public record CollectionRouteInput(UUID marketCountryId, UUID buyerCountryId, String currencyCode,
            String paymentMethod, UUID providerAccountId, Integer priority, Long minAmountMinor, Long maxAmountMinor) {
    }

    @Transactional
    public Map<String, Object> createCollectionRoute(UUID actor, CollectionRouteInput in) {
        requireAdmin(actor);
        UUID id = guarded(() -> jdbc.queryForObject("INSERT INTO marketplace_collection_routes(market_country_id,"
                + "buyer_country_id,currency_code,payment_method,provider_account_id,priority,min_amount_minor,"
                + "max_amount_minor,created_by_user_id) VALUES(?,?,?,?,?,?,?,?,?) RETURNING id", UUID.class,
                in.marketCountryId(), in.buyerCountryId(), code(in.currencyCode(), "currency_code"),
                code(in.paymentMethod(), "payment_method"), in.providerAccountId(), in.priority() == null ? 100 : in.priority(),
                in.minAmountMinor(), in.maxAmountMinor(), actor));
        audit(actor, "PAYMENTS_COLLECTION_ROUTE_CREATED", "COLLECTION_ROUTE", id, Map.of("input", in.toString()));
        return rows("SELECT * FROM marketplace_collection_routes WHERE id=?", id).getFirst();
    }

    @Transactional
    public Map<String, Object> setCollectionRouteActive(UUID actor, UUID id, boolean active, String reason) {
        requireAdmin(actor);
        update(guarded(() -> jdbc.update("UPDATE marketplace_collection_routes SET is_active=?,suspended_reason=?,"
                + "updated_at=now() WHERE id=?", active, active ? null : reason, id)), "COLLECTION_ROUTE_NOT_FOUND");
        audit(actor, active ? "PAYMENTS_COLLECTION_ROUTE_ACTIVATED" : "PAYMENTS_COLLECTION_ROUTE_SUSPENDED",
                "COLLECTION_ROUTE", id, reason == null ? Map.of() : Map.of("reason", reason));
        return rows("SELECT * FROM marketplace_collection_routes WHERE id=?", id).getFirst();
    }

    public List<Map<String, Object>> payoutRoutes(UUID actor, UUID payeeCountryId) {
        requireAdmin(actor);
        return rows("SELECT r.*,a.provider_key,a.account_label,a.status AS account_status FROM marketplace_payout_routes r "
                + "JOIN payment_provider_accounts a ON a.id=r.provider_account_id "
                + "WHERE (?::uuid IS NULL OR r.payee_country_id=?) ORDER BY r.payee_country_id,r.currency_code,r.priority",
                payeeCountryId, payeeCountryId);
    }

    public record PayoutRouteInput(UUID payeeCountryId, String currencyCode, String destinationType,
            UUID providerAccountId, Integer priority, Long minAmountMinor, Long maxAmountMinor) {
    }

    @Transactional
    public Map<String, Object> createPayoutRoute(UUID actor, PayoutRouteInput in) {
        requireAdmin(actor);
        UUID id = guarded(() -> jdbc.queryForObject("INSERT INTO marketplace_payout_routes(payee_country_id,currency_code,"
                + "destination_type,provider_account_id,priority,min_amount_minor,max_amount_minor,created_by_user_id) "
                + "VALUES(?,?,?,?,?,?,?,?) RETURNING id", UUID.class, in.payeeCountryId(),
                code(in.currencyCode(), "currency_code"), code(in.destinationType(), "destination_type"),
                in.providerAccountId(), in.priority() == null ? 100 : in.priority(), in.minAmountMinor(),
                in.maxAmountMinor(), actor));
        audit(actor, "PAYMENTS_PAYOUT_ROUTE_CREATED", "PAYOUT_ROUTE", id, Map.of("input", in.toString()));
        return rows("SELECT * FROM marketplace_payout_routes WHERE id=?", id).getFirst();
    }

    @Transactional
    public Map<String, Object> setPayoutRouteActive(UUID actor, UUID id, boolean active, String reason) {
        requireAdmin(actor);
        update(guarded(() -> jdbc.update("UPDATE marketplace_payout_routes SET is_active=?,suspended_reason=?,"
                + "updated_at=now() WHERE id=?", active, active ? null : reason, id)), "PAYOUT_ROUTE_NOT_FOUND");
        audit(actor, active ? "PAYMENTS_PAYOUT_ROUTE_ACTIVATED" : "PAYMENTS_PAYOUT_ROUTE_SUSPENDED", "PAYOUT_ROUTE", id,
                reason == null ? Map.of() : Map.of("reason", reason));
        return rows("SELECT * FROM marketplace_payout_routes WHERE id=?", id).getFirst();
    }

    // ------------------------------------------------------------------ corridors and funding routes

    public List<Map<String, Object>> corridors(UUID actor) {
        requireAdmin(actor);
        return rows("SELECT k.*,m.iso2 AS market_iso2,p.iso2 AS payee_iso2 FROM marketplace_payment_corridors k "
                + "JOIN countries m ON m.id=k.market_country_id JOIN countries p ON p.id=k.payee_country_id "
                + "ORDER BY m.iso2,p.iso2,k.transaction_currency");
    }

    @Transactional
    public Map<String, Object> createCorridor(UUID actor, UUID marketCountryId, UUID payeeCountryId,
            String transactionCurrency, String settlementCurrency, String notes) {
        requireAdmin(actor);
        UUID id = guarded(() -> jdbc.queryForObject("INSERT INTO marketplace_payment_corridors(market_country_id,"
                + "payee_country_id,transaction_currency,settlement_currency,notes) VALUES(?,?,?,?,?) RETURNING id",
                UUID.class, marketCountryId, payeeCountryId, code(transactionCurrency, "transaction_currency"),
                code(settlementCurrency == null ? transactionCurrency : settlementCurrency, "settlement_currency"), notes));
        audit(actor, "PAYMENTS_CORRIDOR_CREATED", "PAYMENT_CORRIDOR", id, Map.of());
        return rows("SELECT * FROM marketplace_payment_corridors WHERE id=?", id).getFirst();
    }

    @Transactional
    public Map<String, Object> approveCorridor(UUID actor, UUID id, String complianceReference) {
        requireAdmin(actor);
        String ref = reference(complianceReference);
        update(jdbc.update("UPDATE marketplace_payment_corridors SET compliance_approved_at=now(),"
                + "compliance_approved_by_user_id=?,compliance_reference=?,updated_at=now() WHERE id=?", actor, ref, id),
                "CORRIDOR_NOT_FOUND");
        audit(actor, "PAYMENTS_CORRIDOR_APPROVED", "PAYMENT_CORRIDOR", id, Map.of("reference", ref));
        return rows("SELECT * FROM marketplace_payment_corridors WHERE id=?", id).getFirst();
    }

    @Transactional
    public Map<String, Object> setCorridorActive(UUID actor, UUID id, boolean active) {
        requireAdmin(actor);
        if (active) {
            // Diasporum books no FX: a corridor carries money in one currency end to end, and only in a
            // currency some platform account can settle as it is.
            Map<String, Object> k = rows("SELECT transaction_currency::text AS t,settlement_currency::text AS s "
                    + "FROM marketplace_payment_corridors WHERE id=?", id).stream().findFirst()
                    .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "CORRIDOR_NOT_FOUND"));
            String transaction = String.valueOf(k.get("t")).trim();
            if (!transaction.equals(String.valueOf(k.get("s")).trim())) {
                throw error(HttpStatus.CONFLICT, "CORRIDOR_REQUIRES_FX");
            }
            if (!payments.currencySettleable(transaction)) {
                throw error(HttpStatus.CONFLICT, "CURRENCY_NOT_SETTLEABLE:" + transaction);
            }
        }
        update(guarded(() -> jdbc.update("UPDATE marketplace_payment_corridors SET is_active=?,updated_at=now() WHERE id=?",
                active, id)), "CORRIDOR_NOT_FOUND");
        audit(actor, active ? "PAYMENTS_CORRIDOR_ACTIVATED" : "PAYMENTS_CORRIDOR_DEACTIVATED", "PAYMENT_CORRIDOR", id,
                Map.of());
        return rows("SELECT * FROM marketplace_payment_corridors WHERE id=?", id).getFirst();
    }

    public List<Map<String, Object>> fundingRoutes(UUID actor) {
        requireAdmin(actor);
        return rows("SELECT f.*,ca.provider_key AS collection_provider,pa.provider_key AS payout_provider "
                + "FROM settlement_funding_routes f JOIN payment_provider_accounts ca ON ca.id=f.collection_account_id "
                + "JOIN payment_provider_accounts pa ON pa.id=f.payout_account_id ORDER BY f.created_at");
    }

    @Transactional
    public Map<String, Object> createFundingRoute(UUID actor, UUID collectionAccountId, UUID payoutAccountId,
            String currencyCode, String mechanism, String notes) {
        requireAdmin(actor);
        UUID id = guarded(() -> jdbc.queryForObject("INSERT INTO settlement_funding_routes(collection_account_id,"
                + "payout_account_id,currency_code,funding_mechanism,notes) VALUES(?,?,?,?,?) RETURNING id", UUID.class,
                collectionAccountId, payoutAccountId, code(currencyCode, "currency_code"),
                code(mechanism, "funding_mechanism"), notes));
        audit(actor, "PAYMENTS_FUNDING_ROUTE_CREATED", "SETTLEMENT_FUNDING_ROUTE", id, Map.of("mechanism", mechanism));
        return rows("SELECT * FROM settlement_funding_routes WHERE id=?", id).getFirst();
    }

    @Transactional
    public Map<String, Object> approveFundingRoute(UUID actor, UUID id, String complianceReference) {
        requireAdmin(actor);
        String ref = reference(complianceReference);
        update(jdbc.update("UPDATE settlement_funding_routes SET compliance_approved_at=now(),"
                + "compliance_approved_by_user_id=?,compliance_reference=?,updated_at=now() WHERE id=?", actor, ref, id),
                "FUNDING_ROUTE_NOT_FOUND");
        audit(actor, "PAYMENTS_FUNDING_ROUTE_APPROVED", "SETTLEMENT_FUNDING_ROUTE", id, Map.of("reference", ref));
        return rows("SELECT * FROM settlement_funding_routes WHERE id=?", id).getFirst();
    }

    @Transactional
    public Map<String, Object> setFundingRouteActive(UUID actor, UUID id, boolean active) {
        requireAdmin(actor);
        update(guarded(() -> jdbc.update("UPDATE settlement_funding_routes SET is_active=?,updated_at=now() WHERE id=?",
                active, id)), "FUNDING_ROUTE_NOT_FOUND");
        audit(actor, active ? "PAYMENTS_FUNDING_ROUTE_ACTIVATED" : "PAYMENTS_FUNDING_ROUTE_DEACTIVATED",
                "SETTLEMENT_FUNDING_ROUTE", id, Map.of());
        return rows("SELECT * FROM settlement_funding_routes WHERE id=?", id).getFirst();
    }

    // ------------------------------------------------------------------ payee payout accounts and payouts

    public List<Map<String, Object>> payeeAccounts(UUID actor, String status) {
        requireAdmin(actor);
        return rows("SELECT ppa.id,ppa.payee_type,ppa.marketplace_seller_id,ppa.provider_key,ppa.destination_type,"
                + "c.iso2 AS destination_country_iso2,ppa.currency_code,ppa.display_label,ppa.verification_status,"
                + "ppa.onboarding_status,ppa.is_default,ppa.status_reason,ppa.verified_at,ppa.created_at,ppa.updated_at "
                + "FROM payee_payout_accounts ppa JOIN countries c ON c.id=ppa.destination_country_id "
                + "WHERE (?::text IS NULL OR ppa.verification_status=?) ORDER BY ppa.updated_at DESC LIMIT 500",
                status, status);
    }

    public List<Map<String, Object>> payeeAccountEvents(UUID actor, UUID payoutAccountId) {
        requireAdmin(actor);
        return rows("SELECT * FROM payee_payout_account_events WHERE payout_account_id=? ORDER BY created_at",
                payoutAccountId);
    }

    @Transactional
    public Map<String, Object> setPayeeAccountStatus(UUID actor, UUID id, String status, String reason) {
        requireAdmin(actor);
        payments.actor(actor);
        String s = code(status, "status");
        if (!PAYEE_STATUSES.contains(s)) {
            throw error(HttpStatus.BAD_REQUEST, "STATUS_INVALID");
        }
        if (reason == null || reason.isBlank()) {
            throw error(HttpStatus.BAD_REQUEST, "REASON_REQUIRED");
        }
        update(guarded(() -> jdbc.update("UPDATE payee_payout_accounts SET verification_status=?,status_reason=?,"
                + "verified_at=CASE WHEN ?='VERIFIED' THEN COALESCE(verified_at,now()) ELSE verified_at END,"
                + "revoked_at=CASE WHEN ?='REVOKED' THEN COALESCE(revoked_at,now()) ELSE NULL END,"
                + "is_default=CASE WHEN ? IN ('REVOKED','REJECTED') THEN false ELSE is_default END,updated_at=now() "
                + "WHERE id=?", s, reason, s, s, s, id)), "PAYOUT_ACCOUNT_NOT_FOUND");
        if ("VERIFIED".equals(s)) {
            // As for a connected account: the payee's first verified account becomes the default.
            jdbc.update("UPDATE payee_payout_accounts SET is_default=true,updated_at=now() WHERE id=? "
                    + "AND NOT EXISTS (SELECT 1 FROM payee_payout_accounts d WHERE d.marketplace_seller_id="
                    + "payee_payout_accounts.marketplace_seller_id AND d.is_default)", id);
        }
        audit(actor, "PAYMENTS_PAYEE_ACCOUNT_STATUS", "PAYEE_PAYOUT_ACCOUNT", id, Map.of("status", s, "reason", reason));
        return rows("SELECT * FROM payee_payout_accounts WHERE id=?", id).getFirst();
    }

    /**
     * The bank / mobile-money details of a manual-rail payout account in clear, for the finance
     * staff who verify the account or pay a payout to it. Every view is audited (no details in the
     * audit row).
     */
    @Transactional
    public Map<String, Object> manualPayoutDetails(UUID actor, UUID payoutAccountId) {
        requireAdmin(actor);
        Map<String, Object> details = payments.manualPayoutDetails(payoutAccountId);
        if (details.isEmpty()) {
            throw error(HttpStatus.NOT_FOUND, "MANUAL_PAYOUT_DETAILS_NOT_FOUND");
        }
        audit(actor, "PAYMENTS_MANUAL_PAYOUT_DETAILS_VIEWED", "PAYEE_PAYOUT_ACCOUNT", payoutAccountId, Map.of());
        return details;
    }

    public List<Map<String, Object>> payouts(UUID actor, String status) {
        requireAdmin(actor);
        return rows("SELECT * FROM marketplace_payouts WHERE (?::text IS NULL OR status=?) ORDER BY created_at DESC LIMIT 500",
                status, status);
    }
}
