package com.diasporum.backend.shopmarketplace.internal.application;

import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.badRequest;
import static com.diasporum.backend.shopmarketplace.internal.application.ShopSupport.forbidden;

import com.diasporum.backend.billing.BillingApi;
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
    private final BillingApi billing;

    public ShopCommunityService(ShopSupport support, SellerAccessPolicy policy, CommunityApi communityApi,
            TaxonomyApi taxonomy, BillingApi billing) {
        this.jdbc = support.jdbc();
        this.policy = policy;
        this.communityApi = communityApi;
        this.taxonomy = taxonomy;
        this.billing = billing;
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
     * Replaces the shop's communities. A shop may only market to communities its acting seller
     * belongs to: every community being <em>added</em> (and a changed home community) needs an
     * ACTIVE membership of the acting member (shop owner, or the Business Account OWNER/ADMINISTRATOR
     * acting for it). Targeting a community other than the actor's default one is a premium right,
     * exactly like publishing a post there ({@code FeedService.requirePostingRight}): it needs an
     * active paid subscription. Links that already exist are kept as they are (removing one never
     * needs a membership), so a colleague's earlier links never block an edit. Links to communities
     * that are switched off stay too: the seller doesn't see them, so leaving one out isn't a choice.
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
        Set<UUID> linked = new LinkedHashSet<>();
        UUID currentHome = null;
        for (var row : jdbc.queryForList("SELECT community_id,is_home FROM shop_communities WHERE shop_id=?", shopId)) {
            UUID id = (UUID) row.get("community_id");
            linked.add(id);
            if (Boolean.TRUE.equals(row.get("is_home"))) {
                currentHome = id;
            }
        }
        Set<UUID> toVerify = new LinkedHashSet<>();
        if (homeCommunityId != null && !homeCommunityId.equals(currentHome)) {
            toVerify.add(homeCommunityId);
        }
        for (UUID id : ids) {
            if (!linked.contains(id)) {
                toVerify.add(id);
            }
        }
        boolean extended = false;
        for (UUID id : toVerify) {
            if (!taxonomy.isCommunityActive(id)) {
                throw badRequest("COMMUNITY_NOT_AVAILABLE");
            }
            var membership = communityApi.membershipOf(actor, id).filter(m -> "ACTIVE".equals(m.status()));
            if (membership.isEmpty()) {
                throw forbidden(id.equals(homeCommunityId) ? "HOME_COMMUNITY_MEMBERSHIP_REQUIRED" : "NOT_A_MEMBER");
            }
            extended |= !"PRIMARY".equals(membership.get().membershipType());
        }
        if (extended && !billing.hasActivePremium(actor)) {
            throw forbidden("PREMIUM_REQUIRED");
        }
        UUID newHome = homeCommunityId;
        for (UUID id : linked) {
            if (!ids.contains(id) && !taxonomy.isCommunityActive(id)) {
                ids.add(id);
                if (homeCommunityId == null && id.equals(currentHome)) {
                    newHome = id;
                }
            }
        }
        jdbc.update("DELETE FROM shop_communities WHERE shop_id=?", shopId);
        for (UUID id : ids) {
            jdbc.update("INSERT INTO shop_communities(shop_id,community_id,is_home) VALUES(?,?,?)", shopId, id,
                    id.equals(newHome));
        }
        return communities(shopId);
    }
}
