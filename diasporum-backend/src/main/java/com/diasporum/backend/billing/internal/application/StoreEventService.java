package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.internal.domain.BillingModels.SubscriptionView;
import com.diasporum.backend.billing.internal.infrastructure.integration.RevenueCatClient;
import com.diasporum.backend.billing.internal.infrastructure.integration.RevenueCatClient.Entitlement;
import com.diasporum.backend.billing.internal.infrastructure.integration.RevenueCatClient.Subscriber;
import com.diasporum.backend.billing.internal.infrastructure.integration.RevenueCatPaymentProvider;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingPurchaseRepository;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

/**
 * Store events (RevenueCat): a purchase, a renewal, a cancellation, a refund. The event only says
 * whose account to look at; what happened is read from RevenueCat's API. A lost event is caught
 * by {@link #checkEndingSubscriptions}.
 */
@Service
public class StoreEventService {

    private static final Logger log = LoggerFactory.getLogger(StoreEventService.class);
    private static final String PROVIDER_KEY = RevenueCatPaymentProvider.PROVIDER_KEY;

    private final RevenueCatClient revenueCat;
    private final BillingPurchaseRepository purchases;
    private final BillingPaymentConfirmationService confirmations;
    private final StorePurchaseRestoreService restores;
    private final ObjectMapper mapper;

    public StoreEventService(RevenueCatClient revenueCat, BillingPurchaseRepository purchases,
            BillingPaymentConfirmationService confirmations, StorePurchaseRestoreService restores,
            ObjectMapper mapper) {
        this.revenueCat = revenueCat;
        this.purchases = purchases;
        this.confirmations = confirmations;
        this.restores = restores;
        this.mapper = mapper;
    }

    /** RevenueCat sends {@code { event: { id, type, app_user_id, aliases, ... } }}. */
    public void handle(Map<String, Object> payload) {
        Map<?, ?> event = payload.get("event") instanceof Map<?, ?> m ? m : payload;
        Optional<UUID> member = member(event);
        String eventId = event.get("id") != null ? event.get("id").toString()
                : member.map(UUID::toString).orElse("unknown") + ":" + Integer.toHexString(payload.hashCode());
        if (!purchases.recordWebhookEvent(PROVIDER_KEY, eventId, "notify", json(payload))) {
            return;
        }
        if (member.isEmpty()) {
            purchases.markWebhookEvent(PROVIDER_KEY, eventId, "IGNORED", "No matching member");
            return;
        }
        for (UUID paymentId : purchases.pendingPaymentsOfUser(member.get(), PROVIDER_KEY)) {
            confirmations.confirm(paymentId);
        }
        boolean checked = sync(member.get());
        purchases.markWebhookEvent(PROVIDER_KEY, eventId, checked ? "PROCESSED" : "RECEIVED", null);
    }

    /**
     * Brings a member's store subscription in line with the store. False when the store could not
     * be asked, in which case nothing changes.
     */
    public boolean sync(UUID userId) {
        Optional<Subscriber> subscriber;
        try {
            subscriber = revenueCat.lookupSubscriber(userId.toString()).map(r -> r.subscriber());
        } catch (RevenueCatClient.UnavailableException e) {
            log.warn("Store subscription of {} not checked: {}", userId, e.getMessage());
            return false;
        }
        if (subscriber.isEmpty()) {
            return false;
        }
        Optional<Entitlement> premium = RevenueCatClient.activeEntitlement(
                new RevenueCatClient.SubscriberResponse(subscriber.get()), RevenueCatPaymentProvider.ENTITLEMENT_ID);
        Optional<SubscriptionView> live = purchases.liveSubscription(userId);
        Optional<SubscriptionView> fromStore = live
                .filter(s -> PROVIDER_KEY.equals(s.providerKey()) && !s.prepaid());
        if (premium.isPresent()) {
            if (live.isEmpty()) {
                try {
                    restores.restore(userId);
                } catch (ResponseStatusException e) {
                    log.warn("Store subscription of {} not recorded: {}", userId, e.getReason());
                    return false;
                }
                fromStore = purchases.liveSubscription(userId).filter(s -> PROVIDER_KEY.equals(s.providerKey()));
            }
            Entitlement entitlement = premium.get();
            if (entitlement.expiresDate() != null) {
                Instant end = Instant.parse(entitlement.expiresDate());
                var subscription = subscriber.get().subscriptions().get(entitlement.productIdentifier());
                boolean cancelled = subscription != null && subscription.unsubscribeDetectedAt() != null;
                fromStore.ifPresent(s -> purchases.syncStoreTerm(s.id(), end, cancelled));
            }
        } else if (fromStore.isPresent() && ended(fromStore.get(), subscriber.get())
                && purchases.expireSubscription(fromStore.get().id()) > 0) {
            purchases.audit(null, "BILLING_STORE_SUBSCRIPTION_ENDED", "BILLING_SUBSCRIPTION",
                    fromStore.get().id(), BillingSubscriptionService.json("providerKey", PROVIDER_KEY));
        }
        return true;
    }

    /** Run out, or refunded by the store; otherwise what was paid for runs to its end. */
    private static boolean ended(SubscriptionView subscription, Subscriber subscriber) {
        return subscription.currentPeriodEnd() == null || !subscription.currentPeriodEnd().isAfter(Instant.now())
                || subscriber.subscriptions().values().stream().anyMatch(s -> s.refundedAt() != null);
    }

    /** Renews or ends store subscriptions at the end of their term even when no event arrived. */
    @Scheduled(fixedDelayString = "${diasporum.billing.expiry-interval:PT15M}")
    public void checkEndingSubscriptions() {
        if (!revenueCat.configured()) {
            return;
        }
        for (UUID userId : purchases.storeSubscribersToCheck(PROVIDER_KEY, 200)) {
            try {
                sync(userId);
            } catch (RuntimeException e) {
                log.warn("Store subscription of {} not checked: {}", userId, e.toString());
            }
        }
    }

    private static Optional<UUID> member(Map<?, ?> event) {
        var ids = new java.util.ArrayList<Object>();
        ids.add(event.get("app_user_id"));
        ids.add(event.get("original_app_user_id"));
        if (event.get("aliases") instanceof List<?> aliases) {
            ids.addAll(aliases);
        }
        for (Object id : ids) {
            try {
                if (id != null) return Optional.of(UUID.fromString(id.toString()));
            } catch (IllegalArgumentException e) {
                // An anonymous store id; one of the others may be the member.
            }
        }
        return Optional.empty();
    }

    private String json(Map<String, Object> payload) {
        try {
            return mapper.writeValueAsString(payload);
        } catch (JacksonException e) {
            return "{}";
        }
    }
}
