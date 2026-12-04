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
        return new PurchasedLabel("PURCHASED", "tx-" + n, "label-" + n, "TRK-SHIPPO-" + n,
                "https://track.example/" + n, "USPS", "Priority", null, null, null);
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
