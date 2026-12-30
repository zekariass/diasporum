package com.diasporum.backend.notifications.internal.application;

import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Polling loops for push delivery. Only created when push is enabled and
 * scheduling is not switched off (tests disable it and call
 * {@link PushDispatcher} / {@link PushReceiptChecker} directly).
 */
@Component
@ConditionalOnExpression("${diasporum.push.expo.enabled:false}"
        + " and ${diasporum.push.expo.scheduling-enabled:true}")
class PushScheduler {

    private final PushDispatcher dispatcher;
    private final PushReceiptChecker receipts;

    PushScheduler(PushDispatcher dispatcher, PushReceiptChecker receipts) {
        this.dispatcher = dispatcher;
        this.receipts = receipts;
    }

    @Scheduled(fixedDelayString = "${diasporum.push.expo.dispatch-interval:PT5S}",
            initialDelayString = "${diasporum.push.expo.dispatch-interval:PT5S}")
    void dispatch() {
        dispatcher.dispatch();
    }

    @Scheduled(fixedDelayString = "${diasporum.push.expo.receipt-interval:PT5M}",
            initialDelayString = "${diasporum.push.expo.receipt-interval:PT5M}")
    void checkReceipts() {
        receipts.checkReceipts();
    }
}
