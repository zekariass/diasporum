package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.forbidden;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.shopmarketplace.internal.application.LedgerService.Entry;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Finance-staff settlement of payouts on the manual payout rail (PLATFORM_ADMIN only, audited).
 *
 * <p>A payout waits as AWAITING_MANUAL_PAYMENT with its money reserved (SELLER.RESERVED). Finance
 * staff pay it outside Diasporum to the seller's registered details (shown in clear only by the
 * audited payments endpoint) and then mark it:
 * <pre>
 *  paid    SUCCEEDED  PAYOUT_COMPLETED            DR SELLER.RESERVED  CR PLATFORM.CASH
 *  failed  FAILED     PAYOUT_RESERVATION_RELEASE  DR SELLER.RESERVED  CR SELLER.PAYABLE
 * </pre>
 * mirroring a provider-accepted / provider-rejected transfer. Postings use the payout's own keys
 * ({@code payout-<id>}, {@code unreserve-payout-<id>}), the row is locked and must still be
 * awaiting, so a double click or a retried request can never post twice. Money released by a
 * failure is available again and paid by the next balance sweep once the seller has a verified
 * account (optionally the failing account is rejected so the seller must register new details).
 */
@Service
public class ManualPayoutSettlementService {
    private final JdbcTemplate jdbc;
    private final ShopSupport support;
    private final LedgerService ledger;
    private final PaymentsApi payments;
    private final SellerAccessPolicy policy;

    public ManualPayoutSettlementService(ShopSupport support, LedgerService ledger, PaymentsApi payments,
            SellerAccessPolicy policy) {
        this.jdbc = support.jdbc();
        this.support = support;
        this.ledger = ledger;
        this.payments = payments;
        this.policy = policy;
    }

    private void requireAdmin(UUID actor) {
        Boolean ok = jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM global_user_roles WHERE user_id=? "
                + "AND role_key='PLATFORM_ADMIN' AND scope_type='GLOBAL' AND revoked_at IS NULL)", Boolean.class, actor);
        if (!Boolean.TRUE.equals(ok)) {
            throw forbidden("PLATFORM_ADMIN_REQUIRED");
        }
    }

    private void audit(UUID actor, String action, UUID payoutId, Map<String, Object> metadata) {
        jdbc.update("INSERT INTO audit_logs(actor_user_id,actor_type,action_key,target_type,target_id,metadata) "
                + "VALUES(?,'ADMIN',?,'MARKETPLACE_PAYOUT',?,?::jsonb)", actor, action, payoutId,
                ShopSupport.json(metadata));
    }

    /** Payouts waiting for finance staff, oldest first, with the masked destination. */
    public List<Map<String, Object>> awaiting(UUID actor) {
        requireAdmin(actor);
        return jdbc.queryForList("SELECT p.id,p.payout_type,p.marketplace_seller_id AS seller_id,"
                + "ms.display_name AS seller_name,p.currency_code::text AS currency,p.amount_minor,"
                + "p.payee_payout_account_id,ppa.destination_type,c.iso2 AS destination_country,"
                + "ppa.display_label AS destination_label,ppa.verification_status AS account_status,p.created_at "
                + "FROM marketplace_payouts p JOIN marketplace_sellers ms ON ms.id=p.marketplace_seller_id "
                + "JOIN payee_payout_accounts ppa ON ppa.id=p.payee_payout_account_id "
                + "JOIN countries c ON c.id=ppa.destination_country_id "
                + "WHERE p.status='AWAITING_MANUAL_PAYMENT' ORDER BY p.created_at LIMIT 500");
    }

    private Object[] lockAwaiting(UUID payoutId) {
        Object[] p = jdbc.query("SELECT status,amount_minor,currency_code::text,marketplace_seller_id,"
                + "payee_payout_account_id,provider_key,attempt_count,settlement_reference FROM marketplace_payouts "
                + "WHERE id=? FOR UPDATE", rs -> rs.next() ? new Object[] {rs.getString(1), rs.getLong(2),
                        rs.getString(3).trim(), rs.getObject(4, UUID.class), rs.getObject(5, UUID.class),
                        rs.getString(6), rs.getInt(7), rs.getString(8)} : null, payoutId);
        if (p == null || !PaymentsApi.MANUAL_PAYOUT_PROVIDER.equals(p[5])) {
            throw notFound("MANUAL_PAYOUT_NOT_FOUND");
        }
        return p;
    }

    /**
     * Records that finance staff paid the payout outside Diasporum. Repeating the call with the same
     * reference after success is a no-op; anything but an awaiting payout is refused with
     * MANUAL_PAYOUT_NOT_AWAITING.
     */
    @Transactional
    public Map<String, Object> markPaid(UUID actor, UUID payoutId, String reference, String note) {
        requireAdmin(actor);
        String ref = reference == null ? null : reference.trim();
        if (ref == null || ref.length() < 3 || ref.length() > 120) {
            throw badRequest("SETTLEMENT_REFERENCE_REQUIRED");
        }
        if (note != null && note.length() > 1000) {
            throw badRequest("SETTLEMENT_NOTE_TOO_LONG");
        }
        Object[] p = lockAwaiting(payoutId);
        if ("SUCCEEDED".equals(p[0]) && ref.equals(p[7])) {
            return view(payoutId); // idempotent replay
        }
        if (!"AWAITING_MANUAL_PAYMENT".equals(p[0])) {
            throw conflict("MANUAL_PAYOUT_NOT_AWAITING");
        }
        long amount = (Long) p[1];
        String currency = (String) p[2];
        UUID sellerId = (UUID) p[3];
        int attempt = (Integer) p[6] + 1;
        jdbc.update("UPDATE marketplace_payouts SET status='SUCCEEDED',provider_payout_id=?,settlement_reference=?,"
                + "settlement_note=?,settled_by_user_id=?,settled_at=now(),completed_at=now(),attempt_count=?,"
                + "failure_code=NULL,updated_at=now() WHERE id=?", "manual-" + payoutId, ref,
                note == null || note.isBlank() ? null : note.trim(), actor, attempt, payoutId);
        jdbc.update("INSERT INTO marketplace_payout_attempts(payout_id,attempt_number,outcome,provider_reference) "
                + "VALUES(?,?,'SUCCEEDED',?)", payoutId, attempt, ref);
        ledger.postForPayout("PAYOUT_COMPLETED", "payout-" + payoutId, payoutId, currency, "Manual payout to seller",
                List.of(Entry.seller(LedgerService.SELLER_RESERVED, "DEBIT", sellerId, amount),
                        Entry.credit(OrderLifecycleService.CASH, amount)));
        audit(actor, "SHOP_MANUAL_PAYOUT_PAID", payoutId, Map.of("reference", ref, "amountMinor", amount,
                "currency", currency));
        for (UUID recipient : policy.sellerRecipients(sellerId)) {
            support.notify(recipient, "MARKETPLACE_PAYOUT_UPDATE", "Payout sent",
                    "A payout was sent to your registered payout account.", "SHOP", null,
                    "manual-payout-paid:" + payoutId + ":" + recipient);
        }
        return view(payoutId);
    }

    /**
     * Records that the manual payment failed (e.g. the bank returned it). The reserved money is
     * available again. With {@code rejectAccount} the payout account is marked REJECTED so no
     * further payout goes to those details until the seller registers new ones.
     */
    @Transactional
    public Map<String, Object> markFailed(UUID actor, UUID payoutId, String reason, boolean rejectAccount) {
        requireAdmin(actor);
        String why = reason == null ? null : reason.trim();
        if (why == null || why.length() < 5 || why.length() > 1000) {
            throw badRequest("REASON_REQUIRED");
        }
        Object[] p = lockAwaiting(payoutId);
        if (!"AWAITING_MANUAL_PAYMENT".equals(p[0])) {
            throw conflict("MANUAL_PAYOUT_NOT_AWAITING");
        }
        long amount = (Long) p[1];
        String currency = (String) p[2];
        UUID sellerId = (UUID) p[3];
        int attempt = (Integer) p[6] + 1;
        jdbc.update("UPDATE marketplace_payouts SET status='FAILED',failure_code='MANUAL_PAYOUT_FAILED',"
                + "settlement_note=?,settled_by_user_id=?,settled_at=now(),attempt_count=?,updated_at=now() WHERE id=?",
                why, actor, attempt, payoutId);
        jdbc.update("INSERT INTO marketplace_payout_attempts(payout_id,attempt_number,outcome,error_code) "
                + "VALUES(?,?,'FAILED','MANUAL_PAYOUT_FAILED')", payoutId, attempt);
        ledger.postForPayout("PAYOUT_RESERVATION_RELEASE", "unreserve-payout-" + payoutId, payoutId, currency,
                "Manual payout failed", List.of(Entry.seller(LedgerService.SELLER_RESERVED, "DEBIT", sellerId, amount),
                        Entry.seller(LedgerService.SELLER_PAYABLE, "CREDIT", sellerId, amount)));
        if (rejectAccount) {
            payments.rejectPayoutAccount((UUID) p[4], "Manual payout failed: " + why, actor);
        }
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("reason", why);
        meta.put("rejectAccount", rejectAccount);
        meta.put("amountMinor", amount);
        meta.put("currency", currency);
        audit(actor, "SHOP_MANUAL_PAYOUT_FAILED", payoutId, meta);
        for (UUID recipient : policy.sellerRecipients(sellerId)) {
            support.notify(recipient, "MARKETPLACE_ACCOUNT_ACTION_REQUIRED", "Payout failed",
                    rejectAccount ? "A payout could not be paid to your payout account. Add new payout details."
                            : "A payout could not be paid. It will be retried.", "SHOP", null,
                    "manual-payout-failed:" + payoutId + ":" + recipient);
        }
        return view(payoutId);
    }

    private Map<String, Object> view(UUID payoutId) {
        return jdbc.queryForMap("SELECT id,payout_type,status,marketplace_seller_id AS seller_id,"
                + "currency_code::text AS currency,amount_minor,settlement_reference,settlement_note,settled_by_user_id,"
                + "settled_at,failure_code FROM marketplace_payouts WHERE id=?", payoutId);
    }
}
