package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.SellerAccessPolicy.FINANCE;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.instant;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.PaymentsApi.PayeeRef;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.BlockedPayoutView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Earnings;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.LedgerBalance;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.EarningsTotals;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.Money;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PaymentAccount;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PayoutBreakdown;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.PayoutView;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.SellerPayoutItem;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.TransferView;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Seller financial views. Figures come only from stored orders, transfers, refunds and
 * payout records — the mobile app never computes commissions or earnings.
 */
@Service
public class EarningsService {
    private final JdbcTemplate jdbc;
    private final SellerAccessPolicy policy;
    private final SellerService sellers;
    private final PaymentsApi payments;

    public EarningsService(ShopSupport support, SellerAccessPolicy policy, SellerService sellers,
            PaymentsApi payments) {
        this.jdbc = support.jdbc();
        this.policy = policy;
        this.sellers = sellers;
        this.payments = payments;
    }

    public Earnings earnings(UUID actor, UUID shopId) {
        SellerAccessPolicy.Access access = policy.requireShop(actor, shopId, FINANCE);
        UUID sellerId = access.sellerId();
        Map<String, EarningsTotals> totals = new LinkedHashMap<>();
        jdbc.query("SELECT so.currency_code::text AS cur,"
                + "sum(so.subtotal_amount_minor+so.shipping_amount_minor-so.discount_amount_minor) AS gross,"
                + "sum(so.commission_amount_minor) AS commission,sum(so.seller_net_amount_minor) AS net,"
                + "COALESCE(sum((SELECT sum(r.amount_minor) FROM marketplace_refunds r WHERE r.seller_order_id=so.id "
                + "AND r.status='SUCCEEDED')),0) AS refunds,sum(so.tax_amount_minor) AS tax,"
                + "sum(" + OrderLifecycleService.PLATFORM_TAX_SQL + ") AS platform_tax FROM seller_orders so "
                + "WHERE so.shop_id=? AND so.status NOT IN ('PAYMENT_PENDING','CANCELLED') GROUP BY so.currency_code",
                rs -> {
                    String cur = rs.getString(1).trim();
                    totals.put(cur, new EarningsTotals(cur, Money.of(rs.getLong(2), cur),
                            Money.of(rs.getLong(3), cur), Money.of(rs.getLong(5), cur), Money.of(rs.getLong(4), cur),
                            Money.of(0, cur), Money.of(0, cur), Money.of(0, cur), Money.of(0, cur),
                            Money.of(rs.getLong(6), cur), Money.of(rs.getLong(7), cur)));
                }, shopId);
        Map<String, long[]> transferSums = new LinkedHashMap<>();
        jdbc.query("SELECT st.currency_code::text,st.status,sum(st.transfer_amount_minor),sum(st.reversed_amount_minor) "
                + "FROM seller_transfers st JOIN seller_orders so ON so.id=st.seller_order_id WHERE so.shop_id=? "
                + "GROUP BY st.currency_code,st.status", rs -> {
                    String cur = rs.getString(1).trim();
                    long[] sums = transferSums.computeIfAbsent(cur, k -> new long[3]);
                    String status = rs.getString(2);
                    if ("PENDING".equals(status) || "PROCESSING".equals(status)) {
                        sums[0] += rs.getLong(3);
                    } else {
                        sums[1] += rs.getLong(3);
                    }
                    sums[2] += rs.getLong(4);
                }, shopId);
        Map<String, Long> paidOut = new LinkedHashMap<>();
        jdbc.query("SELECT spr.currency_code::text,sum(spr.amount_minor) FROM seller_payout_records spr "
                + "JOIN seller_payment_accounts pa ON pa.id=spr.seller_payment_account_id WHERE pa.seller_id=? "
                + "AND spr.status='PAID' GROUP BY spr.currency_code", rs -> {
                    paidOut.put(rs.getString(1).trim(), rs.getLong(2));
                }, sellerId);
        List<EarningsTotals> merged = totals.values().stream().map(t -> {
            long[] s = transferSums.getOrDefault(t.currencyCode(), new long[3]);
            return new EarningsTotals(t.currencyCode(), t.grossSales(), t.commission(), t.refunds(), t.sellerNet(),
                    Money.of(s[0], t.currencyCode()), Money.of(s[1], t.currencyCode()),
                    Money.of(s[2], t.currencyCode()), Money.of(paidOut.getOrDefault(t.currencyCode(), 0L),
                            t.currencyCode()), t.tax(), t.platformTax());
        }).toList();
        List<TransferView> transfers = jdbc.query("SELECT st.id,st.seller_order_id,so.seller_order_number,"
                + "st.currency_code::text,st.gross_amount_minor,st.commission_amount_minor,st.transfer_amount_minor,"
                + "st.reversed_amount_minor,st.status,st.failure_code,st.transferred_at,st.created_at "
                + "FROM seller_transfers st JOIN seller_orders so ON so.id=st.seller_order_id WHERE so.shop_id=? "
                + "ORDER BY st.created_at DESC LIMIT 50", (rs, i) -> {
                    String cur = rs.getString(4).trim();
                    return new TransferView(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3),
                            Money.of(rs.getLong(5), cur), Money.of(rs.getLong(6), cur), Money.of(rs.getLong(7), cur),
                            Money.of(rs.getLong(8), cur), rs.getString(9), rs.getString(10),
                            instant(rs, "transferred_at"), instant(rs, "created_at"));
                }, shopId);
        List<PayoutView> payouts = jdbc.query("SELECT spr.id,spr.currency_code::text,spr.amount_minor,spr.status,"
                + "spr.arrival_date,spr.paid_at,spr.failed_at,spr.failure_code,spr.created_at FROM seller_payout_records spr "
                + "JOIN seller_payment_accounts pa ON pa.id=spr.seller_payment_account_id WHERE pa.seller_id=? "
                + "ORDER BY spr.created_at DESC LIMIT 50", (rs, i) -> new PayoutView(rs.getObject(1, UUID.class),
                        Money.of(rs.getLong(3), rs.getString(2).trim()), rs.getString(4),
                        rs.getDate(5) == null ? null : rs.getDate(5).toLocalDate(), instant(rs, "paid_at"),
                        instant(rs, "failed_at"), rs.getString(8), instant(rs, "created_at")), sellerId);
        PaymentAccount account = sellers.paymentAccount(sellerId);
        return new Earnings(shopId, sellerId, merged, transfers, payouts, account, balances(sellerId),
                blockedPayouts(sellerId), payoutHistory(sellerId, shopId));
    }

    /** Payout kinds and seller-facing statuses of {@link SellerPayoutItem}. */
    static final String ORDER_PAYOUT = "ORDER_PAYOUT";
    static final String BALANCE_PAYOUT = "BALANCE_PAYOUT";
    static final String MANUAL_PAYOUT = "MANUAL_PAYOUT";
    private static final int HISTORY_LIMIT = 50;

    /** What the buyer paid for seller order {@code so}, its commission, platform tax and seller net. */
    private static final String BREAKDOWN_SQL = "so.subtotal_amount_minor+so.shipping_amount_minor-so.discount_amount_minor"
            + "+so.tax_amount_minor AS order_total,so.commission_amount_minor AS commission,"
            + OrderLifecycleService.PLATFORM_TAX_SQL + " AS platform_tax,so.seller_net_amount_minor AS seller_net";

    /**
     * Every payout to the seller, whatever moved the money: per-order transfers to a connected
     * account (seller_transfers) and marketplace payouts (per-order payouts on other rails, BLOCKED
     * ones included, balance sweeps and manual-rail payouts). Order payouts are those of this shop;
     * balance payouts are seller-wide, like the balances. Cancelled marketplace payouts are left out
     * (they were replaced by a transfer or netted), cancelled transfers are kept (nothing was left to
     * pay after refunds or chargebacks). Destination labels come from the payments module.
     */
    List<SellerPayoutItem> payoutHistory(UUID sellerId, UUID shopId) {
        Map<UUID, String> destinations = new HashMap<>();
        UUID country = jdbc.query("SELECT legal_country_id FROM marketplace_sellers WHERE id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, sellerId);
        payments.payoutAccounts(new PayeeRef(PaymentsApi.PAYEE_MARKETPLACE_SELLER, sellerId, country))
                .forEach(a -> destinations.put(a.id(), a.displayLabel() != null && !a.displayLabel().isBlank()
                        ? a.displayLabel() : a.providerDisplayName()));
        List<SellerPayoutItem> items = new ArrayList<>();
        items.addAll(jdbc.query("SELECT st.id,st.seller_order_id,so.seller_order_number,st.currency_code::text AS cur,"
                + "st.transfer_amount_minor AS amount,st.reversed_amount_minor AS reversed,st.status,st.failure_code,"
                + "st.payee_payout_account_id,st.created_at,st.transferred_at,st.updated_at," + BREAKDOWN_SQL
                + " FROM seller_transfers st JOIN seller_orders so ON so.id=st.seller_order_id WHERE so.shop_id=? "
                + "ORDER BY st.created_at DESC LIMIT " + HISTORY_LIMIT, (rs, i) -> {
                    String cur = rs.getString("cur").trim();
                    long amount = rs.getLong("amount");
                    long reversed = rs.getLong("reversed");
                    String status = sellerStatus(rs.getString("status"), rs.getString("failure_code"), amount,
                            reversed);
                    Instant transferredAt = instant(rs, "transferred_at");
                    return new SellerPayoutItem(rs.getObject("id", UUID.class), ORDER_PAYOUT, status,
                            reason(status, null, rs.getString("failure_code")), Money.of(amount, cur),
                            Money.of(reversed, cur), rs.getObject("seller_order_id", UUID.class),
                            rs.getString("seller_order_number"), breakdown(rs, cur, amount),
                            destinations.get(rs.getObject("payee_payout_account_id", UUID.class)),
                            instant(rs, "created_at"), paid(status) ? transferredAt : null, instant(rs, "updated_at"));
                }, shopId));
        items.addAll(jdbc.query("SELECT p.id,p.payout_type,p.provider_key,p.status,p.blocked_reason,p.failure_code,"
                + "p.currency_code::text AS cur,p.amount_minor AS amount,p.reversed_amount_minor AS reversed,"
                + "p.payee_payout_account_id,p.created_at,p.completed_at,p.updated_at,so.id AS seller_order_id,"
                + "so.seller_order_number," + BREAKDOWN_SQL + " FROM marketplace_payouts p "
                + "LEFT JOIN marketplace_payout_items i ON i.payout_id=p.id AND p.payout_type='SELLER_ORDER' "
                + "LEFT JOIN seller_orders so ON so.id=i.seller_order_id WHERE p.marketplace_seller_id=? "
                + "AND p.status<>'CANCELLED' AND (p.payout_type='" + BalanceSweepService.SWEEP + "' OR so.shop_id=?) "
                + "ORDER BY p.created_at DESC LIMIT " + HISTORY_LIMIT, (rs, i) -> {
                    String cur = rs.getString("cur").trim();
                    long amount = rs.getLong("amount");
                    long reversed = rs.getLong("reversed");
                    boolean sweep = BalanceSweepService.SWEEP.equals(rs.getString("payout_type"));
                    String kind = PaymentsApi.MANUAL_PAYOUT_PROVIDER.equals(rs.getString("provider_key"))
                            ? MANUAL_PAYOUT : sweep ? BALANCE_PAYOUT : ORDER_PAYOUT;
                    String status = sellerStatus(rs.getString("status"), rs.getString("failure_code"), amount,
                            reversed);
                    UUID sellerOrderId = rs.getObject("seller_order_id", UUID.class);
                    return new SellerPayoutItem(rs.getObject("id", UUID.class), kind, status,
                            reason(status, rs.getString("blocked_reason"), rs.getString("failure_code")),
                            Money.of(amount, cur), Money.of(reversed, cur), sellerOrderId,
                            rs.getString("seller_order_number"), sellerOrderId == null ? null : breakdown(rs, cur, amount),
                            destinations.get(rs.getObject("payee_payout_account_id", UUID.class)),
                            instant(rs, "created_at"), paid(status) ? instant(rs, "completed_at") : null,
                            instant(rs, "updated_at"));
                }, sellerId, shopId));
        items.sort(Comparator.comparing(SellerPayoutItem::createdAt, Comparator.nullsLast(Comparator.reverseOrder())));
        return items.size() > HISTORY_LIMIT ? List.copyOf(items.subList(0, HISTORY_LIMIT)) : items;
    }

    private static PayoutBreakdown breakdown(ResultSet rs, String cur, long amount) throws SQLException {
        long net = rs.getLong("seller_net");
        return new PayoutBreakdown(Money.of(rs.getLong("order_total"), cur), Money.of(rs.getLong("commission"), cur),
                rs.getLong("platform_tax"), Money.of(net, cur), Money.of(Math.max(0, net - amount), cur));
    }

    /**
     * Seller-facing status of a transfer or marketplace payout. An outcome the provider has not
     * decided yet (stored as FAILED / PROVIDER_UNCERTAIN, the money still reserved) is still being
     * sent, so it is PROCESSING; a paid payout the provider took back (in part) says so.
     */
    static String sellerStatus(String status, String failureCode, long amount, long reversed) {
        if ("FAILED".equals(status) && "PROVIDER_UNCERTAIN".equals(failureCode)) {
            return "PROCESSING";
        }
        return switch (status) {
            case "SUCCEEDED" -> reversed <= 0 ? "PAID" : reversed >= amount ? "REVERSED" : "PARTIALLY_REVERSED";
            case "PARTIALLY_REVERSED", "REVERSED", "BLOCKED", "PENDING", "PROCESSING", "AWAITING_MANUAL_PAYMENT",
                    "FAILED", "CANCELLED" -> status;
            default -> "PROCESSING";
        };
    }

    private static String reason(String status, String blockedReason, String failureCode) {
        return switch (status) {
            case "BLOCKED" -> blockedReason;
            case "FAILED" -> failureCode == null ? "PROVIDER_REJECTED" : failureCode;
            default -> null;
        };
    }

    private static boolean paid(String status) {
        return "PAID".equals(status) || "PARTIALLY_REVERSED".equals(status) || "REVERSED".equals(status);
    }

    /**
     * Ledger buckets per currency (seller-wide: one seller may run several shops). Paid out =
     * everything that left the platform for this seller (SELLER_TRANSFER / PAYOUT_COMPLETED)
     * minus what was reversed back.
     */
    List<LedgerBalance> balances(UUID sellerId) {
        return jdbc.query("SELECT e.currency_code::text,"
                + "COALESCE(sum(CASE WHEN e.ledger_account_code='SELLER.PENDING' THEN "
                + "CASE e.entry_side WHEN 'CREDIT' THEN e.amount_minor ELSE -e.amount_minor END END),0),"
                + "COALESCE(sum(CASE WHEN e.ledger_account_code='SELLER.PAYABLE' THEN "
                + "CASE e.entry_side WHEN 'CREDIT' THEN e.amount_minor ELSE -e.amount_minor END END),0),"
                + "COALESCE(sum(CASE WHEN e.ledger_account_code='SELLER.RESERVED' THEN "
                + "CASE e.entry_side WHEN 'CREDIT' THEN e.amount_minor ELSE -e.amount_minor END END),0),"
                + "COALESCE(sum(CASE WHEN t.event_type IN ('SELLER_TRANSFER','PAYOUT_COMPLETED') AND e.entry_side='DEBIT' "
                + "THEN e.amount_minor WHEN t.event_type='TRANSFER_REVERSAL' AND e.entry_side='CREDIT' "
                + "THEN -e.amount_minor END),0) "
                + "FROM marketplace_ledger_entries e JOIN marketplace_ledger_transactions t ON t.id=e.ledger_transaction_id "
                + "WHERE e.seller_id=? GROUP BY e.currency_code ORDER BY 1", (rs, i) -> {
                    String cur = rs.getString(1).trim();
                    return new LedgerBalance(cur, Money.of(rs.getLong(2), cur), Money.of(rs.getLong(3), cur),
                            Money.of(rs.getLong(4), cur), Money.of(rs.getLong(5), cur));
                }, sellerId);
    }

    List<BlockedPayoutView> blockedPayouts(UUID sellerId) {
        return jdbc.query("SELECT id,currency_code::text,amount_minor,blocked_reason,created_at FROM marketplace_payouts "
                + "WHERE marketplace_seller_id=? AND status='BLOCKED' ORDER BY created_at DESC LIMIT 50",
                (rs, i) -> new BlockedPayoutView(rs.getObject(1, UUID.class), Money.of(rs.getLong(3),
                        rs.getString(2).trim()), rs.getString(4), instant(rs, "created_at")), sellerId);
    }
}
