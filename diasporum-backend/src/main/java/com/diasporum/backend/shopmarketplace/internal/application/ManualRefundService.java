package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.forbidden;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;

import com.diasporum.backend.shopmarketplace.internal.application.LedgerService.Entry;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Finance-staff settlement of refunds the collecting provider cannot send (ArifPay has no refund
 * API). PLATFORM_ADMIN only, audited.
 *
 * <p>Such a refund is booked when it is decided (settlement_mode MANUAL, status PENDING): the
 * seller, commission and tax shares come back exactly as for a provider refund, but the money is
 * owed rather than gone ({@code CR PLATFORM.REFUNDS_PAYABLE} instead of {@code CR PLATFORM.CASH}).
 * Staff send it to the buyer outside Diasporum (the ArifPay dashboard, a bank or mobile-money
 * transfer) and mark it sent here:
 * <pre>
 *  sent  SUCCEEDED  MANUAL_REFUND_PAID  DR PLATFORM.REFUNDS_PAYABLE  CR PLATFORM.CASH
 * </pre>
 * under the refund's own key {@code manual-refund-<id>}; the row is locked and must still be
 * open, so a double click or a retried request never posts twice. The buyer sees "being
 * processed" until then.
 */
@Service
public class ManualRefundService {
    private final JdbcTemplate jdbc;
    private final ShopSupport support;
    private final LedgerService ledger;

    public ManualRefundService(ShopSupport support, LedgerService ledger) {
        this.jdbc = support.jdbc();
        this.support = support;
        this.ledger = ledger;
    }

    private void requireAdmin(UUID actor) {
        Boolean ok = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM global_user_roles WHERE user_id=? "
                + "AND role_key='PLATFORM_ADMIN' AND scope_type='GLOBAL' AND revoked_at IS NULL)", Boolean.class, actor);
        if (!Boolean.TRUE.equals(ok)) {
            throw forbidden("PLATFORM_ADMIN_REQUIRED");
        }
    }

    /** Refunds waiting to be sent by hand, oldest first, with what staff need to find the payment. */
    public List<Map<String, Object>> awaiting(UUID actor) {
        requireAdmin(actor);
        return jdbc.queryForList("SELECT r.id,r.status,r.amount_minor,r.currency_code::text AS currency,r.reason,"
                + "r.created_at,o.id AS order_id,o.order_number,so.seller_order_number,mp.provider_key,"
                + "mp.provider_checkout_id,mp.provider_charge_id AS provider_transaction_id,"
                + "(SELECT a.phone_e164 FROM order_addresses a WHERE a.order_id=o.id AND a.seller_order_id IS NULL "
                + "LIMIT 1) AS buyer_phone,o.customer_user_id AS buyer_user_id "
                + "FROM marketplace_refunds r JOIN marketplace_payments mp ON mp.id=r.payment_id "
                + "JOIN orders o ON o.id=mp.order_id LEFT JOIN seller_orders so ON so.id=r.seller_order_id "
                + "WHERE r.settlement_mode='MANUAL' AND r.status IN ('REQUESTED','PENDING') "
                + "ORDER BY r.created_at LIMIT 500");
    }

    /**
     * Records that finance staff sent the refund to the buyer. Repeating the call with the same
     * reference after success is a no-op; anything but an open manual refund is refused.
     */
    @Transactional
    public Map<String, Object> markPaid(UUID actor, UUID refundId, String reference, String note) {
        requireAdmin(actor);
        String ref = reference == null ? null : reference.trim();
        if (ref == null || ref.length() < 3 || ref.length() > 120) {
            throw badRequest("SETTLEMENT_REFERENCE_REQUIRED");
        }
        if (note != null && note.length() > 1000) {
            throw badRequest("SETTLEMENT_NOTE_TOO_LONG");
        }
        Object[] r = jdbc.query("SELECT r.status,r.amount_minor,r.currency_code::text,r.payment_id,r.seller_order_id,"
                + "r.manual_reference,mp.order_id,mp.provider_key FROM marketplace_refunds r "
                + "JOIN marketplace_payments mp ON mp.id=r.payment_id WHERE r.id=? AND r.settlement_mode='MANUAL' "
                + "FOR UPDATE OF r", rs -> rs.next() ? new Object[] {rs.getString(1), rs.getLong(2),
                        rs.getString(3).trim(), rs.getObject(4, UUID.class), rs.getObject(5, UUID.class),
                        rs.getString(6), rs.getObject(7, UUID.class), rs.getString(8)} : null, refundId);
        if (r == null) {
            throw notFound("MANUAL_REFUND_NOT_FOUND");
        }
        if ("SUCCEEDED".equals(r[0]) && ref.equals(r[5])) {
            return view(refundId); // idempotent replay
        }
        if (!"REQUESTED".equals(r[0]) && !"PENDING".equals(r[0])) {
            throw conflict("MANUAL_REFUND_NOT_AWAITING");
        }
        long amount = (Long) r[1];
        String currency = (String) r[2];
        UUID paymentId = (UUID) r[3];
        UUID orderId = (UUID) r[6];
        String providerRefundId = "manual-refund-" + refundId;
        jdbc.update("UPDATE marketplace_refunds SET status='SUCCEEDED',provider_refund_id=?,manual_reference=?,"
                + "manual_note=?,manually_settled_by_user_id=?,manually_settled_at=now(),processed_at=now(),"
                + "failure_code=NULL,updated_at=now() WHERE id=?", providerRefundId, ref,
                note == null || note.isBlank() ? null : note.trim(), actor, refundId);
        jdbc.update("INSERT INTO marketplace_payment_transactions(payment_id,transaction_type,provider_key,"
                + "provider_transaction_id,amount_minor,currency_code,status) VALUES(?,'REFUND',?,?,?,?,'SUCCEEDED') "
                + "ON CONFLICT(provider_key,provider_transaction_id) DO NOTHING", paymentId, r[7], providerRefundId,
                -amount, currency);
        ledger.post("MANUAL_REFUND_PAID", providerRefundId, orderId, (UUID) r[4], paymentId, currency,
                "Refund sent to buyer by hand", List.of(Entry.debit(OrderLifecycleService.REFUNDS_PAYABLE, amount),
                        Entry.credit(OrderLifecycleService.CASH, amount)));
        jdbc.update("INSERT INTO audit_logs(actor_user_id,actor_type,action_key,target_type,target_id,metadata) "
                + "VALUES(?,'ADMIN','SHOP_MANUAL_REFUND_PAID','MARKETPLACE_REFUND',?,?::jsonb)", actor, refundId,
                ShopSupport.json(Map.of("reference", ref, "amountMinor", amount, "currency", currency)));
        UUID customer = jdbc.queryForObject("SELECT customer_user_id FROM orders WHERE id=?", UUID.class, orderId);
        support.notify(customer, "MARKETPLACE_ORDER_UPDATE", "Refund sent",
                "Your refund has been sent. Depending on your bank or wallet it can take a little while to show.",
                "SHOP_ORDER", orderId, "manual-refund-paid:" + refundId);
        return view(refundId);
    }

    private Map<String, Object> view(UUID refundId) {
        return jdbc.queryForMap("SELECT id,status,settlement_mode,amount_minor,currency_code::text AS currency,"
                + "manual_reference,manual_note,manually_settled_by_user_id,manually_settled_at "
                + "FROM marketplace_refunds WHERE id=?", refundId);
    }
}
