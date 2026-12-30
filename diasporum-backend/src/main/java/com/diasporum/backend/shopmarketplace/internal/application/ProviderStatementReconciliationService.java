package com.diasporum.backend.shopmarketplace.internal.application;

import com.diasporum.backend.shopmarketplace.internal.application.ProviderStatementAdapter.Statement;
import com.diasporum.backend.shopmarketplace.internal.application.ProviderStatementAdapter.StatementLine;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Provider-statement reconciliation: compares what the provider says moved (Stripe balance
 * transactions) with the marketplace's own payment, refund, transfer and balance-sweep records for
 * the same window, and records one {@code PROVIDER_STATEMENT} run per provider.
 *
 * <p>Outcomes per item: MATCHED; AMOUNT_MISMATCH; CURRENCY_MISMATCH; MISSING_AT_PROVIDER (a settled
 * record the statement does not show); MISSING_IN_RECORDS (marketplace money on the statement that
 * Diasporum has no settled record of).
 *
 * <ul>
 *   <li>Records are taken from the window by their own timestamps; statement lines are read with a
 *       grace margin on both sides (default 24 h) so a charge booked just before {@code from} or a
 *       transfer recorded just after {@code to} still matches.</li>
 *   <li>A statement line in the window without a record in it is looked up across all time (a
 *       timing difference is compared, not reported missing).</li>
 *   <li>On an account shared with ticketing and subscriptions, lines that are not marketplace money
 *       (charges without a transfer group, refunds of non-marketplace charges) are counted as
 *       {@code unattributed}, never reported missing. Payouts to the platform's bank, fees, disputes
 *       and transfer reversals have no per-line record here and are counted in
 *       {@code notReconciled}.</li>
 *   <li>Providers without a statement API (no adapter: ArifPay, the manual payout rail) are reported
 *       STATEMENT_NOT_SUPPORTED; an adapter without credentials PROVIDER_NOT_CONFIGURED; a provider
 *       error FAILED. None of these fail the reconciliation request.</li>
 * </ul>
 *
 * <p>The provider is called outside any database transaction; each run is written in its own.
 */
@Service
public class ProviderStatementReconciliationService {
    private static final Logger log = LoggerFactory.getLogger(ProviderStatementReconciliationService.class);

    static final String NOT_SUPPORTED = "STATEMENT_NOT_SUPPORTED";
    static final String NOT_CONFIGURED = "PROVIDER_NOT_CONFIGURED";

    private static final String SETTLED_PAYMENT = "('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED')";
    private static final String SETTLED_REFUND = "('SUCCEEDED','PENDING')";

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final Map<String, ProviderStatementAdapter> adapters = new LinkedHashMap<>();
    private final Duration grace;

    public ProviderStatementReconciliationService(ShopSupport support, PlatformTransactionManager transactionManager,
            List<ProviderStatementAdapter> adapters,
            @Value("${diasporum.shop.reconciliation.statement-grace:PT24H}") Duration grace) {
        this.jdbc = support.jdbc();
        this.tx = new TransactionTemplate(transactionManager);
        adapters.forEach(a -> this.adapters.put(a.providerKey().toUpperCase(java.util.Locale.ROOT), a));
        this.grace = grace == null || grace.isNegative() ? Duration.ZERO : grace;
    }

    /** One entry per provider with an adapter or with marketplace money movements in the window. */
    public List<Map<String, Object>> reconcile(UUID actor, Instant from, Instant to) {
        Set<String> keys = new LinkedHashSet<>(adapters.keySet());
        keys.addAll(providersWithRecords(from, to));
        List<Map<String, Object>> out = new ArrayList<>();
        for (String key : keys) {
            ProviderStatementAdapter adapter = adapters.get(key);
            if (adapter == null) {
                out.add(status(key, NOT_SUPPORTED));
            } else if (!adapter.available()) {
                out.add(status(key, NOT_CONFIGURED));
            } else {
                out.add(run(actor, adapter, from, to));
            }
        }
        return out;
    }

    private static Map<String, Object> status(String providerKey, String status) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("providerKey", providerKey);
        m.put("status", status);
        return m;
    }

    private List<String> providersWithRecords(Instant from, Instant to) {
        Timestamp f = Timestamp.from(from);
        Timestamp t = Timestamp.from(to);
        return jdbc.queryForList("SELECT DISTINCT k FROM (SELECT provider_key AS k FROM marketplace_payments "
                + "WHERE paid_at>=? AND paid_at<? AND status IN " + SETTLED_PAYMENT
                + " UNION SELECT p.provider_key FROM marketplace_payouts p WHERE p.provider_key IS NOT NULL "
                + "AND p.provider_payout_id IS NOT NULL AND p.created_at>=? AND p.created_at<?) x "
                + "WHERE k IS NOT NULL ORDER BY k", String.class, f, t, f, t).stream()
                .map(k -> k.toUpperCase(java.util.Locale.ROOT)).toList();
    }

    // ------------------------------------------------------------------ one provider

    /** A Diasporum record that should appear on the statement. */
    record Expected(String itemType, String lineType, UUID id, String reference, String paymentIntentId,
            String currency, long amountMinor) {
    }

    private record Item(String itemType, UUID referenceId, String providerReference, String providerTransactionId,
            String currency, Long expected, Long actual, String status) {
    }

    private Map<String, Object> run(UUID actor, ProviderStatementAdapter adapter, Instant from, Instant to) {
        String key = adapter.providerKey().toUpperCase(java.util.Locale.ROOT);
        Statement statement;
        try {
            statement = adapter.statement(from.minus(grace), to.plus(grace));
        } catch (ResponseStatusException e) {
            log.warn("Provider statement for {} unavailable: {}", key, e.getReason());
            return failedRun(actor, key, from, to, e.getReason());
        } catch (RuntimeException e) {
            log.warn("Provider statement for {} failed: {}", key, e.toString());
            return failedRun(actor, key, from, to, "PROVIDER_STATEMENT_FAILED");
        }
        return tx.execute(s -> compare(actor, key, statement, from, to));
    }

    private Map<String, Object> failedRun(UUID actor, String key, Instant from, Instant to, String error) {
        Map<String, Object> out = status(key, "FAILED");
        out.put("error", error);
        if (!providerRegistered(key)) {
            return out;
        }
        UUID runId = tx.execute(s -> {
            UUID id = jdbc.queryForObject("INSERT INTO payment_reconciliation_runs(scope,provider_key,period_start,"
                    + "period_end,status,started_by_user_id,finished_at,summary) VALUES('PROVIDER_STATEMENT',?,?,?,"
                    + "'FAILED',?,now(),?::jsonb) RETURNING id", UUID.class, key, Timestamp.from(from),
                    Timestamp.from(to), actor, ShopSupport.json(Map.of("error", String.valueOf(error))));
            audit(actor, id, key, "FAILED");
            return id;
        });
        out.put("runId", runId);
        return out;
    }

    private boolean providerRegistered(String key) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM payment_providers WHERE provider_key=?)", Boolean.class, key));
    }

    private Map<String, Object> compare(UUID actor, String key, Statement statement, Instant from, Instant to) {
        if (!providerRegistered(key)) {
            return status(key, NOT_SUPPORTED);
        }
        UUID runId = jdbc.queryForObject("INSERT INTO payment_reconciliation_runs(scope,provider_key,period_start,"
                + "period_end,started_by_user_id) VALUES('PROVIDER_STATEMENT',?,?,?,?) RETURNING id", UUID.class, key,
                Timestamp.from(from), Timestamp.from(to), actor);

        // Statement lines that can be matched to a record, by the object that moved the money.
        Map<String, StatementLine> bySource = new HashMap<>();
        Map<String, StatementLine> paymentsByIntent = new HashMap<>();
        for (StatementLine line : statement.lines()) {
            if (matchable(line) && line.sourceId() != null) {
                bySource.putIfAbsent(line.type() + ":" + line.sourceId(), line);
                if (ProviderStatementAdapter.PAYMENT.equals(line.type()) && line.paymentIntentId() != null) {
                    paymentsByIntent.putIfAbsent(line.paymentIntentId(), line);
                }
            }
        }

        List<Item> items = new ArrayList<>();
        Set<String> consumed = new HashSet<>();
        int notChecked = 0;
        for (Expected e : expectedInWindow(key, from, to)) {
            StatementLine line = e.reference() == null ? null : bySource.get(e.lineType() + ":" + e.reference());
            if (line == null && e.paymentIntentId() != null && ProviderStatementAdapter.PAYMENT.equals(e.lineType())) {
                line = paymentsByIntent.get(e.paymentIntentId());
            }
            if (line == null || consumed.contains(line.providerTransactionId())) {
                if (!statement.complete()) {
                    notChecked++; // the statement was cut short: absence proves nothing
                    continue;
                }
                items.add(new Item(e.itemType(), e.id(), e.reference(), null, e.currency(), e.amountMinor(), null,
                        "MISSING_AT_PROVIDER"));
                continue;
            }
            consumed.add(line.providerTransactionId());
            items.add(compared(e, line));
        }

        // Statement lines in the window that no record in the window claimed.
        List<StatementLine> leftovers = new ArrayList<>();
        Map<String, Integer> notReconciled = new TreeMap<>();
        int linesInWindow = 0;
        for (StatementLine line : statement.lines()) {
            if (line.createdAt() == null || line.createdAt().isBefore(from) || !line.createdAt().isBefore(to)) {
                continue;
            }
            linesInWindow++;
            if (!matchable(line)) {
                notReconciled.merge(line.type(), 1, Integer::sum);
            } else if (!consumed.contains(line.providerTransactionId())) {
                leftovers.add(line);
            }
        }
        int unattributed = 0;
        Map<String, Expected> anyTime = recordsAnyTime(key, leftovers);
        Set<String> marketplaceCharges = marketplaceCharges(key, leftovers);
        Set<String> knownCurrencies = new HashSet<>(jdbc.queryForList("SELECT currency_code::text FROM currencies",
                String.class));
        int skippedCurrency = 0;
        for (StatementLine line : leftovers) {
            Expected record = anyTime.get(line.type() + ":" + line.sourceId());
            if (record == null && ProviderStatementAdapter.PAYMENT.equals(line.type()) && line.paymentIntentId() != null) {
                record = anyTime.get("PI:" + line.paymentIntentId());
            }
            if (record != null && record.amountMinor() >= 0) {
                items.add(compared(record, line)); // a record outside the window: a timing difference
                continue;
            }
            boolean marketplace = line.marketplace() || record != null
                    || (line.chargeId() != null && marketplaceCharges.contains(line.chargeId()))
                    || (line.paymentIntentId() != null && marketplaceCharges.contains(line.paymentIntentId()));
            if (!marketplace) {
                unattributed++;
                continue;
            }
            if (line.currency() == null || !knownCurrencies.contains(line.currency())) {
                skippedCurrency++;
                continue;
            }
            // Unknown to Diasporum, or known but not settled (amountMinor < 0 marks an unsettled record).
            items.add(new Item(itemType(line.type()), record == null ? null : record.id(), line.sourceId(),
                    line.providerTransactionId(), line.currency(), null, Math.abs(line.amountMinor()),
                    "MISSING_IN_RECORDS"));
        }

        for (Item i : items) {
            jdbc.update("INSERT INTO payment_reconciliation_items(run_id,item_type,reference_id,provider_reference,"
                    + "provider_transaction_id,currency_code,expected_amount_minor,actual_amount_minor,status) "
                    + "VALUES(?,?,?,?,?,?,?,?,?)", runId, i.itemType(), i.referenceId(), i.providerReference(),
                    i.providerTransactionId(), i.currency(), i.expected(), i.actual(), i.status());
        }

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("statementLines", linesInWindow);
        summary.put("statementComplete", statement.complete());
        summary.put("items", items.size());
        summary.put("matched", count(items, "MATCHED"));
        summary.put("exceptions", items.size() - count(items, "MATCHED"));
        summary.put("missingInRecords", count(items, "MISSING_IN_RECORDS"));
        summary.put("missingAtProvider", count(items, "MISSING_AT_PROVIDER"));
        summary.put("amountMismatches", count(items, "AMOUNT_MISMATCH"));
        summary.put("currencyMismatches", count(items, "CURRENCY_MISMATCH"));
        summary.put("unattributed", unattributed);
        summary.put("notReconciled", notReconciled);
        summary.put("notCheckedIncompleteStatement", notChecked);
        summary.put("skippedUnknownCurrency", skippedCurrency);
        jdbc.update("UPDATE payment_reconciliation_runs SET status='COMPLETED',finished_at=now(),summary=?::jsonb "
                + "WHERE id=?", ShopSupport.json(summary), runId);
        audit(actor, runId, key, "COMPLETED");

        Map<String, Object> out = status(key, "COMPLETED");
        out.put("runId", runId);
        out.putAll(summary);
        return out;
    }

    private static boolean matchable(StatementLine line) {
        return ProviderStatementAdapter.PAYMENT.equals(line.type()) || ProviderStatementAdapter.REFUND.equals(line.type())
                || ProviderStatementAdapter.TRANSFER.equals(line.type());
    }

    private static String itemType(String lineType) {
        return switch (lineType) {
            case ProviderStatementAdapter.PAYMENT -> "PAYMENT";
            case ProviderStatementAdapter.REFUND -> "REFUND";
            default -> "TRANSFER";
        };
    }

    private static Item compared(Expected e, StatementLine line) {
        long actual = Math.abs(line.amountMinor());
        String status;
        if (line.currency() == null || !line.currency().equalsIgnoreCase(e.currency())) {
            status = "CURRENCY_MISMATCH";
        } else if (actual != e.amountMinor()) {
            status = "AMOUNT_MISMATCH";
        } else {
            status = "MATCHED";
        }
        return new Item(e.itemType(), e.id(), e.reference() == null ? line.sourceId() : e.reference(),
                line.providerTransactionId(), e.currency(), e.amountMinor(), actual, status);
    }

    private static int count(List<Item> items, String status) {
        return (int) items.stream().filter(i -> status.equals(i.status())).count();
    }

    // ------------------------------------------------------------------ records

    /** Settled records of this provider whose own timestamp is in the window. */
    List<Expected> expectedInWindow(String key, Instant from, Instant to) {
        Timestamp f = Timestamp.from(from);
        Timestamp t = Timestamp.from(to);
        List<Expected> out = new ArrayList<>();
        out.addAll(jdbc.query("SELECT id,provider_charge_id,provider_payment_intent_id,currency_code::text AS cur,"
                + "amount_minor FROM marketplace_payments WHERE provider_key=? AND paid_at>=? AND paid_at<? "
                + "AND status IN " + SETTLED_PAYMENT + " ORDER BY paid_at", (rs, i) -> new Expected("PAYMENT",
                ProviderStatementAdapter.PAYMENT, rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                rs.getString(4), rs.getLong(5)), key, f, t));
        out.addAll(jdbc.query("SELECT r.id,r.provider_refund_id,r.currency_code::text,r.amount_minor "
                + "FROM marketplace_refunds r JOIN marketplace_payments mp ON mp.id=r.payment_id WHERE mp.provider_key=? "
                + "AND r.settlement_mode='PROVIDER' AND r.provider_refund_id IS NOT NULL AND r.status IN " + SETTLED_REFUND
                + " AND r.created_at>=? AND r.created_at<? ORDER BY r.created_at", (rs, i) -> new Expected("REFUND",
                ProviderStatementAdapter.REFUND, rs.getObject(1, UUID.class), rs.getString(2), null, rs.getString(3),
                rs.getLong(4)), key, f, t));
        out.addAll(jdbc.query("SELECT st.id,st.provider_transfer_id,st.currency_code::text,st.transfer_amount_minor "
                + "FROM seller_transfers st JOIN marketplace_payments mp ON mp.id=st.payment_id WHERE mp.provider_key=? "
                + "AND st.provider_transfer_id IS NOT NULL AND st.transferred_at>=? AND st.transferred_at<? "
                + "ORDER BY st.transferred_at", (rs, i) -> new Expected("TRANSFER", ProviderStatementAdapter.TRANSFER,
                rs.getObject(1, UUID.class), rs.getString(2), null, rs.getString(3), rs.getLong(4)), key, f, t));
        // Balance sweeps are Connect transfers without a source charge.
        out.addAll(jdbc.query("SELECT id,provider_payout_id,currency_code::text,amount_minor FROM marketplace_payouts "
                + "WHERE provider_key=? AND payout_type='BALANCE_SWEEP' AND provider_payout_id IS NOT NULL "
                + "AND created_at>=? AND created_at<? ORDER BY created_at", (rs, i) -> new Expected("PAYOUT",
                ProviderStatementAdapter.TRANSFER, rs.getObject(1, UUID.class), rs.getString(2), null, rs.getString(3),
                rs.getLong(4)), key, f, t));
        return out;
    }

    /**
     * Records of this provider, at any time, that the given lines refer to, keyed {@code TYPE:sourceId}
     * (payments also {@code PI:intentId}). An unsettled record is returned with amount -1.
     */
    private Map<String, Expected> recordsAnyTime(String key, List<StatementLine> lines) {
        Map<String, Expected> out = new HashMap<>();
        List<String> payments = refs(lines, ProviderStatementAdapter.PAYMENT);
        List<String> intents = lines.stream().filter(l -> ProviderStatementAdapter.PAYMENT.equals(l.type()))
                .map(StatementLine::paymentIntentId).filter(java.util.Objects::nonNull).distinct().toList();
        if (!payments.isEmpty() || !intents.isEmpty()) {
            jdbc.query("SELECT id,provider_charge_id,provider_payment_intent_id,currency_code::text,amount_minor,"
                    + "status IN " + SETTLED_PAYMENT + " FROM marketplace_payments WHERE provider_key=? "
                    + "AND (provider_charge_id=ANY(?::text[]) OR provider_payment_intent_id=ANY(?::text[]))", rs -> {
                        Expected e = new Expected("PAYMENT", ProviderStatementAdapter.PAYMENT, rs.getObject(1, UUID.class),
                                rs.getString(2), rs.getString(3), rs.getString(4),
                                rs.getBoolean(6) ? rs.getLong(5) : -1);
                        if (e.reference() != null) {
                            out.put("PAYMENT:" + e.reference(), e);
                        }
                        if (e.paymentIntentId() != null) {
                            out.put("PI:" + e.paymentIntentId(), e);
                        }
                    }, key, arrayLiteral(payments), arrayLiteral(intents));
        }
        List<String> refunds = refs(lines, ProviderStatementAdapter.REFUND);
        if (!refunds.isEmpty()) {
            jdbc.query("SELECT r.id,r.provider_refund_id,r.currency_code::text,r.amount_minor,r.status IN "
                    + SETTLED_REFUND + " FROM marketplace_refunds r JOIN marketplace_payments mp ON mp.id=r.payment_id "
                    + "WHERE mp.provider_key=? AND r.provider_refund_id=ANY(?::text[])", rs -> {
                        out.put("REFUND:" + rs.getString(2), new Expected("REFUND", ProviderStatementAdapter.REFUND,
                                rs.getObject(1, UUID.class), rs.getString(2), null, rs.getString(3),
                                rs.getBoolean(5) ? rs.getLong(4) : -1));
                    }, key, arrayLiteral(refunds));
        }
        List<String> transfers = refs(lines, ProviderStatementAdapter.TRANSFER);
        if (!transfers.isEmpty()) {
            jdbc.query("SELECT st.id,st.provider_transfer_id,st.currency_code::text,st.transfer_amount_minor "
                    + "FROM seller_transfers st JOIN marketplace_payments mp ON mp.id=st.payment_id "
                    + "WHERE mp.provider_key=? AND st.provider_transfer_id=ANY(?::text[])", rs -> {
                        out.put("TRANSFER:" + rs.getString(2), new Expected("TRANSFER", ProviderStatementAdapter.TRANSFER,
                                rs.getObject(1, UUID.class), rs.getString(2), null, rs.getString(3), rs.getLong(4)));
                    }, key, arrayLiteral(transfers));
            jdbc.query("SELECT id,provider_payout_id,currency_code::text,amount_minor FROM marketplace_payouts "
                    + "WHERE provider_key=? AND payout_type='BALANCE_SWEEP' AND provider_payout_id=ANY(?::text[])", rs -> {
                        out.put("TRANSFER:" + rs.getString(2), new Expected("PAYOUT", ProviderStatementAdapter.TRANSFER,
                                rs.getObject(1, UUID.class), rs.getString(2), null, rs.getString(3), rs.getLong(4)));
                    }, key, arrayLiteral(transfers));
        }
        return out;
    }

    /** Charge and payment-intent ids of marketplace payments that the given refunds refer to. */
    private Set<String> marketplaceCharges(String key, List<StatementLine> lines) {
        List<String> ids = new ArrayList<>();
        for (StatementLine l : lines) {
            if (ProviderStatementAdapter.REFUND.equals(l.type())) {
                if (l.chargeId() != null) {
                    ids.add(l.chargeId());
                }
                if (l.paymentIntentId() != null) {
                    ids.add(l.paymentIntentId());
                }
            }
        }
        if (ids.isEmpty()) {
            return Set.of();
        }
        Set<String> out = new HashSet<>();
        String array = arrayLiteral(ids);
        jdbc.query("SELECT provider_charge_id,provider_payment_intent_id FROM marketplace_payments WHERE provider_key=? "
                + "AND (provider_charge_id=ANY(?::text[]) OR provider_payment_intent_id=ANY(?::text[]))", rs -> {
                    if (rs.getString(1) != null) {
                        out.add(rs.getString(1));
                    }
                    if (rs.getString(2) != null) {
                        out.add(rs.getString(2));
                    }
                }, key, array, array);
        return out;
    }

    private static List<String> refs(List<StatementLine> lines, String type) {
        return lines.stream().filter(l -> type.equals(l.type())).map(StatementLine::sourceId)
                .filter(java.util.Objects::nonNull).distinct().toList();
    }

    /** A Postgres text[] literal with every element quoted. */
    static String arrayLiteral(Collection<String> values) {
        StringBuilder b = new StringBuilder("{");
        for (String v : values) {
            if (b.length() > 1) {
                b.append(',');
            }
            b.append('"').append(v.replace("\\", "\\\\").replace("\"", "\\\"")).append('"');
        }
        return b.append('}').toString();
    }

    private void audit(UUID actor, UUID runId, String providerKey, String status) {
        jdbc.update("INSERT INTO audit_logs(actor_user_id,actor_type,action_key,target_type,target_id,metadata) "
                + "VALUES(?,'ADMIN','PAYMENTS_STATEMENT_RECONCILIATION_RUN','RECONCILIATION_RUN',?,?::jsonb)", actor,
                runId, ShopSupport.json(Map.of("providerKey", providerKey, "status", status)));
    }
}
