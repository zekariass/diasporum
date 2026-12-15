package com.diasporum.backend.shopmarketplace.internal.application;

import com.diasporum.backend.shopmarketplace.internal.application.ShippingProvider.TrackingUpdate;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Background maintenance for the marketplace:
 * <ul>
 *   <li>expired checkout sessions release their inventory reservations;</li>
 *   <li>payments left pending (webhook missed) are reconciled against the provider;</li>
 *   <li>open shipments poll the carrier for tracking updates (webhook fallback);</li>
 *   <li>dispatched seller orders past the market's window are auto-confirmed as delivered;</li>
 *   <li>seller orders not shipped well past their ship-by date have the unshipped part cancelled
 *       and refunded;</li>
 *   <li>held earnings are released, blocked payouts re-resolved, pending transfers sent;</li>
 *   <li>positive seller balances no per-order transfer will pay are swept to the seller;</li>
 *   <li>deleted accounts' deferred erasure steps are completed.</li>
 * </ul>
 * Each job holds a PostgreSQL session advisory lock while it runs, so with several instances
 * only one runs a given job at a time. Items are processed in their own transactions and
 * claimed with row locks, so a failing item never blocks the rest. Disable every job with
 * {@code diasporum.shop.jobs.enabled=false}.
 */
@Component
@ConditionalOnProperty(prefix = "diasporum.shop.jobs", name = "enabled", havingValue = "true", matchIfMissing = true)
public class MarketplaceJobs {
    private static final Logger log = LoggerFactory.getLogger(MarketplaceJobs.class);

    private final JdbcTemplate jdbc;
    private final OrderLifecycleService lifecycle;
    private final PaymentService payments;
    private final SellerOrderService sellerOrders;
    private final List<ShippingProvider> providers;
    private final TaxService taxes;
    private final FulfilmentService fulfilment;
    private final BalanceSweepService sweeps;
    private final AccountErasureService erasure;

    public MarketplaceJobs(ShopSupport support, OrderLifecycleService lifecycle, PaymentService payments,
            SellerOrderService sellerOrders, List<ShippingProvider> providers, TaxService taxes,
            FulfilmentService fulfilment, BalanceSweepService sweeps, AccountErasureService erasure) {
        this.erasure = erasure;
        this.fulfilment = fulfilment;
        this.sweeps = sweeps;
        this.jdbc = support.jdbc();
        this.lifecycle = lifecycle;
        this.payments = payments;
        this.sellerOrders = sellerOrders;
        this.providers = providers;
        this.taxes = taxes;
    }

    private ShippingProvider provider(String key) {
        return providers.stream().filter(p -> p.key().equals(key)).findFirst().orElse(null);
    }

    /**
     * Runs {@code work} only if this instance wins the job's session advisory lock. The lock is
     * held on one dedicated connection for the duration and is released on that same connection
     * (or automatically if the instance dies). The work itself uses other pool connections.
     */
    private void exclusive(String job, Runnable work) {
        String key = "diasporum.shop.job:" + job;
        jdbc.execute((ConnectionCallback<Void>) con -> {
            boolean locked;
            try (PreparedStatement ps = con.prepareStatement("SELECT pg_try_advisory_lock(hashtext(?))")) {
                ps.setString(1, key);
                try (ResultSet rs = ps.executeQuery()) {
                    locked = rs.next() && rs.getBoolean(1);
                }
            }
            if (!locked) {
                log.debug("Marketplace job {} is running on another instance; skipping", job);
                return null;
            }
            try {
                work.run();
            } finally {
                try (PreparedStatement ps = con.prepareStatement("SELECT pg_advisory_unlock(hashtext(?))")) {
                    ps.setString(1, key);
                    ps.execute();
                }
            }
            return null;
        });
    }

    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.expiry-interval:PT1M}")
    public void expireSessions() {
        exclusive("expire-sessions", () -> {
            int expired = lifecycle.expireStaleSessions();
            if (expired > 0) {
                log.info("Expired {} checkout reservations", expired);
            }
        });
    }

    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.payment-reconcile-interval:PT2M}")
    public void reconcilePayments() {
        exclusive("reconcile-payments", this::reconcilePendingPayments);
    }

    /** Dispatched seller orders past {@code auto_confirm_delivery_days} become DELIVERED. */
    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.auto-confirm-interval:PT1H}")
    public void autoConfirmDeliveries() {
        exclusive("auto-confirm-deliveries", () -> {
            int confirmed = lifecycle.autoConfirmDeliveries();
            if (confirmed > 0) {
                log.info("Auto-confirmed delivery of {} seller orders", confirmed);
            }
        });
    }

    /**
     * Seller orders still not shipped {@code diasporum.shop.fulfilment.auto-cancel-after-ship-by}
     * after their ship-by date: the undispatched part is cancelled and refunded.
     */
    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.auto-cancel-interval:PT1H}")
    public void autoCancelOverdue() {
        exclusive("auto-cancel-overdue", () -> {
            int cancelled = fulfilment.autoCancelOverdue();
            if (cancelled > 0) {
                log.info("Cancelled the unshipped part of {} overdue seller orders", cancelled);
            }
        });
    }

    private void reconcilePendingPayments() {
        // Payments are created as CREATED; 'PENDING' is not a marketplace_payments status.
        List<UUID> pending = jdbc.queryForList("SELECT order_id FROM marketplace_payments WHERE status IN "
                + "('CREATED','REQUIRES_ACTION','PROCESSING') AND created_at < now() - interval '5 minutes' "
                + "ORDER BY created_at LIMIT 50", UUID.class);
        for (UUID orderId : pending) {
            try {
                payments.reconcilePayment(orderId);
            } catch (RuntimeException e) {
                log.warn("Payment reconcile failed for order {}: {}", orderId, e.getMessage());
            }
        }
    }

    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.transfer-interval:PT5M}")
    public void transfers() {
        exclusive("transfers", lifecycle::processPendingTransfers);
        exclusive("uncertain-refunds", lifecycle::retryUncertainRefunds);
        exclusive("uncertain-reversals", lifecycle::retryUncertainReversals);
    }

    /** Held earnings → available after delivery + hold, then payout resolution. */
    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.release-interval:PT15M}")
    public void releaseEarnings() {
        exclusive("release-earnings", () -> {
            int released = lifecycle.releaseDueEarnings();
            if (released > 0) {
                log.info("Released earnings for {} seller orders", released);
            }
        });
    }

    /**
     * Balance sweep: each seller's positive available balance that no per-order transfer will pay
     * (at least the market's {@code min_payout_amount_minor}) is reserved and transferred.
     */
    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.balance-sweep-interval:PT1H}")
    public void sweepBalances() {
        exclusive("balance-sweep", () -> {
            int created = sweeps.sweepBalances();
            int sent = sweeps.processSweeps();
            if (created > 0 || sent > 0) {
                log.info("Created {} and sent {} seller balance payouts", created, sent);
            }
        });
    }

    /**
     * Finishes account erasures that had to wait: a deleted seller's payout details once their money
     * has settled, and a deleted buyer's order addresses once their orders are finished and past
     * the retention period.
     */
    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.account-erasure-interval:PT1H}")
    public void finishAccountErasures() {
        exclusive("account-erasure", () -> {
            int done = erasure.finishPending();
            if (done > 0) {
                log.info("Finished {} deferred account erasure steps", done);
            }
        });
    }

    /** Payouts blocked on configuration (no route, unverified account) are re-resolved. */
    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.blocked-payout-interval:PT1H}")
    public void retryBlockedPayouts() {
        exclusive("retry-blocked-payouts", lifecycle::retryBlockedPayouts);
    }

    /**
     * Paid orders' committed tax calculations are filed with the tax provider (Stripe Tax), then
     * succeeded refunds and lost chargebacks are filed as reversals of those transactions.
     */
    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.tax-transaction-interval:PT10M}")
    public void recordTaxTransactions() {
        exclusive("tax-transactions", () -> {
            int recorded = taxes.recordPaidTransactions();
            int reversed = taxes.recordReversals();
            if (recorded > 0 || reversed > 0) {
                log.info("Recorded {} provider tax transactions and {} refund/chargeback reversals", recorded,
                        reversed);
            }
        });
    }

    /** Settled payments' provider processing fees, once the provider has booked them (PAY-P2-9). */
    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.provider-fee-interval:PT30M}")
    public void recordProviderFees() {
        exclusive("provider-fees", () -> {
            int recorded = lifecycle.recordProcessingFees();
            if (recorded > 0) {
                log.info("Recorded {} provider processing fees", recorded);
            }
        });
    }

    @Scheduled(fixedDelayString = "${diasporum.shop.jobs.tracking-interval:PT15M}")
    public void trackingSync() {
        exclusive("tracking-sync", this::syncTracking);
    }

    private void syncTracking() {
        ShippingProvider shippo = provider("SHIPPO");
        if (shippo == null || !shippo.available()) {
            return;
        }
        List<Object[]> open = jdbc.query("SELECT s.id,s.carrier_name,s.tracking_number FROM shipments s "
                + "WHERE s.provider_key='SHIPPO' AND s.tracking_number IS NOT NULL "
                + "AND s.status IN ('LABEL_CREATED','READY_TO_DISPATCH','IN_TRANSIT','OUT_FOR_DELIVERY') LIMIT 100",
                (rs, i) -> new Object[]{rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3)});
        for (Object[] row : open) {
            try {
                TrackingUpdate update = shippo.fetchTracking((String) row[1], (String) row[2]);
                if (update != null) {
                    sellerOrders.applyTrackingUpdate(update);
                }
            } catch (RuntimeException e) {
                log.warn("Tracking sync failed for shipment {}: {}", row[0], e.getMessage());
            }
        }
    }
}
