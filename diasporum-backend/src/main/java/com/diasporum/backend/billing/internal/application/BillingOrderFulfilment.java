package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.BillingPurchasesApi.OneTimePurchasePaidEvent;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingOneTimeOrderRepository;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingOneTimeOrderRepository.PurposeOrder;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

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
    private final BillingSubscriptionService subscriptions;
    private final ApplicationEventPublisher events;

    public BillingOrderFulfilment(BillingOneTimeOrderRepository orders,
            BillingSubscriptionService subscriptions, ApplicationEventPublisher events) {
        this.orders = orders;
        this.subscriptions = subscriptions;
        this.events = events;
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
