package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.notFound;

import com.diasporum.backend.moderation.ModerationApi;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * User reports of shops and products. The shop authorizes the target (it must exist and not be
 * the reporter's own shop) and hands it to the shared {@link ModerationApi} intake, scoped to
 * the shop's primary market country. Moderators act on reports through the admin product and
 * shop moderation endpoints.
 */
@Service
public class ShopReportService {
    private final JdbcTemplate jdbc;
    private final ModerationApi moderation;
    private final SellerAccessPolicy policy;

    public ShopReportService(ShopSupport support, ModerationApi moderation, SellerAccessPolicy policy) {
        this.jdbc = support.jdbc();
        this.moderation = moderation;
        this.policy = policy;
    }

    @Transactional
    public UUID reportProduct(UUID reporter, UUID productId, String reason, String details) {
        Object[] target = jdbc.query("SELECT s.primary_market_country_id,s.seller_id FROM products p JOIN shops s "
                + "ON s.id=p.shop_id WHERE p.id=? AND p.deleted_at IS NULL AND p.status<>'DRAFT'",
                rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)} : null,
                productId);
        if (target == null) {
            throw notFound("PRODUCT_NOT_FOUND");
        }
        return report(reporter, "PRODUCT", productId, target, reason, details);
    }

    @Transactional
    public UUID reportShop(UUID reporter, UUID shopId, String reason, String details) {
        Object[] target = jdbc.query("SELECT primary_market_country_id,seller_id FROM shops WHERE id=? "
                + "AND status<>'DRAFT'", rs -> rs.next() ? new Object[] {rs.getObject(1, UUID.class),
                        rs.getObject(2, UUID.class)} : null, shopId);
        if (target == null) {
            throw notFound("SHOP_NOT_FOUND");
        }
        return report(reporter, "SHOP", shopId, target, reason, details);
    }

    private UUID report(UUID reporter, String type, UUID targetId, Object[] target, String reason, String details) {
        if (policy.sellerRecipients((UUID) target[1]).contains(reporter)) {
            throw badRequest("CANNOT_REPORT_OWN_SHOP");
        }
        String trimmed = details == null || details.isBlank() ? null : details.trim();
        return moderation.report(reporter, type, targetId, (UUID) target[0], null,
                reason == null ? null : reason.trim().toUpperCase(), trimmed);
    }
}
