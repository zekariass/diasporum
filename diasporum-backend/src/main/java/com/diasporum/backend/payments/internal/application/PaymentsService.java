package com.diasporum.backend.payments.internal.application;

import com.diasporum.backend.payments.PaymentsApi;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Database-driven routing. There is no country- or provider-specific branching in this class:
 * every decision is a query over capabilities, routes, corridors and funding routes, and every
 * capability is re-checked at decision time (a capability disabled after a route was activated
 * takes effect immediately, without touching the route).
 */
@Service
public class PaymentsService implements PaymentsApi {

    /** Capability predicate for a payout destination of {@code ppa} on account {@code a}, currency ?. */
    private static final String PAYOUT_CAPABILITY_SQL = "CASE ppa.destination_type "
            + "WHEN 'CONNECTED_ACCOUNT' THEN payment_capability_enabled(a.provider_key,'CONNECTED_ACCOUNT_ONBOARDING',"
            + "a.merchant_country_id,ppa.destination_country_id,r.currency_code,NULL) AND payment_capability_enabled("
            + "a.provider_key,'CREATE_TRANSFER',a.merchant_country_id,ppa.destination_country_id,r.currency_code,NULL) "
            + "WHEN 'BANK_ACCOUNT' THEN payment_capability_enabled(a.provider_key,'PAYOUT_TO_BANK',a.merchant_country_id,"
            + "ppa.destination_country_id,r.currency_code,NULL) "
            + "ELSE payment_capability_enabled(a.provider_key,'PAYOUT_TO_MOBILE_MONEY',a.merchant_country_id,"
            + "ppa.destination_country_id,r.currency_code,NULL) END";

    private static final String ROUTE_LIVE_SQL = "r.is_active AND r.effective_from<=now() "
            + "AND (r.effective_until IS NULL OR r.effective_until>now())";

    private static final String PROVIDER_LIVE_SQL = "p.is_active AND p.operational_status<>'SUSPENDED' "
            + "AND p.adapter_status<>'NOT_IMPLEMENTED'";

    private final JdbcTemplate jdbc;
    private final PayoutRailRegistry rails;
    private final ManualPayoutRail manual;

    public PaymentsService(JdbcTemplate jdbc, PayoutRailRegistry rails, ManualPayoutRail manual) {
        this.jdbc = jdbc;
        this.rails = rails;
        this.manual = manual;
    }

    static ResponseStatusException error(HttpStatus status, String code) {
        return new ResponseStatusException(status, code);
    }

    /** Attributes trigger-written history rows to {@code actor} for the rest of the transaction. */
    void actor(UUID actor) {
        jdbc.queryForObject("SELECT set_config('diasporum.actor_user_id', ?, true)", String.class,
                actor == null ? "" : actor.toString());
    }

    // ------------------------------------------------------------------ reference data

    @Override
    public int currencyMinorUnit(String currencyCode) {
        Integer digits = jdbc.query("SELECT minor_unit FROM currencies WHERE currency_code=? AND is_active",
                rs -> rs.next() ? rs.getInt(1) : null, currencyCode == null ? null : currencyCode.trim().toUpperCase());
        if (digits == null) {
            throw error(HttpStatus.UNPROCESSABLE_ENTITY, "CURRENCY_NOT_SUPPORTED");
        }
        return digits;
    }

    @Override
    public boolean providerOperational(String providerKey) {
        return providerKey != null && Boolean.TRUE.equals(jdbc.query("SELECT is_active AND operational_status<>"
                + "'SUSPENDED' FROM payment_providers WHERE provider_key=?", rs -> rs.next() ? rs.getBoolean(1) : false,
                providerKey.trim().toUpperCase()));
    }

    @Override
    public boolean providerSuspended(String providerKey) {
        return providerKey != null && Boolean.TRUE.equals(jdbc.query("SELECT operational_status='SUSPENDED' "
                + "FROM payment_providers WHERE provider_key=?", rs -> rs.next() ? rs.getBoolean(1) : false,
                providerKey.trim().toUpperCase()));
    }

    @Override
    public boolean providerRegistered(String providerKey) {
        return providerKey != null && !jdbc.queryForList("SELECT 1 FROM payment_providers WHERE provider_key=?",
                Integer.class, providerKey.trim().toUpperCase()).isEmpty();
    }

    @Override
    public java.util.Optional<String> providerConfig(String providerKey) {
        if (providerKey == null) {
            return java.util.Optional.empty();
        }
        return jdbc.queryForList("SELECT config::text FROM payment_providers WHERE provider_key=?",
                String.class, providerKey.trim().toUpperCase()).stream().findFirst();
    }

    @Override
    @Transactional
    public void setProviderAccounts(UUID actor, String providerKey, String countryIso2, String accountsJson) {
        int updated = jdbc.update("UPDATE payment_providers SET config=COALESCE(config,'{}'::jsonb)||"
                + "jsonb_build_object('accounts',CASE WHEN jsonb_typeof(config->'accounts')='object'"
                + " THEN config->'accounts' ELSE '{}'::jsonb END||jsonb_build_object(?::text,?::jsonb)),"
                + "updated_at=now() WHERE provider_key=?", countryIso2, accountsJson, providerKey);
        if (updated == 0) {
            throw error(HttpStatus.NOT_FOUND, "PAYMENT_PROVIDER_NOT_FOUND");
        }
        jdbc.update("INSERT INTO audit_logs(actor_user_id,actor_type,action_key,target_type,metadata)"
                + " VALUES(?,'ADMIN','PAYMENTS_RECEIVING_ACCOUNTS_UPDATED','PAYMENT_PROVIDER',"
                + "jsonb_build_object('providerKey',?::text,'country',?::text))", actor, providerKey, countryIso2);
    }

    // ------------------------------------------------------------------ collection

    @Override
    public CollectionEligibility collectionOptions(CollectionContext ctx, Set<String> executableProviders) {
        String currency = ctx.currencyCode().trim().toUpperCase();
        currencyMinorUnit(currency);
        List<String> blocking = new ArrayList<>();
        for (PayeeRef payee : ctx.payees()) {
            if (payee.payoutCountryId() == null) {
                addOnce(blocking, "PAYEE_PAYOUT_COUNTRY_UNKNOWN");
            } else if (!payee.payoutCountryId().equals(ctx.marketCountryId()) && !corridorApproved(ctx.marketCountryId(),
                    payee.payoutCountryId(), currency)) {
                addOnce(blocking, "CROSS_BORDER_CORRIDOR_NOT_APPROVED");
            }
        }
        if (!blocking.isEmpty()) {
            return new CollectionEligibility(List.of(), blocking);
        }
        UUID buyerCountry = ctx.buyerCountryId() != null ? ctx.buyerCountryId() : ctx.marketCountryId();
        List<CollectionOption> candidates = jdbc.query("SELECT r.id,r.payment_method,r.priority,a.id,a.provider_key "
                + "FROM marketplace_collection_routes r JOIN payment_provider_accounts a ON a.id=r.provider_account_id "
                + "JOIN payment_providers p ON p.provider_key=a.provider_key "
                + "WHERE " + ROUTE_LIVE_SQL + " AND " + PROVIDER_LIVE_SQL + " AND a.status='ACTIVE' "
                + "AND r.market_country_id=? AND (r.buyer_country_id IS NULL OR r.buyer_country_id=?) AND r.currency_code=? "
                + "AND (r.min_amount_minor IS NULL OR r.min_amount_minor<=?) AND (r.max_amount_minor IS NULL OR r.max_amount_minor>=?) "
                + "AND EXISTS (SELECT 1 FROM payment_provider_capabilities c WHERE c.provider_key=a.provider_key "
                + "AND c.capability='COLLECT_PAYMENT' AND c.is_enabled AND c.platform_country_id=a.merchant_country_id "
                + "AND c.country_id=? AND c.currency_code=r.currency_code "
                + "AND (c.payment_method IS NULL OR c.payment_method=r.payment_method) "
                + "AND (c.min_amount_minor IS NULL OR c.min_amount_minor<=?) AND (c.max_amount_minor IS NULL OR c.max_amount_minor>=?)) "
                + "ORDER BY r.priority,r.payment_method,r.created_at",
                (rs, i) -> new CollectionOption(rs.getObject(1, UUID.class).toString(), rs.getString(2),
                        rs.getString(5), rs.getObject(4, UUID.class), rs.getObject(1, UUID.class), rs.getInt(3)),
                ctx.marketCountryId(), buyerCountry, currency, ctx.amountMinor(), ctx.amountMinor(), buyerCountry,
                ctx.amountMinor(), ctx.amountMinor());
        candidates = candidates.stream().filter(c -> executableProviders.contains(c.providerKey())).toList();
        if (candidates.isEmpty()) {
            // The market sells in this currency, just not to buyers paying from this country.
            boolean otherPayersServed = !buyerCountry.equals(ctx.marketCountryId()) && Boolean.TRUE.equals(
                    jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM marketplace_collection_routes r "
                            + "WHERE r.market_country_id=? AND r.currency_code=? AND " + ROUTE_LIVE_SQL + ")",
                            Boolean.class, ctx.marketCountryId(), currency));
            return new CollectionEligibility(List.of(), List.of(otherPayersServed
                    ? "NO_COLLECTION_ROUTE_FOR_PAYER_COUNTRY" : "NO_COLLECTION_ROUTE"));
        }
        // Complete-route check: every payee must be payable from money collected on this account.
        Map<String, CollectionOption> byMethod = new LinkedHashMap<>();
        for (CollectionOption option : candidates) {
            if (byMethod.containsKey(option.paymentMethod())) {
                continue; // a higher-priority route already offers this method
            }
            boolean allPayable = true;
            for (PayeeRef payee : ctx.payees()) {
                PayoutResolution resolution = resolvePayout(payee, option.providerAccountId(), currency, 0);
                if (!resolution.resolved()) {
                    allPayable = false;
                    addOnce(blocking, resolution.blockedReason());
                    break;
                }
            }
            if (allPayable) {
                byMethod.put(option.paymentMethod(), option);
            }
        }
        if (byMethod.isEmpty()) {
            if (blocking.isEmpty()) {
                blocking.add("PAYEE_PAYOUT_NOT_AVAILABLE");
            }
            return new CollectionEligibility(List.of(), blocking);
        }
        return new CollectionEligibility(List.copyOf(byMethod.values()), List.of());
    }

    private boolean corridorApproved(UUID market, UUID payeeCountry, String currency) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM marketplace_payment_corridors "
                + "WHERE market_country_id=? AND payee_country_id=? AND transaction_currency=? AND settlement_currency=? "
                + "AND is_active)", Boolean.class, market, payeeCountry, currency, currency));
    }

    private static void addOnce(List<String> list, String value) {
        if (value != null && !list.contains(value)) {
            list.add(value);
        }
    }

    // ------------------------------------------------------------------ payout

    @Override
    public PayoutResolution resolvePayout(PayeeRef payee, UUID collectionAccountId, String currencyCode, long amountMinor) {
        requireSellerPayee(payee);
        String currency = currencyCode.trim().toUpperCase();
        List<PayoutResolution> found = jdbc.query("SELECT ppa.id,ppa.destination_type,ppa.provider_key,a.id,r.id,f.id,"
                + "f.funding_mechanism,ppa.provider_reference,ppa.seller_payment_account_id "
                + "FROM payee_payout_accounts ppa "
                + "JOIN payment_providers p ON p.provider_key=ppa.provider_key "
                + "JOIN marketplace_payout_routes r ON r.payee_country_id=ppa.destination_country_id "
                + "AND r.destination_type=ppa.destination_type AND r.currency_code=? "
                + "JOIN payment_provider_accounts a ON a.id=r.provider_account_id AND a.provider_key=ppa.provider_key "
                + "AND (ppa.provider_account_id IS NULL OR ppa.provider_account_id=a.id) "
                + "JOIN settlement_funding_routes f ON f.payout_account_id=a.id AND f.collection_account_id=? "
                + "AND f.currency_code=r.currency_code AND f.is_active "
                + "WHERE ppa.payee_type=? AND ppa.marketplace_seller_id=? AND ppa.verification_status='VERIFIED' "
                + "AND (ppa.expires_at IS NULL OR ppa.expires_at>now()) "
                + "AND (ppa.currency_code IS NULL OR ppa.currency_code=r.currency_code) "
                + "AND " + ROUTE_LIVE_SQL + " AND " + PROVIDER_LIVE_SQL + " AND a.status='ACTIVE' "
                + "AND (r.min_amount_minor IS NULL OR ?=0 OR r.min_amount_minor<=?) "
                + "AND (r.max_amount_minor IS NULL OR r.max_amount_minor>=?) "
                + "AND " + PAYOUT_CAPABILITY_SQL + " "
                + "ORDER BY ppa.is_default DESC,r.priority,ppa.created_at LIMIT 1",
                (rs, i) -> new PayoutResolution(true, null, rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getObject(4, UUID.class), rs.getObject(5, UUID.class), rs.getObject(6, UUID.class),
                        rs.getString(7), rs.getString(8), rs.getObject(9, UUID.class)),
                currency, collectionAccountId, payee.payeeType(), payee.payeeId(), amountMinor, amountMinor, amountMinor);
        if (!found.isEmpty()) {
            return found.getFirst();
        }
        return PayoutResolution.blocked(diagnosePayout(payee, collectionAccountId, currency));
    }

    /** Explains why no payout resolved, most fundamental cause first. */
    private String diagnosePayout(PayeeRef payee, UUID collectionAccountId, String currency) {
        boolean hasVerified = Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM payee_payout_accounts "
                + "WHERE payee_type=? AND marketplace_seller_id=? AND verification_status='VERIFIED' "
                + "AND (expires_at IS NULL OR expires_at>now()))", Boolean.class, payee.payeeType(), payee.payeeId()));
        if (!hasVerified) {
            return "PAYEE_HAS_NO_VERIFIED_PAYOUT_ACCOUNT";
        }
        boolean hasRoute = Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM payee_payout_accounts ppa "
                + "JOIN payment_providers p ON p.provider_key=ppa.provider_key "
                + "JOIN marketplace_payout_routes r ON r.payee_country_id=ppa.destination_country_id "
                + "AND r.destination_type=ppa.destination_type AND r.currency_code=? "
                + "JOIN payment_provider_accounts a ON a.id=r.provider_account_id AND a.provider_key=ppa.provider_key "
                + "WHERE ppa.payee_type=? AND ppa.marketplace_seller_id=? AND ppa.verification_status='VERIFIED' "
                + "AND (ppa.currency_code IS NULL OR ppa.currency_code=r.currency_code) "
                + "AND " + ROUTE_LIVE_SQL + " AND " + PROVIDER_LIVE_SQL + " AND a.status='ACTIVE' AND "
                + PAYOUT_CAPABILITY_SQL + ")", Boolean.class, currency, payee.payeeType(), payee.payeeId()));
        if (!hasRoute) {
            return "NO_ELIGIBLE_PAYOUT_ROUTE";
        }
        return "NO_SETTLEMENT_FUNDING_ROUTE"; // payable in principle, but not from money held on this account
    }

    @Override
    public Set<UUID> payableSellers(java.util.Collection<UUID> sellerIds, String currencyCode) {
        List<UUID> ids = sellerIds == null ? List.of() : sellerIds.stream().filter(java.util.Objects::nonNull)
                .distinct().toList();
        if (ids.isEmpty()) {
            return Set.of();
        }
        String currency = currencyCode == null || currencyCode.isBlank() ? null : currencyCode.trim().toUpperCase();
        List<Object> args = new ArrayList<>(ids);
        args.add(currency);
        args.add(currency);
        return new java.util.HashSet<>(jdbc.queryForList("SELECT DISTINCT ppa.marketplace_seller_id "
                + "FROM payee_payout_accounts ppa JOIN payment_providers p ON p.provider_key=ppa.provider_key "
                + "JOIN marketplace_payout_routes r ON r.payee_country_id=ppa.destination_country_id "
                + "AND r.destination_type=ppa.destination_type "
                + "AND (ppa.currency_code IS NULL OR r.currency_code=ppa.currency_code) "
                + "JOIN payment_provider_accounts a ON a.id=r.provider_account_id AND a.provider_key=ppa.provider_key "
                + "AND (ppa.provider_account_id IS NULL OR ppa.provider_account_id=a.id) "
                + "WHERE ppa.payee_type='" + PAYEE_MARKETPLACE_SELLER + "' AND ppa.marketplace_seller_id IN ("
                + String.join(",", java.util.Collections.nCopies(ids.size(), "?")) + ") "
                + "AND ppa.verification_status='VERIFIED' AND ppa.revoked_at IS NULL "
                + "AND (ppa.expires_at IS NULL OR ppa.expires_at>now()) "
                + "AND (?::text IS NULL OR r.currency_code=?) "
                + "AND " + ROUTE_LIVE_SQL + " AND " + PROVIDER_LIVE_SQL + " AND a.status='ACTIVE' "
                + "AND " + PAYOUT_CAPABILITY_SQL, UUID.class, args.toArray()));
    }

    @Override
    public boolean currencySettleable(String currencyCode) {
        String currency = currencyCode == null ? "" : currencyCode.trim().toUpperCase();
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT NOT EXISTS(SELECT 1 FROM payment_provider_accounts "
                + "WHERE status='ACTIVE') OR EXISTS(SELECT 1 FROM payment_provider_accounts WHERE status='ACTIVE' "
                + "AND (settlement_currencies IS NULL OR ?::char(3)=ANY(settlement_currencies)))", Boolean.class,
                currency));
    }

    @Override
    public List<PayoutMethodOption> payoutMethods(UUID payeeCountryId) {
        return jdbc.query("SELECT DISTINCT r.destination_type,p.provider_key,p.display_name,r.currency_code::text "
                + "FROM marketplace_payout_routes r JOIN payment_provider_accounts a ON a.id=r.provider_account_id "
                + "JOIN payment_providers p ON p.provider_key=a.provider_key "
                + "WHERE r.payee_country_id=? AND " + ROUTE_LIVE_SQL + " AND " + PROVIDER_LIVE_SQL + " AND a.status='ACTIVE' "
                + "AND CASE r.destination_type "
                + "WHEN 'CONNECTED_ACCOUNT' THEN payment_capability_enabled(a.provider_key,'CONNECTED_ACCOUNT_ONBOARDING',"
                + "a.merchant_country_id,r.payee_country_id,r.currency_code,NULL) "
                + "WHEN 'BANK_ACCOUNT' THEN payment_capability_enabled(a.provider_key,'PAYOUT_TO_BANK',a.merchant_country_id,"
                + "r.payee_country_id,r.currency_code,NULL) "
                + "ELSE payment_capability_enabled(a.provider_key,'PAYOUT_TO_MOBILE_MONEY',a.merchant_country_id,"
                + "r.payee_country_id,r.currency_code,NULL) END "
                + "ORDER BY 1,2,4", (rs, i) -> new PayoutMethodOption(rs.getString(1), rs.getString(2), rs.getString(3),
                        rs.getString(4).trim(), "CONNECTED_ACCOUNT".equals(rs.getString(1))
                                || rails.find(rs.getString(2)).isPresent()), payeeCountryId)
                .stream().filter(PayoutMethodOption::adapterImplemented).toList();
    }

    // ------------------------------------------------------------------ payee accounts

    private static void requireSellerPayee(PayeeRef payee) {
        if (payee == null || !PAYEE_MARKETPLACE_SELLER.equals(payee.payeeType()) || payee.payeeId() == null) {
            throw error(HttpStatus.BAD_REQUEST, "PAYEE_TYPE_NOT_SUPPORTED");
        }
    }

    @Override
    public List<PayoutAccountView> payoutAccounts(PayeeRef payee) {
        requireSellerPayee(payee);
        return jdbc.query("SELECT ppa.*,p.display_name AS provider_display_name,"
                + "EXISTS(SELECT 1 FROM marketplace_payout_routes r JOIN payment_provider_accounts a "
                + "ON a.id=r.provider_account_id AND a.provider_key=ppa.provider_key "
                + "WHERE r.payee_country_id=ppa.destination_country_id AND r.destination_type=ppa.destination_type "
                + "AND (ppa.currency_code IS NULL OR r.currency_code=ppa.currency_code) AND " + ROUTE_LIVE_SQL
                + " AND a.status='ACTIVE' AND " + PAYOUT_CAPABILITY_SQL + ") AS has_route "
                + "FROM payee_payout_accounts ppa JOIN payment_providers p ON p.provider_key=ppa.provider_key "
                + "WHERE ppa.payee_type=? AND ppa.marketplace_seller_id=? ORDER BY ppa.is_default DESC,ppa.created_at",
                (rs, i) -> {
                    String status = rs.getString("verification_status");
                    boolean providerLive = Boolean.TRUE.equals(jdbc.queryForObject("SELECT is_active AND "
                            + "operational_status<>'SUSPENDED' FROM payment_providers WHERE provider_key=?", Boolean.class,
                            rs.getString("provider_key")));
                    Timestamp expires = rs.getTimestamp("expires_at");
                    String reason = !"VERIFIED".equals(status) ? "ACCOUNT_" + status
                            : expires != null && expires.toInstant().isBefore(java.time.Instant.now()) ? "ACCOUNT_EXPIRED"
                            : !providerLive ? "PROVIDER_UNAVAILABLE"
                            : !rs.getBoolean("has_route") ? "NO_ELIGIBLE_PAYOUT_ROUTE" : null;
                    return new PayoutAccountView(rs.getObject("id", UUID.class), rs.getString("destination_type"),
                            rs.getString("provider_key"), rs.getString("provider_display_name"),
                            rs.getObject("destination_country_id", UUID.class),
                            rs.getString("currency_code") == null ? null : rs.getString("currency_code").trim(),
                            rs.getString("display_label"), status, rs.getString("onboarding_status"),
                            rs.getBoolean("is_default"), reason == null, reason,
                            rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("updated_at").toInstant());
                }, payee.payeeType(), payee.payeeId());
    }

    @Override
    @Transactional
    public UUID upsertConnectedAccount(PayeeRef payee, String providerKey, UUID sellerPaymentAccountId,
            String providerReference, UUID destinationCountryId, UUID actorUserId) {
        requireSellerPayee(payee);
        actor(actorUserId);
        UUID existing = jdbc.query("SELECT id FROM payee_payout_accounts WHERE seller_payment_account_id=? "
                + "AND revoked_at IS NULL", rs -> rs.next() ? rs.getObject(1, UUID.class) : null, sellerPaymentAccountId);
        if (existing != null) {
            return existing;
        }
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO payee_payout_accounts(id,payee_type,marketplace_seller_id,provider_key,destination_type,"
                + "destination_country_id,seller_payment_account_id,provider_reference,display_label,created_by_user_id) "
                + "SELECT ?,?,?,?,'CONNECTED_ACCOUNT',?,?,?,display_name || ' connected account',? FROM payment_providers "
                + "WHERE provider_key=?", id, payee.payeeType(), payee.payeeId(), providerKey, destinationCountryId,
                sellerPaymentAccountId, providerReference, actorUserId, providerKey);
        return id;
    }

    @Override
    @Transactional
    public void syncConnectedAccount(UUID sellerPaymentAccountId, boolean payoutsEnabled, boolean detailsSubmitted,
            boolean rejected, boolean restricted) {
        String status = rejected ? "REJECTED" : payoutsEnabled ? "VERIFIED" : restricted ? "RESTRICTED"
                : "PENDING_VERIFICATION";
        String onboarding = payoutsEnabled ? "COMPLETE" : detailsSubmitted ? "IN_PROGRESS" : "NOT_STARTED";
        // Admin decisions (SUSPENDED/REVOKED/EXPIRED) are never overridden by provider sync.
        UUID sellerId = jdbc.query("UPDATE payee_payout_accounts SET verification_status=?,onboarding_status=?,"
                + "verified_at=CASE WHEN ?='VERIFIED' THEN COALESCE(verified_at,now()) ELSE verified_at END,"
                + "is_default=CASE WHEN ? IN ('REJECTED') THEN false ELSE is_default END,"
                + "status_reason='Provider account sync',updated_at=now() "
                + "WHERE seller_payment_account_id=? AND revoked_at IS NULL "
                + "AND verification_status NOT IN ('SUSPENDED','REVOKED','EXPIRED') RETURNING marketplace_seller_id",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, status, onboarding, status, status,
                sellerPaymentAccountId);
        if (sellerId != null && "VERIFIED".equals(status)) {
            jdbc.update("UPDATE payee_payout_accounts SET is_default=true,updated_at=now() WHERE seller_payment_account_id=? "
                    + "AND revoked_at IS NULL AND NOT EXISTS (SELECT 1 FROM payee_payout_accounts d "
                    + "WHERE d.marketplace_seller_id=? AND d.is_default)", sellerPaymentAccountId, sellerId);
        }
    }

    @Override
    @Transactional
    public UUID registerExternalAccount(PayeeRef payee, String destinationType, String providerKey, String currencyCode,
            UUID actorUserId) {
        requireSellerPayee(payee);
        if ("CONNECTED_ACCOUNT".equals(destinationType)) {
            throw error(HttpStatus.BAD_REQUEST, "USE_CONNECTED_ACCOUNT_ONBOARDING");
        }
        if (!Set.of("BANK_ACCOUNT", "MOBILE_MONEY").contains(destinationType)) {
            throw error(HttpStatus.BAD_REQUEST, "PAYOUT_DESTINATION_TYPE_INVALID");
        }
        boolean routed = Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM marketplace_payout_routes r "
                + "JOIN payment_provider_accounts a ON a.id=r.provider_account_id WHERE r.payee_country_id=? "
                + "AND r.destination_type=? AND a.provider_key=? AND r.currency_code=? AND " + ROUTE_LIVE_SQL
                + " AND a.status='ACTIVE')", Boolean.class, payee.payoutCountryId(), destinationType, providerKey,
                currencyCode));
        if (!routed) {
            throw error(HttpStatus.CONFLICT, "PAYOUT_METHOD_NOT_AVAILABLE");
        }
        PayoutRailAdapter adapter = rails.find(providerKey)
                .orElseThrow(() -> error(HttpStatus.CONFLICT, "PAYOUT_METHOD_NOT_IMPLEMENTED"));
        // An adapter creates the provider-side beneficiary (hosted form / tokenised details) and returns its
        // reference; raw account numbers never reach this service.
        throw adapter.beneficiaryRegistrationUnavailable();
    }

    @Override
    @Transactional
    public UUID registerManualPayoutAccount(PayeeRef payee, ManualPayoutDetails details, UUID actorUserId) {
        requireSellerPayee(payee);
        actor(actorUserId);
        return manual.register(payee, details, actorUserId, ROUTE_LIVE_SQL);
    }

    /** Clear manual payout details for finance staff (admin endpoint only; the caller audits). */
    Map<String, Object> manualPayoutDetails(UUID payoutAccountId) {
        return manual.clearDetails(payoutAccountId);
    }

    @Override
    @Transactional
    public void rejectPayoutAccount(UUID payoutAccountId, String reason, UUID actorUserId) {
        actor(actorUserId);
        int n = jdbc.update("UPDATE payee_payout_accounts SET verification_status='REJECTED',is_default=false,"
                + "status_reason=?,updated_at=now() WHERE id=? AND revoked_at IS NULL", reason == null
                        ? "Rejected by finance" : reason, payoutAccountId);
        if (n == 0) {
            throw error(HttpStatus.NOT_FOUND, "PAYOUT_ACCOUNT_NOT_FOUND");
        }
    }

    @Override
    @Transactional
    public void setDefaultPayoutAccount(PayeeRef payee, UUID payoutAccountId, UUID actorUserId) {
        requireSellerPayee(payee);
        actor(actorUserId);
        PayoutAccountView account = payoutAccounts(payee).stream().filter(a -> a.id().equals(payoutAccountId)).findFirst()
                .orElseThrow(() -> error(HttpStatus.NOT_FOUND, "PAYOUT_ACCOUNT_NOT_FOUND"));
        if (!account.eligibleForPayout()) {
            throw error(HttpStatus.CONFLICT, "PAYOUT_ACCOUNT_NOT_ELIGIBLE:" + account.ineligibleReason());
        }
        jdbc.update("UPDATE payee_payout_accounts SET is_default=false,updated_at=now() WHERE payee_type=? "
                + "AND marketplace_seller_id=? AND is_default AND id<>?", payee.payeeType(), payee.payeeId(), payoutAccountId);
        jdbc.update("UPDATE payee_payout_accounts SET is_default=true,updated_at=now() WHERE id=?", payoutAccountId);
    }

    @Override
    @Transactional
    public void revokePayoutAccount(PayeeRef payee, UUID payoutAccountId, String reason, UUID actorUserId) {
        requireSellerPayee(payee);
        actor(actorUserId);
        UUID owned = jdbc.query("SELECT id FROM payee_payout_accounts WHERE id=? AND payee_type=? "
                + "AND marketplace_seller_id=? AND revoked_at IS NULL FOR UPDATE", rs -> rs.next()
                        ? rs.getObject(1, UUID.class) : null, payoutAccountId, payee.payeeType(), payee.payeeId());
        if (owned == null) {
            throw error(HttpStatus.NOT_FOUND, "PAYOUT_ACCOUNT_NOT_FOUND");
        }
        boolean inFlight = Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM marketplace_payouts "
                + "WHERE payee_payout_account_id=? AND status IN ('PENDING','AWAITING_MANUAL_PAYMENT','PROCESSING')) OR EXISTS(SELECT 1 FROM "
                + "seller_transfers WHERE payee_payout_account_id=? AND status IN ('PENDING','PROCESSING'))",
                Boolean.class, payoutAccountId, payoutAccountId));
        if (inFlight) {
            throw error(HttpStatus.CONFLICT, "PAYOUT_ACCOUNT_HAS_PAYOUT_IN_FLIGHT");
        }
        jdbc.update("UPDATE payee_payout_accounts SET verification_status='REVOKED',revoked_at=now(),is_default=false,"
                + "status_reason=?,updated_at=now() WHERE id=?", reason == null ? "Removed by payee" : reason,
                payoutAccountId);
    }

    /** Payouts and transfers that can still move money to (or need) the payout account. */
    private static final String PAYOUT_IN_FLIGHT_SQL = "SELECT EXISTS(SELECT 1 FROM marketplace_payouts "
            + "WHERE payee_payout_account_id=? AND status IN ('BLOCKED','PENDING','AWAITING_MANUAL_PAYMENT','PROCESSING')) "
            + "OR EXISTS(SELECT 1 FROM seller_transfers WHERE payee_payout_account_id=? "
            + "AND status IN ('PENDING','PROCESSING'))";

    @Override
    @Transactional
    public int erasePayeePayoutData(PayeeRef payee) {
        requireSellerPayee(payee);
        List<UUID> accounts = jdbc.queryForList("SELECT id FROM payee_payout_accounts WHERE payee_type=? "
                + "AND marketplace_seller_id=? ORDER BY created_at FOR UPDATE", UUID.class, payee.payeeType(),
                payee.payeeId());
        int kept = 0;
        for (UUID id : accounts) {
            if (Boolean.TRUE.equals(jdbc.queryForObject(PAYOUT_IN_FLIGHT_SQL, Boolean.class, id, id))) {
                kept++;
                continue;
            }
            // The only sanctioned deletion of the otherwise immutable details row (V93 guard).
            jdbc.queryForObject("SELECT set_config('diasporum.erase_payout_details','on',true)", String.class);
            jdbc.update("DELETE FROM payee_manual_payout_details WHERE payout_account_id=?", id);
            jdbc.queryForObject("SELECT set_config('diasporum.erase_payout_details','off',true)", String.class);
            // A connected account keeps its provider reference (needed to reverse transfers); a bank or
            // mobile-money account's masked label names the bank and last digits, so it is cleared.
            jdbc.update("UPDATE payee_payout_accounts SET verification_status='REVOKED',"
                    + "revoked_at=COALESCE(revoked_at,now()),is_default=false,status_reason='Account holder erased',"
                    + "display_label=CASE WHEN destination_type='CONNECTED_ACCOUNT' THEN display_label "
                    + "ELSE 'Erased payout account' END,updated_at=now() WHERE id=? AND (verification_status<>'REVOKED' "
                    + "OR is_default OR (destination_type<>'CONNECTED_ACCOUNT' "
                    + "AND display_label IS DISTINCT FROM 'Erased payout account'))", id);
        }
        return kept;
    }
}
