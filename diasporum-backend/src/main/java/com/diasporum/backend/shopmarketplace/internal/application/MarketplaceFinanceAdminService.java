package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.forbidden;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Platform-admin money operations for the marketplace: fund-release policy per market, failure
 * inspection, transfer re-queue, early release, audited manual adjustments, internal
 * ledger-vs-records reconciliation and provider-statement reconciliation. Restricted to GLOBAL
 * PLATFORM_ADMIN (moderators cannot move money). Every action writes audit_logs; ledger
 * adjustments additionally carry actor + reason.
 */
@Service
public class MarketplaceFinanceAdminService {
    private final JdbcTemplate jdbc;
    private final OrderLifecycleService lifecycle;
    private final LedgerService ledger;
    private final ProviderStatementReconciliationService statements;
    private final TransactionTemplate tx;

    public MarketplaceFinanceAdminService(ShopSupport support, OrderLifecycleService lifecycle, LedgerService ledger,
            ProviderStatementReconciliationService statements, PlatformTransactionManager transactionManager) {
        this.jdbc = support.jdbc();
        this.lifecycle = lifecycle;
        this.ledger = ledger;
        this.statements = statements;
        this.tx = new TransactionTemplate(transactionManager);
    }

    private void requireAdmin(UUID actor) {
        Boolean ok = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM global_user_roles WHERE user_id=? "
                + "AND role_key='PLATFORM_ADMIN' AND scope_type='GLOBAL' AND revoked_at IS NULL)", Boolean.class, actor);
        if (!Boolean.TRUE.equals(ok)) {
            throw forbidden("PLATFORM_ADMIN_REQUIRED");
        }
    }

    private void audit(UUID actor, String action, String targetType, UUID targetId, String metadataJson) {
        jdbc.update("INSERT INTO audit_logs(actor_user_id,actor_type,action_key,target_type,target_id,metadata) "
                + "VALUES(?,'ADMIN',?,?,?,?::jsonb)", actor, action, targetType, targetId, metadataJson);
    }

    // ------------------------------------------------------------------ policy

    /** @param untrackedAutoConfirmDays auto-confirm window for dispatches without carrier tracking (>= the tracked one) */
    public record PayoutPolicy(Integer payoutHoldDays, Integer autoConfirmDeliveryDays, Long minPayoutAmountMinor,
            Integer untrackedAutoConfirmDays) {
    }

    @Transactional
    public Map<String, Object> updatePayoutPolicy(UUID actor, UUID countryId, PayoutPolicy in) {
        requireAdmin(actor);
        int n = jdbc.update("UPDATE marketplace_country_settings SET payout_hold_days=COALESCE(?,payout_hold_days),"
                + "auto_confirm_delivery_days=COALESCE(?,auto_confirm_delivery_days),"
                + "min_payout_amount_minor=COALESCE(?,min_payout_amount_minor),"
                + "untracked_auto_confirm_days=COALESCE(?,untracked_auto_confirm_days),updated_at=now() WHERE country_id=?",
                in.payoutHoldDays(), in.autoConfirmDeliveryDays(), in.minPayoutAmountMinor(),
                in.untrackedAutoConfirmDays(), countryId);
        if (n == 0) {
            throw notFound("MARKET_NOT_FOUND");
        }
        audit(actor, "SHOP_PAYOUT_POLICY_UPDATED", "SHOP_MARKET", countryId, ShopSupport.json(Map.of(
                "payoutHoldDays", String.valueOf(in.payoutHoldDays()),
                "autoConfirmDeliveryDays", String.valueOf(in.autoConfirmDeliveryDays()),
                "minPayoutAmountMinor", String.valueOf(in.minPayoutAmountMinor()),
                "untrackedAutoConfirmDays", String.valueOf(in.untrackedAutoConfirmDays()))));
        return jdbc.queryForMap("SELECT country_id,payout_hold_days,auto_confirm_delivery_days,min_payout_amount_minor,"
                + "untracked_auto_confirm_days "
                + "FROM marketplace_country_settings WHERE country_id=?", countryId);
    }

    // ------------------------------------------------------------------ failures

    /** Everything that needs a human: failed transfers, blocked payouts, failed refunds/reversals, receivables. */
    public Map<String, Object> failures(UUID actor) {
        requireAdmin(actor);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("failedTransfers", jdbc.queryForList("SELECT st.id,st.seller_order_id,st.currency_code::text AS currency,"
                + "st.transfer_amount_minor,st.failure_code,st.attempt_count,st.updated_at FROM seller_transfers st "
                + "WHERE st.status='FAILED' ORDER BY st.updated_at DESC LIMIT 200"));
        out.put("blockedPayouts", jdbc.queryForList("SELECT id,marketplace_seller_id,currency_code::text AS currency,"
                + "amount_minor,blocked_reason,updated_at FROM marketplace_payouts WHERE status='BLOCKED' "
                + "ORDER BY updated_at DESC LIMIT 200"));
        // Balance sweeps the provider rejected (the money is available again and retried after a day) or
        // whose outcome stayed unknown past the retry window (still reserved: someone must check).
        out.put("failedBalancePayouts", jdbc.queryForList("SELECT id,marketplace_seller_id,currency_code::text AS currency,"
                + "amount_minor,failure_code,attempt_count,updated_at FROM marketplace_payouts "
                + "WHERE payout_type='BALANCE_SWEEP' AND status='FAILED' ORDER BY updated_at DESC LIMIT 200"));
        out.put("failedRefunds", jdbc.queryForList("SELECT id,payment_id,seller_order_id,currency_code::text AS currency,"
                + "amount_minor,failure_code,updated_at FROM marketplace_refunds WHERE status='FAILED' "
                + "OR transfer_reversal_status='FAILED' OR (status='PENDING' AND provider_refund_id IS NULL "
                + "AND settlement_mode='PROVIDER' "
                + "AND created_at<now()-interval '20 hours') OR (transfer_reversal_status='PENDING' "
                + "AND transfer_reversal_amount_minor IS NOT NULL AND created_at<now()-interval '20 hours') "
                + "ORDER BY updated_at DESC LIMIT 200"));
        // Reversals still unknown after the provider's retry window need a person too.
        out.put("failedChargebackRecoveries", jdbc.queryForList("SELECT ca.id,ca.dispute_id,ca.seller_order_id,"
                + "ca.marketplace_seller_id AS seller_id,ca.currency_code::text AS currency,ca.seller_share_minor,"
                + "ca.updated_at FROM marketplace_chargeback_allocations ca WHERE ca.transfer_reversal_status='FAILED' "
                + "OR (ca.transfer_reversal_status='PENDING' AND ca.resolved_at<now()-interval '20 hours') "
                + "ORDER BY ca.updated_at DESC LIMIT 200"));
        out.put("sellerReceivables",jdbc.queryForList("SELECT e.seller_id,e.currency_code::text AS currency,"
                + "sum(CASE e.entry_side WHEN 'CREDIT' THEN e.amount_minor ELSE -e.amount_minor END) AS available_minor "
                + "FROM marketplace_ledger_entries e WHERE e.ledger_account_code='SELLER.PAYABLE' "
                + "GROUP BY e.seller_id,e.currency_code HAVING sum(CASE e.entry_side WHEN 'CREDIT' THEN e.amount_minor "
                + "ELSE -e.amount_minor END) < 0"));
        // Manual-rail payouts finance staff marked failed (the money is available again).
        out.put("failedManualPayouts", jdbc.queryForList("SELECT id,payout_type,marketplace_seller_id,"
                + "currency_code::text AS currency,amount_minor,settlement_note AS reason,settled_at FROM marketplace_payouts "
                + "WHERE provider_key='MANUAL_PAYOUT' AND status='FAILED' ORDER BY updated_at DESC LIMIT 200"));
        // Refunds waiting to be sent by hand (no refund API at the collecting provider, e.g. ArifPay).
        out.put("awaitingManualRefunds", jdbc.queryForList("SELECT id,payment_id,seller_order_id,"
                + "currency_code::text AS currency,amount_minor,status,created_at FROM marketplace_refunds "
                + "WHERE settlement_mode='MANUAL' AND status IN ('REQUESTED','PENDING') ORDER BY created_at LIMIT 200"));
        // Payments the provider confirmed for another amount or currency than ordered: never fulfilled.
        out.put("flaggedPayments", jdbc.queryForList("SELECT id,order_id,provider_key,amount_minor,"
                + "currency_code::text AS currency,failure_message,updated_at FROM marketplace_payments "
                + "WHERE failure_code='AMOUNT_MISMATCH' AND status='PROCESSING' ORDER BY updated_at DESC LIMIT 200"));
        out.put("openDisputes", jdbc.queryForList("SELECT id,payment_id,provider_dispute_id,amount_minor,"
                + "currency_code::text AS currency,status,evidence_due_at,provider_fee_minor,"
                + "provider_fee_currency_code::text AS provider_fee_currency FROM marketplace_disputes "
                + "WHERE status IN ('OPEN','NEEDS_RESPONSE','UNDER_REVIEW') ORDER BY created_at DESC LIMIT 200"));
        return out;
    }

    @Transactional
    public void requeueTransfer(UUID actor, UUID transferId) {
        requireAdmin(actor);
        lifecycle.requeueFailedTransfer(transferId);
        audit(actor, "SHOP_TRANSFER_REQUEUED", "SELLER_TRANSFER", transferId, "{}");
    }

    @Transactional
    public void releaseEarly(UUID actor, UUID sellerOrderId, String reason) {
        requireAdmin(actor);
        if (reason == null || reason.trim().length() < 10) {
            throw badRequest("REASON_REQUIRED");
        }
        // An open chargeback, case or return must be decided first: released earnings would leave its
        // hold (or the refund it may lead to) without the money it was meant to come from.
        String held = lifecycle.earningsHoldReason(sellerOrderId);
        if (held != null) {
            throw conflict(held);
        }
        lifecycle.releaseSellerOrder(sellerOrderId);
        audit(actor, "SHOP_EARNINGS_RELEASED_EARLY", "SELLER_ORDER", sellerOrderId,
                ShopSupport.json(Map.of("reason", reason.trim())));
    }

    public record AdjustmentInput(String currencyCode, Long amountMinor, String direction, String reason,
            String idempotencyKey) {
    }

    /** Audited correction of a seller's available balance (credit or debit). */
    @Transactional
    public Map<String, Object> adjust(UUID actor, UUID sellerId, AdjustmentInput in) {
        requireAdmin(actor);
        if (in.amountMinor() == null || in.amountMinor() <= 0 || in.currencyCode() == null || in.idempotencyKey() == null
                || !List.of("CREDIT", "DEBIT").contains(in.direction())) {
            throw badRequest("ADJUSTMENT_INVALID");
        }
        if (in.reason() == null || in.reason().trim().length() < 10) {
            throw badRequest("REASON_REQUIRED");
        }
        if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM marketplace_sellers WHERE id=?)",
                Boolean.class, sellerId))) {
            throw notFound("SELLER_NOT_FOUND");
        }
        UUID replay = jdbc.query("SELECT id FROM marketplace_ledger_transactions WHERE idempotency_key=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, "manual-" + in.idempotencyKey());
        if (replay != null) {
            return Map.of("ledgerTransactionId", replay); // idempotent replay: no second posting, no second audit
        }
        UUID txId = ledger.postManualAdjustment(actor, in.reason().trim(), sellerId,
                in.currencyCode().trim().toUpperCase(), in.amountMinor(), "CREDIT".equals(in.direction()),
                "manual-" + in.idempotencyKey());
        audit(actor, "SHOP_LEDGER_ADJUSTMENT", "MARKETPLACE_SELLER", sellerId, ShopSupport.json(Map.of(
                "ledgerTransactionId", String.valueOf(txId), "amountMinor", String.valueOf(in.amountMinor()),
                "currency", in.currencyCode(), "direction", in.direction(), "reason", in.reason().trim())));
        return Map.of("ledgerTransactionId", txId);
    }

    // ------------------------------------------------------------------ reconciliation

    /** {@link #reconcile(UUID, Instant, Instant, boolean)} including provider statements. */
    public Map<String, Object> reconcile(UUID actor, Instant from, Instant to) {
        return reconcile(actor, from, to, true);
    }

    /**
     * Internal reconciliation: every settled payment, refund and transfer in the window must have
     * its ledger posting for the same amount. The response keeps its original keys (items, matched,
     * exceptions, runId: the internal run).
     *
     * <p>With {@code providerStatements}, each provider's own statement is then compared with the
     * records as well ({@link ProviderStatementReconciliationService}): {@code providerStatements}
     * lists one entry per provider, with its own run and counts, or STATEMENT_NOT_SUPPORTED /
     * PROVIDER_NOT_CONFIGURED / FAILED. The internal run is committed first and the provider is
     * called outside any transaction, so a provider outage never loses the internal result.
     */
    public Map<String, Object> reconcile(UUID actor, Instant from, Instant to, boolean providerStatements) {
        requireAdmin(actor);
        if (from == null || to == null || !to.isAfter(from)) {
            throw badRequest("RECONCILIATION_WINDOW_INVALID");
        }
        Map<String, Object> out = tx.execute(s -> internalReconciliation(actor, from, to));
        if (providerStatements) {
            out.put("providerStatements", statements.reconcile(actor, from, to));
        }
        return out;
    }

    private Map<String, Object> internalReconciliation(UUID actor, Instant from, Instant to) {
        UUID runId = jdbc.queryForObject("INSERT INTO payment_reconciliation_runs(scope,period_start,period_end,"
                + "started_by_user_id) VALUES('INTERNAL_LEDGER',?,?,?) RETURNING id", UUID.class, Timestamp.from(from),
                Timestamp.from(to), actor);
        String status = "CASE WHEN l.amount IS NULL THEN 'MISSING_IN_LEDGER' WHEN l.amount<>x.expected "
                + "THEN 'AMOUNT_MISMATCH' ELSE 'MATCHED' END";
        int payments = jdbc.update("INSERT INTO payment_reconciliation_items(run_id,item_type,reference_id,"
                + "provider_reference,currency_code,expected_amount_minor,actual_amount_minor,status) "
                + "SELECT ?,'PAYMENT',x.id,x.ref,x.cur,x.expected,l.amount," + status + " FROM (SELECT mp.id,"
                + "COALESCE(mp.provider_charge_id,mp.provider_payment_intent_id) AS ref,mp.currency_code AS cur,"
                + "mp.amount_minor AS expected,mp.order_id FROM marketplace_payments mp WHERE mp.paid_at>=? AND mp.paid_at<? "
                + "AND mp.status IN ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED')) x LEFT JOIN LATERAL ("
                + "SELECT sum(e.amount_minor) AS amount FROM marketplace_ledger_transactions t JOIN marketplace_ledger_entries e "
                + "ON e.ledger_transaction_id=t.id WHERE t.idempotency_key='order-payment-'||x.order_id "
                + "AND e.ledger_account_code='PLATFORM.CASH' AND e.entry_side='DEBIT') l ON true",
                runId, Timestamp.from(from), Timestamp.from(to));
        int refunds = jdbc.update("INSERT INTO payment_reconciliation_items(run_id,item_type,reference_id,"
                + "provider_reference,currency_code,expected_amount_minor,actual_amount_minor,status) "
                + "SELECT ?,'REFUND',x.id,x.ref,x.cur,x.expected,l.amount," + status + " FROM (SELECT r.id,"
                + "r.provider_refund_id AS ref,r.currency_code AS cur,r.amount_minor AS expected,r.settlement_mode AS mode "
                + "FROM marketplace_refunds r WHERE r.created_at>=? AND r.created_at<? AND (r.status='SUCCEEDED' "
                // A manual refund (no refund API) leaves PLATFORM.CASH only when staff send it (manual-refund-<id>);
                // until then it is owed (PLATFORM.REFUNDS_PAYABLE) and listed in the manual refund queue.
                + "OR (r.status='PENDING' AND r.settlement_mode='PROVIDER'))) x LEFT JOIN LATERAL ("
                + "SELECT sum(e.amount_minor) AS amount FROM marketplace_ledger_transactions t JOIN marketplace_ledger_entries e "
                + "ON e.ledger_transaction_id=t.id WHERE t.idempotency_key=CASE WHEN x.mode='MANUAL' "
                + "THEN 'manual-refund-'||x.id ELSE 'refund-'||x.id END "
                + "AND e.ledger_account_code='PLATFORM.CASH' AND e.entry_side='CREDIT') l ON true",
                runId, Timestamp.from(from), Timestamp.from(to));
        int transfers = jdbc.update("INSERT INTO payment_reconciliation_items(run_id,item_type,reference_id,"
                + "provider_reference,currency_code,expected_amount_minor,actual_amount_minor,status) "
                + "SELECT ?,'TRANSFER',x.id,x.ref,x.cur,x.expected,l.amount," + status + " FROM (SELECT st.id,"
                + "st.provider_transfer_id AS ref,st.currency_code AS cur,st.transfer_amount_minor AS expected "
                + "FROM seller_transfers st WHERE st.transferred_at>=? AND st.transferred_at<? AND st.provider_transfer_id "
                + "IS NOT NULL) x LEFT JOIN LATERAL (SELECT sum(e.amount_minor) AS amount FROM marketplace_ledger_transactions t "
                + "JOIN marketplace_ledger_entries e ON e.ledger_transaction_id=t.id WHERE t.idempotency_key='transfer-'||x.id "
                + "AND e.ledger_account_code='PLATFORM.CASH' AND e.entry_side='CREDIT') l ON true",
                runId, Timestamp.from(from), Timestamp.from(to));
        // Balance sweeps and manual-rail payouts: each accepted / paid one must have its PAYOUT_COMPLETED
        // posting for the same amount.
        int sweeps = jdbc.update("INSERT INTO payment_reconciliation_items(run_id,item_type,reference_id,"
                + "provider_reference,currency_code,expected_amount_minor,actual_amount_minor,status) "
                + "SELECT ?,'PAYOUT',x.id,x.ref,x.cur,x.expected,l.amount," + status + " FROM (SELECT p.id,"
                + "p.provider_payout_id AS ref,p.currency_code AS cur,p.amount_minor AS expected FROM marketplace_payouts p "
                + "WHERE (p.payout_type='BALANCE_SWEEP' OR p.provider_key='MANUAL_PAYOUT') "
                + "AND p.provider_payout_id IS NOT NULL AND p.created_at>=? "
                + "AND p.created_at<?) x LEFT JOIN LATERAL (SELECT sum(e.amount_minor) AS amount "
                + "FROM marketplace_ledger_transactions t JOIN marketplace_ledger_entries e ON e.ledger_transaction_id=t.id "
                + "WHERE t.idempotency_key='payout-'||x.id AND e.ledger_account_code='PLATFORM.CASH' "
                + "AND e.entry_side='CREDIT') l ON true", runId, Timestamp.from(from), Timestamp.from(to));
        Map<String, Object> summary = jdbc.queryForMap("SELECT count(*) AS items,"
                + "count(*) FILTER (WHERE status='MATCHED') AS matched,count(*) FILTER (WHERE status<>'MATCHED') AS exceptions "
                + "FROM payment_reconciliation_items WHERE run_id=?", runId);
        jdbc.update("UPDATE payment_reconciliation_runs SET status='COMPLETED',finished_at=now(),summary=?::jsonb WHERE id=?",
                ShopSupport.json(Map.of("payments", payments, "refunds", refunds, "transfers", transfers,
                        "balancePayouts", sweeps, "matched", summary.get("matched"), "exceptions", summary.get("exceptions"))), runId);
        audit(actor, "PAYMENTS_RECONCILIATION_RUN", "RECONCILIATION_RUN", runId, "{}");
        Map<String, Object> out = new LinkedHashMap<>(summary);
        out.put("runId", runId);
        return out;
    }

    public List<Map<String, Object>> reconciliationRuns(UUID actor) {
        requireAdmin(actor);
        return jdbc.queryForList("SELECT id,scope,provider_key,period_start,period_end,status,started_at,finished_at,"
                + "summary::text AS summary FROM payment_reconciliation_runs ORDER BY started_at DESC LIMIT 100");
    }

    public List<Map<String, Object>> reconciliationItems(UUID actor, UUID runId, boolean exceptionsOnly) {
        requireAdmin(actor);
        return jdbc.queryForList("SELECT id,item_type,reference_id,provider_reference,provider_transaction_id,"
                + "currency_code::text AS currency,"
                + "expected_amount_minor,actual_amount_minor,status,resolved_at,resolution_note "
                + "FROM payment_reconciliation_items WHERE run_id=? AND (? = false OR status<>'MATCHED') ORDER BY item_type,"
                + "created_at", runId, exceptionsOnly);
    }

    @Transactional
    public void resolveReconciliationItem(UUID actor, UUID itemId, String note) {
        requireAdmin(actor);
        if (note == null || note.trim().length() < 10) {
            throw badRequest("RESOLUTION_NOTE_REQUIRED");
        }
        if (jdbc.update("UPDATE payment_reconciliation_items SET resolved_at=now(),resolved_by_user_id=?,resolution_note=? "
                + "WHERE id=? AND resolved_at IS NULL", actor, note.trim(), itemId) == 0) {
            throw notFound("RECONCILIATION_ITEM_NOT_FOUND");
        }
        audit(actor, "PAYMENTS_RECONCILIATION_RESOLVED", "RECONCILIATION_ITEM", itemId,
                ShopSupport.json(Map.of("note", note.trim())));
    }
}
