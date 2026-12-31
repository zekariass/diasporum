package com.diasporum.backend.shopmarketplace.internal.application;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Append-only double-entry marketplace ledger. Every transaction must balance to zero per
 * currency before it is POSTED; entries are never updated or deleted.
 */
@Service
public class LedgerService {
    private final JdbcTemplate jdbc;

    public LedgerService(ShopSupport support) {
        this.jdbc = support.jdbc();
    }

    /** Seller earnings on hold (until delivery + the market's hold period). */
    public static final String SELLER_PENDING = "SELLER.PENDING";
    /** Seller earnings available for payout; negative = the seller owes the platform. */
    public static final String SELLER_PAYABLE = "SELLER.PAYABLE";
    /** Seller earnings committed to an in-flight payout/transfer. */
    public static final String SELLER_RESERVED = "SELLER.RESERVED";

    public record Entry(String account, String entityType, UUID sellerId, String side, long amountMinor) {
        static Entry seller(String account, String side, UUID sellerId, long amount) {
            return new Entry(account, "SELLER", sellerId, side, amount);
        }

        static Entry debit(String account, long amount) {
            return new Entry(account, "PLATFORM", null, "DEBIT", amount);
        }

        static Entry credit(String account, long amount) {
            return new Entry(account, "PLATFORM", null, "CREDIT", amount);
        }

        static Entry seller(String side, UUID sellerId, long amount) {
            return new Entry("SELLER.PAYABLE", "SELLER", sellerId, side, amount);
        }
    }

    /**
     * Idempotent posting: an existing idempotency key returns the original transaction, also when a
     * concurrent transaction posted it first; the caller's transaction stays usable either way.
     * Zero-amount lines are dropped (a 0 commission is not an error); a transaction whose
     * lines are all zero is skipped and returns {@code null}. Negative amounts are a bug.
     */
    @org.springframework.transaction.annotation.Transactional
    public UUID post(String eventType, String idempotencyKey, UUID orderId, UUID sellerOrderId, UUID paymentId,
            String currency, String description, List<Entry> rawEntries) {
        return post(eventType, idempotencyKey, orderId, sellerOrderId, paymentId, null, currency, description,
                rawEntries);
    }

    /** As {@link #post}, for a marketplace payout (e.g. a balance sweep) that has no order. */
    @org.springframework.transaction.annotation.Transactional
    public UUID postForPayout(String eventType, String idempotencyKey, UUID payoutId, String currency,
            String description, List<Entry> rawEntries) {
        return post(eventType, idempotencyKey, null, null, null, payoutId, currency, description, rawEntries);
    }

    /**
     * Serialises, until the end of the current transaction, everything that decides an amount from
     * one seller's available balance in one currency (per-order payout netting, balance sweeps,
     * chargeback recovery), so two of them never both spend the same balance.
     */
    public void lockSellerBalance(UUID sellerId, String currency) {
        jdbc.queryForList("SELECT pg_advisory_xact_lock(hashtext(?))", "seller-payable:" + sellerId + ":" + currency);
    }

    private UUID post(String eventType, String idempotencyKey, UUID orderId, UUID sellerOrderId, UUID paymentId,
            UUID payoutId, String currency, String description, List<Entry> rawEntries) {
        if (rawEntries.stream().anyMatch(e -> e.amountMinor() < 0)) {
            throw new IllegalStateException("Negative marketplace ledger amount " + idempotencyKey);
        }
        List<Entry> entries = rawEntries.stream().filter(e -> e.amountMinor() > 0).toList();
        if (entries.isEmpty()) {
            return null;
        }
        UUID existing = jdbc.query("SELECT id FROM marketplace_ledger_transactions WHERE idempotency_key=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, idempotencyKey);
        if (existing != null) {
            return existing;
        }
        long debits = entries.stream().filter(e -> "DEBIT".equals(e.side())).mapToLong(Entry::amountMinor).sum();
        long credits = entries.stream().filter(e -> "CREDIT".equals(e.side())).mapToLong(Entry::amountMinor).sum();
        if (debits != credits) {
            throw new IllegalStateException("Unbalanced marketplace ledger transaction " + idempotencyKey);
        }
        UUID txId = UUID.randomUUID();
        UUID sellerId = entries.stream().map(Entry::sellerId).filter(java.util.Objects::nonNull).findFirst().orElse(null);
        // ON CONFLICT rather than a caught unique violation: in PostgreSQL a failed statement aborts the
        // caller's whole transaction. A concurrent post of the same key makes this insert wait for that
        // transaction; once it commits, its transaction is the one returned.
        UUID inserted = jdbc.query("INSERT INTO marketplace_ledger_transactions(id,order_id,seller_order_id,payment_id,"
                + "event_type,currency_code,idempotency_key,status,description,posted_at,seller_id,actor_user_id,"
                + "adjustment_reason,marketplace_payout_id) VALUES(?,?,?,?,?,?,?,'POSTED',?,now(),?,?,?,?) "
                + "ON CONFLICT (idempotency_key) DO NOTHING RETURNING id", rs -> rs.next() ? rs.getObject(1, UUID.class)
                        : null, txId, orderId, sellerOrderId, paymentId, eventType, currency, idempotencyKey, description,
                sellerId, ACTOR.get() == null ? null : ACTOR.get()[0], ACTOR.get() == null ? null : ACTOR.get()[1],
                payoutId);
        if (inserted == null) {
            return jdbc.queryForObject("SELECT id FROM marketplace_ledger_transactions WHERE idempotency_key=?", UUID.class,
                    idempotencyKey);
        }
        List<Object[]> batch = new ArrayList<>();
        int[] line = {1};
        for (Entry e : entries) {
            batch.add(new Object[] {txId, line[0]++, e.account(), e.entityType(), e.sellerId(), e.side(), e.amountMinor(),
                    currency});
        }
        jdbc.batchUpdate("INSERT INTO marketplace_ledger_entries(ledger_transaction_id,line_number,ledger_account_code,"
                + "entity_type,seller_id,entry_side,amount_minor,currency_code) VALUES(?,?,?,?,?,?,?,?)", batch);
        return txId;
    }

    /** [actorUserId, reason] for the MANUAL_ADJUSTMENT posted on this thread. */
    private static final ThreadLocal<Object[]> ACTOR = new ThreadLocal<>();

    /**
     * Audited manual correction of a seller balance. Credits (or debits) the seller's available
     * balance against PLATFORM.ADJUSTMENTS; the actor and reason are stored on the transaction
     * (the database requires both for MANUAL_ADJUSTMENT).
     */
    public UUID postManualAdjustment(UUID actorUserId, String reason, UUID sellerId, String currency, long amountMinor,
            boolean creditSeller, String idempotencyKey) {
        ACTOR.set(new Object[] {actorUserId, reason});
        try {
            return post("MANUAL_ADJUSTMENT", idempotencyKey, null, null, null, currency, reason,
                    creditSeller
                            ? List.of(Entry.debit("PLATFORM.ADJUSTMENTS", amountMinor),
                                    Entry.seller(SELLER_PAYABLE, "CREDIT", sellerId, amountMinor))
                            : List.of(Entry.seller(SELLER_PAYABLE, "DEBIT", sellerId, amountMinor),
                                    Entry.credit("PLATFORM.ADJUSTMENTS", amountMinor)));
        } finally {
            ACTOR.remove();
        }
    }

    /** Signed balance of a seller account (credits − debits) per currency. */
    public long sellerBalance(UUID sellerId, String account, String currency) {
        return jdbc.queryForObject("SELECT COALESCE(sum(CASE entry_side WHEN 'CREDIT' THEN amount_minor "
                + "ELSE -amount_minor END),0) FROM marketplace_ledger_entries WHERE seller_id=? AND ledger_account_code=? "
                + "AND currency_code=?", Long.class, sellerId, account, currency);
    }

    /** Signed balance of a seller account restricted to one seller order's transactions. */
    public long sellerOrderBalance(UUID sellerOrderId, String account) {
        return jdbc.queryForObject("SELECT COALESCE(sum(CASE e.entry_side WHEN 'CREDIT' THEN e.amount_minor "
                + "ELSE -e.amount_minor END),0) FROM marketplace_ledger_entries e JOIN marketplace_ledger_transactions t "
                + "ON t.id=e.ledger_transaction_id WHERE t.seller_order_id=? AND e.ledger_account_code=?", Long.class,
                sellerOrderId, account);
    }
}
