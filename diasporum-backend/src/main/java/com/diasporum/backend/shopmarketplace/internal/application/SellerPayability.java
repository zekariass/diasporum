package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.placeholders;

import com.diasporum.backend.payments.PaymentsApi;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Per-shop payout readiness. A shop whose seller cannot be paid (no verified payout account on a
 * live payout route in the currency) stays visible but is not purchasable: product availability
 * says {@code SELLER_NOT_PAYABLE}, its cart lines carry that issue and checkout names the shop
 * ({@code SELLER_NOT_PAYABLE:<shop name>}) so the rest of the cart can be bought once they are
 * removed. Computed from local tables in two queries for any number of shops (no provider call).
 */
@Component
public class SellerPayability {
    static final String SELLER_NOT_PAYABLE = "SELLER_NOT_PAYABLE";

    private final JdbcTemplate jdbc;
    private final PaymentsApi payments;

    public SellerPayability(ShopSupport support, PaymentsApi payments) {
        this.jdbc = support.jdbc();
        this.payments = payments;
    }

    /** Whether the seller can be paid in {@code currency} (null = in any currency). */
    public boolean sellerPayable(UUID sellerId, String currency) {
        return sellerId != null && payments.payableSellers(List.of(sellerId), currency).contains(sellerId);
    }

    /** The shops among {@code shopIds} whose seller can be paid in {@code currency} (null = any). */
    public Set<UUID> payableShops(Collection<UUID> shopIds, String currency) {
        List<UUID> ids = shopIds.stream().filter(java.util.Objects::nonNull).distinct().toList();
        if (ids.isEmpty()) {
            return Set.of();
        }
        Map<UUID, UUID> sellerByShop = new HashMap<>();
        jdbc.query("SELECT id,seller_id FROM shops WHERE id IN (" + placeholders(ids.size()) + ")",
                rs -> {
                    sellerByShop.put(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class));
                }, ids.toArray());
        Set<UUID> payableSellers = payments.payableSellers(sellerByShop.values(), currency);
        Set<UUID> payable = new HashSet<>();
        sellerByShop.forEach((shop, seller) -> {
            if (payableSellers.contains(seller)) {
                payable.add(shop);
            }
        });
        return payable;
    }
}
