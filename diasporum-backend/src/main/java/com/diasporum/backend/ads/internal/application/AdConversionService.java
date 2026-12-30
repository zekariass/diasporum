package com.diasporum.backend.ads.internal.application;

import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository.AttributableClick;
import com.diasporum.backend.businessdirectory.BusinessSavedEvent;
import com.diasporum.backend.events.EventsApi.TicketOrderPaidEvent;
import com.diasporum.backend.messaging.MessagingApi.DirectMessageSentEvent;
import com.diasporum.backend.shopmarketplace.ShopMarketplaceApi.OrderPaidEvent;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Click-through conversion attribution.
 *
 * <p><b>Definition.</b> A conversion is a member who made a <em>valid</em> click on an ad (a
 * counted, non-self click: see {@code AdDeliveryService}) and then, within
 * {@value #WINDOW_DAYS} days of that click, performs the ad's target action:
 * <ul>
 *   <li>{@code CONTACT}: sends a direct message to the advertiser, the individual advertiser
 *       personally or the advertising business account (any campaign, any context; dating
 *       chats are never observed);</li>
 *   <li>{@code PURCHASE}: pays for an order containing the promoted shop product, or gets a
 *       ticket (paid or free) for the promoted event;</li>
 *   <li>{@code SAVE}: saves the promoted business profile.</li>
 * </ul>
 * Attribution is last click: one action credits only the matching campaign the member clicked
 * most recently, on the creative, placement and community of that click. Each (member,
 * campaign) converts at most once. Conversions land in {@code ad_campaign_metrics.conversions_count}
 * on the day of the action (campaign timezone).
 *
 * <p><b>Signals.</b> Only actions the backend already records are used, through the owning
 * modules' public domain events (messaging, shop, events, business directory); the ads
 * module never reaches into those modules. Events are handled after the source transaction
 * commits, in a separate transaction, and every failure is swallowed: attribution can never
 * break or slow down a purchase, message or save. A crash between the two commits loses that
 * one conversion, which is acceptable for reporting.
 *
 * <p><b>Privacy.</b> Advertisers only ever see daily counts. The viewer id of a click is kept
 * for at most 8 days and deleted when it converts; the conversion row stores only a SHA-256 of
 * (campaign, viewer) to count each viewer once, and is purged after the campaign ends.
 */
@Service
public class AdConversionService {

    private static final Logger log = LoggerFactory.getLogger(AdConversionService.class);

    static final int WINDOW_DAYS = 7;

    /** Campaign predicates (over campaign alias {@code c}); fixed SQL, arguments bound. */
    private static final String ADVERTISER_USER = "c.individual_user_id=?";
    private static final String ADVERTISER_BUSINESS = "c.business_account_id=?";
    private static final String PROMOTES = "EXISTS(SELECT 1 FROM ad_creatives cr"
            + " JOIN ad_creative_sources s ON s.creative_id=cr.id WHERE cr.campaign_id=c.id"
            + " AND s.source_type=? AND s.source_id=?)";
    private static final String PROMOTES_ANY = "EXISTS(SELECT 1 FROM ad_creatives cr"
            + " JOIN ad_creative_sources s ON s.creative_id=cr.id WHERE cr.campaign_id=c.id"
            + " AND s.source_type=? AND s.source_id=ANY(?::uuid[]))";

    private final AdsRepository repository;
    private final TransactionTemplate tx;

    public AdConversionService(AdsRepository repository, PlatformTransactionManager transactionManager) {
        this.repository = repository;
        this.tx = new TransactionTemplate(transactionManager);
        this.tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onDirectMessage(DirectMessageSentEvent event) {
        // Businesses replying to customers are not ad viewers.
        if (event.senderBusinessAccountId() != null || event.senderUserId() == null) return;
        if (event.recipientBusinessAccountId() != null) {
            convert(event.senderUserId(), "CONTACT", "messaging", ADVERTISER_BUSINESS,
                    event.recipientBusinessAccountId());
        } else if (event.recipientUserId() != null) {
            convert(event.senderUserId(), "CONTACT", "messaging", ADVERTISER_USER, event.recipientUserId());
        }
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onShopOrderPaid(OrderPaidEvent event) {
        if (event.customerUserId() == null || event.productIds() == null || event.productIds().isEmpty()) return;
        convert(event.customerUserId(), "PURCHASE", "shopmarketplace", PROMOTES_ANY, "SHOP_PRODUCT",
                uuidArray(event.productIds()));
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onTicketOrderPaid(TicketOrderPaidEvent event) {
        if (event.buyerUserId() == null || event.eventId() == null) return;
        convert(event.buyerUserId(), "PURCHASE", "events", PROMOTES, "EVENT", event.eventId());
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onBusinessSaved(BusinessSavedEvent event) {
        if (event.userId() == null || event.businessId() == null) return;
        convert(event.userId(), "SAVE", "businessdirectory", PROMOTES, "BUSINESS_PROFILE", event.businessId());
    }

    /**
     * Credits the viewer's latest matching click, if any, once. Returns the converted
     * campaign (for tests); never throws.
     */
    Optional<UUID> convert(UUID viewerId, String type, String sourceModule, String match, Object... args) {
        try {
            return Optional.ofNullable(tx.execute(status -> {
                Optional<AttributableClick> click = repository.latestAttributableClick(viewerId, WINDOW_DAYS,
                        match, args);
                if (click.isEmpty()) return null;
                AttributableClick c = click.get();
                boolean counted = repository.insertConversion(c, viewerId, type, sourceModule);
                if (counted) repository.addConversionMetric(c);
                // Converted, or converted before: either way this viewer is no longer tracked here.
                repository.deleteClickAttribution(c.campaignId(), viewerId);
                return counted ? c.campaignId() : null;
            }));
        } catch (RuntimeException e) {
            log.warn("ads: conversion attribution failed for a {} signal: {}", type, e.toString());
            return Optional.empty();
        }
    }

    private static String uuidArray(List<UUID> ids) {
        return ids.stream().map(UUID::toString).collect(Collectors.joining(",", "{", "}"));
    }
}
