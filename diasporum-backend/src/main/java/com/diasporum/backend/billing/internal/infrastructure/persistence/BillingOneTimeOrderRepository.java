package com.diasporum.backend.billing.internal.infrastructure.persistence;

import com.diasporum.backend.billing.BillingPurchasesApi.PurchaseView;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Orders with a non-subscription {@code purpose} (V106). They share {@code billing_orders} /
 * {@code billing_payments} / {@code billing_payment_proofs} with subscription orders, so every
 * provider adapter and confirmation path works on them unchanged.
 */
@Repository
public class BillingOneTimeOrderRepository {

    private static final String PURCHASE_SELECT = "SELECT o.id AS order_id,p.id AS payment_id,"
            + "o.purpose,o.purpose_reference_id,o.total_amount,o.currency_code,o.provider_key,"
            + "o.status AS order_status,p.status AS payment_status,"
            + "COALESCE(pp.integration_type='MANUAL' OR k.requires_manual_verification,false) AS manual,"
            + "pr.status AS proof_status,pr.rejection_reason,o.created_at,o.paid_at "
            + "FROM billing_orders o "
            + "LEFT JOIN LATERAL (SELECT id,status FROM billing_payments WHERE order_id=o.id"
            + " ORDER BY created_at DESC LIMIT 1) p ON true "
            + "LEFT JOIN LATERAL (SELECT status,rejection_reason FROM billing_payment_proofs"
            + " WHERE payment_id=p.id ORDER BY created_at DESC LIMIT 1) pr ON true "
            + "LEFT JOIN payment_providers pp ON pp.provider_key=o.provider_key "
            + "LEFT JOIN payment_provider_country_capabilities k"
            + " ON k.provider_key=o.provider_key AND k.country_id=o.country_id ";

    private final JdbcTemplate jdbc;

    public BillingOneTimeOrderRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** What settlement needs to know about an order: what it buys and for whom. */
    public record PurposeOrder(UUID id, UUID userId, String status, String purpose,
            UUID referenceId, BigDecimal totalAmount, String currencyCode, String providerKey,
            String storeProductId) {
    }

    public UUID insertOrder(UUID userId, UUID countryId, String currencyCode, BigDecimal amount,
            String providerKey, String purpose, UUID referenceId, String description,
            String idempotencyKey, String storeProductId) {
        return jdbc.queryForObject("INSERT INTO billing_orders(user_id,country_id,status,"
                        + "currency_code,subtotal_amount,total_amount,provider_key,purpose,"
                        + "purpose_reference_id,description,idempotency_key,store_product_id)"
                        + " VALUES(?,?,'PENDING',?,?,?,?,?,?,?,?,?) RETURNING id", UUID.class,
                userId, countryId, currencyCode, amount, amount, providerKey, purpose, referenceId,
                description, idempotencyKey, storeProductId);
    }

    /** The unpaid store purchase of the same thing: a member who cancelled in the store resumes it. */
    public Optional<UUID> openStoreOrder(UUID userId, String purpose, UUID referenceId,
            String storeProductId, BigDecimal amount, String currencyCode) {
        return jdbc.query("SELECT o.id FROM billing_orders o JOIN billing_payments p ON p.order_id=o.id"
                        + " WHERE o.user_id=? AND o.purpose=? AND o.purpose_reference_id=?"
                        + " AND o.store_product_id=? AND o.total_amount=? AND o.currency_code=?"
                        + " AND o.status='PENDING' AND p.status='PENDING' ORDER BY o.created_at DESC LIMIT 1",
                (rs, i) -> rs.getObject("id", UUID.class), userId, purpose, referenceId,
                storeProductId, amount, currencyCode).stream().findFirst();
    }

    /**
     * The open payment a store purchase was made for: of the member's attempts to buy the product,
     * the last one started before it. A purchase older than all of them goes to the first.
     */
    public Optional<UUID> attemptOfStorePurchase(UUID userId, String providerKey, String storeProductId,
            Instant purchasedAt) {
        // The store's clock may be a little behind ours.
        Timestamp at = Timestamp.from(purchasedAt.plusSeconds(5));
        return jdbc.query("SELECT p.id FROM billing_payments p JOIN billing_orders o ON o.id=p.order_id"
                        + " WHERE o.user_id=? AND p.provider_key=? AND o.store_product_id=? AND p.status='PENDING'"
                        + " ORDER BY (p.last_attempt_at<=?) DESC,"
                        + " CASE WHEN p.last_attempt_at<=? THEN p.last_attempt_at END DESC NULLS LAST,"
                        + " p.last_attempt_at LIMIT 1",
                (rs, i) -> rs.getObject("id", UUID.class), userId, providerKey, storeProductId, at, at)
                .stream().findFirst();
    }

    /** The settled payment of a store purchase, by the store's transaction or by when it was made. */
    public Optional<UUID> settledStorePurchase(UUID userId, String providerKey, String storeProductId,
            String transactionId, Instant purchasedAt) {
        return jdbc.query("SELECT p.id FROM billing_payments p JOIN billing_orders o ON o.id=p.order_id"
                        + " WHERE o.user_id=? AND p.provider_key=? AND o.store_product_id=? AND p.status='SUCCEEDED'"
                        + " AND (p.store_transaction_id=? OR p.store_purchased_at BETWEEN ?::timestamptz-interval '2 seconds'"
                        + " AND ?::timestamptz+interval '2 seconds')"
                        + " ORDER BY (p.store_transaction_id IS NOT DISTINCT FROM ?) DESC LIMIT 1",
                (rs, i) -> rs.getObject("id", UUID.class), userId, providerKey, storeProductId, transactionId,
                timestamp(purchasedAt), timestamp(purchasedAt), transactionId).stream().findFirst();
    }

    private static Timestamp timestamp(Instant value) {
        return value == null ? null : Timestamp.from(value);
    }

    public Optional<PurposeOrder> order(UUID orderId) {
        return jdbc.query("SELECT id,user_id,status,purpose,purpose_reference_id,total_amount,"
                        + "currency_code,provider_key,store_product_id FROM billing_orders WHERE id=?",
                (rs, i) -> new PurposeOrder(rs.getObject("id", UUID.class),
                        rs.getObject("user_id", UUID.class), rs.getString("status"),
                        rs.getString("purpose"), rs.getObject("purpose_reference_id", UUID.class),
                        rs.getBigDecimal("total_amount"), rs.getString("currency_code").trim(),
                        rs.getString("provider_key"), rs.getString("store_product_id")), orderId)
                .stream().findFirst();
    }

    public List<PurchaseView> purchases(UUID userId, String purpose, int limit) {
        return jdbc.query(PURCHASE_SELECT + "WHERE o.user_id=? AND o.purpose=?"
                        + " ORDER BY o.created_at DESC,o.id LIMIT ?",
                BillingOneTimeOrderRepository::purchaseRow, userId, purpose, limit);
    }

    private static PurchaseView purchaseRow(ResultSet rs, int i) throws SQLException {
        return new PurchaseView(rs.getObject("order_id", UUID.class),
                rs.getObject("payment_id", UUID.class), rs.getString("purpose"),
                rs.getObject("purpose_reference_id", UUID.class), rs.getBigDecimal("total_amount"),
                rs.getString("currency_code").trim(), rs.getString("provider_key"),
                rs.getString("order_status"), rs.getString("payment_status"),
                rs.getBoolean("manual"), rs.getString("proof_status"),
                rs.getString("rejection_reason"), instant(rs, "created_at"),
                instant(rs, "paid_at"));
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        Timestamp value = rs.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }
}
