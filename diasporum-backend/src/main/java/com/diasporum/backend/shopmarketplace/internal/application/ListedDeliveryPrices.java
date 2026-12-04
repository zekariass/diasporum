package com.diasporum.backend.shopmarketplace.internal.application;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * What a shop's fixed-price shipping methods cost to a country, for display before checkout.
 * Nothing is quoted or persisted. Methods priced by weight or by a carrier need a parcel and an
 * address, so they are left out; checkout stays the authority on the amount charged.
 */
final class ListedDeliveryPrices {

    private static final String SQL = "SELECT m.id,m.method_type,m.currency_code::text,"
            + "(SELECT r.rate_amount_minor FROM shipping_method_rules r WHERE r.shipping_method_id=m.id "
            + "AND r.rule_type='BASE_RATE' ORDER BY r.priority DESC LIMIT 1) AS base,"
            + "(SELECT r.minimum_order_amount_minor FROM shipping_method_rules r WHERE r.shipping_method_id=m.id "
            + "AND r.rule_type='FREE_ABOVE_AMOUNT' ORDER BY r.priority DESC LIMIT 1) AS threshold "
            + "FROM shipping_methods m JOIN shipping_zones z ON z.id=m.shipping_zone_id AND z.status='ACTIVE' "
            + "WHERE m.shop_id=? AND m.status='ACTIVE' AND EXISTS(SELECT 1 FROM shipping_zone_countries zc "
            + "WHERE zc.shipping_zone_id=z.id AND zc.country_id=?)";

    private ListedDeliveryPrices() {
    }

    /** Method id to price in {@code currency}, for the methods that have a fixed one. */
    static Map<UUID, Long> forShop(JdbcTemplate jdbc, UUID shopId, UUID countryId, String currency,
            long subtotalMinor) {
        Map<UUID, Long> prices = new LinkedHashMap<>();
        jdbc.query(SQL, rs -> {
            String methodCurrency = rs.getString("currency_code");
            boolean currencyFits = methodCurrency == null || methodCurrency.trim().equals(currency);
            Long base = rs.getObject("base", Long.class);
            Long threshold = rs.getObject("threshold", Long.class);
            Long price = switch (rs.getString("method_type")) {
                case "FREE" -> Long.valueOf(0);
                case "FLAT_RATE" -> currencyFits ? base : null;
                case "FREE_ABOVE_THRESHOLD" -> threshold == null ? null
                        : subtotalMinor >= threshold ? Long.valueOf(0) : currencyFits ? base : null;
                default -> null;
            };
            if (price != null) {
                prices.put(rs.getObject("id", UUID.class), price);
            }
        }, shopId, countryId);
        return prices;
    }
}
