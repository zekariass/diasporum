package com.diasporum.backend.ads.internal.application;

import com.diasporum.backend.ads.internal.domain.AdModels.CampaignRow;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository;
import com.diasporum.backend.businessaccounts.BusinessAccountsApi;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/** Advertiser/admin authorization, funding-driven activation and audit for the ads module. */
@Component
public class AdAccess {

    /** Business roles allowed to run ads for the account (same set as listing management). */
    static final Set<String> MANAGER_ROLES = Set.of("OWNER", "ADMINISTRATOR", "EDITOR", "LISTING_MANAGER");

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final BusinessAccountsApi businesses;
    private final AdsRepository repository;

    public AdAccess(JdbcTemplate jdbc, ObjectMapper json, BusinessAccountsApi businesses,
            AdsRepository repository) {
        this.jdbc = jdbc;
        this.json = json;
        this.businesses = businesses;
        this.repository = repository;
    }

    public List<UUID> manageableBusinessIds(UUID actor) {
        return businesses.membershipsOf(actor).stream()
                .filter(m -> "ACTIVE".equals(m.status()) && MANAGER_ROLES.contains(m.role()))
                .map(BusinessAccountsApi.AccountMembershipView::accountId).toList();
    }

    public boolean canManageBusiness(UUID actor, UUID businessAccountId) {
        return manageableBusinessIds(actor).contains(businessAccountId);
    }

    /** The campaign, if the actor is its individual advertiser or manages its business account. */
    public CampaignRow requireOwnCampaign(UUID actor, UUID campaignId, boolean lock) {
        CampaignRow c = repository.campaign(campaignId, lock).orElseThrow(() -> notFound("AD_CAMPAIGN_NOT_FOUND"));
        boolean own = actor.equals(c.individualUserId())
                || (c.businessAccountId() != null && canManageBusiness(actor, c.businessAccountId()));
        if (!own) throw notFound("AD_CAMPAIGN_NOT_FOUND");
        return c;
    }

    public void requireAdmin(UUID actor) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM global_user_roles WHERE user_id=?"
                + " AND role_key='PLATFORM_ADMIN' AND scope_type='GLOBAL' AND revoked_at IS NULL", Integer.class, actor);
        if (n == null || n == 0) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "PLATFORM_ADMIN_REQUIRED");
    }

    public void audit(UUID actor, String action, UUID campaignId, Map<String, Object> metadata) {
        audit(actor, action, "AD_CAMPAIGN", campaignId, metadata);
    }

    public void audit(UUID actor, String action, String targetType, UUID targetId, Map<String, Object> metadata) {
        jdbc.update("INSERT INTO audit_logs(actor_user_id,actor_type,action_key,target_type,target_id,metadata)"
                + " VALUES(?,'ADMIN',?,?,?,?::jsonb)", actor, action, targetType, targetId,
                json.writeValueAsString(metadata));
    }

    /** Funds available to deliver: credits minus accrued spend, capped by the budget limit. */
    public long available(CampaignRow c) {
        long credits = repository.credits(c.id());
        long ceiling = c.budgetLimitMinor() == null ? credits : Math.min(credits, c.budgetLimitMinor());
        return Math.max(0, ceiling - c.totalSpendMinor());
    }

    public boolean funded(CampaignRow c) {
        if ("FLAT".equals(c.chargeModel())) {
            return repository.credits(c.id()) >= c.fixedFeeAmountMinor();
        }
        return available(c) > 0;
    }

    /**
     * Moves a reviewed campaign to ACTIVE when funded (FLAT: the fee is recognised as
     * spend at activation), otherwise to PENDING_PAYMENT. Caller holds the row lock.
     */
    public String activateOrAwaitPayment(CampaignRow c) {
        if (!funded(c)) {
            if (!"PENDING_PAYMENT".equals(c.status())) {
                repository.restartUnseenBoost(c.id());
                repository.setStatus(c.id(), "PENDING_PAYMENT");
            }
            return "PENDING_PAYMENT";
        }
        repository.restartUnseenBoost(c.id());
        if ("FLAT".equals(c.chargeModel()) && c.totalSpendMinor() == 0) {
            repository.setTotalSpend(c.id(), c.fixedFeeAmountMinor());
        }
        repository.setStatus(c.id(), "ACTIVE");
        return "ACTIVE";
    }

    static ResponseStatusException bad(String code) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
    }

    static ResponseStatusException conflict(String code) {
        return new ResponseStatusException(HttpStatus.CONFLICT, code);
    }

    static ResponseStatusException notFound(String code) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, code);
    }
}
