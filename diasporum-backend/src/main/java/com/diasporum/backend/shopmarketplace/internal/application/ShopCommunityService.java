package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.forbidden;

import com.diasporum.backend.community.CommunityApi;
import com.diasporum.backend.shopmarketplace.internal.domain.ShopModels.ShopCommunityView;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import com.diasporum.backend.taxonomy.TaxonomyApi.CommunityView;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Shop ↔ community targeting ({@code shop_communities}). A shop lists the communities it markets
 * to, with at most one home community. Buyers can filter discovery by community, but are never
 * blocked from buying outside their own; payments keep following market and corridor rules.
 */
@Service
public class ShopCommunityService {
    static final int MAX_COMMUNITIES = 10;

    private final JdbcTemplate jdbc;
    private final SellerAccessPolicy policy;
    private final CommunityApi communityApi;
    private final TaxonomyApi taxonomy;

    public ShopCommunityService(ShopSupport support, SellerAccessPolicy policy, CommunityApi communityApi,
            TaxonomyApi taxonomy) {
        this.jdbc = support.jdbc();
        this.policy = policy;
        this.communityApi = communityApi;
        this.taxonomy = taxonomy;
    }

    /** The shop's active communities, home first. Inactive communities are hidden, not deleted. */
    public List<ShopCommunityView> communities(UUID shopId) {
        List<ShopCommunityView> views = new ArrayList<>();
        jdbc.query("SELECT community_id,is_home FROM shop_communities WHERE shop_id=? ORDER BY is_home DESC,created_at",
                rs -> {
                    UUID id = rs.getObject(1, UUID.class);
                    Optional<CommunityView> c = taxonomy.findCommunityById(id);
                    if (c.isPresent() && c.get().active()) {
                        views.add(new ShopCommunityView(id, c.get().name(), c.get().slug(), rs.getBoolean(2)));
                    }
                }, shopId);
        return views;
    }

    /** The shop's communities for any seller-side member of the shop. */
    public List<ShopCommunityView> forSeller(UUID actor, UUID shopId) {
        policy.requireShop(actor, shopId, null);
        return communities(shopId);
    }

    /**
     * Replaces the shop's communities. The home community, when given, is added to the list if
     * missing and requires the acting seller to be an active member of it.
     */
    @Transactional
    public List<ShopCommunityView> replace(UUID actor, UUID shopId, List<UUID> communityIds, UUID homeCommunityId) {
        policy.requireShop(actor, shopId, SellerAccessPolicy.SHOP_ADMIN);
        Set<UUID> ids = new LinkedHashSet<>(communityIds == null ? List.of() : communityIds);
        ids.remove(null);
        if (homeCommunityId != null) {
            ids.add(homeCommunityId);
        }
        if (ids.size() > MAX_COMMUNITIES) {
            throw badRequest("TOO_MANY_COMMUNITIES");
        }
        for (UUID id : ids) {
            if (!taxonomy.isCommunityActive(id)) {
                throw badRequest("COMMUNITY_NOT_AVAILABLE");
            }
        }
        if (homeCommunityId != null && !communityApi.isActiveMember(actor, homeCommunityId)) {
            throw forbidden("HOME_COMMUNITY_MEMBERSHIP_REQUIRED");
        }
        jdbc.update("DELETE FROM shop_communities WHERE shop_id=?", shopId);
        for (UUID id : ids) {
            jdbc.update("INSERT INTO shop_communities(shop_id,community_id,is_home) VALUES(?,?,?)", shopId, id,
                    id.equals(homeCommunityId));
        }
        return communities(shopId);
    }
}
