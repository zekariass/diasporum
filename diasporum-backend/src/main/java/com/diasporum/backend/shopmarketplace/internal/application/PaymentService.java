package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.unavailable;

import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.CheckoutStatus;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.ConnectedAccountStatus;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.WebhookEvent;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Payment-provider boundary: verifies webhook signatures, deduplicates events via
 * marketplace_webhook_events, then dispatches to the order lifecycle. Provider objects are
 * always re-fetched before being trusted — webhook payloads themselves are never authoritative.
 */
@Service
public class PaymentService {
    private static final Logger log = LoggerFactory.getLogger(PaymentService.class);
    private static final String DISPUTE_FEES = "PLATFORM.DISPUTE_FEES";

    private final JdbcTemplate jdbc;
    private final ShopSupport support;
    private final OrderLifecycleService lifecycle;
    private final ShopPaymentProviders providers;
    private final SellerAccessPolicy policy;
    private final SellerService sellers;

    private final LedgerService ledger;
    private final BalanceSweepService sweeps;
    /** One transaction per chargeback event (handleWebhook itself is deliberately not transactional). */
    private final TransactionTemplate disputeTx;

    public PaymentService(ShopSupport support, OrderLifecycleService lifecycle, SellerAccessPolicy policy,
            ShopPaymentProviders providers, SellerService sellers, LedgerService ledger, BalanceSweepService sweeps,
            PlatformTransactionManager transactionManager) {
        this.ledger = ledger;
        this.sweeps = sweeps;
        this.disputeTx = new TransactionTemplate(transactionManager);
        this.jdbc = support.jdbc();
        this.support = support;
        this.lifecycle = lifecycle;
        this.policy = policy;
        this.sellers = sellers;
        this.providers = providers;
    }

    // ------------------------------------------------------------------ webhooks

    /**
     * Entry point for the provider webhook endpoint. The signature is verified before anything
     * is stored. Each event row is claimed before processing; a delivery whose earlier attempt
     * failed (RETRY) or stalled (PROCESSING for 10+ minutes) is re-processed, while a PROCESSED
     * event is acknowledged without side effects.
     *
     * <p>Deliberately not one transaction: the event row and its status updates commit on their
     * own, so a failed dispatch leaves a durable RETRY record. Each handler it calls is
     * individually transactional and idempotent. A chargeback event is applied in one transaction
     * (a failure part-way leaves nothing behind), and each of its steps is idempotent by its own
     * key, so a redelivery completes whatever an earlier attempt did not.
     */
    public void handleWebhook(String providerKey, String payload, String signatureHeader) {
        PaymentProvider provider = providers.byKey(providerKey);
        if (provider == null || !provider.available()) {
            throw unavailable("PAYMENT_PROVIDER_UNAVAILABLE");
        }
        WebhookEvent event = provider.verifyWebhook(payload, signatureHeader);
        int claimed = jdbc.update("INSERT INTO marketplace_webhook_events(provider_key,external_event_id,event_type,payload,"
                + "signature_verified,processing_status,claimed_at,attempt_count) VALUES(?,?,?,?::jsonb,true,'PROCESSING',"
                + "now(),1) ON CONFLICT(provider_key,external_event_id) DO NOTHING", provider.key(), event.id(),
                event.type(), ShopSupport.json(event.raw()));
        if (claimed == 0) {
            claimed = jdbc.update("UPDATE marketplace_webhook_events SET processing_status='PROCESSING',claimed_at=now(),"
                    + "attempt_count=attempt_count+1 WHERE provider_key=? AND external_event_id=? AND "
                    + "(processing_status IN ('RECEIVED','RETRY') OR (processing_status='PROCESSING' "
                    + "AND claimed_at<now()-interval '10 minutes'))", provider.key(), event.id());
        }
        if (claimed == 0) {
            return; // already processed, or another worker holds it — acknowledging is safe
        }
        try {
            dispatch(provider, event);
            jdbc.update("UPDATE marketplace_webhook_events SET processing_status='PROCESSED',processed_at=now(),"
                    + "last_error=NULL WHERE provider_key=? AND external_event_id=?", provider.key(), event.id());
        } catch (RuntimeException e) {
            String message = String.valueOf(e.getMessage());
            jdbc.update("UPDATE marketplace_webhook_events SET processing_status='RETRY',last_error=? "
                    + "WHERE provider_key=? AND external_event_id=?", message.substring(0, Math.min(500, message.length())),
                    provider.key(), event.id());
            throw e; // the endpoint answers 5xx so the provider retries
        }
    }

    /** For callers without a provider path (single-provider deployments and tests). */
    public void handleWebhook(String payload, String signatureHeader) {
        PaymentProvider only = providers.single();
        if (only == null) {
            throw unavailable("PAYMENT_PROVIDER_UNAVAILABLE");
        }
        handleWebhook(only.key(), payload, signatureHeader);
    }

    private void dispatch(PaymentProvider provider, WebhookEvent event) {
        Map<String, Object> object = event.object() == null ? Map.of() : event.object();
        switch (event.type()) {
            case "checkout.session.completed", "checkout.session.async_payment_succeeded" ->
                onCheckoutSettled(provider, String.valueOf(object.get("id")), true);
            case "checkout.session.expired", "checkout.session.async_payment_failed" ->
                onCheckoutSettled(provider, String.valueOf(object.get("id")), false);
            case "account.updated" -> syncConnectedAccount(provider, String.valueOf(object.get("id")));
            case "payout.paid", "payout.failed", "payout.canceled", "payout.created" -> onPayout(provider, event, object);
            case "charge.dispute.created" -> disputeTx.executeWithoutResult(s -> {
                onDispute(provider, object);
                recordDisputeFee(provider, object);
            });
            case "charge.dispute.closed" -> disputeTx.executeWithoutResult(s -> {
                onDisputeClosed(provider, object);
                recordDisputeFee(provider, object);
            });
            case "charge.dispute.funds_withdrawn", "charge.dispute.funds_reinstated", "charge.dispute.updated" ->
                disputeTx.executeWithoutResult(s -> recordDisputeFee(provider, object));
            case "transfer.reversed" -> {
                // A per-order transfer or a balance sweep; each lookup ignores the other's ids.
                long reversed = providerAmount(provider, object.getOrDefault("amount_reversed", 0), object.get("currency"));
                lifecycle.applyProviderTransferReversal(String.valueOf(object.get("id")), reversed);
                sweeps.applyProviderReversal(String.valueOf(object.get("id")), reversed);
            }
            case "refund.updated", "refund.failed", "charge.refund.updated" -> onRefund(provider, object);
            default -> {
            }
        }
    }

    /**
     * A provider-reported amount in ISO minor units: providers whose precision differs from ISO
     * (Stripe: zero-/three-decimal currencies, ISK, MGA) convert in {@link PaymentProvider#fromProviderAmount}.
     */
    private static long providerAmount(PaymentProvider provider, Object amount, Object currency) {
        long value = amount instanceof Number n ? n.longValue() : 0;
        return currency == null ? value : provider.fromProviderAmount(value, String.valueOf(currency).toUpperCase());
    }

    private void onRefund(PaymentProvider provider, Map<String, Object> refund) {
        String status = String.valueOf(refund.get("status"));
        String outcome = switch (status) {
            case "succeeded" -> "SUCCEEDED";
            case "failed", "canceled" -> "FAILED";
            default -> null;
        };
        if (outcome != null) {
            // Payment intent and amount let a refund whose call answer was lost be matched.
            Object amount = refund.get("amount");
            lifecycle.applyRefundOutcome(String.valueOf(refund.get("id")), outcome,
                    refund.get("failure_reason") == null ? null : String.valueOf(refund.get("failure_reason")),
                    refund.get("payment_intent") == null ? null : String.valueOf(refund.get("payment_intent")),
                    amount instanceof Number ? providerAmount(provider, amount, refund.get("currency")) : null);
        }
    }

    private void onCheckoutSettled(PaymentProvider provider, String checkoutSessionId, boolean succeeded) {
        UUID paymentId = jdbc.query("SELECT id FROM marketplace_payments WHERE provider_key=? "
                + "AND (provider_checkout_id=? OR provider_payment_intent_id=?) ORDER BY created_at DESC LIMIT 1",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, provider.key(), checkoutSessionId,
                checkoutSessionId);
        if (paymentId == null) {
            return; // not a marketplace payment — belongs to another product surface
        }
        CheckoutStatus status = provider.retrieveHostedCheckout(checkoutSessionId);
        if (succeeded && "PAID".equals(status.status())) {
            lifecycle.finalizePaid(paymentId, status);
        } else if (!succeeded || "EXPIRED".equals(status.status()) || "FAILED".equals(status.status())) {
            lifecycle.finalizeFailed(paymentId, status.failureCode(), status.failureMessage());
        }
    }

    /** Re-fetches the connected account — the webhook payload is a hint, not the truth. */
    public void syncConnectedAccount(String connectedAccountId) {
        String providerKey = connectedAccountId == null ? null : jdbc.query("SELECT provider_key FROM "
                + "seller_payment_accounts WHERE connected_account_id=? LIMIT 1",
                rs -> rs.next() ? rs.getString(1) : null, connectedAccountId);
        PaymentProvider provider = providers.byKey(providerKey);
        if (provider != null) {
            syncConnectedAccount(provider, connectedAccountId);
        }
    }

    private void syncConnectedAccount(PaymentProvider provider, String connectedAccountId) {
        if (connectedAccountId == null || connectedAccountId.isBlank()) {
            return;
        }
        UUID accountId = jdbc.query("SELECT id FROM seller_payment_accounts WHERE provider_key=? "
                + "AND connected_account_id=?", rs -> rs.next() ? rs.getObject(1, UUID.class) : null, provider.key(),
                connectedAccountId);
        if (accountId == null) {
            return;
        }
        ConnectedAccountStatus status = provider.retrieveConnectedAccount(connectedAccountId);
        // Single source of truth for onboarding/verification mapping (also used by the pull path).
        sellers.syncAccount(provider.key(), status);
        UUID sellerId = jdbc.queryForObject("SELECT seller_id FROM seller_payment_accounts WHERE id=?", UUID.class, accountId);
        if (!status.chargesEnabled()) {
            return;
        }
        for (UUID recipient : policy.sellerRecipients(sellerId)) {
            support.notify(recipient, "MARKETPLACE_ACCOUNT_ACTION_REQUIRED", "Payout account ready",
                    "Your marketplace payout account is ready to receive transfers.", "SHOP", sellerId,
                    "connect-ready:" + accountId + ":" + recipient);
        }
    }

    /**
     * Connected-account payouts (provider balance → seller bank). The connected account is the
     * event's {@code account}; {@code object.destination} is the bank account and never matches.
     */
    private void onPayout(PaymentProvider provider, WebhookEvent event, Map<String, Object> object) {
        String type = event.type();
        String payoutId = String.valueOf(object.get("id"));
        if (event.account() == null || event.account().isBlank()) {
            return; // a payout of the platform's own balance, not a seller's
        }
        UUID accountId = jdbc.query("SELECT id FROM seller_payment_accounts WHERE provider_key=? "
                + "AND connected_account_id=?", rs -> rs.next() ? rs.getObject(1, UUID.class) : null, provider.key(),
                event.account());
        if (accountId == null) {
            return;
        }
        String currency = String.valueOf(object.getOrDefault("currency", "usd")).toUpperCase();
        long amount = providerAmount(provider, object.getOrDefault("amount", 0), currency);
        String status = switch (type) {
            case "payout.paid" -> "PAID";
            case "payout.failed" -> "FAILED";
            case "payout.canceled" -> "CANCELLED";
            default -> "PENDING";
        };
        String arrival = object.get("arrival_date") == null ? null
                : Instant.ofEpochSecond(((Number) object.get("arrival_date")).longValue()).toString().substring(0, 10);
        jdbc.update("INSERT INTO seller_payout_records(seller_payment_account_id,provider_payout_id,currency_code,"
                + "amount_minor,status,arrival_date,paid_at,failed_at,failure_code) VALUES(?,?,?,?,?,?,"
                + "CASE WHEN ?='PAID' THEN now() END,CASE WHEN ?='FAILED' THEN now() END,?) "
                + "ON CONFLICT(provider_payout_id) DO UPDATE SET status=EXCLUDED.status,paid_at=EXCLUDED.paid_at,"
                + "failed_at=EXCLUDED.failed_at,failure_code=EXCLUDED.failure_code,updated_at=now()",
                accountId, payoutId, currency, amount, status, arrival == null ? null : java.sql.Date.valueOf(arrival),
                status, status, object.get("failure_code") == null ? null : String.valueOf(object.get("failure_code")));
        if ("PAID".equals(status)) {
            for (UUID recipient : policy.sellerRecipients(jdbc.queryForObject(
                    "SELECT seller_id FROM seller_payment_accounts WHERE id=?", UUID.class, accountId))) {
                support.notify(recipient, "MARKETPLACE_PAYOUT_UPDATE", "Payout sent",
                        "A payout to your bank account completed.", "SHOP", accountId,
                        "payout-paid:" + payoutId + ":" + recipient);
            }
        }
    }

    /** A chargeback row as stored, locked by the transaction that read it. */
    private record Chargeback(UUID id, UUID paymentId, UUID orderId, long amount, String currency, String status) {
        boolean open() {
            return java.util.Set.of("OPEN", "NEEDS_RESPONSE", "UNDER_REVIEW").contains(status);
        }
    }

    /**
     * Records a chargeback and makes sure its opening is booked: the DISPUTE_OPENED entry and, while
     * the dispute is open, the sellers' hold. Each step is idempotent by its own key (the provider
     * dispute id, the ledger key, the dispute's allocations), so a redelivery whose earlier attempt
     * failed part-way completes what is missing. Runs in the caller's transaction.
     *
     * @return the dispute, locked until the caller's transaction ends, or null when it is not ours
     */
    private Chargeback onDispute(PaymentProvider provider, Map<String, Object> object) {
        if (object.get("id") == null) {
            return null;
        }
        String providerDisputeId = String.valueOf(object.get("id"));
        String chargeId = object.get("charge") == null ? null : String.valueOf(object.get("charge"));
        UUID paymentId = chargeId == null ? null : jdbc.query("SELECT id FROM marketplace_payments WHERE "
                + "provider_charge_id=? OR provider_payment_intent_id=?", rs -> rs.next() ? rs.getObject(1, UUID.class)
                        : null, chargeId, chargeId);
        if (paymentId != null) {
            String currency = String.valueOf(object.getOrDefault("currency", "usd")).toUpperCase();
            long amount = providerAmount(provider, object.getOrDefault("amount", 0), currency);
            // A concurrent insert of the same dispute makes this one wait for it, then do nothing.
            jdbc.update("INSERT INTO marketplace_disputes(payment_id,provider_dispute_id,dispute_type,reason_code,"
                    + "amount_minor,currency_code,evidence_due_at,status) VALUES(?,?,'CHARGEBACK',?,?,?,?,'OPEN') "
                    + "ON CONFLICT(provider_dispute_id) DO NOTHING", paymentId, providerDisputeId,
                    object.get("reason") == null ? null : String.valueOf(object.get("reason")), amount, currency,
                    object.get("evidence_details") instanceof Map<?, ?> ev && ev.get("due_by") instanceof Number n
                            ? java.sql.Timestamp.from(Instant.ofEpochSecond(n.longValue())) : null);
        }
        Chargeback dispute = jdbc.query("SELECT d.id,d.payment_id,mp.order_id,d.amount_minor,d.currency_code::text,"
                + "d.status FROM marketplace_disputes d JOIN marketplace_payments mp ON mp.id=d.payment_id "
                + "WHERE d.provider_dispute_id=? AND d.dispute_type='CHARGEBACK' FOR UPDATE OF d",
                rs -> rs.next() ? new Chargeback(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getObject(3, UUID.class), rs.getLong(4), rs.getString(5).trim(), rs.getString(6)) : null,
                providerDisputeId);
        if (dispute == null || dispute.amount() <= 0) {
            return dispute;
        }
        // Separate charges and transfers: the provider debits the disputed amount from the platform
        // balance. The seller is liable: their share is held now and charged if the dispute is lost.
        ledger.post("DISPUTE_OPENED", "dispute-opened-" + providerDisputeId, dispute.orderId(), null,
                dispute.paymentId(), dispute.currency(), "Chargeback opened",
                List.of(LedgerService.Entry.debit("PLATFORM.DISPUTE_LOSSES", dispute.amount()),
                        LedgerService.Entry.credit(OrderLifecycleService.CASH, dispute.amount())));
        if (dispute.open()) {
            // Once decided, the hold is never taken (nothing would settle it): onDisputeClosed takes it
            // before deciding, in the same transaction.
            lifecycle.holdForChargeback(dispute.id()); // a no-op once the dispute has allocations
        }
        return dispute;
    }

    /**
     * Settles a decided chargeback. The closed event carries the whole dispute, so one that arrives
     * before (or without) its created event records and holds the dispute first. A dispute already
     * decided by an earlier attempt keeps its outcome, and whatever that attempt left undone (the
     * settlement of the holds, DISPUTE_WON) is completed; both are idempotent. Runs in the caller's
     * transaction.
     */
    private void onDisputeClosed(PaymentProvider provider, Map<String, Object> object) {
        String status = String.valueOf(object.get("status"));
        if (!java.util.Set.of("won", "lost", "warning_closed").contains(status)) {
            return; // not a final outcome
        }
        Chargeback dispute = onDispute(provider, object);
        if (dispute == null) {
            return;
        }
        boolean won;
        if (dispute.open()) {
            // An inquiry closed without a chargeback ("warning_closed") never took the money for good.
            won = !"lost".equals(status);
            jdbc.update("UPDATE marketplace_disputes SET status=?,resolved_at=now(),updated_at=now() WHERE id=?",
                    won ? "WON" : "LOST", dispute.id());
        } else if ("WON".equals(dispute.status()) || "LOST".equals(dispute.status())) {
            won = "WON".equals(dispute.status());
        } else {
            return;
        }
        lifecycle.settleChargeback(dispute.id(), won); // settles only allocations still HELD
        if (won && dispute.amount() > 0) {
            ledger.post("DISPUTE_WON", "dispute-won-" + object.get("id"), dispute.orderId(), null, dispute.paymentId(),
                    dispute.currency(), "Chargeback won; funds returned",
                    List.of(LedgerService.Entry.debit(OrderLifecycleService.CASH, dispute.amount()),
                            LedgerService.Entry.credit("PLATFORM.DISPUTE_LOSSES", dispute.amount())));
        }
    }

    /**
     * Books the provider's chargeback fee to {@code PLATFORM.DISPUTE_FEES}. The fee is the sum of the
     * {@code fee} of the dispute's balance transactions (a won dispute may carry a negative one: the fee
     * given back), so each event carries the dispute's whole fee so far. Only the change since the last
     * booking is posted, under a key naming both amounts, so redeliveries and out-of-order events post
     * nothing twice. The platform bears the fee: no seller account is touched. A fee in another currency
     * than the payment is stored on the dispute but not booked (the ledger books no FX). Runs in the
     * event's transaction, so the dispute's row lock serialises two events for one dispute (otherwise
     * both could book their change from the same starting total).
     */
    private void recordDisputeFee(PaymentProvider provider, Map<String, Object> object) {
        if (!(object.get("balance_transactions") instanceof List<?> transactions) || object.get("id") == null) {
            return;
        }
        long fee = 0;
        String feeCurrency = null;
        for (Object item : transactions) {
            if (!(item instanceof Map<?, ?> tx) || !(tx.get("fee") instanceof Number amount) || tx.get("currency") == null) {
                continue;
            }
            String currency = String.valueOf(tx.get("currency")).toUpperCase();
            if (feeCurrency != null && !feeCurrency.equals(currency)) {
                log.warn("Dispute {} has fees in several currencies; not booked", object.get("id"));
                return;
            }
            feeCurrency = currency;
            fee += providerAmount(provider, amount, currency);
        }
        if (feeCurrency == null) {
            return;
        }
        String providerDisputeId = String.valueOf(object.get("id"));
        Object[] dispute = jdbc.query("SELECT d.id,d.payment_id,mp.currency_code::text,mp.order_id "
                + "FROM marketplace_disputes d JOIN marketplace_payments mp ON mp.id=d.payment_id "
                + "WHERE d.provider_dispute_id=? FOR UPDATE OF d", rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class), rs.getString(3).trim(), rs.getObject(4, UUID.class)} : null,
                providerDisputeId);
        if (dispute == null) {
            return; // not one of ours
        }
        jdbc.update("UPDATE marketplace_disputes SET provider_fee_minor=?,provider_fee_currency_code=?,updated_at=now() "
                + "WHERE id=?", fee, feeCurrency, dispute[0]);
        if (!feeCurrency.equals(dispute[2])) {
            log.warn("Dispute {} fee is in {}, not the payment currency {}; recorded, not booked", providerDisputeId,
                    feeCurrency, dispute[2]);
            return;
        }
        String prefix = "dispute-fee-" + providerDisputeId + "-";
        long booked = jdbc.queryForObject("SELECT COALESCE(sum(CASE e.entry_side WHEN 'DEBIT' THEN e.amount_minor "
                + "ELSE -e.amount_minor END),0) FROM marketplace_ledger_entries e JOIN marketplace_ledger_transactions t "
                + "ON t.id=e.ledger_transaction_id WHERE t.event_type='DISPUTE_FEE' AND e.ledger_account_code=? "
                + "AND left(t.idempotency_key,?)=?", Long.class, DISPUTE_FEES, prefix.length(), prefix);
        long change = fee - booked;
        if (change == 0) {
            return;
        }
        long amount = Math.abs(change);
        ledger.post("DISPUTE_FEE", prefix + booked + "-" + fee, (UUID) dispute[3], null, (UUID) dispute[1],
                feeCurrency, change > 0 ? "Chargeback fee" : "Chargeback fee returned", change > 0
                        ? List.of(LedgerService.Entry.debit(DISPUTE_FEES, amount),
                                LedgerService.Entry.credit(OrderLifecycleService.CASH, amount))
                        : List.of(LedgerService.Entry.debit(OrderLifecycleService.CASH, amount),
                                LedgerService.Entry.credit(DISPUTE_FEES, amount)));
    }

    /** Manual payment state reconciliation (order detail polling, admin repair, missed webhook job). */
    @Transactional
    public void reconcilePayment(UUID orderId) {
        Object[] payment = jdbc.query("SELECT id,COALESCE(provider_checkout_id,provider_payment_intent_id),status,"
                + "provider_key FROM marketplace_payments "
                + "WHERE order_id=? ORDER BY created_at DESC LIMIT 1", rs -> rs.next() ? new Object[] {
                        rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4)} : null, orderId);
        if (payment == null) {
            throw notFound("PAYMENT_NOT_FOUND");
        }
        PaymentProvider provider = providers.byKey((String) payment[3]);
        if (payment[1] == null || provider == null || !provider.available()
                || !java.util.Set.of("CREATED", "REQUIRES_ACTION", "PROCESSING").contains((String) payment[2])) {
            return;
        }
        CheckoutStatus status = provider.retrieveHostedCheckout((String) payment[1]);
        if ("PAID".equals(status.status())) {
            lifecycle.finalizePaid((UUID) payment[0], status);
        } else if ("EXPIRED".equals(status.status()) || "FAILED".equals(status.status())) {
            lifecycle.finalizeFailed((UUID) payment[0], status.failureCode(), status.failureMessage());
        }
    }

    /**
     * An unsigned provider callback (ArifPay's notify URL carries no signature). The callback is
     * only a hint naming a checkout: the order it belongs to is re-checked with the provider's API
     * ({@link #reconcilePayment}), which alone decides. Unknown references are ignored, so a forged
     * or foreign callback changes nothing; duplicates are no-ops (finalizePaid is idempotent).
     *
     * @return true when the callback named one of our marketplace payments
     */
    public boolean onUnsignedCallback(String providerKey, String checkoutId, String nonce) {
        PaymentProvider provider = providers.byKey(providerKey);
        if (provider == null || !provider.available() || !provider.confirmsOnReturn()) {
            return false; // only providers without signed webhooks are confirmed this way
        }
        UUID orderId = null;
        if (checkoutId != null && !checkoutId.isBlank()) {
            orderId = jdbc.query("SELECT order_id FROM marketplace_payments WHERE provider_key=? "
                    + "AND provider_checkout_id=? ORDER BY created_at DESC LIMIT 1",
                    rs -> rs.next() ? rs.getObject(1, UUID.class) : null, provider.key(), checkoutId);
        }
        if (orderId == null && nonce != null) {
            // The nonce is "<orderId>.<random>"; it only narrows the lookup, the provider still decides.
            int dot = nonce.indexOf('.');
            try {
                UUID candidate = UUID.fromString(dot > 0 ? nonce.substring(0, dot) : nonce);
                orderId = jdbc.query("SELECT order_id FROM marketplace_payments WHERE provider_key=? AND order_id=? "
                        + "AND provider_checkout_id IS NOT NULL LIMIT 1",
                        rs -> rs.next() ? rs.getObject(1, UUID.class) : null, provider.key(), candidate);
            } catch (IllegalArgumentException e) {
                orderId = null;
            }
        }
        if (orderId == null) {
            log.info("{} callback for an unknown checkout ignored", provider.key());
            return false;
        }
        confirmWithProvider(provider, orderId);
        return true;
    }

    /**
     * Asks the provider about the order's latest payment and applies the answer. Unlike
     * {@link #reconcilePayment}, a payment already recorded as failed or cancelled (its page
     * expired, the buyer cancelled the order) is asked too: a page paid after all is a late
     * payment, and finalizePaid refunds it in full, as a Stripe completion webhook would.
     */
    private void confirmWithProvider(PaymentProvider provider, UUID orderId) {
        Object[] payment = jdbc.query("SELECT id,provider_checkout_id,status FROM marketplace_payments "
                + "WHERE order_id=? AND provider_key=? ORDER BY created_at DESC LIMIT 1",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3)} : null,
                orderId, provider.key());
        if (payment == null || payment[1] == null || !java.util.Set.of("CREATED", "REQUIRES_ACTION", "PROCESSING",
                "FAILED", "CANCELLED").contains((String) payment[2])) {
            return; // settled already (finalizePaid is a no-op then) or no page yet
        }
        CheckoutStatus status = provider.retrieveHostedCheckout((String) payment[1]);
        if ("PAID".equals(status.status())) {
            lifecycle.finalizePaid((UUID) payment[0], status);
        } else if ("EXPIRED".equals(status.status()) || "FAILED".equals(status.status())) {
            lifecycle.finalizeFailed((UUID) payment[0], status.failureCode(), status.failureMessage());
        }
    }

    /**
     * The buyer came back from a hosted payment page. For a provider whose webhooks cannot be
     * trusted on their own (ArifPay), the payment is re-checked with the provider right away, so
     * a missed notification never leaves a paid order pending. Best effort: the redirect itself
     * proves nothing and a provider outage is left to the reconciliation job.
     */
    public void confirmOnReturn(UUID orderId) {
        if (orderId == null) {
            return;
        }
        String providerKey = jdbc.query("SELECT provider_key FROM marketplace_payments WHERE order_id=? "
                + "ORDER BY created_at DESC LIMIT 1", rs -> rs.next() ? rs.getString(1) : null, orderId);
        PaymentProvider provider = providers.byKey(providerKey);
        if (provider == null || !provider.confirmsOnReturn()) {
            return;
        }
        try {
            confirmWithProvider(provider, orderId);
        } catch (RuntimeException e) {
            log.warn("Payment check on return failed for order {}: {}", orderId, e.toString());
        }
    }

    /** The adapter that collected this payment, or null. */
    public PaymentProvider providerFor(UUID paymentId) {
        return providers.forPayment(paymentId);
    }
}
