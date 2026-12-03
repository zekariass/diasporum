package com.diasporum.backend.servicemarketplace.internal.api.rest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import com.diasporum.backend.servicemarketplace.internal.domain.ServiceMarketplaceModels.ServiceRequest;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** The exact job location is a contact detail that only the request owner sees. */
class ServiceRequestViewPrivacyTest {

    private static ServiceRequest request(boolean owner, Double distance) {
        return new ServiceRequest(UUID.randomUUID(), UUID.randomUUID(), "Customer", UUID.randomUUID(),
                "Plumbing", null, UUID.randomUUID(), UUID.randomUUID(), 52.523456, 13.412345,
                "Fix sink", "Leaking", null, null, "EUR", null, "OPEN", null, Instant.now(),
                List.of(), distance, owner, Instant.now(), Instant.now());
    }

    @Test
    void ownersSeeTheExactLocationAndAddress() {
        ServiceRequest source = request(true, 1234.0);
        var view = ServiceMarketplaceController.requestView(source);
        assertEquals(52.523456, view.latitude());
        assertEquals(13.412345, view.longitude());
        assertEquals(source.addressId(), view.addressId());
        assertEquals(1234.0, view.distanceMeters());
    }

    @Test
    void providersOnlySeeAnApproximateLocationAndNoAddress() {
        var view = ServiceMarketplaceController.requestView(request(false, 1234.0));
        assertEquals(52.52, view.latitude());
        assertEquals(13.41, view.longitude());
        assertNull(view.addressId());
        assertEquals(2000.0, view.distanceMeters());
        assertEquals(1000.0, ServiceMarketplaceController.requestView(request(false, 15.0)).distanceMeters());
        assertNull(ServiceMarketplaceController.requestView(request(false, null)).distanceMeters());
    }
}
