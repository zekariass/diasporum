package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.conflict;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;

import com.diasporum.backend.payments.PaymentsApi;
import com.diasporum.backend.payments.PaymentsApi.PayeeRef;
import com.diasporum.backend.payments.PaymentsApi.PayoutResolution;
import com.diasporum.backend.payments.stripe.StripeErrors;
import com.diasporum.backend.shopmarketplace.internal.application.LedgerService.Entry;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.CheckoutStatus;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.RefundResult;
import com.diasporum.backend.shopmarketplace.internal.application.PaymentProvider.TransferResult;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.util.function.Supplier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Order/payment state machine driven only by verified provider signals. One customer payment
 * fans out to one transfer per seller order; a failed transfer never re-charges the customer.
 * All transitions are idempotent so duplicated webhooks, retries and double submits are safe.
 *
 * <p>Ledger model (marketplace_ledger_entries, minor units, every transaction balances):
 * <pre>
 *  ORDER_PAYMENT        DR PLATFORM.CASH total        CR PLATFORM.CLEARING total
 *  SELLER_ORDER_SPLIT   DR PLATFORM.CLEARING gross    CR SELLER.PENDING net, CR COMMISSION_REVENUE commission,
 *                                                     CR TAX_PAYABLE tax (platform-liable orders only)
 *  REFUND               DR SELLER.PAYABLE share, DR COMMISSION_REVENUE commission-share,
 *                       DR TAX_PAYABLE tax-share (platform-liable only)   CR PLATFORM.CASH amount
 *  LATE_PAYMENT_REFUND  DR PLATFORM.CLEARING total    CR PLATFORM.CASH total
 *  REFUND_FAILED        exact reverse of the REFUND it undoes
 *  SELLER_TRANSFER      DR SELLER.PAYABLE amount      CR PLATFORM.CASH amount
 *  TRANSFER_REVERSAL    DR PLATFORM.CASH amount       CR SELLER.PAYABLE amount
 *  CHARGEBACK_HOLD      DR SELLER.PENDING|PAYABLE share   CR PLATFORM.CHARGEBACK_RECOVERY share
 *  CHARGEBACK_HOLD_RETURNED  exact reverse of the hold (chargeback won)
 *  DISPUTE_LOST         DR TAX_PAYABLE tax-share      CR PLATFORM.DISPUTE_LOSSES tax-share
 *                       (chargeback lost on a platform-liable seller order: the tax is no longer owed)
 *  PROVIDER_FEE         DR PLATFORM.PROVIDER_FEES fee CR PLATFORM.CASH fee   (fee in the payment currency only)
 * </pre>
 * SELLER.PAYABLE per seller is therefore what the platform still owes that seller; a negative
 * balance is a receivable (e.g. a refund or lost chargeback whose transfer reversal failed). It
 * is surfaced to admins and netted from the seller's next transfer (recorded as that transfer's
 * adjustment), the usual marketplace practice. A positive balance no per-order transfer will pay
 * (a returned hold, an admin credit, a late reversal) is paid by {@link BalanceSweepService}.
 */
@Service
public class OrderLifecycleService {
    private static final Logger log = LoggerFactory.getLogger(OrderLifecycleService.class);

    static final String CASH = "PLATFORM.CASH";
    static final String CLEARING = "PLATFORM.CLEARING";
    static final String COMMISSION = "PLATFORM.COMMISSION_REVENUE";
    static final String PROVIDER_FEES = "PLATFORM.PROVIDER_FEES";
    /** Tax collected on platform-liable seller orders (tax_liable_party PLATFORM), owed by the platform. */
    static final String TAX_PAYABLE = "PLATFORM.TAX_PAYABLE";
    /**
     * Refunds owed to buyers that finance staff still have to send by hand, because the collecting
     * provider has no refund API (ArifPay). Credited when the refund is booked; debited against
     * PLATFORM.CASH when staff mark it sent ({@link ManualRefundService}).
     */
    static final String REFUNDS_PAYABLE = "PLATFORM.REFUNDS_PAYABLE";
    /**
     * The seller's side of seller order {@code so}'s gross: everything the buyer paid for it except a
     * platform-liable tax. Seller net = this − commission.
     */
    static final String SELLER_GROSS_SQL = "(so.subtotal_amount_minor+so.shipping_amount_minor-so.discount_amount_minor"
            + "+CASE WHEN so.tax_liable_party='PLATFORM' THEN 0 ELSE so.tax_amount_minor END)";
    /** Tax of seller order {@code so} that the platform owes (0 when the seller is liable). */
    static final String PLATFORM_TAX_SQL = "(CASE WHEN so.tax_liable_party='PLATFORM' THEN so.tax_amount_minor ELSE 0 END)";
    /** Contra-account to PLATFORM.DISPUTE_LOSSES: the part of a chargeback the sellers bear. */
    static final String CHARGEBACK_RECOVERY = "PLATFORM.CHARGEBACK_RECOVERY";
    /** Disputed amounts the provider took from the platform balance (DISPUTE_OPENED). */
    static final String DISPUTE_LOSSES = "PLATFORM.DISPUTE_LOSSES";
    /** Seller share of a seller order's chargebacks that is held or charged (reduces what is paid out). */
    static final String CHARGEBACK_SHARE_SQL = "COALESCE((SELECT sum(ca.seller_share_minor) FROM "
            + "marketplace_chargeback_allocations ca WHERE ca.seller_order_id=so.id AND ca.status IN ('HELD','CHARGED')),0)";
    /** Seller share of seller order {@code so}'s refunds that are booked (reduces what is paid out). */
    static final String REFUND_SHARE_SQL = "COALESCE((SELECT sum(r.seller_share_minor) FROM marketplace_refunds r "
            + "WHERE r.seller_order_id=so.id AND r.status IN ('REQUESTED','PENDING','SUCCEEDED')),0)";
    /**
     * Failure codes of a transfer attempt whose outcome is unknown: the provider may have executed it
     * (PROVIDER_UNCERTAIN covers timeouts, 409/429/5xx and Stripe's idempotency_error), or an earlier
     * attempt may have (AMOUNT_CHANGED_AFTER_ATTEMPT). Any other failure code is a definite rejection.
     */
    private static final Set<String> UNKNOWN_OUTCOME = Set.of(StripeErrors.UNCERTAIN, "AMOUNT_CHANGED_AFTER_ATTEMPT");
    private static final Set<String> SETTLED = Set.of("SUCCEEDED", "PARTIALLY_REFUNDED", "REFUNDED");
    /** Seller-order states in which nothing has been dispatched yet. */
    private static final Set<String> NOT_YET_SHIPPED = Set.of("PLACED", "ACCEPTED", "PROCESSING");
    /** Provider idempotency keys are only guaranteed for ~24h; uncertain transfers retry inside that window. */
    private static final String RETRY_WINDOW = "20 hours";
    private static final int MAX_TRANSFER_ATTEMPTS = 5;

    private final JdbcTemplate jdbc;
    private final ShopSupport support;
    private final LedgerService ledger;
    private final SellerAccessPolicy policy;
    private final ShopPaymentProviders providers;
    private final InventoryService inventory;
    private final PaymentsApi payments;
    private final ShopProperties properties;
    private final TransactionTemplate requiresNew;

    /**
     * Days after dispatch before a seller order ({@code so}) is auto-confirmed in its market
     * ({@code m}): the market's window when every dispatched outbound shipment is tracked by a
     * carrier integration, the longer untracked window otherwise (PAY-P2-16). Failed, returned, lost,
     * cancelled and label-less shipments are ignored.
     */
    static final String AUTO_CONFIRM_DAYS_SQL = "(CASE WHEN EXISTS(SELECT 1 FROM shipments sh "
            + "WHERE sh.seller_order_id=so.id AND sh.shipment_type='OUTBOUND' AND sh.status NOT IN "
            + FulfilmentService.NOT_DISPATCHED + ") "
            + "AND NOT EXISTS(SELECT 1 FROM shipments sh WHERE sh.seller_order_id=so.id "
            + "AND sh.shipment_type='OUTBOUND' AND sh.status NOT IN " + FulfilmentService.NOT_DISPATCHED
            + " AND (sh.provider_key IS NULL "
            + "OR sh.provider_key='MANUAL' OR sh.tracking_number IS NULL)) THEN m.auto_confirm_delivery_days "
            + "ELSE m.untracked_auto_confirm_days END)";

    /**
     * The seller of seller order {@code alias} may be paid: the seller is ACTIVE and the shop not
     * SUSPENDED. Otherwise release, payout queueing and transfers wait (nothing is cancelled) and
     * resume through the normal jobs once the seller is reinstated.
     */
    static String sellerPayable(String alias) {
        return "EXISTS(SELECT 1 FROM marketplace_sellers pms JOIN shops pss ON pss.seller_id=pms.id WHERE pms.id="
                + alias + ".seller_id AND pss.id=" + alias + ".shop_id AND pms.status='ACTIVE' "
                + "AND pss.status<>'SUSPENDED')";
    }

    /** Blocked-payout reason while the seller (or the shop) is not allowed to be paid. */
    static final String SELLER_NOT_PAYABLE = "SELLER_NOT_ACTIVE";

    /** Return-request statuses in which the return is settled (anything else is still open). */
    static final String OPEN_RETURN_EXCLUDED = "('REFUNDED','REJECTED','CLOSED')";

    /** The only seller-order status a delivery can be confirmed from (everything has shipped). */
    static final String DELIVERY_CONFIRMABLE = "DISPATCHED";

    public OrderLifecycleService(ShopSupport support, LedgerService ledger, SellerAccessPolicy policy,
            ShopPaymentProviders providers, InventoryService inventory, PaymentsApi payments,
            ShopProperties properties, PlatformTransactionManager transactionManager) {
        this.jdbc = support.jdbc();
        this.support = support;
        this.ledger = ledger;
        this.policy = policy;
        this.providers = providers;
        this.inventory = inventory;
        this.payments = payments;
        this.properties = properties;
        this.requiresNew = new TransactionTemplate(transactionManager);
        this.requiresNew.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /**
     * Runs one batch-job item in its own transaction. A failing item is logged and rolled back
     * alone, so one bad row can never block the rest of a batch (or every later run).
     */
    private boolean runItem(String job, Object itemId, Supplier<Boolean> work) {
        try {
            return Boolean.TRUE.equals(requiresNew.execute(status -> work.get()));
        } catch (RuntimeException e) {
            log.warn("Marketplace job {} failed for {}: {}", job, itemId, e.toString());
            return false;
        }
    }

    // ------------------------------------------------------------------ tax link

    /** Attaches the session's stored tax calculation to the order and writes per-item lines. */
    void linkTax(UUID orderId, UUID checkoutSessionId) {
        UUID calcId = jdbc.query("SELECT id FROM tax_calculations WHERE checkout_session_id=? ORDER BY calculated_at DESC "
                + "LIMIT 1", rs -> rs.next() ? rs.getObject(1, UUID.class) : null, checkoutSessionId);
        if (calcId == null) {
            return;
        }
        jdbc.update("UPDATE tax_calculations SET order_id=?,status='COMMITTED',committed_at=now() WHERE id=?", orderId,
                calcId);
        jdbc.update("INSERT INTO tax_calculation_lines(tax_calculation_id,order_item_id,seller_order_id,charge_type,"
                + "tax_type,jurisdiction_code,tax_rate,taxable_amount_minor,tax_amount_minor,currency_code) "
                + "SELECT ?,oi.id,oi.seller_order_id,'ITEM','OTHER','PROVIDER',0,"
                + "oi.unit_price_minor*oi.quantity-oi.discount_amount_minor,oi.tax_amount_minor,oi.currency_code "
                + "FROM order_items oi WHERE oi.seller_order_id IN (SELECT id FROM seller_orders WHERE order_id=?)",
                calcId, orderId);
        jdbc.update("INSERT INTO tax_calculation_lines(tax_calculation_id,seller_order_id,charge_type,tax_type,"
                + "jurisdiction_code,tax_rate,taxable_amount_minor,tax_amount_minor,currency_code) "
                + "SELECT ?,so.id,'SHIPPING','OTHER','PROVIDER',0,so.shipping_amount_minor,"
                + "so.tax_amount_minor-COALESCE((SELECT sum(oi.tax_amount_minor) FROM order_items oi "
                + "WHERE oi.seller_order_id=so.id),0),so.currency_code FROM seller_orders so WHERE so.order_id=? "
                + "AND so.tax_amount_minor>COALESCE((SELECT sum(oi.tax_amount_minor) FROM order_items oi "
                + "WHERE oi.seller_order_id=so.id),0)", calcId, orderId);
        // The liable party is the market's decision snapshotted on the seller order at checkout
        // (tax_liability_records names the platform MARKETPLACE).
        jdbc.update("INSERT INTO tax_liability_records(tax_calculation_id,seller_order_id,liable_party,liable_seller_id,"
                + "jurisdiction_code,tax_type,decision_source,reason_snapshot) "
                + "SELECT DISTINCT ?,t.seller_order_id,CASE so.tax_liable_party WHEN 'PLATFORM' THEN 'MARKETPLACE' "
                + "ELSE 'SELLER' END,CASE so.tax_liable_party WHEN 'PLATFORM' THEN NULL ELSE so.seller_id END,"
                + "t.jurisdiction_code,t.tax_type,'APPROVED_CONFIGURATION','Market tax liability: '||so.tax_liable_party "
                + "FROM tax_calculation_lines t JOIN seller_orders so "
                + "ON so.id=t.seller_order_id WHERE t.tax_calculation_id=? ON CONFLICT DO NOTHING", calcId, calcId);
    }

    // ------------------------------------------------------------------ paid / failed

    /**
     * Finalizes an order once the provider has verified payment. Idempotent: a second call for
     * the same payment is a no-op.
     *
     * <p>If the order is no longer awaiting payment (the buyer cancelled, or the payment was
     * already recorded as failed/expired) the money is real but the order is gone: the whole
     * payment is refunded and nothing is fulfilled or transferred.
     */
    @Transactional
    public void finalizePaid(UUID paymentId, String paymentIntentId, String chargeId) {
        finalizePaid(paymentId, new CheckoutStatus("PAID", paymentIntentId, chargeId, null, null));
    }

    /**
     * Finalises a provider-confirmed payment. When the provider reports what it collected
     * and that differs from the payment record, nothing is fulfilled or posted: the payment is
     * flagged AMOUNT_MISMATCH for reconciliation (PAY-P2-5).
     */
    @Transactional
    public void finalizePaid(UUID paymentId, CheckoutStatus collected) {
        String paymentIntentId = collected.paymentIntentId();
        String chargeId = collected.chargeId();
        // Lock order: the parent order first, then the payment, then the seller orders, as a buyer
        // cancel does (cancelOrder -> finalizeFailed), so the two can never deadlock.
        lockOrderOfPayment(paymentId);
        Object[] payment = jdbc.query("SELECT mp.order_id,mp.status,mp.amount_minor,mp.currency_code::text,mp.provider_key "
                + "FROM marketplace_payments mp WHERE mp.id=? FOR UPDATE", rs -> rs.next() ? new Object[] {
                        rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3), rs.getString(4).trim(),
                        rs.getString(5)} : null, paymentId);
        if (payment == null) {
            throw notFound("PAYMENT_NOT_FOUND");
        }
        if (SETTLED.contains((String) payment[1])) {
            return;
        }
        UUID orderId = (UUID) payment[0];
        long amount = (Long) payment[2];
        String currency = (String) payment[3];
        String providerKey = (String) payment[4];
        if (collected.amountMinor() != null && (collected.amountMinor() != amount
                || collected.currency() == null || !currency.equalsIgnoreCase(collected.currency()))) {
            log.error("Marketplace payment {} amount mismatch: expected {} {}, provider {} {}", paymentId,
                    amount, currency, collected.amountMinor(), collected.currency());
            jdbc.update("UPDATE marketplace_payments SET status='PROCESSING',failure_code='AMOUNT_MISMATCH',"
                    + "failure_message=?,updated_at=now() WHERE id=?", collected.amountMinor() < 0
                            ? "Provider did not report the amount collected, expected " + amount + " " + currency
                            : "Provider collected " + collected.amountMinor() + " " + collected.currency()
                                    + ", expected " + amount + " " + currency, paymentId);
            return;
        }
        String orderStatus = jdbc.queryForObject("SELECT status FROM orders WHERE id=? FOR UPDATE", String.class, orderId);

        jdbc.update("UPDATE marketplace_payments SET status='SUCCEEDED',paid_at=now(),provider_charge_id=?,"
                + "provider_payment_intent_id=COALESCE(?,provider_payment_intent_id),failure_code=NULL,"
                + "failure_message=NULL,updated_at=now() WHERE id=?", chargeId, paymentIntentId, paymentId);
        jdbc.update("UPDATE marketplace_payment_transactions SET status='SUCCEEDED',occurred_at=now() "
                + "WHERE payment_id=? AND transaction_type='AUTHORIZATION'", paymentId);
        String captureRef = chargeId != null ? chargeId : paymentIntentId != null ? paymentIntentId : "payment-" + paymentId;
        jdbc.update("INSERT INTO marketplace_payment_transactions(payment_id,transaction_type,provider_key,"
                + "provider_transaction_id,amount_minor,currency_code,status) VALUES(?,'CAPTURE',?,?,?,?,'SUCCEEDED') "
                + "ON CONFLICT(provider_key,provider_transaction_id) DO NOTHING", paymentId, providerKey,
                "capture:" + captureRef, amount, currency);
        ledger.post("ORDER_PAYMENT", "order-payment-" + orderId, orderId, null, paymentId, currency,
                "Customer payment received", List.of(Entry.debit(CASH, amount), Entry.credit(CLEARING, amount)));

        if (!"PAYMENT_PENDING".equals(orderStatus)) {
            refundLatePayment(paymentId, orderId, amount, currency, orderStatus);
            return;
        }

        UUID sessionId = jdbc.queryForObject("SELECT checkout_session_id FROM orders WHERE id=?", UUID.class, orderId);
        jdbc.update("UPDATE orders SET status='PLACED',placed_at=now(),updated_at=now() WHERE id=?", orderId);
        jdbc.update("INSERT INTO order_status_history(order_id,from_status,to_status) VALUES(?,'PAYMENT_PENDING','PLACED')",
                orderId);
        jdbc.update("UPDATE checkout_sessions SET status='PLACED',updated_at=now() WHERE id=?", sessionId);
        UUID cartId = jdbc.queryForObject("SELECT cart_id FROM checkout_sessions WHERE id=?", UUID.class, sessionId);
        if (cartId != null) {
            jdbc.update("UPDATE shopping_carts SET status='CONVERTED',converted_at=now(),updated_at=now() WHERE id=?",
                    cartId);
        }
        List<UUID> placed = jdbc.queryForList("UPDATE seller_orders SET status='PLACED',updated_at=now() "
                + "WHERE order_id=? AND status='PAYMENT_PENDING' RETURNING id", UUID.class, orderId);
        for (UUID sellerOrderId : placed) {
            jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status) "
                    + "VALUES(?,'PAYMENT_PENDING','PLACED')", sellerOrderId);
        }
        // Ship-by deadline: paid now + the shop's maximum handling time + a small grace.
        jdbc.update("UPDATE seller_orders so SET ship_by_at=now()+make_interval(days=>"
                + FulfilmentService.HANDLING_DAYS_SQL + ")+make_interval(secs=>?) WHERE so.order_id=? "
                + "AND so.status='PLACED' AND so.ship_by_at IS NULL", properties.fulfilment().defaultHandlingDays(),
                (double) properties.fulfilment().shipByGrace().toSeconds(), orderId);

        // Split first so that any allocation-failure refund below debits an existing payable.
        for (Object[] so : jdbc.query("SELECT so.id,so.seller_id,so.subtotal_amount_minor+so.shipping_amount_minor"
                + "-so.discount_amount_minor+so.tax_amount_minor AS gross,so.commission_amount_minor,"
                + "so.seller_net_amount_minor,so.seller_order_number," + PLATFORM_TAX_SQL + " FROM seller_orders so "
                + "WHERE so.order_id=?", (rs, i) -> new Object[] {rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class), rs.getLong(3), rs.getLong(4), rs.getLong(5), rs.getString(6),
                        rs.getLong(7)}, orderId)) {
            UUID sellerOrderId = (UUID) so[0];
            // A platform-liable tax never reaches the seller: it is owed by the platform (TAX_PAYABLE).
            ledger.post("SELLER_ORDER_SPLIT", "seller-split-" + sellerOrderId, orderId, sellerOrderId, paymentId, currency,
                    "Seller order " + so[5],
                    List.of(Entry.debit(CLEARING, (Long) so[2]),
                            Entry.seller(LedgerService.SELLER_PENDING, "CREDIT", (UUID) so[1], (Long) so[4]),
                            Entry.credit(COMMISSION, (Long) so[3]), Entry.credit(TAX_PAYABLE, (Long) so[6])));
        }
        redeemDiscounts(orderId, sessionId);
        confirmReservations(sessionId);
        // No transfer yet: earnings stay SELLER.PENDING until delivery + the market's hold period
        // (releaseDueEarnings), then a payout is resolved through the payments routing engine.

        Object[] order = jdbc.query("SELECT customer_user_id,order_number FROM orders WHERE id=?",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getString(2)} : null, orderId);
        support.notify((UUID) order[0], "MARKETPLACE_ORDER_UPDATE", "Order confirmed",
                "Your order " + order[1] + " is confirmed.", "SHOP_ORDER", orderId, "order-confirmed:" + orderId);
        for (Object[] so : jdbc.query("SELECT id,seller_id FROM seller_orders WHERE order_id=? AND status<>'CANCELLED' "
                + "AND refund_status<>'REFUNDED'", (rs, i) -> new Object[] {rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class)}, orderId)) {
            for (UUID recipient : policy.sellerRecipients((UUID) so[1])) {
                support.notify(recipient, "MARKETPLACE_ORDER_UPDATE", "New order",
                        "You have a new order to fulfil.", "SELLER_ORDER", (UUID) so[0],
                        "new-order:" + so[0] + ":" + recipient);
            }
        }
        support.publish(new com.diasporum.backend.shopmarketplace.ShopMarketplaceApi.OrderPaidEvent(orderId,
                (UUID) order[0], jdbc.queryForList("SELECT DISTINCT oi.product_id FROM order_items oi "
                        + "JOIN seller_orders so ON so.id=oi.seller_order_id WHERE so.order_id=? "
                        + "AND so.status<>'CANCELLED' AND so.refund_status<>'REFUNDED' "
                        + "AND oi.product_id IS NOT NULL", UUID.class, orderId)));
    }

    /**
     * Converts reservations into stock decrements (SALE movements), one seller order at a time.
     * Reservations that already EXPIRED (payment confirmed after the hold lapsed) are still
     * honoured if the stock is there. If any line of a seller order cannot be allocated, none
     * of its lines are decremented and that seller order is refunded in full — the rest of the
     * order still finalizes. Never oversells: decrements are conditional on on-hand stock.
     */
    private void confirmReservations(UUID sessionId) {
        Map<UUID, List<Object[]>> bySellerOrder = new LinkedHashMap<>();
        for (Object[] r : jdbc.query("SELECT r.id,r.inventory_item_id,r.quantity,ci.variant_id,oi.seller_order_id "
                + "FROM inventory_reservations r JOIN checkout_items ci ON ci.id=r.checkout_item_id "
                + "JOIN order_items oi ON oi.checkout_item_id=ci.id "
                + "WHERE r.checkout_session_id=? AND r.status IN ('ACTIVE','EXPIRED') ORDER BY r.inventory_item_id FOR UPDATE OF r",
                (rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getInt(3),
                        rs.getObject(4, UUID.class), rs.getObject(5, UUID.class)}, sessionId)) {
            bySellerOrder.computeIfAbsent((UUID) r[4], k -> new ArrayList<>()).add(r);
        }
        Set<UUID> touchedVariants = new HashSet<>();
        for (Map.Entry<UUID, List<Object[]>> e : bySellerOrder.entrySet()) {
            UUID sellerOrderId = e.getKey();
            Map<UUID, Integer> need = new LinkedHashMap<>();
            e.getValue().forEach(r -> need.merge((UUID) r[1], (Integer) r[2], Integer::sum));
            boolean allocatable = need.entrySet().stream().allMatch(n -> {
                Integer onHand = jdbc.query("SELECT quantity_on_hand FROM inventory_items WHERE id=? FOR UPDATE",
                        rs -> rs.next() ? rs.getInt(1) : null, n.getKey());
                return onHand != null && onHand >= n.getValue();
            });
            if (!allocatable) {
                for (Object[] r : e.getValue()) {
                    jdbc.update("UPDATE inventory_reservations SET status='RELEASED',released_at=now() WHERE id=?", r[0]);
                }
                long remaining = jdbc.queryForObject("SELECT subtotal_amount_minor+shipping_amount_minor"
                        + "-discount_amount_minor+tax_amount_minor-refunded_amount_minor FROM seller_orders WHERE id=?",
                        Long.class, sellerOrderId);
                if (remaining > 0) {
                    refundSellerOrder(sellerOrderId, remaining, "ALLOCATION_FAILED", null, "allocation:" + sellerOrderId);
                }
                String before = jdbc.queryForObject("SELECT status FROM seller_orders WHERE id=? FOR UPDATE",
                        String.class, sellerOrderId);
                if (!"CANCELLED".equals(before)) {
                    jdbc.update("UPDATE seller_orders SET status='CANCELLED',updated_at=now() WHERE id=?", sellerOrderId);
                    jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status,reason) "
                            + "VALUES(?,?,'CANCELLED','Stock no longer available')", sellerOrderId, before);
                }
                continue;
            }
            for (Object[] r : e.getValue()) {
                jdbc.update("UPDATE inventory_reservations SET status='CONFIRMED',confirmed_at=now() WHERE id=?", r[0]);
                jdbc.update("UPDATE inventory_items SET quantity_on_hand=quantity_on_hand-?,updated_at=now() WHERE id=?",
                        r[2], r[1]);
                jdbc.update("INSERT INTO inventory_movements(inventory_item_id,movement_type,quantity_delta,reason,"
                        + "source_type,source_id) VALUES(?,'SALE',?,'Order fulfilment','SELLER_ORDER',?)", r[1],
                        -(Integer) r[2], sellerOrderId);
                touchedVariants.add((UUID) r[3]);
            }
        }
        for (UUID variantId : touchedVariants) {
            UUID productId = jdbc.query("SELECT product_id FROM product_variants WHERE id=?",
                    rs -> rs.next() ? rs.getObject(1, UUID.class) : null, variantId);
            if (productId != null) {
                inventory.refreshProductStock(productId);
            }
        }
    }

    private void redeemDiscounts(UUID orderId, UUID sessionId) {
        UUID userId = jdbc.queryForObject("SELECT customer_user_id FROM orders WHERE id=?", UUID.class, orderId);
        // Codes are stored upper-case; quotes made before codes were normalised may hold the typed form.
        for (Object[] row : jdbc.query("SELECT upper(btrim(ci.attributes_snapshot->>'code')) AS code,ci.shop_id,"
                + "sum(ci.discount_amount_minor) FROM checkout_items ci WHERE ci.checkout_session_id=? "
                + "AND btrim(ci.attributes_snapshot->>'code')<>'' GROUP BY 1,2", (rs, i) -> new Object[] {rs.getString(1),
                        rs.getObject(2, UUID.class), rs.getLong(3)}, sessionId)) {
            UUID codeId = jdbc.query("SELECT id FROM discount_codes WHERE shop_id=? AND code=?",
                    rs -> rs.next() ? rs.getObject(1, UUID.class) : null, row[1], row[0]);
            if (codeId != null) {
                jdbc.update("INSERT INTO discount_redemptions(discount_code_id,user_id,order_id,amount_minor,currency_code,"
                        + "funding_party) SELECT ?,?,?,?,currency_code,'SELLER' FROM orders WHERE id=? "
                        + "ON CONFLICT(discount_code_id,order_id) DO NOTHING", codeId, userId, orderId, row[2], orderId);
            }
        }
    }

    // ------------------------------------------------------------------ release and payout

    /**
     * Moves seller earnings SELLER.PENDING → SELLER.PAYABLE once the seller order was delivered
     * (or auto-confirmed after the market's maximum window from dispatch) and the market's hold
     * period has passed, then resolves and queues the payout. Each seller order is claimed with
     * SKIP LOCKED and released in its own transaction, so a failing row is retried alone.
     */
    public int releaseDueEarnings() {
        requiresNew.executeWithoutResult(status -> jdbc.update("UPDATE seller_orders so SET "
                + "funds_release_eligible_at=CASE WHEN so.delivered_at IS NOT NULL "
                + "THEN so.delivered_at+make_interval(days=>m.payout_hold_days) ELSE so.dispatched_at"
                + "+make_interval(days=>" + AUTO_CONFIRM_DAYS_SQL + "+m.payout_hold_days) END "
                + "FROM orders o JOIN marketplace_country_settings m ON m.country_id=o.market_country_id "
                + "WHERE o.id=so.order_id AND so.funds_released_at IS NULL "
                + "AND (so.delivered_at IS NOT NULL OR so.dispatched_at IS NOT NULL)"));
        // An open dispute keeps the earnings held until resolved: a buyer case linked to the seller
        // order, or a chargeback on the order's payment (PAY-P1-4), which holds every seller order
        // that payment funded.
        // A suspended or restricted seller's earnings stay held until reinstated, and an open return
        // request holds them like a case does (its refund comes out of them).
        String due = "funds_released_at IS NULL AND funds_release_eligible_at<=now() "
                + "AND status NOT IN ('PAYMENT_PENDING','CANCELLED') AND " + sellerPayable("seller_orders")
                + " AND NOT EXISTS(SELECT 1 FROM return_requests rr WHERE rr.seller_order_id=seller_orders.id "
                + "AND rr.status NOT IN " + OPEN_RETURN_EXCLUDED + ")"
                + " AND NOT EXISTS(SELECT 1 FROM marketplace_disputes d "
                + "WHERE d.status IN ('OPEN','NEEDS_RESPONSE','UNDER_REVIEW') AND (d.seller_order_id=seller_orders.id "
                + "OR (d.seller_order_id IS NULL AND d.payment_id IN (SELECT mp.id FROM marketplace_payments mp "
                + "WHERE mp.order_id=seller_orders.order_id))))";
        int released = 0;
        for (UUID sellerOrderId : jdbc.queryForList("SELECT id FROM seller_orders WHERE " + due
                + " ORDER BY funds_release_eligible_at LIMIT 100", UUID.class)) {
            if (runItem("release-earnings", sellerOrderId, () -> {
                if (!claim("SELECT id FROM seller_orders WHERE id=? AND " + due + " FOR UPDATE SKIP LOCKED",
                        sellerOrderId)) {
                    return false; // released meanwhile, or another instance holds it
                }
                releaseSellerOrder(sellerOrderId);
                return true;
            })) {
                released++;
            }
        }
        return released;
    }

    /** True when {@code sql} (a single-row FOR UPDATE [SKIP LOCKED] select) locked the row. */
    private boolean claim(String sql, UUID id) {
        return Boolean.TRUE.equals(jdbc.query(sql, (org.springframework.jdbc.core.ResultSetExtractor<Boolean>) rs -> rs.next(),
                id));
    }

    // ------------------------------------------------------------------ delivery confirmation

    /**
     * Settles a fully dispatched seller order as DELIVERED: on the buyer's confirmation
     * ({@code source} BUYER) or after the market's {@code auto_confirm_delivery_days} (AUTO).
     * Open shipments are closed with a tracking event. Returns false when the order is not in
     * {@link #DELIVERY_CONFIRMABLE}.
     */
    @Transactional
    public boolean markDelivered(UUID sellerOrderId, UUID actorUserId, String source) {
        Object[] so = jdbc.query("SELECT status,order_id,seller_id FROM seller_orders WHERE id=? FOR UPDATE",
                rs -> rs.next() ? new Object[] {rs.getString(1), rs.getObject(2, UUID.class), rs.getObject(3, UUID.class)}
                        : null, sellerOrderId);
        if (so == null || !DELIVERY_CONFIRMABLE.equals(so[0])) {
            return false;
        }
        boolean buyer = "BUYER".equals(source);
        String note = buyer ? "Receipt confirmed by the buyer" : "Delivery auto-confirmed";
        for (UUID shipmentId : jdbc.queryForList("SELECT id FROM shipments WHERE seller_order_id=? "
                + "AND status IN ('IN_TRANSIT','OUT_FOR_DELIVERY') FOR UPDATE", UUID.class, sellerOrderId)) {
            jdbc.update("UPDATE shipments SET status='DELIVERED',delivered_at=COALESCE(delivered_at,now()),"
                    + "updated_at=now() WHERE id=?", shipmentId);
            jdbc.update("INSERT INTO shipping_tracking_events(shipment_id,provider_key,provider_event_id,event_code,"
                    + "description,occurred_at) VALUES(?,'MANUAL',?,'DELIVERED',?,now()) "
                    + "ON CONFLICT(provider_key,provider_event_id) DO NOTHING", shipmentId,
                    "confirm-" + shipmentId, note);
        }
        jdbc.update("UPDATE seller_orders SET status='DELIVERED',delivered_at=COALESCE(delivered_at,now()),"
                + "updated_at=now() WHERE id=?", sellerOrderId);
        jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status,reason,actor_user_id) "
                + "VALUES(?,?,'DELIVERED',?,?)", sellerOrderId, so[0], note, actorUserId);
        refreshParentStatus((UUID) so[1]);
        for (UUID recipient : policy.sellerRecipients((UUID) so[2])) {
            support.notify(recipient, "MARKETPLACE_ORDER_UPDATE", "Order delivered",
                    buyer ? "The customer confirmed they received the order." : "Delivery was confirmed automatically.",
                    "SELLER_ORDER", sellerOrderId, "delivered:" + sellerOrderId + ":" + recipient);
        }
        if (!buyer) {
            UUID customer = jdbc.queryForObject("SELECT customer_user_id FROM orders WHERE id=?", UUID.class, so[1]);
            support.notify(customer, "MARKETPLACE_SHIPMENT_UPDATE", "Order marked delivered",
                    "We marked your order as delivered. You can now review it or request a return.", "SHOP_ORDER",
                    (UUID) so[1], "auto-delivered:" + sellerOrderId);
        }
        return true;
    }

    /** Dispatched seller orders past the market's auto-confirm window become DELIVERED. */
    public int autoConfirmDeliveries() {
        int confirmed = 0;
        for (UUID sellerOrderId : jdbc.queryForList("SELECT so.id FROM seller_orders so JOIN orders o ON o.id=so.order_id "
                + "JOIN marketplace_country_settings m ON m.country_id=o.market_country_id WHERE so.status=? "
                + "AND so.dispatched_at IS NOT NULL AND so.dispatched_at+make_interval(days=>" + AUTO_CONFIRM_DAYS_SQL
                + ")<=now() ORDER BY so.dispatched_at LIMIT 100", UUID.class, DELIVERY_CONFIRMABLE)) {
            if (runItem("auto-confirm-delivery", sellerOrderId, () -> markDelivered(sellerOrderId, null, "AUTO"))) {
                confirmed++;
            }
        }
        return confirmed;
    }

    /**
     * Why a seller order's earnings must stay held whatever its hold period says, or null: an open
     * chargeback on the order's payment ({@code EARNINGS_HELD_CHARGEBACK_OPEN}), an open buyer case
     * ({@code EARNINGS_HELD_CASE_OPEN}) or an open return request ({@code EARNINGS_HELD_RETURN_OPEN}).
     * The release job never releases such an order; an admin early release is refused with this code,
     * since releasing it would strand the chargeback hold or the refund outside the held earnings.
     */
    public String earningsHoldReason(UUID sellerOrderId) {
        String open = "d.status IN ('OPEN','NEEDS_RESPONSE','UNDER_REVIEW') AND (d.seller_order_id=so.id "
                + "OR (d.seller_order_id IS NULL AND d.payment_id IN (SELECT mp.id FROM marketplace_payments mp "
                + "WHERE mp.order_id=so.order_id)))";
        return jdbc.query("SELECT CASE WHEN EXISTS(SELECT 1 FROM marketplace_disputes d WHERE d.dispute_type='CHARGEBACK' "
                + "AND " + open + ") OR EXISTS(SELECT 1 FROM marketplace_chargeback_allocations ca "
                + "WHERE ca.seller_order_id=so.id AND ca.status='HELD') THEN 'EARNINGS_HELD_CHARGEBACK_OPEN' "
                + "WHEN EXISTS(SELECT 1 FROM marketplace_disputes d WHERE d.dispute_type<>'CHARGEBACK' AND " + open
                + ") THEN 'EARNINGS_HELD_CASE_OPEN' WHEN EXISTS(SELECT 1 FROM return_requests rr "
                + "WHERE rr.seller_order_id=so.id AND rr.status NOT IN " + OPEN_RETURN_EXCLUDED + ") "
                + "THEN 'EARNINGS_HELD_RETURN_OPEN' END FROM seller_orders so WHERE so.id=?",
                rs -> rs.next() ? rs.getString(1) : null, sellerOrderId);
    }

    /** Releases one seller order's held earnings now (also used by admins for early release). */
    @Transactional
    public void releaseSellerOrder(UUID sellerOrderId) {
        Object[] so = jdbc.query("SELECT so.order_id,so.seller_id,so.currency_code::text,so.funds_released_at "
                + "FROM seller_orders so WHERE so.id=? FOR UPDATE", rs -> rs.next() ? new Object[] {
                        rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3).trim(),
                        rs.getTimestamp(4)} : null, sellerOrderId);
        if (so == null) {
            throw notFound("SELLER_ORDER_NOT_FOUND");
        }
        if (so[3] != null) {
            return;
        }
        long pending = ledger.sellerOrderBalance(sellerOrderId, LedgerService.SELLER_PENDING);
        UUID paymentId = jdbc.query("SELECT id FROM marketplace_payments WHERE order_id=? AND status IN "
                + "('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') LIMIT 1", rs -> rs.next() ? rs.getObject(1, UUID.class)
                        : null, so[0]);
        if (pending > 0) {
            ledger.post("EARNINGS_RELEASE", "release-" + sellerOrderId, (UUID) so[0], sellerOrderId, paymentId,
                    (String) so[2], "Earnings released after hold",
                    List.of(Entry.seller(LedgerService.SELLER_PENDING, "DEBIT", (UUID) so[1], pending),
                            Entry.seller(LedgerService.SELLER_PAYABLE, "CREDIT", (UUID) so[1], pending)));
        }
        jdbc.update("UPDATE seller_orders SET funds_released_at=now(),"
                + "funds_release_eligible_at=COALESCE(funds_release_eligible_at,now()),updated_at=now() WHERE id=?",
                sellerOrderId);
        queuePayout(sellerOrderId);
    }

    /**
     * Resolves the seller's payout for a released seller order. A same-provider connected
     * account becomes a seller transfer, reserved in the ledger. Anything else — no verified
     * account, no active route, no approved settlement funding route, or a rail Diasporum has no
     * adapter for — becomes a visible BLOCKED payout; the money stays available and is retried by
     * {@link #retryBlockedPayouts()} when configuration changes. Funds never move implicitly.
     */
    @Transactional
    public void queuePayout(UUID sellerOrderId) {
        Object[] so = jdbc.query("SELECT so.order_id,so.seller_id,so.currency_code::text,so.seller_net_amount_minor,"
                + SELLER_GROSS_SQL + ",so.commission_amount_minor,COALESCE((SELECT sum(r.seller_share_minor) FROM marketplace_refunds r "
                + "WHERE r.seller_order_id=so.id AND r.status IN ('REQUESTED','PENDING','SUCCEEDED')),0),"
                + "ms.legal_country_id,so.status,so.refund_status," + CHARGEBACK_SHARE_SQL + " FROM seller_orders so "
                + "JOIN marketplace_sellers ms ON ms.id=so.seller_id WHERE so.id=? AND so.funds_released_at IS NOT NULL",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getString(3).trim(), rs.getLong(4), rs.getLong(5), rs.getLong(6), rs.getLong(7),
                        rs.getObject(8, UUID.class), rs.getString(9), rs.getString(10), rs.getLong(11)} : null,
                sellerOrderId);
        if (so == null || "CANCELLED".equals(so[8]) || "REFUNDED".equals(so[9])) {
            return;
        }
        Object[] payment = jdbc.query("SELECT id,provider_key,provider_account_id,provider_charge_id FROM "
                + "marketplace_payments WHERE order_id=? AND status IN ('SUCCEEDED','PARTIALLY_REFUNDED') LIMIT 1",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class),
                        rs.getString(4)} : null, so[0]);
        if (payment == null) {
            return;
        }
        boolean live = Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM seller_transfers WHERE "
                + "seller_order_id=? AND status<>'CANCELLED') OR EXISTS(SELECT 1 FROM marketplace_payouts p JOIN "
                + "marketplace_payout_items i ON i.payout_id=p.id WHERE i.seller_order_id=? AND p.status NOT IN "
                + "('BLOCKED','CANCELLED','FAILED'))", Boolean.class, sellerOrderId, sellerOrderId));
        if (live) {
            return;
        }
        UUID sellerId = (UUID) so[1];
        String currency = (String) so[2];
        long refundedShare = (Long) so[6];
        long chargebackShare = (Long) so[10];
        long due = (Long) so[3] - refundedShare - chargebackShare;
        if (due <= 0) {
            return;
        }
        // A suspended seller's payout waits as a visible BLOCKED payout; retryBlockedPayouts queues it
        // once the seller is reinstated.
        boolean sellerPayable = Boolean.TRUE.equals(jdbc.queryForObject("SELECT " + sellerPayable("so")
                + " FROM seller_orders so WHERE so.id=?", Boolean.class, sellerOrderId));
        PayoutResolution route = !sellerPayable ? PayoutResolution.blocked(SELLER_NOT_PAYABLE)
                : payment[2] == null
                ? PayoutResolution.blocked("PAYMENT_HAS_NO_COLLECTION_ROUTE")
                : payments.resolvePayout(new PayeeRef(PaymentsApi.PAYEE_MARKETPLACE_SELLER, sellerId, (UUID) so[7]),
                        (UUID) payment[2], currency, due);
        if (route.isConnectedAccountTransfer() && route.providerKey().equals(payment[1])) {
            // A receivable (negative available balance once this order's earnings are in) is netted
            // from this transfer first; what is netted stays in SELLER.PAYABLE and clears the debt. An
            // open chargeback's hold is such a debt: netting is how it is recovered, and a lost dispute
            // then reverses only what netting has not covered (settleChargeback), so it is charged once.
            ledger.lockSellerBalance(sellerId, currency);
            long available = ledger.sellerBalance(sellerId, LedgerService.SELLER_PAYABLE, currency);
            long netted = Math.min(due, Math.max(0, due - available));
            long transferAmount = due - netted;
            if (transferAmount <= 0) {
                log.info("Seller order {} earnings fully netted against seller {} receivable", sellerOrderId, sellerId);
                cancelBlockedOrderPayout(sellerOrderId);
                return;
            }
            UUID transferId = jdbc.query("INSERT INTO seller_transfers(seller_order_id,payment_id,seller_payment_account_id,"
                    + "payee_payout_account_id,transfer_group,source_charge_id,currency_code,gross_amount_minor,"
                    + "commission_amount_minor,adjustment_amount_minor,transfer_amount_minor,status,ledger_reserved) "
                    + "VALUES(?,?,?,?,?,?,?,?,?,?,?,'PENDING',true) ON CONFLICT(seller_order_id,payment_id) DO NOTHING "
                    + "RETURNING id", rs -> rs.next() ? rs.getObject(1, UUID.class) : null, sellerOrderId, payment[0],
                    route.sellerPaymentAccountId(), route.payeePayoutAccountId(), "order-" + so[0], payment[3], currency,
                    so[4], so[5], refundedShare + chargebackShare + netted, transferAmount);
            if (transferId != null) {
                ledger.post("PAYOUT_RESERVATION", "reserve-" + transferId, (UUID) so[0], sellerOrderId,
                        (UUID) payment[0], currency, "Reserved for seller transfer",
                        List.of(Entry.seller(LedgerService.SELLER_PAYABLE, "DEBIT", sellerId, transferAmount),
                                Entry.seller(LedgerService.SELLER_RESERVED, "CREDIT", sellerId, transferAmount)));
            } else {
                // This seller order already had a transfer that was cancelled (one transfer per seller
                // order and payment). Its earnings stay in SELLER.PAYABLE and the balance sweep pays them,
                // so a cancelled transfer can never strand them.
                log.info("Seller order {} already had a cancelled transfer; its earnings go to the balance sweep",
                        sellerOrderId);
            }
            cancelBlockedOrderPayout(sellerOrderId);
            return;
        }
        if (route.isManualPayout()) {
            queueManualPayout(sellerOrderId, sellerId, currency, due, route);
            return;
        }
        String reason = route.resolved() ? "PAYOUT_RAIL_NOT_IMPLEMENTED:" + route.providerKey() : route.blockedReason();
        UUID payoutId = jdbc.query("INSERT INTO marketplace_payouts(marketplace_seller_id,currency_code,amount_minor,"
                + "status,blocked_reason,idempotency_key,payee_payout_account_id,provider_key) "
                + "VALUES(?,?,?,'BLOCKED',?,?,?,?) ON CONFLICT(idempotency_key) DO UPDATE SET amount_minor=EXCLUDED.amount_minor,"
                + "blocked_reason=EXCLUDED.blocked_reason,payee_payout_account_id=EXCLUDED.payee_payout_account_id,"
                + "provider_key=EXCLUDED.provider_key,status='BLOCKED',updated_at=now() "
                + "WHERE marketplace_payouts.status IN ('BLOCKED','CANCELLED') RETURNING id",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, sellerId, currency, due, reason,
                "seller-order:" + sellerOrderId, route.payeePayoutAccountId(), route.providerKey());
        if (payoutId == null) {
            return; // an executed payout already exists for this seller order
        }
        jdbc.update("INSERT INTO marketplace_payout_items(payout_id,seller_order_id,amount_minor) VALUES(?,?,?) "
                + "ON CONFLICT (payout_id,seller_order_id) DO UPDATE SET amount_minor=EXCLUDED.amount_minor",
                payoutId, sellerOrderId, due);
        if (SELLER_NOT_PAYABLE.equals(reason)) {
            return; // nothing the seller can fix in their payout settings
        }
        for (UUID recipient : policy.sellerRecipients(sellerId)) {
            support.notify(recipient, "MARKETPLACE_ACCOUNT_ACTION_REQUIRED", "Payout on hold",
                    "Earnings are ready but cannot be paid out yet. Check your payout settings.", "SHOP", null,
                    "payout-blocked:" + sellerOrderId + ":" + recipient);
        }
    }

    /**
     * Manual payout rail: the seller order's earnings wait as an AWAITING_MANUAL_PAYMENT payout,
     * reserved in the ledger exactly like a transfer (DR SELLER.PAYABLE / CR SELLER.RESERVED), until
     * finance staff mark it paid (PAYOUT_COMPLETED) or failed (PAYOUT_RESERVATION_RELEASE) in
     * {@link ManualPayoutSettlementService}. A receivable is netted first, as for a transfer. A
     * BLOCKED payout for the order becomes this payout (same row, same idempotency key).
     */
    private void queueManualPayout(UUID sellerOrderId, UUID sellerId, String currency, long due,
            PayoutResolution route) {
        ledger.lockSellerBalance(sellerId, currency);
        long available = ledger.sellerBalance(sellerId, LedgerService.SELLER_PAYABLE, currency);
        long amount = due - Math.min(due, Math.max(0, due - available));
        if (amount <= 0) {
            log.info("Seller order {} earnings fully netted against seller {} receivable", sellerOrderId, sellerId);
            cancelBlockedOrderPayout(sellerOrderId);
            return;
        }
        UUID payoutId = jdbc.query("INSERT INTO marketplace_payouts(marketplace_seller_id,currency_code,amount_minor,"
                + "status,idempotency_key,payee_payout_account_id,payout_route_id,settlement_funding_route_id,provider_key) "
                + "VALUES(?,?,?,'AWAITING_MANUAL_PAYMENT',?,?,?,?,?) ON CONFLICT(idempotency_key) DO UPDATE SET "
                + "amount_minor=EXCLUDED.amount_minor,status='AWAITING_MANUAL_PAYMENT',blocked_reason=NULL,"
                + "payee_payout_account_id=EXCLUDED.payee_payout_account_id,payout_route_id=EXCLUDED.payout_route_id,"
                + "settlement_funding_route_id=EXCLUDED.settlement_funding_route_id,provider_key=EXCLUDED.provider_key,"
                + "updated_at=now() WHERE marketplace_payouts.status IN ('BLOCKED','CANCELLED') RETURNING id",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, sellerId, currency, amount,
                "seller-order:" + sellerOrderId, route.payeePayoutAccountId(), route.payoutRouteId(),
                route.fundingRouteId(), route.providerKey());
        if (payoutId == null) {
            return; // this seller order already has a payout that was sent, paid or failed
        }
        jdbc.update("INSERT INTO marketplace_payout_items(payout_id,seller_order_id,amount_minor) VALUES(?,?,?) "
                + "ON CONFLICT (payout_id,seller_order_id) DO UPDATE SET amount_minor=EXCLUDED.amount_minor",
                payoutId, sellerOrderId, amount);
        ledger.postForPayout("PAYOUT_RESERVATION", "reserve-payout-" + payoutId, payoutId, currency,
                "Reserved for manual payout", List.of(Entry.seller(LedgerService.SELLER_PAYABLE, "DEBIT", sellerId, amount),
                        Entry.seller(LedgerService.SELLER_RESERVED, "CREDIT", sellerId, amount)));
    }

    /**
     * The seller order's BLOCKED payout is settled another way (a transfer, netting, or the balance
     * sweep): it is cancelled so it no longer earmarks the balance or gets retried.
     */
    private void cancelBlockedOrderPayout(UUID sellerOrderId) {
        jdbc.update("UPDATE marketplace_payouts SET status='CANCELLED',updated_at=now() WHERE status='BLOCKED' "
                + "AND idempotency_key=?", "seller-order:" + sellerOrderId);
    }

    /** Re-resolves BLOCKED payouts (e.g. after a seller verified an account or an admin enabled a route). */
    public int retryBlockedPayouts() {
        List<UUID> sellerOrders = jdbc.queryForList("SELECT i.seller_order_id FROM marketplace_payouts p "
                + "JOIN marketplace_payout_items i ON i.payout_id=p.id WHERE p.status='BLOCKED' "
                + "ORDER BY p.updated_at LIMIT 100", UUID.class);
        for (UUID sellerOrderId : sellerOrders) {
            runItem("retry-blocked-payout", sellerOrderId, () -> {
                if (!claim("SELECT id FROM seller_orders WHERE id=? FOR UPDATE SKIP LOCKED", sellerOrderId)) {
                    return false;
                }
                queuePayout(sellerOrderId);
                return true;
            });
        }
        return sellerOrders.size();
    }

    /**
     * A payment settled for an order that is no longer awaiting it. The whole payment goes back
     * to the buyer under a deterministic provider idempotency key, so a retried webhook or job
     * can never refund twice.
     */
    private void refundLatePayment(UUID paymentId, UUID orderId, long amount, String currency, String orderStatus) {
        String key = "late-payment:" + paymentId;
        if (jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM marketplace_refunds WHERE idempotency_key=?)", Boolean.class,
                key)) {
            return;
        }
        log.warn("Payment {} settled for order {} in status {}; refunding in full", paymentId, orderId, orderStatus);
        UUID refundId = UUID.randomUUID();
        jdbc.update("INSERT INTO marketplace_refunds(id,payment_id,currency_code,amount_minor,reason,status,"
                + "transfer_reversal_status,idempotency_key,commission_reversal_minor) "
                + "VALUES(?,?,?,?,?,'REQUESTED','NOT_REQUIRED',?,0)", refundId, paymentId, currency, amount,
                "LATE_PAYMENT_ON_" + orderStatus, key);
        String paymentIntent = jdbc.queryForObject("SELECT provider_payment_intent_id FROM marketplace_payments WHERE id=?",
                String.class, paymentId);
        PaymentProvider collector = providers.forPayment(paymentId);
        if (collector != null && !collector.refundsAtProvider()) {
            // No refund API (ArifPay): the whole payment is owed back and waits for finance staff.
            jdbc.update("UPDATE marketplace_refunds SET settlement_mode='MANUAL',status='PENDING',processed_at=now(),"
                    + "updated_at=now() WHERE id=?", refundId);
            jdbc.update("UPDATE marketplace_payments SET status='REFUNDED',updated_at=now() WHERE id=?", paymentId);
            ledger.post("LATE_PAYMENT_REFUND", "refund-" + refundId, orderId, null, paymentId, currency,
                    "Refund owed for payment settled after order " + orderStatus,
                    List.of(Entry.debit(CLEARING, amount), Entry.credit(REFUNDS_PAYABLE, amount)));
            UUID customer = jdbc.queryForObject("SELECT customer_user_id FROM orders WHERE id=?", UUID.class, orderId);
            support.notify(customer, "MARKETPLACE_ORDER_UPDATE", "Refund being processed",
                    "Your payment arrived after the order was closed, so we're sending it back to you. "
                            + "It can take a few working days to reach you.", "SHOP_ORDER", orderId,
                    "late-payment-refund:" + paymentId);
            return;
        }
        PaymentProvider paymentProvider = providers.availableForPayment(paymentId);
        if (paymentProvider == null) {
            jdbc.update("UPDATE marketplace_refunds SET status='FAILED',failure_code='PROVIDER_UNAVAILABLE',updated_at=now() "
                    + "WHERE id=?", refundId);
            return; // stays visible to admins via the FAILED refund + settled payment on a cancelled order
        }
        RefundResult result = sendRefund(paymentProvider, "refund-" + key, paymentIntent, amount, currency, "duplicate");
        boolean uncertain = uncertain(result);
        boolean ok = "SUCCEEDED".equals(result.status()) || "PENDING".equals(result.status()) || uncertain;
        jdbc.update("UPDATE marketplace_refunds SET provider_refund_id=?,status=?,failure_code=?,processed_at=now(),"
                + "updated_at=now() WHERE id=?", result.providerRefundId(),
                uncertain ? "PENDING" : ok ? result.status() : "FAILED", result.failureCode(), refundId);
        if (!ok) {
            return;
        }
        recordRefundTransaction(paymentId, result, amount, currency);
        jdbc.update("UPDATE marketplace_payments SET status='REFUNDED',updated_at=now() WHERE id=?", paymentId);
        ledger.post("LATE_PAYMENT_REFUND", "refund-" + refundId, orderId, null, paymentId, currency,
                "Refund of payment settled after order " + orderStatus,
                List.of(Entry.debit(CLEARING, amount), Entry.credit(CASH, amount)));
        UUID customer = jdbc.queryForObject("SELECT customer_user_id FROM orders WHERE id=?", UUID.class, orderId);
        support.notify(customer, "MARKETPLACE_ORDER_UPDATE", "Payment refunded",
                "Your payment arrived after the order was cancelled, so it has been refunded.", "SHOP_ORDER", orderId,
                "late-payment-refund:" + paymentId);
    }

    /** Verified failure/expiry: releases reservations and marks the order PAYMENT_FAILED. */
    @Transactional
    public void finalizeFailed(UUID paymentId, String failureCode, String failureMessage) {
        lockOrderOfPayment(paymentId);
        Object[] payment = jdbc.query("SELECT order_id,status FROM marketplace_payments WHERE id=? FOR UPDATE",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getString(2)} : null, paymentId);
        if (payment == null || SETTLED.contains((String) payment[1]) || "FAILED".equals(payment[1])
                || "CANCELLED".equals(payment[1])) {
            return;
        }
        UUID orderId = (UUID) payment[0];
        jdbc.update("UPDATE marketplace_payments SET status='FAILED',failure_code=?,failure_message=?,updated_at=now() "
                + "WHERE id=?", failureCode, failureMessage, paymentId);
        jdbc.update("UPDATE marketplace_payment_transactions SET status='FAILED' WHERE payment_id=? "
                + "AND transaction_type='AUTHORIZATION' AND status='PENDING'", paymentId);
        UUID sessionId = jdbc.queryForObject("SELECT checkout_session_id FROM orders WHERE id=?", UUID.class, orderId);
        releaseReservations(sessionId);
        if (jdbc.update("UPDATE orders SET status='PAYMENT_FAILED',updated_at=now() WHERE id=? AND status='PAYMENT_PENDING'",
                orderId) > 0) {
            jdbc.update("INSERT INTO order_status_history(order_id,from_status,to_status,reason) "
                    + "VALUES(?,'PAYMENT_PENDING','PAYMENT_FAILED',?)", orderId, failureCode);
        }
        for (UUID sellerOrderId : jdbc.queryForList("UPDATE seller_orders SET status='CANCELLED',updated_at=now() "
                + "WHERE order_id=? AND status='PAYMENT_PENDING' RETURNING id", UUID.class, orderId)) {
            jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status,reason) "
                    + "VALUES(?,'PAYMENT_PENDING','CANCELLED','Payment failed')", sellerOrderId);
        }
        jdbc.update("UPDATE checkout_sessions SET status='PAYMENT_FAILED',updated_at=now() WHERE id=?", sessionId);
        UUID customer = jdbc.queryForObject("SELECT customer_user_id FROM orders WHERE id=?", UUID.class, orderId);
        support.notify(customer, "MARKETPLACE_ORDER_UPDATE", "Payment failed",
                "Payment for your order did not complete.", "SHOP_ORDER", orderId, "order-payment-failed:" + orderId);
    }

    /** Locks the parent order of a payment (the first lock of every payment transition). */
    private void lockOrderOfPayment(UUID paymentId) {
        UUID orderId = jdbc.query("SELECT order_id FROM marketplace_payments WHERE id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, paymentId);
        if (orderId != null) {
            jdbc.queryForList("SELECT id FROM orders WHERE id=? FOR UPDATE", UUID.class, orderId);
        }
    }

    /** Releases every ACTIVE reservation of a session (payment failure, expiry, cancel). */
    public void releaseReservations(UUID checkoutSessionId) {
        jdbc.update("UPDATE inventory_reservations SET status='RELEASED',released_at=now() WHERE checkout_session_id=? "
                + "AND status='ACTIVE'", checkoutSessionId);
    }

    /**
     * Expires reservations whose TTL passed and marks their session EXPIRED when unpaid. The
     * reservation release commits first and on its own, so stock is never held hostage by a
     * provider outage; each pending payment is then checked with the provider outside any
     * transaction and finalized in its own.
     */
    public int expireStaleSessions() {
        List<UUID> expired = requiresNew.execute(status -> jdbc.queryForList("UPDATE inventory_reservations "
                + "SET status='EXPIRED' WHERE status='ACTIVE' AND expires_at<now() RETURNING checkout_session_id",
                UUID.class));
        for (UUID sessionId : new java.util.LinkedHashSet<>(expired == null ? List.<UUID>of() : expired)) {
            try {
                expireSession(sessionId);
            } catch (RuntimeException e) {
                log.warn("Marketplace job expire-session failed for {}: {}", sessionId, e.toString());
            }
        }
        jdbc.update("UPDATE checkout_sessions SET status='EXPIRED',updated_at=now() WHERE status IN ('OPEN','QUOTED') "
                + "AND expires_at<now()");
        return expired == null ? 0 : expired.size();
    }

    private void expireSession(UUID sessionId) {
        String status = jdbc.queryForObject("SELECT status FROM checkout_sessions WHERE id=?", String.class, sessionId);
        if ("PAYMENT_PENDING".equals(status)) {
            // Ask the provider before failing the order; a late success still finalizes.
            Object[] pay = jdbc.query("SELECT mp.id,COALESCE(mp.provider_checkout_id,mp.provider_payment_intent_id),"
                    + "(mp.checkout_requested_at IS NOT NULL AND mp.checkout_requested_at>now()-interval '"
                    + CheckoutService.CHECKOUT_CLAIM_SECONDS + " seconds') "
                    + "FROM marketplace_payments mp JOIN orders o ON o.id=mp.order_id "
                    + "WHERE o.checkout_session_id=? ORDER BY mp.created_at DESC LIMIT 1",
                    rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3)}
                            : null, sessionId);
            if (pay != null && pay[1] == null) {
                // The provider checkout was never created (PAY-P2-4), so no buyer holds a payment link:
                // fail the order and free its stock, unless a creation is in flight right now.
                if (!(Boolean) pay[2]) {
                    requiresNew.executeWithoutResult(s -> finalizeFailed((UUID) pay[0], "CHECKOUT_NOT_CREATED",
                            "The payment page could not be opened in time."));
                }
                return;
            }
            PaymentProvider collector = pay == null ? null : providers.availableForPayment((UUID) pay[0]);
            if (collector != null && pay[1] != null) {
                CheckoutStatus state = collector.retrieveHostedCheckout((String) pay[1]);
                if ("PAID".equals(state.status())) {
                    requiresNew.executeWithoutResult(s -> finalizePaid((UUID) pay[0], state));
                } else if ("EXPIRED".equals(state.status()) || "FAILED".equals(state.status())) {
                    requiresNew.executeWithoutResult(s -> finalizeFailed((UUID) pay[0], state.failureCode(),
                            state.failureMessage()));
                } else if (!collector.reportsCheckoutExpiry()) {
                    // A provider that never reports its own expiry (ArifPay): the page outlived its
                    // expiry and the hold its grace, so the order fails here and frees the stock. A
                    // payment that still lands later is refunded in full (refundLatePayment).
                    requiresNew.executeWithoutResult(s -> finalizeFailed((UUID) pay[0], "CHECKOUT_EXPIRED",
                            "The payment page expired."));
                }
                return; // still OPEN at the provider: keep the order pending; only its hold has lapsed
            }
        }
        jdbc.update("UPDATE checkout_sessions SET status='EXPIRED',updated_at=now() WHERE id=? AND status IN "
                + "('OPEN','QUOTED')", sessionId);
    }

    // ------------------------------------------------------------------ provider fees

    /**
     * Records the provider's processing fee for settled payments (PAY-P2-9). The provider is asked
     * outside any transaction; each fee is written in its own. Every fee is kept as a
     * PROCESSING_FEE payment transaction with its own currency and exchange rate; it is posted to
     * the ledger (PROVIDER_FEE) only when it is in the payment's currency, because this ledger
     * books no FX conversion. The platform bears processing fees, including on refunded payments:
     * providers keep the original fee when a payment is refunded.
     *
     * @return number of fees recorded
     */
    public int recordProcessingFees() {
        List<Object[]> due = jdbc.query("SELECT mp.id,mp.provider_key,mp.provider_charge_id,mp.currency_code::text,"
                + "o.id FROM marketplace_payments mp JOIN orders o ON o.id=mp.order_id "
                + "WHERE mp.status IN ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') AND mp.provider_charge_id IS NOT NULL "
                + "AND mp.paid_at>now()-interval '30 days' AND NOT EXISTS (SELECT 1 FROM marketplace_payment_transactions t "
                + "WHERE t.payment_id=mp.id AND t.transaction_type='PROCESSING_FEE') ORDER BY mp.paid_at LIMIT 100",
                (rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        rs.getString(4).trim(), rs.getObject(5, UUID.class)});
        int recorded = 0;
        for (Object[] p : due) {
            UUID paymentId = (UUID) p[0];
            PaymentProvider provider = providers.availableForPayment(paymentId);
            if (provider == null) {
                continue;
            }
            PaymentProvider.ProcessingFee fee;
            try {
                fee = provider.processingFee((String) p[2]).orElse(null);
            } catch (RuntimeException e) {
                log.warn("Processing fee lookup failed for marketplace payment {}: {}", paymentId, e.toString());
                continue;
            }
            if (fee == null) {
                continue; // not booked by the provider yet; asked again on the next run
            }
            Boolean inserted = requiresNew.execute(s -> {
                Map<String, Object> meta = new java.util.LinkedHashMap<>();
                meta.put("paymentCurrency", p[3]);
                if (fee.exchangeRate() != null) {
                    meta.put("exchangeRate", fee.exchangeRate().toPlainString());
                }
                int n = jdbc.update("INSERT INTO marketplace_payment_transactions(payment_id,transaction_type,"
                        + "provider_key,provider_transaction_id,provider_balance_transaction_id,amount_minor,currency_code,"
                        + "status,metadata) VALUES(?,'PROCESSING_FEE',?,?,?,?,?,'SUCCEEDED',?::jsonb) "
                        + "ON CONFLICT (provider_key,provider_transaction_id) DO NOTHING", paymentId, p[1],
                        "fee:" + fee.providerReference(), fee.providerReference(), fee.amountMinor(), fee.currency(),
                        ShopSupport.json(meta));
                if (n == 1 && fee.amountMinor() > 0 && fee.currency().equals(p[3])) {
                    ledger.post("PROVIDER_FEE", "provider-fee-" + paymentId, (UUID) p[4], null, paymentId,
                            fee.currency(), "Payment provider processing fee",
                            List.of(Entry.debit(PROVIDER_FEES, fee.amountMinor()), Entry.credit(CASH, fee.amountMinor())));
                }
                return n == 1;
            });
            if (Boolean.TRUE.equals(inserted)) {
                recorded++;
            }
        }
        return recorded;
    }

    // ------------------------------------------------------------------ refunds

    /**
     * Refunds a seller order (full or partial) through the provider. Idempotent per
     * {@code logicalKey}: a repeated call with the same key returns the original refund and
     * reuses the same provider idempotency key, so a retry can never refund twice.
     *
     * <p>Commission is given back pro rata (cumulatively exact: a full refund returns exactly
     * the full commission). The seller bears the rest: if the seller transfer has not been sent
     * it is reduced or cancelled; if it was sent, the seller share is reversed from it.
     *
     * @return the refund id
     */
    @Transactional
    public UUID refundSellerOrder(UUID sellerOrderId, long amountMinor, String reason, UUID requestedBy,
            String logicalKey) {
        Objects.requireNonNull(logicalKey, "logicalKey");
        Object[] so = jdbc.query("SELECT so.order_id,so.seller_id,so.currency_code::text,"
                + "so.subtotal_amount_minor+so.shipping_amount_minor-so.discount_amount_minor+so.tax_amount_minor AS gross,"
                + "so.commission_amount_minor,so.status,so.funds_released_at IS NOT NULL," + PLATFORM_TAX_SQL
                + " FROM seller_orders so WHERE so.id=? FOR UPDATE",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                        rs.getString(3).trim(), rs.getLong(4), rs.getLong(5), rs.getString(6), rs.getBoolean(7),
                        rs.getLong(8)} : null, sellerOrderId);
        if (so == null) {
            throw notFound("SELLER_ORDER_NOT_FOUND");
        }
        UUID existing = jdbc.query("SELECT id FROM marketplace_refunds WHERE idempotency_key=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, logicalKey);
        if (existing != null) {
            return existing;
        }
        UUID orderId = (UUID) so[0];
        UUID sellerId = (UUID) so[1];
        String currency = (String) so[2];
        long gross = (Long) so[3];
        long commission = (Long) so[4];
        long alreadyRefunded = jdbc.queryForObject("SELECT COALESCE(sum(amount_minor),0) FROM marketplace_refunds "
                + "WHERE seller_order_id=? AND status IN ('REQUESTED','PENDING','SUCCEEDED')", Long.class, sellerOrderId);
        if (amountMinor <= 0 || alreadyRefunded + amountMinor > gross) {
            throw conflict("REFUND_EXCEEDS_REMAINING");
        }
        Object[] payment = jdbc.query("SELECT id,provider_payment_intent_id,amount_minor FROM marketplace_payments "
                + "WHERE order_id=? AND status IN ('SUCCEEDED','PARTIALLY_REFUNDED') ORDER BY created_at DESC LIMIT 1",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getLong(3)} : null,
                orderId);
        if (payment == null) {
            throw conflict("ORDER_NOT_PAID");
        }
        UUID paymentId = (UUID) payment[0];
        if (Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM marketplace_disputes WHERE payment_id=? "
                + "AND dispute_type='CHARGEBACK' AND status IN ('OPEN','NEEDS_RESPONSE','UNDER_REVIEW','LOST'))",
                Boolean.class, paymentId))) {
            // The card network already returns (or decides on) this money; a refund would pay it twice.
            throw conflict("PAYMENT_DISPUTED");
        }
        long commissionShare = commissionShare(commission, gross, alreadyRefunded, amountMinor);
        // A platform-liable tax is given back pro rata from PLATFORM.TAX_PAYABLE, never from the seller
        // (cumulatively exact like the commission: a full refund returns exactly the whole tax).
        long taxShare = Math.min(amountMinor - commissionShare, commissionShare((Long) so[7], gross, alreadyRefunded,
                amountMinor));
        long sellerShare = amountMinor - commissionShare - taxShare;

        UUID refundId = UUID.randomUUID();
        jdbc.update("INSERT INTO marketplace_refunds(id,payment_id,seller_order_id,currency_code,amount_minor,reason,status,"
                + "transfer_reversal_status,requested_by_user_id,idempotency_key,commission_reversal_minor,seller_share_minor,"
                + "tax_share_minor) VALUES(?,?,?,?,?,?,'REQUESTED','PENDING',?,?,?,?,?)", refundId, paymentId, sellerOrderId,
                currency, amountMinor, reason, requestedBy, logicalKey, commissionShare, sellerShare, taxShare);
        PaymentProvider collector = providers.forPayment(paymentId);
        // A provider without a refund API (ArifPay): the refund is owed and waits for finance staff to
        // send it by hand (ManualRefundService); nothing is sent to the provider.
        boolean manual = collector != null && !collector.refundsAtProvider();
        RefundResult result;
        if (manual) {
            jdbc.update("UPDATE marketplace_refunds SET settlement_mode='MANUAL' WHERE id=?", refundId);
            result = new RefundResult(null, "PENDING", null);
        } else {
            PaymentProvider paymentProvider = providers.availableForPayment(paymentId);
            if (paymentProvider == null) {
                throw conflict("PAYMENT_PROVIDER_UNAVAILABLE"); // rolls back the REQUESTED row; nothing was sent
            }
            if (amountMinor % paymentProvider.amountQuantum(currency) != 0) {
                // KWD in whole 10 fils, for example: the provider could not refund this amount exactly.
                throw badRequest(com.diasporum.backend.payments.stripe.StripeAmounts.PRECISION_NOT_SUPPORTED);
            }
            result = sendRefund(paymentProvider, "refund-" + logicalKey, (String) payment[1], amountMinor,
                    currency, "requested_by_customer");
        }
        boolean uncertain = !manual && uncertain(result);
        if (!"SUCCEEDED".equals(result.status()) && !"PENDING".equals(result.status()) && !uncertain) {
            // Definite provider rejection: nothing moved. Roll back so the caller can retry/decide.
            throw conflict("REFUND_FAILED:" + (result.failureCode() == null ? "PROVIDER" : result.failureCode()));
        }
        // An uncertain outcome (409/429/5xx/timeout) may still be executed by the provider: it is
        // booked as PENDING without a provider id and resent with the same key by
        // retryUncertainRefunds() until the provider gives a definite answer.
        jdbc.update("UPDATE marketplace_refunds SET provider_refund_id=?,status=?,failure_code=?,processed_at=now(),"
                + "updated_at=now() WHERE id=?", result.providerRefundId(), uncertain ? "PENDING" : result.status(),
                uncertain ? result.failureCode() : null, refundId);
        recordRefundTransaction(paymentId, result, amountMinor, currency);
        // Before release the seller share comes out of held earnings; after release, out of the
        // available balance (which may go negative = receivable, recovered by transfer reversal below).
        String sellerAccount = (Boolean) so[6] ? LedgerService.SELLER_PAYABLE : LedgerService.SELLER_PENDING;
        // A manual refund has not left the platform's account yet: it is owed (REFUNDS_PAYABLE) until
        // staff send it, when ManualRefundService moves it out of PLATFORM.CASH.
        ledger.post("REFUND", "refund-" + refundId, orderId, sellerOrderId, paymentId, currency, "Refund " + refundId,
                List.of(Entry.seller(sellerAccount, "DEBIT", sellerId, sellerShare), Entry.debit(COMMISSION, commissionShare),
                        Entry.debit(TAX_PAYABLE, taxShare), Entry.credit(manual ? REFUNDS_PAYABLE : CASH, amountMinor)));

        Reversal reversal = applySellerShareToTransfer(refundId.toString(), "refund-" + refundId,
                "refund " + refundId, logicalKey, sellerOrderId, paymentId, sellerId, orderId, currency, sellerShare,
                sellerShare);
        jdbc.update("UPDATE marketplace_refunds SET transfer_reversal_status=?,transfer_reversal_amount_minor=?,"
                + "updated_at=now() WHERE id=?", reversal.status(), reversal.amountOrNull(), refundId);

        long totalRefunded = alreadyRefunded + amountMinor;
        String refundStatus = totalRefunded >= gross ? "REFUNDED" : "PARTIALLY_REFUNDED";
        jdbc.update("UPDATE seller_orders SET refunded_amount_minor=?,refund_status=?,updated_at=now() WHERE id=?",
                totalRefunded, refundStatus, sellerOrderId);
        // The refund state lives in refund_status; the fulfilment status is left alone, so a partly
        // refunded order can still be shipped. Only a full refund of an order nothing of which was
        // dispatched ends it: there is nothing left to fulfil.
        String fromStatus = (String) so[5];
        if ("REFUNDED".equals(refundStatus) && NOT_YET_SHIPPED.contains(fromStatus)
                && !Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM shipments WHERE "
                        + "seller_order_id=? AND status NOT IN " + FulfilmentService.NOT_DISPATCHED + ")", Boolean.class,
                        sellerOrderId))) {
            jdbc.update("UPDATE shipments SET status='CANCELLED',updated_at=now() WHERE seller_order_id=? "
                    + "AND status='LABEL_PENDING'", sellerOrderId);
            jdbc.update("UPDATE seller_orders SET status='CANCELLED',updated_at=now() WHERE id=?", sellerOrderId);
            jdbc.update("INSERT INTO seller_order_status_history(seller_order_id,from_status,to_status,reason,actor_user_id) "
                    + "VALUES(?,?,'CANCELLED',?,?)", sellerOrderId, fromStatus, reason, requestedBy);
        }
        refreshPaymentRefundStatus(paymentId);
        refreshParentStatus(orderId);
        UUID customer = jdbc.queryForObject("SELECT customer_user_id FROM orders WHERE id=?", UUID.class, orderId);
        if (manual) {
            support.notify(customer, "MARKETPLACE_ORDER_UPDATE", "Refund being processed",
                    "We're sending your refund. It can take a few working days to reach you.", "SHOP_ORDER", orderId,
                    "refund:" + refundId);
        } else {
            support.notify(customer, "MARKETPLACE_ORDER_UPDATE", "Refund processed",
                    "A refund was processed for your order.", "SHOP_ORDER", orderId, "refund:" + refundId);
        }
        return refundId;
    }

    /** Cumulative pro-rata commission give-back; the total over all refunds never exceeds commission. */
    static long commissionShare(long commission, long gross, long alreadyRefunded, long amount) {
        if (gross <= 0 || commission <= 0) {
            return 0;
        }
        long after = Math.multiplyExact(commission, alreadyRefunded + amount) / gross;
        long before = Math.multiplyExact(commission, alreadyRefunded) / gross;
        return Math.min(amount, after - before);
    }

    /**
     * A transfer without a provider id that was already attempted under its current key and not
     * definitely rejected: the provider may have executed it (the answer was lost, a 5xx, an
     * idempotency_error). Until a resend under the same key says what happened it counts as sent.
     */
    private static boolean mayHaveBeenSent(String status, int attempts, String failureCode) {
        return attempts > 0 && !("FAILED".equals(status) && failureCode != null
                && !UNKNOWN_OUTCOME.contains(failureCode));
    }

    /**
     * Reduces/cancels an unsent transfer, or reverses the seller share from a sent one. A transfer
     * whose attempt may have been executed is left alone: its seller share stays owed by the seller.
     * Earnings still waiting for finance on the manual rail are reduced like an unsent transfer.
     *
     * @param ref ledger key suffix of the reversal ({@code reversal-<ref>})
     * @param cause reservation-release cause for a reduced unsent transfer or manual payout
     * @param label human description ("refund …", "chargeback …")
     * @param maxReversal most that may be reversed from a sent transfer (a lost chargeback reverses only
     *     what netting has not already recovered)
     * @return the reversal: NOT_REQUIRED, SUCCEEDED, PENDING (outcome unknown; resent by
     *     {@link #retryUncertainReversals()} with the same key and amount) or FAILED (the seller then
     *     has a receivable), with the amount sent to the provider (0 when nothing was sent)
     */
    private Reversal applySellerShareToTransfer(String ref, String cause, String label, String logicalKey,
            UUID sellerOrderId, UUID paymentId, UUID sellerId, UUID orderId, String currency, long sellerShare,
            long maxReversal) {
        Object[] transfer = jdbc.query("SELECT id,transfer_amount_minor,reversed_amount_minor,provider_transfer_id,status,"
                + "adjustment_amount_minor,ledger_reserved,attempt_count,failure_code FROM seller_transfers "
                + "WHERE seller_order_id=? AND payment_id=? FOR UPDATE", rs -> rs.next() ? new Object[] {
                        rs.getObject(1, UUID.class), rs.getLong(2), rs.getLong(3), rs.getString(4), rs.getString(5),
                        rs.getLong(6), rs.getBoolean(7), rs.getInt(8), rs.getString(9)} : null, sellerOrderId, paymentId);
        String reversalStatus = "NOT_REQUIRED";
        long reversalAmount = 0;
        if ((transfer == null || "CANCELLED".equals(transfer[4])) && sellerShare > 0) {
            // No live transfer (one seller order never has both): the earnings may be waiting for finance.
            reduceAwaitingManualPayout(sellerOrderId, cause, sellerId, currency, sellerShare);
        }
        if (transfer != null && sellerShare > 0) {
            UUID transferId = (UUID) transfer[0];
            long transferAmount = (Long) transfer[1];
            long reversed = (Long) transfer[2];
            String providerTransferId = (String) transfer[3];
            String status = (String) transfer[4];
            if (providerTransferId == null && Set.of("PENDING", "FAILED").contains(status)
                    && mayHaveBeenSent(status, (Integer) transfer[7], (String) transfer[8])) {
                // The provider may already have made this transfer, so it is never re-amounted: the retry must
                // resend the very same request under the same key (a different amount is refused as an
                // idempotency_error; a new key could pay twice). The seller share already left SELLER.PAYABLE
                // (the refund, or the chargeback hold), so it stays the seller's receivable, netted from later
                // payouts. FAILED lists it for admins, like a reversal that could not be made.
                log.warn("Transfer {} outcome unknown; {} of {} stays a receivable of seller {}", transferId,
                        sellerShare, label, sellerId);
                reversalStatus = "FAILED";
            } else if (providerTransferId == null && Set.of("PENDING", "FAILED").contains(status)) {
                long newAmount = Math.max(0, transferAmount - sellerShare);
                long adjustment = (Long) transfer[5] + (transferAmount - newAmount);
                jdbc.update("UPDATE seller_transfers SET transfer_amount_minor=?,adjustment_amount_minor=?,"
                        + "status=CASE WHEN ?=0 THEN 'CANCELLED' ELSE status END,"
                        + "cancelled_at=CASE WHEN ?=0 THEN now() END,updated_at=now() WHERE id=?",
                        newAmount, adjustment, newAmount, newAmount, transferId);
                if ((Boolean) transfer[6]) {
                    releaseReservation(transferId, cause, orderId, sellerOrderId, paymentId, sellerId,
                            currency, transferAmount - newAmount);
                }
            } else if (providerTransferId != null && !"CANCELLED".equals(status)) {
                long reversal = Math.min(Math.min(sellerShare, maxReversal), transferAmount - reversed);
                PaymentProvider collector = reversal > 0 ? providers.availableForPayment(paymentId) : null;
                if (collector != null) {
                    // Only what the provider can represent is reversed (KWD: whole 10 fils); the rest
                    // stays a receivable that later payouts net off.
                    reversal -= Math.floorMod(reversal, collector.amountQuantum(currency));
                }
                if (reversal > 0) {
                    reversalStatus = collector == null ? "FAILED" : sendReversal(collector, "reversal-" + logicalKey,
                            transferId, providerTransferId, reversal, ref, label, orderId, sellerOrderId, paymentId,
                            sellerId, currency);
                    reversalAmount = collector == null ? 0 : reversal;
                }
            }
        }
        return new Reversal(reversalStatus, reversalAmount);
    }

    /**
     * Manual rail: a seller order's earnings waiting for finance (AWAITING_MANUAL_PAYMENT) are treated
     * like an unsent transfer. The payout drops by the seller share, or is cancelled when nothing is left,
     * and that part of its reservation goes back to SELLER.PAYABLE (where the refund or chargeback hold
     * took the share from), so finance can only pay what is still due. A payout already marked paid is
     * not touched: the share is then the seller's receivable, netted from later payouts.
     */
    private void reduceAwaitingManualPayout(UUID sellerOrderId, String cause, UUID sellerId, String currency,
            long sellerShare) {
        Object[] payout = jdbc.query("SELECT id,amount_minor FROM marketplace_payouts WHERE idempotency_key=? "
                + "AND payout_type='SELLER_ORDER' AND status='AWAITING_MANUAL_PAYMENT' FOR UPDATE",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getLong(2)} : null,
                "seller-order:" + sellerOrderId);
        if (payout == null) {
            return;
        }
        UUID payoutId = (UUID) payout[0];
        long amount = (Long) payout[1];
        long newAmount = Math.max(0, amount - sellerShare);
        if (newAmount == 0) {
            jdbc.update("UPDATE marketplace_payouts SET status='CANCELLED',updated_at=now() WHERE id=?", payoutId);
        } else {
            jdbc.update("UPDATE marketplace_payouts SET amount_minor=?,updated_at=now() WHERE id=?", newAmount, payoutId);
            jdbc.update("UPDATE marketplace_payout_items SET amount_minor=? WHERE payout_id=? AND seller_order_id=?",
                    newAmount, payoutId, sellerOrderId);
        }
        ledger.postForPayout("PAYOUT_RESERVATION_RELEASE", "unreserve-payout-" + payoutId + "-" + cause, payoutId,
                currency, "Reservation released (" + cause + ")",
                List.of(Entry.seller(LedgerService.SELLER_RESERVED, "DEBIT", sellerId, amount - newAmount),
                        Entry.seller(LedgerService.SELLER_PAYABLE, "CREDIT", sellerId, amount - newAmount)));
    }

    /** Outcome of reversing a seller share from a sent transfer; {@code amount} is what was sent. */
    private record Reversal(String status, long amount) {
        Long amountOrNull() {
            return amount > 0 ? amount : null;
        }
    }

    /**
     * Asks the collecting provider to reverse {@code amount} of a sent transfer and books it when it
     * succeeds. A transport error or a 409/429/5xx answer leaves the outcome unknown: nothing is
     * booked (the seller share stays a receivable) and PENDING is returned, so the reversal is resent
     * with the same key and amount; it never propagates and never rolls back the caller's work.
     *
     * @return SUCCEEDED, PENDING or FAILED
     */
    private String sendReversal(PaymentProvider collector, String key, UUID transferId, String providerTransferId,
            long amount, String ref, String label, UUID orderId, UUID sellerOrderId, UUID paymentId, UUID sellerId,
            String currency) {
        TransferResult r;
        try {
            r = collector.reverseTransfer(key, providerTransferId, amount, currency);
        } catch (RuntimeException e) {
            log.warn("Transfer reversal for {} outcome uncertain: {}", label, e.toString());
            r = new TransferResult(null, "FAILED", StripeErrors.UNCERTAIN);
        }
        if ("SUCCEEDED".equals(r.status())) {
            jdbc.update("UPDATE seller_transfers SET reversed_amount_minor=reversed_amount_minor+?,status=CASE WHEN "
                    + "reversed_amount_minor+?>=transfer_amount_minor THEN 'REVERSED' ELSE 'PARTIALLY_REVERSED' END,"
                    + "updated_at=now() WHERE id=?", amount, amount, transferId);
            ledger.post("TRANSFER_REVERSAL", "reversal-" + ref, orderId, sellerOrderId, paymentId,
                    currency, "Transfer reversal for " + label,
                    List.of(Entry.debit(CASH, amount), Entry.seller("CREDIT", sellerId, amount)));
            return "SUCCEEDED";
        }
        String failure = r.failureCode();
        if (StripeErrors.UNCERTAIN.equals(failure) || failure != null && failure.startsWith("provider_error_5")) {
            log.warn("Transfer reversal for {} outcome uncertain; resent later with key {}", label, key);
            return "PENDING";
        }
        // Seller now owes the platform (negative SELLER.PAYABLE); surfaced to admins.
        log.warn("Transfer reversal failed for {} ({}); seller {} has a receivable", label, failure, sellerId);
        return "FAILED";
    }

    /**
     * Resends transfer reversals whose outcome the provider left open (refunds and lost
     * chargebacks), with the original idempotency key and amount, while the provider still honours
     * the key (PAY-P2-14). A success is booked; a definite rejection becomes FAILED (a receivable
     * netted from later payouts); after the window the reversal stays PENDING for a person
     * (MarketplaceFinanceAdminService.failures lists it).
     */
    public int retryUncertainReversals() {
        int settled = 0;
        for (UUID refundId : jdbc.queryForList("SELECT id FROM marketplace_refunds WHERE transfer_reversal_status="
                + "'PENDING' AND transfer_reversal_amount_minor IS NOT NULL AND created_at>now()-interval '"
                + RETRY_WINDOW + "' ORDER BY created_at LIMIT 50", UUID.class)) {
            if (runItem("retry-reversal", refundId, () -> retryUncertainReversal(true, refundId))) {
                settled++;
            }
        }
        for (UUID allocationId : jdbc.queryForList("SELECT id FROM marketplace_chargeback_allocations WHERE "
                + "transfer_reversal_status='PENDING' AND transfer_reversal_amount_minor IS NOT NULL AND resolved_at>now()"
                + "-interval '" + RETRY_WINDOW + "' ORDER BY resolved_at LIMIT 50", UUID.class)) {
            if (runItem("retry-reversal", allocationId, () -> retryUncertainReversal(false, allocationId))) {
                settled++;
            }
        }
        return settled;
    }

    private boolean retryUncertainReversal(boolean refund, UUID id) {
        String table = refund ? "marketplace_refunds" : "marketplace_chargeback_allocations";
        Object[] row = jdbc.query(refund
                ? "SELECT r.seller_order_id,r.payment_id,r.transfer_reversal_amount_minor,so.order_id,so.seller_id,"
                        + "r.currency_code::text,'reversal-'||r.idempotency_key,r.id::text,'refund '||r.id "
                        + "FROM marketplace_refunds r JOIN seller_orders so ON so.id=r.seller_order_id WHERE r.id=?"
                : "SELECT ca.seller_order_id,d.payment_id,ca.transfer_reversal_amount_minor,so.order_id,"
                        + "ca.marketplace_seller_id,ca.currency_code::text,'reversal-chargeback-'||ca.id,"
                        + "'chargeback-'||ca.id,'chargeback '||ca.dispute_id FROM marketplace_chargeback_allocations ca "
                        + "JOIN marketplace_disputes d ON d.id=ca.dispute_id JOIN seller_orders so ON so.id=ca.seller_order_id "
                        + "WHERE ca.id=?", rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class), rs.getLong(3), rs.getObject(4, UUID.class), rs.getObject(5, UUID.class),
                        rs.getString(6).trim(), rs.getString(7), rs.getString(8), rs.getString(9)} : null, id);
        if (row == null) {
            return false;
        }
        UUID sellerOrderId = (UUID) row[0];
        UUID paymentId = (UUID) row[1];
        // Lock order as applyProviderTransferReversal: the transfer first, then the reversal's row.
        Object[] transfer = jdbc.query("SELECT id,provider_transfer_id FROM seller_transfers WHERE seller_order_id=? "
                + "AND payment_id=? FOR UPDATE", rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class),
                        rs.getString(2)} : null, sellerOrderId, paymentId);
        if (transfer == null || transfer[1] == null || !claim("SELECT id FROM " + table + " WHERE id=? "
                + "AND transfer_reversal_status='PENDING' FOR UPDATE SKIP LOCKED", id)) {
            return false;
        }
        PaymentProvider collector = providers.availableForPayment(paymentId);
        if (collector == null) {
            return false;
        }
        String status = sendReversal(collector, (String) row[6], (UUID) transfer[0], (String) transfer[1],
                (Long) row[2], (String) row[7], (String) row[8], (UUID) row[3], sellerOrderId, paymentId, (UUID) row[4],
                (String) row[5]);
        if ("PENDING".equals(status)) {
            return false; // still unknown
        }
        jdbc.update("UPDATE " + table + " SET transfer_reversal_status=?,updated_at=now() WHERE id=?", status, id);
        return true;
    }

    // ------------------------------------------------------------------ chargebacks (seller liable)

    /**
     * Holds the sellers' share of a newly opened chargeback (marketplace practice: hold on open,
     * charge on loss, return on win). The disputed amount is split across the seller orders the
     * payment funded in proportion to what is left of each; each seller bears its part minus the
     * pro-rata commission, taken from held earnings before release or from the available balance
     * after it (which may go negative: a receivable netted from later payouts). Unsent transfers
     * for those seller orders wait while the hold exists. Idempotent per dispute.
     */
    @Transactional
    public void holdForChargeback(UUID disputeId) {
        Object[] d = jdbc.query("SELECT d.amount_minor,d.currency_code::text,mp.order_id,d.payment_id FROM "
                + "marketplace_disputes d JOIN marketplace_payments mp ON mp.id=d.payment_id WHERE d.id=? "
                + "AND d.dispute_type='CHARGEBACK' FOR UPDATE OF d", rs -> rs.next() ? new Object[] {rs.getLong(1),
                        rs.getString(2).trim(), rs.getObject(3, UUID.class), rs.getObject(4, UUID.class)} : null,
                disputeId);
        if (d == null || (Long) d[0] <= 0 || Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM "
                + "marketplace_chargeback_allocations WHERE dispute_id=?)", Boolean.class, disputeId))) {
            return;
        }
        long disputed = (Long) d[0];
        UUID orderId = (UUID) d[2];
        UUID paymentId = (UUID) d[3];
        record Part(UUID id, UUID sellerId, String currency, long gross, long commission, long net, long remaining,
                long sellerExposure, boolean released, long platformTax, long refunded) {
        }
        List<Part> parts = jdbc.query("SELECT so.id,so.seller_id,so.currency_code::text,"
                + "so.subtotal_amount_minor+so.shipping_amount_minor-so.discount_amount_minor+so.tax_amount_minor,"
                + "so.commission_amount_minor,so.seller_net_amount_minor,so.refunded_amount_minor,"
                + "COALESCE((SELECT sum(r.seller_share_minor) FROM marketplace_refunds r WHERE r.seller_order_id=so.id "
                + "AND r.status IN ('REQUESTED','PENDING','SUCCEEDED')),0)+COALESCE((SELECT sum(ca.seller_share_minor) "
                + "FROM marketplace_chargeback_allocations ca WHERE ca.seller_order_id=so.id AND ca.status IN "
                + "('HELD','CHARGED')),0),so.funds_released_at IS NOT NULL," + PLATFORM_TAX_SQL + " FROM seller_orders so "
                + "WHERE so.order_id=? AND so.status<>'CANCELLED' ORDER BY so.id FOR UPDATE OF so", (rs, i) -> {
                    long gross = rs.getLong(4);
                    long net = rs.getLong(6);
                    return new Part(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3).trim(),
                            gross, rs.getLong(5), net, Math.max(0, gross - rs.getLong(7)),
                            Math.max(0, net - rs.getLong(8)), rs.getBoolean(9), rs.getLong(10), rs.getLong(7));
                }, orderId);
        long totalRemaining = parts.stream().mapToLong(Part::remaining).sum();
        if (totalRemaining <= 0) {
            return;
        }
        long toAllocate = Math.min(disputed, totalRemaining);
        long allocatedSoFar = 0;
        long remainingSoFar = 0;
        for (Part p : parts) {
            if (p.remaining() <= 0) {
                continue;
            }
            // Cumulative rounding: the parts add up to exactly toAllocate.
            remainingSoFar += p.remaining();
            long cumulative = Math.multiplyExact(toAllocate, remainingSoFar) / totalRemaining;
            long allocated = cumulative - allocatedSoFar;
            allocatedSoFar = cumulative;
            long commissionPart = p.gross() <= 0 ? 0 : Math.multiplyExact(p.commission(), allocated) / p.gross();
            // The seller never had a platform-liable tax, so the platform bears that part too. It is
            // pro rata after what refunds already gave back, exactly like a refund's tax_share_minor; a
            // lost dispute takes it out of TAX_PAYABLE and reverses it in the tax filing (settleChargeback).
            long taxPart = Math.min(allocated - commissionPart, commissionShare(p.platformTax(), p.gross(),
                    p.refunded(), allocated));
            long sellerShare = Math.max(0, Math.min(allocated - commissionPart - taxPart, p.sellerExposure()));
            String heldFrom = p.released() ? LedgerService.SELLER_PAYABLE : LedgerService.SELLER_PENDING;
            UUID allocationId = jdbc.queryForObject("INSERT INTO marketplace_chargeback_allocations(dispute_id,"
                    + "seller_order_id,marketplace_seller_id,currency_code,allocated_amount_minor,seller_share_minor,"
                    + "held_from,tax_share_minor) VALUES(?,?,?,?,?,?,?,?) RETURNING id", UUID.class, disputeId, p.id(),
                    p.sellerId(), p.currency(), allocated, sellerShare, heldFrom, taxPart);
            if (sellerShare > 0) {
                ledger.post("CHARGEBACK_HOLD", "chargeback-hold-" + allocationId, orderId, p.id(), paymentId,
                        p.currency(), "Seller share of chargeback held",
                        List.of(Entry.seller(heldFrom, "DEBIT", p.sellerId(), sellerShare),
                                Entry.credit(CHARGEBACK_RECOVERY, sellerShare)));
            }
            for (UUID recipient : policy.sellerRecipients(p.sellerId())) {
                support.notify(recipient, "MARKETPLACE_ORDER_UPDATE", "Payment disputed",
                        "The buyer's bank disputed a payment for this order. The disputed amount is on hold until "
                                + "the dispute is decided.", "SELLER_ORDER", p.id(),
                        "chargeback-open:" + allocationId + ":" + recipient);
            }
        }
    }

    /**
     * Settles a closed chargeback's holds. Won: each hold goes back to the account it came from.
     * Lost: each hold becomes a charge, and the money is recovered from the seller's transfer
     * (an unsent one is reduced; a sent one is reversed by the part of the debt that later earnings
     * netted while the dispute was open have not already covered); a failed reversal leaves a
     * receivable that later payouts net off. Either way the seller is charged the share once: the
     * hold is the only charge, netting and reversal only recover it, and any surplus is paid back
     * by the balance sweep.
     */
    @Transactional
    public void settleChargeback(UUID disputeId, boolean won) {
        List<Object[]> holds = jdbc.query("SELECT ca.id,ca.seller_order_id,ca.marketplace_seller_id,"
                + "ca.currency_code::text,ca.seller_share_minor,ca.held_from,d.payment_id,so.order_id,"
                + "CASE WHEN so.tax_liable_party='PLATFORM' THEN ca.tax_share_minor ELSE 0 END "
                + "FROM marketplace_chargeback_allocations ca JOIN marketplace_disputes d ON d.id=ca.dispute_id "
                + "JOIN seller_orders so ON so.id=ca.seller_order_id WHERE ca.dispute_id=? AND ca.status='HELD' "
                + "ORDER BY ca.id FOR UPDATE OF ca", (rs, i) -> new Object[] {rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class), rs.getObject(3, UUID.class), rs.getString(4).trim(), rs.getLong(5),
                        rs.getString(6), rs.getObject(7, UUID.class), rs.getObject(8, UUID.class), rs.getLong(9)},
                disputeId);
        for (Object[] h : holds) {
            UUID allocationId = (UUID) h[0];
            UUID sellerOrderId = (UUID) h[1];
            UUID sellerId = (UUID) h[2];
            String currency = (String) h[3];
            long share = (Long) h[4];
            String heldFrom = (String) h[5];
            UUID paymentId = (UUID) h[6];
            UUID orderId = (UUID) h[7];
            long taxShare = (Long) h[8];
            Reversal reversal = new Reversal("NOT_REQUIRED", 0);
            if (!won && taxShare > 0) {
                // The disputed sale is undone, so its platform-liable tax is no longer owed: it leaves
                // TAX_PAYABLE and reduces the platform's chargeback loss, which already bears it (the
                // cash left at DISPUTE_OPENED; the seller's hold excludes it), so nothing is booked twice.
                // TaxService.recordReversals reverses it in the filed tax transaction.
                ledger.post("DISPUTE_LOST", "chargeback-tax-" + allocationId, orderId, sellerOrderId, paymentId,
                        currency, "Chargeback lost; tax on the disputed sale no longer owed",
                        List.of(Entry.debit(TAX_PAYABLE, taxShare), Entry.credit(DISPUTE_LOSSES, taxShare)));
            }
            if (won) {
                if (share > 0) {
                    // An open chargeback blocks release, so a PENDING hold is still unreleased here.
                    ledger.post("CHARGEBACK_HOLD_RETURNED", "chargeback-return-" + allocationId, orderId,
                            sellerOrderId, paymentId, currency, "Chargeback won; hold returned to the seller",
                            List.of(Entry.debit(CHARGEBACK_RECOVERY, share),
                                    Entry.seller(heldFrom, "CREDIT", sellerId, share)));
                }
            } else if (share > 0 && LedgerService.SELLER_PAYABLE.equals(heldFrom)) {
                // The hold already debited the seller's available balance, and while the dispute was open
                // later earnings were netted against it (queuePayout). Only the part of the debt netting
                // has not recovered is reversed from the sent transfer, so the seller is charged once.
                ledger.lockSellerBalance(sellerId, currency);
                long uncovered = Math.min(share, Math.max(0,
                        -ledger.sellerBalance(sellerId, LedgerService.SELLER_PAYABLE, currency)
                                - pendingReversals(sellerId, currency)));
                reversal = applySellerShareToTransfer("chargeback-" + allocationId, "chargeback-" + allocationId,
                        "chargeback " + disputeId, "chargeback-" + allocationId, sellerOrderId, paymentId, sellerId,
                        orderId, currency, share, uncovered);
            }
            jdbc.update("UPDATE marketplace_chargeback_allocations SET status=?,transfer_reversal_status=?,"
                    + "transfer_reversal_amount_minor=?,resolved_at=now(),updated_at=now() WHERE id=?",
                    won ? "RETURNED" : "CHARGED", reversal.status(), reversal.amountOrNull(), allocationId);
            for (UUID recipient : policy.sellerRecipients(sellerId)) {
                support.notify(recipient, "MARKETPLACE_ORDER_UPDATE", won ? "Dispute won" : "Dispute lost",
                        won ? "The payment dispute was decided in your favour; the held amount is yours again."
                                : "The buyer's bank decided the dispute for the buyer. The disputed amount was deducted "
                                        + "from your earnings.", "SELLER_ORDER", sellerOrderId,
                        "chargeback-" + (won ? "won:" : "lost:") + allocationId + ":" + recipient);
            }
        }
    }

    /**
     * Transfer reversals sent for this seller whose outcome is still unknown: once booked they credit
     * SELLER.PAYABLE, so they already count towards recovering the seller's debt.
     */
    private long pendingReversals(UUID sellerId, String currency) {
        return jdbc.queryForObject("SELECT COALESCE((SELECT sum(r.transfer_reversal_amount_minor) FROM marketplace_refunds r "
                + "JOIN seller_orders so ON so.id=r.seller_order_id WHERE so.seller_id=? AND r.currency_code=? "
                + "AND r.transfer_reversal_status='PENDING' AND r.transfer_reversal_amount_minor IS NOT NULL),0)"
                + "+COALESCE((SELECT sum(ca.transfer_reversal_amount_minor) FROM marketplace_chargeback_allocations ca "
                + "WHERE ca.marketplace_seller_id=? AND ca.currency_code=? AND ca.transfer_reversal_status='PENDING' "
                + "AND ca.transfer_reversal_amount_minor IS NOT NULL),0)", Long.class, sellerId, currency, sellerId,
                currency);
    }

    /** Returns reserved money to the seller's available balance (transfer reduced, cancelled or definitively failed). */
    private void releaseReservation(UUID transferId, String cause, UUID orderId, UUID sellerOrderId, UUID paymentId,
            UUID sellerId, String currency, long amount) {
        ledger.post("PAYOUT_RESERVATION_RELEASE", "unreserve-" + transferId + "-" + cause, orderId, sellerOrderId,
                paymentId, currency, "Reservation released (" + cause + ")",
                List.of(Entry.seller(LedgerService.SELLER_RESERVED, "DEBIT", sellerId, amount),
                        Entry.seller(LedgerService.SELLER_PAYABLE, "CREDIT", sellerId, amount)));
    }

    /**
     * Calls the provider refund. An exception (e.g. a network error an adapter did not translate)
     * may come after the provider executed the refund, so it is an uncertain outcome, never an
     * error that would roll back the REQUESTED refund row: the row is kept PENDING with its
     * idempotency key, resent by {@link #retryUncertainRefunds()} and matched by the refund webhook.
     */
    private RefundResult sendRefund(PaymentProvider provider, String idempotencyKey, String paymentIntentId,
            long amountMinor, String currency, String reason) {
        try {
            return provider.refund(idempotencyKey, paymentIntentId, amountMinor, currency, reason);
        } catch (RuntimeException e) {
            log.warn("Refund {} outcome uncertain: {}", idempotencyKey, e.toString());
            return new RefundResult(null, "FAILED", StripeErrors.UNCERTAIN);
        }
    }

    private static boolean uncertain(RefundResult result) {
        return "FAILED".equals(result.status()) && StripeErrors.UNCERTAIN.equals(result.failureCode());
    }

    /**
     * Resends refunds whose outcome the provider left open (no provider refund id), with the
     * original idempotency key, while the provider still honours it. A definite answer settles
     * the refund like a webhook would; after the window the refund stays PENDING for a person
     * (MarketplaceFinanceAdminService.failures lists it).
     */
    public int retryUncertainRefunds() {
        int settled = 0;
        // Manual refunds (no refund API) are never sent to the provider: finance staff settle them.
        for (UUID refundId : jdbc.queryForList("SELECT id FROM marketplace_refunds WHERE status='PENDING' "
                + "AND settlement_mode='PROVIDER' "
                + "AND provider_refund_id IS NULL AND created_at>now()-interval '" + RETRY_WINDOW + "' "
                + "ORDER BY created_at LIMIT 50", UUID.class)) {
            if (runItem("retry-refund", refundId, () -> retryUncertainRefund(refundId))) {
                settled++;
            }
        }
        return settled;
    }

    private boolean retryUncertainRefund(UUID refundId) {
        Object[] r = jdbc.query("SELECT r.idempotency_key,r.amount_minor,r.seller_order_id,mp.provider_payment_intent_id,"
                + "r.payment_id,r.currency_code::text FROM marketplace_refunds r JOIN marketplace_payments mp "
                + "ON mp.id=r.payment_id WHERE r.id=? AND r.status='PENDING' AND r.provider_refund_id IS NULL "
                + "AND r.settlement_mode='PROVIDER' FOR UPDATE OF r SKIP LOCKED",
                rs -> rs.next() ? new Object[] {rs.getString(1), rs.getLong(2),
                        rs.getObject(3, UUID.class), rs.getString(4), rs.getObject(5, UUID.class),
                        rs.getString(6).trim()} : null, refundId);
        if (r == null) {
            return false;
        }
        PaymentProvider paymentProvider = providers.availableForPayment((UUID) r[4]);
        if (paymentProvider == null) {
            return false;
        }
        // Same key and same parameters as the first attempt, so the provider returns that refund.
        String reason = r[2] == null ? "duplicate" : "requested_by_customer";
        RefundResult result = sendRefund(paymentProvider, "refund-" + r[0], (String) r[3], (Long) r[1], (String) r[5], reason);
        if (uncertain(result) || result.providerRefundId() == null && !"FAILED".equals(result.status())) {
            return false; // still unknown
        }
        if (result.providerRefundId() != null) {
            jdbc.update("UPDATE marketplace_refunds SET provider_refund_id=?,failure_code=NULL,updated_at=now() "
                    + "WHERE id=?", result.providerRefundId(), refundId);
            recordRefundTransaction((UUID) r[4], result, (Long) r[1], (String) r[5]);
            applyRefundOutcome(result.providerRefundId(), result.status(), result.failureCode());
        } else {
            // Definite rejection without an id: the refund never happened; undo it like a failed one.
            applyRefundOutcome(refundId, "FAILED", result.failureCode());
        }
        return true;
    }

    private void recordRefundTransaction(UUID paymentId, RefundResult result, long amountMinor, String currency) {
        if (result.providerRefundId() == null) {
            return;
        }
        String providerKey = jdbc.queryForObject("SELECT provider_key FROM marketplace_payments WHERE id=?", String.class,
                paymentId);
        jdbc.update("INSERT INTO marketplace_payment_transactions(payment_id,transaction_type,provider_key,"
                + "provider_transaction_id,amount_minor,currency_code,status) VALUES(?,'REFUND',?,?,?,?,?) "
                + "ON CONFLICT(provider_key,provider_transaction_id) DO NOTHING", paymentId, providerKey,
                result.providerRefundId(), -amountMinor, currency, result.status());
    }

    private void refreshPaymentRefundStatus(UUID paymentId) {
        jdbc.update("UPDATE marketplace_payments mp SET status=CASE WHEN r.total>=mp.amount_minor THEN 'REFUNDED' "
                + "WHEN r.total>0 THEN 'PARTIALLY_REFUNDED' ELSE 'SUCCEEDED' END,updated_at=now() "
                + "FROM (SELECT COALESCE(sum(amount_minor),0) AS total FROM marketplace_refunds WHERE payment_id=? "
                + "AND status IN ('REQUESTED','PENDING','SUCCEEDED')) r WHERE mp.id=?", paymentId, paymentId);
    }

    /**
     * Provider-reported refund outcome (webhook / poll). A refund that later fails is undone
     * in the ledger and on the seller order; the seller share it removed from an unsent
     * transfer stays owed via SELLER.PAYABLE.
     */
    @Transactional
    public void applyRefundOutcome(String providerRefundId, String outcome, String failureCode) {
        applyRefundOutcome(providerRefundId, outcome, failureCode, null, null);
    }

    /**
     * As {@link #applyRefundOutcome(String, String, String)}; a refund whose provider id was never
     * learned (the answer to the refund call was lost) is matched by payment intent and amount, when
     * exactly one such open refund exists, and gets the provider id recorded.
     */
    @Transactional
    public void applyRefundOutcome(String providerRefundId, String outcome, String failureCode,
            String paymentIntentId, Long amountMinor) {
        UUID id = jdbc.query("SELECT id FROM marketplace_refunds WHERE provider_refund_id=?",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, providerRefundId);
        if (id == null && paymentIntentId != null && amountMinor != null && providerRefundId != null) {
            List<Object[]> open = jdbc.query("SELECT r.id,r.payment_id,r.currency_code::text FROM marketplace_refunds r "
                    + "JOIN marketplace_payments mp ON mp.id=r.payment_id WHERE r.provider_refund_id IS NULL "
                    + "AND r.settlement_mode='PROVIDER' "
                    + "AND r.status IN ('REQUESTED','PENDING') AND mp.provider_payment_intent_id=? AND r.amount_minor=? "
                    + "FOR UPDATE OF r", (rs, i) -> new Object[] {rs.getObject(1, UUID.class),
                            rs.getObject(2, UUID.class), rs.getString(3).trim()}, paymentIntentId, amountMinor);
            if (open.size() == 1) {
                id = (UUID) open.getFirst()[0];
                jdbc.update("UPDATE marketplace_refunds SET provider_refund_id=?,failure_code=NULL,updated_at=now() "
                        + "WHERE id=?", providerRefundId, id);
                recordRefundTransaction((UUID) open.getFirst()[1], new RefundResult(providerRefundId, outcome,
                        failureCode), amountMinor, (String) open.getFirst()[2]);
            }
        }
        if (id != null) {
            applyRefundOutcome(id, outcome, failureCode);
        }
    }

    private void applyRefundOutcome(UUID refundIdToSettle, String outcome, String failureCode) {
        Object[] r = jdbc.query("SELECT id,status,payment_id,seller_order_id,amount_minor,commission_reversal_minor,"
                + "seller_share_minor,currency_code::text,tax_share_minor FROM marketplace_refunds WHERE id=? FOR UPDATE",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getString(2), rs.getObject(3, UUID.class),
                        rs.getObject(4, UUID.class), rs.getLong(5), rs.getLong(6), rs.getObject(7, Long.class),
                        rs.getString(8).trim(), rs.getLong(9)} : null, refundIdToSettle);
        if (r == null || !Set.of("REQUESTED", "PENDING").contains((String) r[1])) {
            return;
        }
        UUID refundId = (UUID) r[0];
        if ("SUCCEEDED".equals(outcome)) {
            jdbc.update("UPDATE marketplace_refunds SET status='SUCCEEDED',updated_at=now() WHERE id=?", refundId);
            return;
        }
        if (!"FAILED".equals(outcome)) {
            return;
        }
        jdbc.update("UPDATE marketplace_refunds SET status='FAILED',failure_code=?,updated_at=now() WHERE id=?",
                failureCode, refundId);
        UUID paymentId = (UUID) r[2];
        UUID sellerOrderId = (UUID) r[3];
        long amount = (Long) r[4];
        String currency = (String) r[7];
        UUID orderId = jdbc.queryForObject("SELECT order_id FROM marketplace_payments WHERE id=?", UUID.class, paymentId);
        if (sellerOrderId == null) {
            ledger.post("REFUND_FAILED", "refund-failed-" + refundId, orderId, null, paymentId, currency,
                    "Refund failed " + refundId, List.of(Entry.debit(CASH, amount), Entry.credit(CLEARING, amount)));
        } else {
            Object[] owner = jdbc.queryForObject("SELECT seller_id,funds_released_at IS NOT NULL FROM seller_orders "
                    + "WHERE id=?", (rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getBoolean(2)}, sellerOrderId);
            UUID sellerId = (UUID) owner[0];
            // Undo the refund against the bucket the seller order is in now (an unreleased order's share
            // returns to held earnings; a released one's to the available balance).
            String account = (Boolean) owner[1] ? LedgerService.SELLER_PAYABLE : LedgerService.SELLER_PENDING;
            long taxShare = (Long) r[8];
            long sellerShare = r[6] == null ? amount - (Long) r[5] - taxShare : (Long) r[6];
            ledger.post("REFUND_FAILED", "refund-failed-" + refundId, orderId, sellerOrderId, paymentId, currency,
                    "Refund failed " + refundId, List.of(Entry.debit(CASH, amount),
                            Entry.seller(account, "CREDIT", sellerId, sellerShare), Entry.credit(COMMISSION, (Long) r[5]),
                            Entry.credit(TAX_PAYABLE, taxShare)));
            jdbc.update("UPDATE seller_orders SET refunded_amount_minor=GREATEST(refunded_amount_minor-?,0),"
                    + "refund_status=CASE WHEN refunded_amount_minor-?<=0 THEN 'NONE' ELSE 'PARTIALLY_REFUNDED' END,"
                    + "updated_at=now() WHERE id=?", amount, amount, sellerOrderId);
        }
        refreshPaymentRefundStatus(paymentId);
        log.warn("Refund {} failed at provider ({}); ledger reversed", refundId, failureCode);
    }

    /** Aggregates the parent order status from its independent seller orders. */
    public void refreshParentStatus(UUID orderId) {
        List<String[]> rows = jdbc.query("SELECT status,refund_status FROM seller_orders WHERE order_id=?",
                (rs, i) -> new String[] {rs.getString(1), rs.getString(2)}, orderId);
        if (rows.isEmpty()) {
            return;
        }
        String current = jdbc.queryForObject("SELECT status FROM orders WHERE id=?", String.class, orderId);
        if ("PAYMENT_PENDING".equals(current) || "PAYMENT_FAILED".equals(current)) {
            return;
        }
        List<String> statuses = rows.stream().map(r -> r[0]).toList();
        boolean allCancelled = statuses.stream().allMatch("CANCELLED"::equals);
        boolean anyRefund = rows.stream().anyMatch(r -> !"NONE".equals(r[1]) || r[0].contains("REFUND"));
        boolean allRefunded = rows.stream().allMatch(r -> "REFUNDED".equals(r[1]) || "REFUNDED".equals(r[0])
                || "CANCELLED".equals(r[0]));
        boolean anyReturn = statuses.stream().anyMatch(s -> s.contains("RETURN"));
        boolean allDone = statuses.stream().allMatch(s -> List.of("DELIVERED", "RETURNED", "REFUNDED", "CANCELLED")
                .contains(s));
        boolean anyShipped = statuses.stream().anyMatch(s -> List.of("DISPATCHED", "DELIVERED", "PARTIALLY_DISPATCHED")
                .contains(s));
        String next;
        if (allCancelled && !anyRefund) {
            next = "CANCELLED";
        } else if (allRefunded && anyRefund) {
            next = "REFUNDED";
        } else if (anyRefund) {
            next = "PARTIALLY_REFUNDED";
        } else if (allDone && anyReturn) {
            next = "RETURNED";
        } else if (allDone && anyShipped) {
            next = "FULFILLED";
        } else if (anyShipped) {
            next = "PARTIALLY_FULFILLED";
        } else {
            next = "PLACED";
        }
        if (!next.equals(current)) {
            jdbc.update("UPDATE orders SET status=?,updated_at=now() WHERE id=?", next, orderId);
            jdbc.update("INSERT INTO order_status_history(order_id,from_status,to_status) VALUES(?,?,?)", orderId, current,
                    next);
        }
    }

    // ------------------------------------------------------------------ transfers

    /**
     * Dispatches queued seller transfers. Rows are claimed with SKIP LOCKED (safe across
     * instances). Each transfer not yet attempted is re-validated against its seller order first: a
     * cancelled or fully refunded order is never paid, and refunds since queueing reduce the amount.
     *
     * <p>Failures are classified: a definite provider rejection stays FAILED for review; an
     * uncertain outcome (timeout, 409/429/5xx, idempotency_error) is retried unchanged with the
     * <em>same</em> idempotency key inside the provider's key-retention window, so it can never
     * transfer twice.
     */
    public int processPendingTransfers() {
        // A transfer waits while its seller order has a chargeback hold (decided on win/loss), while
        // the seller is not ACTIVE (or the shop is suspended), and while the payout account it was
        // resolved to is not verified. It is not cancelled: it goes out once that changes.
        String due = "(status='PENDING' OR (status='FAILED' AND failure_code='PROVIDER_UNCERTAIN' AND attempt_count<"
                + MAX_TRANSFER_ATTEMPTS + " AND created_at>now()-interval '" + RETRY_WINDOW + "')) AND NOT EXISTS("
                + "SELECT 1 FROM marketplace_chargeback_allocations ca WHERE ca.seller_order_id=seller_transfers.seller_order_id "
                + "AND ca.status='HELD') AND EXISTS(SELECT 1 FROM seller_orders pso WHERE "
                + "pso.id=seller_transfers.seller_order_id AND " + sellerPayable("pso") + ") "
                + "AND (seller_transfers.payee_payout_account_id IS NULL OR EXISTS(SELECT 1 FROM payee_payout_accounts ppa "
                + "WHERE ppa.id=seller_transfers.payee_payout_account_id AND ppa.verification_status='VERIFIED' "
                + "AND (ppa.expires_at IS NULL OR ppa.expires_at>now())))";
        int processed = 0;
        for (UUID transferId : jdbc.queryForList("SELECT id FROM seller_transfers WHERE " + due
                + " ORDER BY created_at LIMIT 25", UUID.class)) {
            // Claimed and processed in its own transaction: a failure (rolled back and retried
            // later under the same idempotency key) never undoes another transfer's posting.
            if (runItem("transfer", transferId, () -> {
                if (!claim("SELECT id FROM seller_transfers WHERE id=? AND " + due + " FOR UPDATE SKIP LOCKED",
                        transferId)) {
                    return false;
                }
                processTransfer(transferId);
                return true;
            })) {
                processed++;
            }
        }
        return processed;
    }

    private void processTransfer(UUID transferId) {
        Object[] t = jdbc.query("SELECT st.transfer_amount_minor,st.currency_code::text,pa.connected_account_id,"
                + "st.transfer_group,st.source_charge_id,st.seller_order_id,st.payment_id,st.attempt_count,"
                + "so.status,so.refund_status,so.seller_net_amount_minor,so.seller_id,so.order_id,"
                + "COALESCE((SELECT sum(r.seller_share_minor) FROM marketplace_refunds r WHERE r.seller_order_id=so.id "
                + "AND r.status IN ('REQUESTED','PENDING','SUCCEEDED')),0)+" + CHARGEBACK_SHARE_SQL
                + ",st.adjustment_amount_minor,st.ledger_reserved,st.idempotency_generation "
                + "FROM seller_transfers st JOIN seller_payment_accounts pa ON pa.id=st.seller_payment_account_id "
                + "JOIN seller_orders so ON so.id=st.seller_order_id WHERE st.id=?",
                rs -> rs.next() ? new Object[] {rs.getLong(1), rs.getString(2).trim(), rs.getString(3), rs.getString(4),
                        rs.getString(5), rs.getObject(6, UUID.class), rs.getObject(7, UUID.class), rs.getInt(8),
                        rs.getString(9), rs.getString(10), rs.getLong(11), rs.getObject(12, UUID.class),
                        rs.getObject(13, UUID.class), rs.getLong(14), rs.getLong(15), rs.getBoolean(16),
                        rs.getInt(17)} : null, transferId);
        if (t == null) {
            return;
        }
        long amount = (Long) t[0];
        int attempts = (Integer) t[7];
        UUID sellerOrderId = (UUID) t[5];
        UUID paymentId = (UUID) t[6];
        UUID sellerId = (UUID) t[11];
        UUID orderId = (UUID) t[12];
        String currency = (String) t[1];
        boolean reserved = (Boolean) t[15];
        long due = Math.max(0, (Long) t[10] - (Long) t[13]);
        // A transfer already attempted under this key (its outcome is unknown: it is only picked up again as
        // FAILED / PROVIDER_UNCERTAIN) may have been executed by the provider. It is resent exactly as it was,
        // never re-amounted (the provider refuses a key reused with other parameters, and a new key could pay
        // twice) and never cancelled here (that would release money that may already be gone). Whatever the
        // seller order lost since (a refund, a lost chargeback) already left SELLER.PAYABLE and stays the
        // seller's receivable (applySellerShareToTransfer), netted from later payouts.
        boolean attempted = attempts > 0;
        if (!attempted && ("CANCELLED".equals(t[8]) || "REFUNDED".equals(t[9]) || due == 0)) {
            jdbc.update("UPDATE seller_transfers SET status='CANCELLED',cancelled_at=now(),updated_at=now() WHERE id=?",
                    transferId);
            if (reserved && amount > 0) {
                releaseReservation(transferId, "cancelled", orderId, sellerOrderId, paymentId, sellerId, currency, amount);
            }
            return;
        }
        if (!attempted && due < amount) {
            jdbc.update("UPDATE seller_transfers SET transfer_amount_minor=?,adjustment_amount_minor=?,updated_at=now() "
                    + "WHERE id=?", due, (Long) t[14] + (amount - due), transferId);
            if (reserved) {
                releaseReservation(transferId, "reduced-" + due, orderId, sellerOrderId, paymentId, sellerId, currency,
                        amount - due);
            }
            amount = due;
        }
        // The transfer funds come from the collecting provider's balance: only that provider can send it.
        PaymentProvider collector = providers.availableForPayment(paymentId);
        if (collector == null) {
            return; // stays PENDING until that provider is available again
        }
        long sendable = amount - Math.floorMod(amount, collector.amountQuantum(currency));
        if (sendable != amount) {
            // The provider takes only whole steps of this currency (KWD: 10 fils). The remainder goes
            // back to the seller's available balance and is paid with a later balance payout.
            if (attempts > 0) {
                jdbc.update("UPDATE seller_transfers SET status='FAILED',failure_code='AMOUNT_CHANGED_AFTER_ATTEMPT',"
                        + "updated_at=now() WHERE id=?", transferId);
                return;
            }
            jdbc.update("UPDATE seller_transfers SET transfer_amount_minor=?,adjustment_amount_minor="
                    + "adjustment_amount_minor+?,status=CASE WHEN ?=0 THEN 'CANCELLED' ELSE status END,"
                    + "cancelled_at=CASE WHEN ?=0 THEN now() END,updated_at=now() WHERE id=?", sendable,
                    amount - sendable, sendable, sendable, transferId);
            if (reserved) {
                releaseReservation(transferId, "quantized-" + sendable, orderId, sellerOrderId, paymentId, sellerId,
                        currency, amount - sendable);
            }
            if (sendable == 0) {
                return;
            }
            amount = sendable;
        }
        jdbc.update("UPDATE seller_transfers SET attempt_count=attempt_count+1,last_attempt_at=now(),updated_at=now() "
                + "WHERE id=?", transferId);
        int generation = (Integer) t[16];
        String key = generation == 0 ? "transfer-" + transferId : "transfer-" + transferId + "-g" + generation;
        TransferResult result;
        try {
            result = collector.transfer(key, amount, currency, (String) t[2], (String) t[3], (String) t[4]);
        } catch (RuntimeException e) {
            log.warn("Transfer {} outcome uncertain: {}", transferId, e.toString());
            result = new TransferResult(null, "FAILED", "PROVIDER_UNCERTAIN");
        }
        String failure = result.failureCode();
        if ("FAILED".equals(result.status()) && failure != null && failure.startsWith("provider_error_5")) {
            failure = "PROVIDER_UNCERTAIN";
        }
        if ("SUCCEEDED".equals(result.status()) || "PENDING".equals(result.status())) {
            jdbc.update("UPDATE seller_transfers SET provider_transfer_id=?,status=?,failure_code=NULL,transferred_at=now(),"
                    + "updated_at=now() WHERE id=?", result.providerId(),
                    "PENDING".equals(result.status()) ? "PROCESSING" : "SUCCEEDED", transferId);
            // Pre-V42 transfers were never reserved and settle straight from the available balance.
            String from = reserved ? LedgerService.SELLER_RESERVED : LedgerService.SELLER_PAYABLE;
            ledger.post("SELLER_TRANSFER", "transfer-" + transferId, orderId, sellerOrderId, paymentId, currency,
                    "Transfer to seller account",
                    List.of(Entry.seller(from, "DEBIT", sellerId, amount), Entry.credit(CASH, amount)));
        } else if ("PROVIDER_UNCERTAIN".equals(failure)) {
            // Outcome unknown: keep the reservation; the retry reuses the same key.
            jdbc.update("UPDATE seller_transfers SET status='FAILED',failure_code=?,updated_at=now() WHERE id=?",
                    failure, transferId);
        } else {
            // Definite rejection: nothing moved. Return the money to the available balance until an
            // admin re-queues (with a fresh idempotency generation) or it is paid another way.
            jdbc.update("UPDATE seller_transfers SET status='FAILED',failure_code=?,ledger_reserved=false,updated_at=now() "
                    + "WHERE id=?", failure == null ? "PROVIDER_REJECTED" : failure, transferId);
            if (reserved) {
                releaseReservation(transferId, "failed-g" + generation, orderId, sellerOrderId, paymentId, sellerId,
                        currency, amount);
            }
            notifyTransferFailed(sellerOrderId);
        }
    }

    /**
     * Admin re-queue of a transfer that failed DEFINITELY (provider rejected it; nothing moved).
     * Re-reserves the amount and bumps the idempotency generation so the provider does not replay
     * the cached rejection.
     *
     * <p>A transfer whose earlier attempt may have succeeded is refused (TRANSFER_NOT_REQUEUEABLE),
     * never re-queued: a new key generation would be a second, independent transfer. That is any
     * uncertain outcome (PROVIDER_UNCERTAIN, which includes Stripe's idempotency_error;
     * AMOUNT_CHANGED_AFTER_ATTEMPT) and any transfer whose money is still reserved, since only a
     * definite rejection releases the reservation. Those are resolved by the same-key retry only.
     */
    @Transactional
    public void requeueFailedTransfer(UUID transferId) {
        Object[] t = jdbc.query("SELECT st.status,st.failure_code,st.provider_transfer_id,st.transfer_amount_minor,"
                + "st.currency_code::text,so.id,so.seller_id,so.order_id,st.payment_id,st.idempotency_generation,"
                + "st.ledger_reserved FROM seller_transfers st JOIN seller_orders so ON so.id=st.seller_order_id "
                + "WHERE st.id=? FOR UPDATE OF st",
                rs -> rs.next() ? new Object[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getLong(4),
                        rs.getString(5).trim(), rs.getObject(6, UUID.class), rs.getObject(7, UUID.class),
                        rs.getObject(8, UUID.class), rs.getObject(9, UUID.class), rs.getInt(10), rs.getBoolean(11)}
                        : null, transferId);
        if (t == null) {
            throw notFound("TRANSFER_NOT_FOUND");
        }
        if (!"FAILED".equals(t[0]) || t[2] != null || t[1] == null || UNKNOWN_OUTCOME.contains((String) t[1])
                || (Boolean) t[10]) {
            throw conflict("TRANSFER_NOT_REQUEUEABLE");
        }
        int generation = (Integer) t[9] + 1;
        jdbc.update("UPDATE seller_transfers SET status='PENDING',failure_code=NULL,attempt_count=0,ledger_reserved=true,"
                + "idempotency_generation=?,updated_at=now() WHERE id=?", generation, transferId);
        ledger.post("PAYOUT_RESERVATION", "reserve-" + transferId + "-g" + generation, (UUID) t[7], (UUID) t[5],
                (UUID) t[8], (String) t[4], "Re-reserved for transfer retry",
                List.of(Entry.seller(LedgerService.SELLER_PAYABLE, "DEBIT", (UUID) t[6], (Long) t[3]),
                        Entry.seller(LedgerService.SELLER_RESERVED, "CREDIT", (UUID) t[6], (Long) t[3])));
    }

    /**
     * Provider-initiated (or webhook-confirmed) transfer reversal. Posts only the delta not
     * already recorded, under a key derived from the cumulative reversed amount.
     */
    @Transactional
    public void applyProviderTransferReversal(String providerTransferId, long totalReversed) {
        Object[] t = jdbc.query("SELECT st.id,st.transfer_amount_minor,st.reversed_amount_minor,st.currency_code::text,"
                + "so.id,so.seller_id,so.order_id,st.payment_id FROM seller_transfers st JOIN seller_orders so "
                + "ON so.id=st.seller_order_id WHERE st.provider_transfer_id=? FOR UPDATE OF st",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getLong(2), rs.getLong(3),
                        rs.getString(4).trim(), rs.getObject(5, UUID.class), rs.getObject(6, UUID.class),
                        rs.getObject(7, UUID.class), rs.getObject(8, UUID.class)} : null, providerTransferId);
        if (t == null) {
            return;
        }
        long capped = Math.min(totalReversed, (Long) t[1]);
        long delta = capped - (Long) t[2];
        if (delta <= 0) {
            return;
        }
        jdbc.update("UPDATE seller_transfers SET reversed_amount_minor=?,status=CASE WHEN ?>=transfer_amount_minor "
                + "THEN 'REVERSED' ELSE 'PARTIALLY_REVERSED' END,updated_at=now() WHERE id=?", capped, capped, t[0]);
        ledger.post("TRANSFER_REVERSAL", "transfer-reversed-" + t[0] + "-" + capped, (UUID) t[6], (UUID) t[4],
                (UUID) t[7], (String) t[3], "Provider transfer reversal",
                List.of(Entry.debit(CASH, delta), Entry.seller("CREDIT", (UUID) t[5], delta)));
        // Reversals of ours whose answer was lost are what this delta reports: they are now booked
        // (above), so they must not be resent and booked again by retryUncertainReversals.
        long left = delta;
        for (Object[] p : jdbc.query("SELECT 'marketplace_refunds',id,transfer_reversal_amount_minor,created_at "
                + "FROM marketplace_refunds WHERE seller_order_id=? AND payment_id=? AND transfer_reversal_status='PENDING' "
                + "AND transfer_reversal_amount_minor IS NOT NULL UNION ALL SELECT 'marketplace_chargeback_allocations',"
                + "ca.id,ca.transfer_reversal_amount_minor,ca.resolved_at FROM marketplace_chargeback_allocations ca "
                + "JOIN marketplace_disputes d ON d.id=ca.dispute_id WHERE ca.seller_order_id=? AND d.payment_id=? "
                + "AND ca.transfer_reversal_status='PENDING' AND ca.transfer_reversal_amount_minor IS NOT NULL ORDER BY 4",
                (rs, i) -> new Object[] {rs.getString(1), rs.getObject(2, UUID.class), rs.getLong(3)},
                t[4], t[7], t[4], t[7])) {
            if ((Long) p[2] <= left) {
                left -= (Long) p[2];
                jdbc.update("UPDATE " + p[0] + " SET transfer_reversal_status='SUCCEEDED',updated_at=now() WHERE id=?",
                        p[1]);
            }
        }
    }

    private void notifyTransferFailed(UUID sellerOrderId) {
        UUID sellerId = jdbc.queryForObject("SELECT seller_id FROM seller_orders WHERE id=?", UUID.class, sellerOrderId);
        for (UUID recipient : policy.sellerRecipients(sellerId)) {
            support.notify(recipient, "MARKETPLACE_PAYOUT_UPDATE", "Transfer failed",
                    "A seller transfer failed and will be reviewed.", "SELLER_ORDER", sellerOrderId,
                    "transfer-failed:" + sellerOrderId);
        }
    }
}
