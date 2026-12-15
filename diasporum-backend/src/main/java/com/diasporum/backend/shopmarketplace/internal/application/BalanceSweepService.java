package com.diasporum.backend.shopmarketplace.internal.application;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.PaymentsApi.PayeeRef;
import com.diasporum.backend.payments.PaymentsApi.PayoutResolution;
import com.diasporum.backend.payments.stripe.StripeErrors;
import com.diasporum.backend.shopmarketplace.internal.application.LedgerService.Entry;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.TransferResult;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Balance sweep: pays a seller the positive available balance (SELLER.PAYABLE) that no per-order
 * transfer will ever pay.
 *
 * <p>Per-order transfers (with the order's charge as {@code source_transaction}) stay the primary
 * payout. They only ever pay one order's due amount, so money that lands in SELLER.PAYABLE any
 * other way would otherwise sit there for good: a chargeback hold returned after it was netted
 * from a later order, an admin CREDIT adjustment, a late transfer reversal that succeeded after the
 * debt was already netted, a refund that failed after its transfer had been reduced or cancelled.
 *
 * <p>Per seller and currency, the sweep pays {@code PAYABLE − earmarked}, where earmarked is the
 * money per-order payouts will still pay from PAYABLE (BLOCKED order payouts, definitely failed
 * order transfers awaiting an admin re-queue). Money already committed to a transfer is in
 * SELLER.RESERVED and never counted. A sweep needs the same standing as a transfer (ACTIVE seller,
 * no SUSPENDED shop, VERIFIED payee account on a same-provider connected-account route) and at
 * least the market's {@code min_payout_amount_minor}. It is a transfer without
 * {@code source_transaction}, recorded as a {@code BALANCE_SWEEP} marketplace payout and reserved
 * in the ledger like any transfer:
 * <pre>
 *  PAYOUT_RESERVATION          DR SELLER.PAYABLE   CR SELLER.RESERVED   (sweep created)
 *  PAYOUT_COMPLETED            DR SELLER.RESERVED  CR PLATFORM.CASH     (provider accepted it)
 *  PAYOUT_RESERVATION_RELEASE  DR SELLER.RESERVED  CR SELLER.PAYABLE    (provider rejected it)
 *  TRANSFER_REVERSAL           DR PLATFORM.CASH    CR SELLER.PAYABLE    (provider reversed it)
 * </pre>
 * Only one sweep per seller and currency is in flight at a time; the provider idempotency key is
 * the sweep's own id, so an uncertain outcome is resent with the same key and never pays twice.
 *
 * <p>On the manual payout rail a sweep is not sent: it waits as AWAITING_MANUAL_PAYMENT (reserved
 * the same way) until finance staff mark it paid or failed ({@link ManualPayoutSettlementService}).
 */
@Service
public class BalanceSweepService {
    private static final Logger log = LoggerFactory.getLogger(BalanceSweepService.class);

    static final String SWEEP = "BALANCE_SWEEP";
    /** Provider idempotency keys are only guaranteed for ~24h; uncertain sweeps retry inside that window. */
    private static final String RETRY_WINDOW = "20 hours";
    private static final int MAX_ATTEMPTS = 5;
    /** After a definite rejection the next sweep for that seller and currency waits this long. */
    private static final String REJECTION_BACKOFF = "24 hours";

    private final JdbcTemplate jdbc;
    private final LedgerService ledger;
    private final ShopPaymentProviders providers;
    private final PaymentsApi payments;
    private final TransactionTemplate requiresNew;

    public BalanceSweepService(ShopSupport support, LedgerService ledger, ShopPaymentProviders providers,
            PaymentsApi payments, PlatformTransactionManager transactionManager) {
        this.jdbc = support.jdbc();
        this.ledger = ledger;
        this.providers = providers;
        this.payments = payments;
        this.requiresNew = new TransactionTemplate(transactionManager);
        this.requiresNew.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    private boolean runItem(String job, Object itemId, Supplier<Boolean> work) {
        try {
            return Boolean.TRUE.equals(requiresNew.execute(status -> work.get()));
        } catch (RuntimeException e) {
            log.warn("Marketplace job {} failed for {}: {}", job, itemId, e.toString());
            return false;
        }
    }

    /**
     * What per-order payouts will still pay out of seller {@code ?}'s PAYABLE in currency {@code ?}
     * (parameters: seller, currency, seller, currency).
     */
    static final String EARMARKED_SQL = "COALESCE((SELECT sum(p.amount_minor) FROM marketplace_payouts p "
            + "WHERE p.marketplace_seller_id=? AND p.currency_code=? AND p.payout_type='SELLER_ORDER' "
            + "AND p.status='BLOCKED'),0)+COALESCE((SELECT sum(st.transfer_amount_minor) FROM seller_transfers st "
            + "JOIN seller_orders so ON so.id=st.seller_order_id WHERE so.seller_id=? AND st.currency_code=? "
            + "AND st.status='FAILED' AND NOT st.ledger_reserved AND st.provider_transfer_id IS NULL),0)";

    /** Available balance a sweep may pay: PAYABLE minus what per-order payouts still owe from it. */
    public long sweepable(UUID sellerId, String currency) {
        long earmarked = jdbc.queryForObject("SELECT " + EARMARKED_SQL, Long.class, sellerId, currency, sellerId,
                currency);
        return ledger.sellerBalance(sellerId, LedgerService.SELLER_PAYABLE, currency) - earmarked;
    }

    /**
     * Creates (and reserves) one sweep for every seller and currency with a positive sweepable
     * balance at or above the market minimum. Each seller is handled in its own transaction.
     *
     * @return number of sweeps created
     */
    public int sweepBalances() {
        List<Object[]> candidates = jdbc.query("SELECT e.seller_id,e.currency_code::text FROM marketplace_ledger_entries e "
                + "WHERE e.ledger_account_code='SELLER.PAYABLE' GROUP BY e.seller_id,e.currency_code "
                + "HAVING sum(CASE e.entry_side WHEN 'CREDIT' THEN e.amount_minor ELSE -e.amount_minor END)>0 "
                + "ORDER BY e.seller_id LIMIT 200", (rs, i) -> new Object[] {rs.getObject(1, UUID.class),
                        rs.getString(2).trim()});
        int created = 0;
        for (Object[] c : candidates) {
            if (runItem("balance-sweep", c[0], () -> createSweep((UUID) c[0], (String) c[1]) != null)) {
                created++;
            }
        }
        return created;
    }

    /** Creates and reserves a sweep for one seller and currency, or returns null when none is due. */
    @Transactional
    public UUID createSweep(UUID sellerId, String currency) {
        ledger.lockSellerBalance(sellerId, currency);
        Object[] seller = jdbc.query("SELECT ms.legal_country_id,(ms.status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM shops s "
                + "WHERE s.seller_id=ms.id AND s.status='SUSPENDED')) FROM marketplace_sellers ms WHERE ms.id=?",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getBoolean(2)} : null, sellerId);
        if (seller == null || !(Boolean) seller[1]) {
            return null; // a suspended seller's balance waits until reinstated
        }
        // One sweep in flight at a time; after a definite rejection the next try waits a day.
        if (Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM marketplace_payouts WHERE "
                + "marketplace_seller_id=? AND currency_code=? AND payout_type='" + SWEEP + "' AND (status IN "
                + "('PENDING','AWAITING_MANUAL_PAYMENT') "
                + "OR (status='FAILED' AND failure_code<>'PROVIDER_UNCERTAIN' AND updated_at>now()-interval '"
                + REJECTION_BACKOFF + "')))", Boolean.class, sellerId, currency))) {
            return null;
        }
        long amount = sweepable(sellerId, currency);
        if (amount <= 0 || amount < minimum(sellerId, (UUID) seller[0], currency)) {
            return null;
        }
        // The funds sit on the balance of the provider that collected the seller's payments; the
        // latest one decides the account, as for a per-order transfer.
        Object[] collection = jdbc.query("SELECT mp.provider_key,mp.provider_account_id FROM marketplace_payments mp "
                + "WHERE mp.currency_code=? AND mp.provider_account_id IS NOT NULL AND mp.status IN "
                + "('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') AND EXISTS(SELECT 1 FROM seller_orders so "
                + "WHERE so.order_id=mp.order_id AND so.seller_id=?) ORDER BY mp.paid_at DESC NULLS LAST LIMIT 1",
                rs -> rs.next() ? new Object[] {rs.getString(1), rs.getObject(2, UUID.class)} : null, currency,
                sellerId);
        if (collection == null) {
            return null;
        }
        PayoutResolution route = payments.resolvePayout(new PayeeRef(PaymentsApi.PAYEE_MARKETPLACE_SELLER, sellerId,
                (UUID) seller[0]), (UUID) collection[1], currency, amount);
        // Manual rail: the sweep waits for finance staff (AWAITING_MANUAL_PAYMENT) instead of a transfer.
        boolean manual = route.isManualPayout();
        boolean transfer = route.isConnectedAccountTransfer() && route.providerKey().equals(collection[0])
                && route.sellerPaymentAccountId() != null;
        if (!(manual || transfer) || !verified(route.payeePayoutAccountId())) {
            return null; // per-order payouts surface the blocking reason; the sweep simply waits
        }
        if (transfer) {
            // Only whole provider steps can be transferred (KWD: 10 fils); the rest stays available.
            PaymentProvider provider = providers.byKey(route.providerKey());
            amount -= provider == null ? 0 : Math.floorMod(amount, provider.amountQuantum(currency));
            if (amount <= 0) {
                return null;
            }
        }
        UUID payoutId = UUID.randomUUID();
        jdbc.update("INSERT INTO marketplace_payouts(id,marketplace_seller_id,payee_payout_account_id,payout_route_id,"
                + "settlement_funding_route_id,provider_key,currency_code,amount_minor,status,idempotency_key,payout_type,"
                + "seller_payment_account_id) VALUES(?,?,?,?,?,?,?,?,?,?,'" + SWEEP + "',?)", payoutId, sellerId,
                route.payeePayoutAccountId(), route.payoutRouteId(), route.fundingRouteId(), route.providerKey(), currency,
                amount, manual ? "AWAITING_MANUAL_PAYMENT" : "PENDING", "sweep-" + payoutId,
                route.sellerPaymentAccountId());
        ledger.postForPayout("PAYOUT_RESERVATION", "reserve-payout-" + payoutId, payoutId, currency,
                manual ? "Reserved for manual balance payout" : "Reserved for balance payout", List.of(Entry.seller(LedgerService.SELLER_PAYABLE, "DEBIT", sellerId, amount),
                        Entry.seller(LedgerService.SELLER_RESERVED, "CREDIT", sellerId, amount)));
        return payoutId;
    }

    private boolean verified(UUID payeePayoutAccountId) {
        return payeePayoutAccountId != null && Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM "
                + "payee_payout_accounts WHERE id=? AND verification_status='VERIFIED' AND (expires_at IS NULL "
                + "OR expires_at>now()))", Boolean.class, payeePayoutAccountId));
    }

    /**
     * Smallest balance worth a sweep: the largest {@code min_payout_amount_minor} among the seller's
     * legal-country market and its shops' markets whose default currency is {@code currency}
     * (a market's minimum is expressed in its default currency); 0 for any other currency.
     */
    long minimum(UUID sellerId, UUID legalCountryId, String currency) {
        Long min = jdbc.queryForObject("SELECT max(m.min_payout_amount_minor) FROM marketplace_country_settings m "
                + "WHERE m.default_currency=? AND (m.country_id=? OR m.country_id IN (SELECT s.primary_market_country_id "
                + "FROM shops s WHERE s.seller_id=?))", Long.class, currency, legalCountryId, sellerId);
        return min == null ? 0 : min;
    }

    /**
     * Sends due sweeps (new ones, and uncertain ones again with the same key inside the provider's
     * key window). A sweep whose seller or payee account lost its standing waits; an uncertain one
     * past the window or the attempt limit becomes FAILED with its money still reserved, for a person
     * (MarketplaceFinanceAdminService.failures lists it).
     *
     * @return number of sweeps sent
     */
    public int processSweeps() {
        requiresNew.executeWithoutResult(s -> jdbc.update("UPDATE marketplace_payouts SET status='FAILED',updated_at=now() "
                + "WHERE payout_type='" + SWEEP + "' AND status='PENDING' AND failure_code='PROVIDER_UNCERTAIN' "
                + "AND (attempt_count>=? OR created_at<=now()-interval '" + RETRY_WINDOW + "')", MAX_ATTEMPTS));
        String due = "payout_type='" + SWEEP + "' AND status='PENDING' AND EXISTS(SELECT 1 FROM marketplace_sellers ms "
                + "WHERE ms.id=marketplace_payouts.marketplace_seller_id AND ms.status='ACTIVE' AND NOT EXISTS("
                + "SELECT 1 FROM shops s WHERE s.seller_id=ms.id AND s.status='SUSPENDED')) AND EXISTS(SELECT 1 FROM "
                + "payee_payout_accounts ppa WHERE ppa.id=marketplace_payouts.payee_payout_account_id "
                + "AND ppa.verification_status='VERIFIED' AND (ppa.expires_at IS NULL OR ppa.expires_at>now()))";
        int sent = 0;
        for (UUID payoutId : jdbc.queryForList("SELECT id FROM marketplace_payouts WHERE " + due
                + " ORDER BY created_at LIMIT 25", UUID.class)) {
            if (runItem("balance-sweep-send", payoutId, () -> {
                if (!Boolean.TRUE.equals(jdbc.query("SELECT id FROM marketplace_payouts WHERE id=? AND " + due
                        + " FOR UPDATE SKIP LOCKED", (org.springframework.jdbc.core.ResultSetExtractor<Boolean>)
                                rs -> rs.next(), payoutId))) {
                    return false;
                }
                return send(payoutId);
            })) {
                sent++;
            }
        }
        return sent;
    }

    private boolean send(UUID payoutId) {
        Object[] p = jdbc.query("SELECT p.amount_minor,p.currency_code::text,p.marketplace_seller_id,p.provider_key,"
                + "p.attempt_count,pa.connected_account_id FROM marketplace_payouts p JOIN seller_payment_accounts pa "
                + "ON pa.id=p.seller_payment_account_id WHERE p.id=?", rs -> rs.next() ? new Object[] {rs.getLong(1),
                        rs.getString(2).trim(), rs.getObject(3, UUID.class), rs.getString(4), rs.getInt(5),
                        rs.getString(6)} : null, payoutId);
        if (p == null) {
            return false;
        }
        PaymentProvider provider = providers.byKey((String) p[3]);
        if (provider == null || !provider.available()) {
            return false; // stays PENDING until that provider is available again
        }
        long amount = (Long) p[0];
        String currency = (String) p[1];
        UUID sellerId = (UUID) p[2];
        int attempt = (Integer) p[4] + 1;
        jdbc.update("UPDATE marketplace_payouts SET attempt_count=?,updated_at=now() WHERE id=?", attempt, payoutId);
        TransferResult result;
        try {
            // No source_transaction: the sweep is paid from the platform's available balance.
            result = provider.transfer("sweep-" + payoutId, amount, currency, (String) p[5], "sweep-" + sellerId, null);
        } catch (RuntimeException e) {
            log.warn("Balance sweep {} outcome uncertain: {}", payoutId, e.toString());
            result = new TransferResult(null, "FAILED", StripeErrors.UNCERTAIN);
        }
        String failure = result.failureCode();
        boolean uncertain = "FAILED".equals(result.status()) && (StripeErrors.UNCERTAIN.equals(failure)
                || failure != null && failure.startsWith("provider_error_5"));
        boolean accepted = "SUCCEEDED".equals(result.status()) || "PENDING".equals(result.status());
        jdbc.update("INSERT INTO marketplace_payout_attempts(payout_id,attempt_number,outcome,provider_reference,error_code) "
                + "VALUES(?,?,?,?,?)", payoutId, attempt, accepted ? result.status() : uncertain ? "UNCERTAIN" : "FAILED",
                result.providerId(), failure);
        if (accepted) {
            boolean succeeded = "SUCCEEDED".equals(result.status()) && result.providerId() != null;
            jdbc.update("UPDATE marketplace_payouts SET status=?,provider_payout_id=?,failure_code=NULL,"
                    + "completed_at=CASE WHEN ? THEN now() END,updated_at=now() WHERE id=?",
                    succeeded ? "SUCCEEDED" : "PROCESSING", result.providerId(), succeeded, payoutId);
            ledger.postForPayout("PAYOUT_COMPLETED", "payout-" + payoutId, payoutId, currency, "Balance payout to seller",
                    List.of(Entry.seller(LedgerService.SELLER_RESERVED, "DEBIT", sellerId, amount),
                            Entry.credit(OrderLifecycleService.CASH, amount)));
        } else if (uncertain) {
            // Outcome unknown: keep the reservation; the retry reuses the same key.
            jdbc.update("UPDATE marketplace_payouts SET failure_code='PROVIDER_UNCERTAIN',updated_at=now() WHERE id=?",
                    payoutId);
        } else {
            // Definite rejection: nothing moved; the money is available again for a later sweep.
            jdbc.update("UPDATE marketplace_payouts SET status='FAILED',failure_code=?,updated_at=now() WHERE id=?",
                    failure == null ? "PROVIDER_REJECTED" : failure, payoutId);
            ledger.postForPayout("PAYOUT_RESERVATION_RELEASE", "unreserve-payout-" + payoutId, payoutId, currency,
                    "Balance payout rejected", List.of(Entry.seller(LedgerService.SELLER_RESERVED, "DEBIT", sellerId, amount),
                            Entry.seller(LedgerService.SELLER_PAYABLE, "CREDIT", sellerId, amount)));
            log.warn("Balance sweep {} rejected by the provider ({})", payoutId, failure);
        }
        return true;
    }

    /**
     * Provider-reported reversal of a sweep's transfer ({@code transfer.reversed}): books only the
     * delta not yet recorded, under a key derived from the cumulative reversed amount. The money is
     * the seller's available balance again (or a receivable, netted later).
     */
    @Transactional
    public void applyProviderReversal(String providerTransferId, long totalReversed) {
        Object[] p = jdbc.query("SELECT id,amount_minor,reversed_amount_minor,currency_code::text,marketplace_seller_id "
                + "FROM marketplace_payouts WHERE provider_payout_id=? AND payout_type='" + SWEEP + "' FOR UPDATE",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getLong(2), rs.getLong(3),
                        rs.getString(4).trim(), rs.getObject(5, UUID.class)} : null, providerTransferId);
        if (p == null) {
            return;
        }
        long capped = Math.min(totalReversed, (Long) p[1]);
        long delta = capped - (Long) p[2];
        if (delta <= 0) {
            return;
        }
        jdbc.update("UPDATE marketplace_payouts SET reversed_amount_minor=?,status=CASE WHEN ?>=amount_minor "
                + "THEN 'REVERSED' ELSE status END,updated_at=now() WHERE id=?", capped, capped, p[0]);
        ledger.postForPayout("TRANSFER_REVERSAL", "payout-reversed-" + p[0] + "-" + capped, (UUID) p[0], (String) p[3],
                "Provider reversal of a balance payout", List.of(Entry.debit(OrderLifecycleService.CASH, delta),
                        Entry.seller("CREDIT", (UUID) p[4], delta)));
    }
}
