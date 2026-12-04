package com.diasporum.backend.shopmarketplace;

import com.diasporum.backend.shopmarketplace.internal.application.ShippingProvider;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Test double for the Shippo adapter. Off by default so it changes nothing for tests that
 * do not opt in; when enabled it records label purchases and never calls Shippo.
 */
public class FakeShippoProvider implements ShippingProvider {

    public volatile boolean enabled;
    public final List<String> purchasedRateIds = new ArrayList<>();
    /** Upcoming purchases Shippo executes but whose answer is lost (timeout / 5xx). */
    public final java.util.concurrent.atomic.AtomicInteger lostAnswers = new java.util.concurrent.atomic.AtomicInteger();
    private final java.util.Map<String, PurchasedLabel> byKey = new java.util.concurrent.ConcurrentHashMap<>();

    @Override
    public String key() {
        return "SHIPPO";
    }

    @Override
    public boolean available() {
        return enabled;
    }

    @Override
    public List<ProviderRate> rates(ShipAddress from, ShipAddress to, List<Parcel> parcels) {
        return List.of();
    }

    @Override
    public synchronized PurchasedLabel purchaseLabel(String rateId, String idempotencyKey) {
        purchasedRateIds.add(rateId);
        int n = purchasedRateIds.size();
        PurchasedLabel label = new PurchasedLabel("PURCHASED", "tx-" + n, "label-" + n, "TRK-SHIPPO-" + n,
                "https://track.example/" + n, "USPS", "Priority", null, null, null);
        byKey.put(idempotencyKey + "|" + rateId, label);
        if (lostAnswers.getAndUpdate(v -> Math.max(0, v - 1)) > 0) {
            return new PurchasedLabel("UNCERTAIN", null, null, null, null, null, null, null, null, "timeout");
        }
        return label;
    }

    @Override
    public PurchasedLabel findPurchasedLabel(String rateId, String idempotencyKey) {
        return byKey.get(idempotencyKey + "|" + rateId);
    }

    public void reset() {
        purchasedRateIds.clear();
        byKey.clear();
        lostAnswers.set(0);
    }

    @Override
    public String labelUrl(String providerTransactionId) {
        return "https://labels.example/" + providerTransactionId;
    }

    @Override
    public boolean voidLabel(String providerTransactionId) {
        return true;
    }

    @Override
    public TrackingUpdate parseTrackingWebhook(Map<String, Object> payload) {
        return null;
    }
}
