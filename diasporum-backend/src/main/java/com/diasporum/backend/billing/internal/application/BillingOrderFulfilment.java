package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.BillingPurchasesApi.OneTimePurchasePaidEvent;
import com.diasporum.backend.billing.BillingPurchasesApi.OneTimePurchaseRefundedEvent;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingOneTimeOrderRepository;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingOneTimeOrderRepository.PurposeOrder;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingPurchaseRepository;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * What a settled payment delivers, by the order's {@code purpose}: a subscription order
 * activates or extends its subscription; a one-time purchase (V106) is handed to the module
 * that sold it through {@link OneTimePurchasePaidEvent}, published synchronously so its
 * fulfilment commits or rolls back with the payment.
 *
 * <p>Callers invoke this exactly once per payment: right after they won the PENDING to
 * SUCCEEDED claim on the payment row and marked the order PAID.
 */
@Component
public class BillingOrderFulfilment {

    private final BillingOneTimeOrderRepository orders;
    private final BillingPurchaseRepository purchases;
    private final BillingSubscriptionService subscriptions;
    private final ApplicationEventPublisher events;

    public BillingOrderFulfilment(BillingOneTimeOrderRepository orders, BillingPurchaseRepository purchases,
            BillingSubscriptionService subscriptions, ApplicationEventPublisher events) {
        this.orders = orders;
        this.purchases = purchases;
        this.subscriptions = subscriptions;
        this.events = events;
    }

    /** Settles a manual transfer once its proof was accepted; nothing happens when it already is. */
    public void settle(UUID paymentId) {
        var payment = purchases.paymentForUpdate(paymentId).orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "BILLING_PAYMENT_NOT_FOUND"));
        if (!"PENDING".equals(payment.status()) || purchases.markPaymentSucceeded(paymentId, null) == 0
                || payment.orderId() == null) {
            return;
        }
        purchases.markOrderPaid(payment.orderId());
        fulfil(payment.orderId(), paymentId);
    }

    /** Takes back a one-time purchase the store refunded; nothing happens when it already was. */
    @Transactional
    public void refund(UUID paymentId) {
        var payment = purchases.paymentForUpdate(paymentId).orElseThrow();
        PurposeOrder order = payment.orderId() == null ? null : orders.order(payment.orderId()).orElse(null);
        if (order == null || "SUBSCRIPTION".equals(order.purpose()) || purchases.markRefunded(paymentId) == 0) {
            return;
        }
        events.publishEvent(new OneTimePurchaseRefundedEvent(order.id(), paymentId, order.userId(),
                order.purpose(), order.referenceId(), order.totalAmount(), order.currencyCode(),
                order.providerKey()));
        purchases.audit(null, "BILLING_STORE_PURCHASE_REFUNDED", "BILLING_PAYMENT", paymentId,
                BillingSubscriptionService.json("providerKey", order.providerKey()));
    }

    public void fulfil(UUID orderId, UUID paymentId) {
        PurposeOrder order = orders.order(orderId).orElse(null);
        if (order == null || "SUBSCRIPTION".equals(order.purpose())) {
            subscriptions.activateFromPaidOrder(orderId, null);
            return;
        }
        events.publishEvent(new OneTimePurchasePaidEvent(order.id(), paymentId, order.userId(),
                order.purpose(), order.referenceId(), order.totalAmount(), order.currencyCode(),
                order.providerKey()));
    }
}
