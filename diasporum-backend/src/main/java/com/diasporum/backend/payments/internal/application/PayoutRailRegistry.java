package com.diasporum.backend.payments.internal.application;

import java.util.List;
import java.util.Optional;
import org.springframework.stereotype.Component;

/** Payout rail adapters by provider key. Empty until a verified, approved rail is implemented. */
@Component
public class PayoutRailRegistry {
    private final List<PayoutRailAdapter> adapters;

    public PayoutRailRegistry(List<PayoutRailAdapter> adapters) {
        this.adapters = List.copyOf(adapters);
    }

    public Optional<PayoutRailAdapter> find(String providerKey) {
        return adapters.stream().filter(a -> a.providerKey().equals(providerKey)).findFirst();
    }
}
