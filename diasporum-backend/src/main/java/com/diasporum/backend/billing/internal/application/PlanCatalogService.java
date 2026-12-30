package com.diasporum.backend.billing.internal.application;

import com.diasporum.backend.billing.BillingApi;
import com.diasporum.backend.billing.internal.domain.PlanFeatures;
import com.diasporum.backend.billing.internal.domain.PlanFeatures.Kind;
import com.diasporum.backend.billing.internal.domain.PlanFeatures.PlanFeature;
import com.diasporum.backend.billing.internal.domain.PlanFeatures.Setting;
import com.diasporum.backend.billing.internal.infrastructure.persistence.BillingPurchaseRepository;
import com.diasporum.backend.billing.internal.infrastructure.persistence.PlanCatalogRepository;
import com.diasporum.backend.billing.internal.infrastructure.persistence.PlanCatalogRepository.EntitlementRow;
import com.diasporum.backend.billing.internal.infrastructure.persistence.PlanCatalogRepository.PlanRow;
import com.diasporum.backend.billing.internal.infrastructure.persistence.PlanCatalogRepository.PriceRow;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** What each plan contains: admin configuration, and the same facts for members' plan screens. */
@Service
public class PlanCatalogService {

    private static final Set<String> QUOTA_PERIODS = Set.of("DAY", "WEEK", "MONTH", "YEAR");
    private static final long MAX_LIMIT = 10_000_000;

    private final PlanCatalogRepository repository;
    private final BillingAdminService admin;
    private final BillingPurchaseRepository purchases;
    private final BillingApi billing;

    public PlanCatalogService(PlanCatalogRepository repository, BillingAdminService admin,
            BillingPurchaseRepository purchases, BillingApi billing) {
        this.repository = repository;
        this.admin = admin;
        this.purchases = purchases;
        this.billing = billing;
    }

    // ---- admin ----

    public record FeatureView(String featureKey, String displayName, String description, String group,
            Kind kind, String quotaScope, boolean limitRequired, boolean enabled, Long quantityLimit,
            String resetPeriod, List<SettingView> settings) {
    }

    public record SettingView(String name, String label, int min, int max, int value) {
    }

    public record PlanView(String planKey, String accountType, String displayName, String description,
            boolean free, boolean onSale, long subscribers, List<FeatureView> features, List<PriceRow> prices) {
    }

    public record BusinessPlanView(UUID businessAccountId, String businessName, String planKey,
            String planName, Instant endsAt) {
    }

    @Transactional(readOnly = true)
    public List<PlanView> plans(UUID actor) {
        admin.requireGlobalAdmin(actor);
        return repository.plans().stream().map(this::view).toList();
    }

    @Transactional
    public PlanView updatePlan(UUID actor, String planKey, String displayName, String description,
            Boolean onSale) {
        admin.requireGlobalAdmin(actor);
        PlanRow plan = plan(planKey);
        String name = displayName == null ? plan.displayName() : displayName.trim();
        String about = description == null ? plan.description() : description.trim();
        if (name.isEmpty() || name.length() > 60 || (about != null && about.length() > 300)) {
            throw bad("BILLING_PLAN_TEXT_INVALID");
        }
        boolean sale = onSale == null ? plan.onSale() : onSale;
        repository.updatePlan(plan.id(), name, about, sale);
        purchases.audit(actor, "BILLING_PLAN_UPDATED", "BILLING_PLAN", plan.id(),
                BillingSubscriptionService.json("planKey", plan.planKey(), "displayName", name,
                        "onSale", String.valueOf(sale)));
        return view(plan(planKey));
    }

    @Transactional
    public PlanView updateFeature(UUID actor, String planKey, String featureKey, boolean enabled,
            Long quantityLimit, String resetPeriod, Map<String, Object> settings) {
        admin.requireGlobalAdmin(actor);
        PlanRow plan = plan(planKey);
        PlanFeature feature = PlanFeatures.find(plan.accountType(), upper(featureKey))
                .orElseThrow(() -> bad("BILLING_FEATURE_NOT_CONFIGURABLE"));
        Long limit = feature.kind() == Kind.SWITCH ? null : quantityLimit;
        if (limit != null && (limit < 0 || limit > MAX_LIMIT)) {
            throw bad("INVALID_ENTITLEMENT_QUOTA");
        }
        if (enabled && limit == null && feature.limitRequired()) {
            throw bad("BILLING_LIMIT_REQUIRED");
        }
        String period = switch (feature.kind()) {
            case SWITCH -> null;
            case LIMIT -> "NEVER";
            case QUOTA -> resetPeriod == null ? "MONTH" : upper(resetPeriod);
        };
        if (feature.kind() == Kind.QUOTA && !QUOTA_PERIODS.contains(period)) {
            throw bad("INVALID_ENTITLEMENT_QUOTA");
        }
        var config = new LinkedHashMap<String, Object>();
        for (Setting s : feature.settings()) {
            Object raw = settings == null ? null : settings.get(s.name());
            int value;
            try {
                value = raw == null ? s.defaultValue() : Integer.parseInt(raw.toString());
            } catch (NumberFormatException e) {
                throw bad("BILLING_SETTING_INVALID");
            }
            if (value < s.min() || value > s.max()) {
                throw bad("BILLING_SETTING_INVALID");
            }
            config.put(s.name(), value);
        }
        repository.upsertEntitlement(plan.id(), feature.key(), enabled, limit, period, config);
        purchases.audit(actor, "BILLING_PLAN_FEATURE_UPDATED", "BILLING_PLAN", plan.id(),
                BillingSubscriptionService.json("planKey", plan.planKey(), "featureKey", feature.key(),
                        "enabled", String.valueOf(enabled), "limit", String.valueOf(limit),
                        "period", String.valueOf(period), "settings", config.toString()));
        return view(plan(planKey));
    }

    @Transactional(readOnly = true)
    public List<BusinessPlanView> businesses(UUID actor, String query) {
        admin.requireGlobalAdmin(actor);
        return repository.businesses(query == null ? "" : query.trim(), 30);
    }

    /**
     * Puts a business account on a plan until {@code endsAt} (null: until changed), replacing
     * its current one. BUSINESS_FREE simply ends the paid plan. Used once the business has paid
     * outside the app.
     */
    @Transactional
    public BusinessPlanView setBusinessPlan(UUID actor, UUID businessAccountId, String planKey,
            Instant endsAt) {
        admin.requireGlobalAdmin(actor);
        PlanRow plan = plan(planKey);
        if (!"BUSINESS".equals(plan.accountType())) {
            throw bad("BILLING_PLAN_NOT_BUSINESS");
        }
        if (endsAt != null && !endsAt.isAfter(Instant.now())) {
            throw bad("BILLING_PLAN_END_INVALID");
        }
        if (repository.lockBusiness(businessAccountId).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "BUSINESS_ACCOUNT_NOT_FOUND");
        }
        repository.endBusinessSubscriptions(businessAccountId);
        if (!plan.free()) {
            repository.grantBusinessPlan(businessAccountId, plan.id(), endsAt);
        }
        purchases.audit(actor, "BILLING_BUSINESS_PLAN_SET", "BUSINESS_ACCOUNT", businessAccountId,
                BillingSubscriptionService.json("planKey", plan.planKey(), "endsAt", String.valueOf(endsAt)));
        return repository.business(businessAccountId);
    }

    private PlanView view(PlanRow plan) {
        Map<String, EntitlementRow> rows = repository.entitlements(plan.id());
        var features = new ArrayList<FeatureView>();
        for (PlanFeature f : PlanFeatures.forAccount(plan.accountType())) {
            EntitlementRow row = rows.get(f.key());
            if (row == null) {
                continue;
            }
            features.add(new FeatureView(f.key(), row.displayName(), row.description(), f.group(), f.kind(),
                    row.quotaScope(), f.limitRequired(), row.enabled(), row.quantityLimit(),
                    row.resetPeriod(), f.settings().stream()
                            .map(s -> new SettingView(s.name(), s.label(), s.min(), s.max(),
                                    setting(row.config(), s))).toList()));
        }
        return new PlanView(plan.planKey(), plan.accountType(), plan.displayName(), plan.description(),
                plan.free(), plan.onSale(), repository.subscribers(plan.id()), List.copyOf(features),
                plan.free() ? List.of() : repository.currentPrices(plan.id()));
    }

    // ---- members ----

    /** @param remaining uses left now, for the member's own per-period features; null otherwise */
    public record Benefit(String featureKey, Long limit, String resetPeriod, String quotaScope,
            Long remaining, Map<String, Integer> settings) {
    }

    public record PlanOffer(String planKey, String planName, String description, List<Benefit> benefits) {
    }

    /** What the member has now and, when a personal plan is on sale, what it would add. */
    public record MemberBenefits(boolean premium, List<Benefit> benefits, PlanOffer offer) {
    }

    @Transactional
    public MemberBenefits memberBenefits(UUID userId) {
        boolean premium = billing.hasActivePremium(userId);
        List<PlanRow> plans = repository.plans();
        PlanRow own = (premium ? purchases.liveSubscription(userId) : java.util.Optional
                .<com.diasporum.backend.billing.internal.domain.BillingModels.SubscriptionView>empty())
                .flatMap(s -> plans.stream().filter(p -> p.id().equals(s.planId())).findFirst())
                .or(() -> plans.stream().filter(p -> p.planKey().equals("FREE")).findFirst())
                .orElseThrow();
        PlanOffer offer = plans.stream()
                .filter(p -> "PERSONAL".equals(p.accountType()) && !p.free() && p.onSale()).findFirst()
                .map(p -> new PlanOffer(p.planKey(), p.displayName(), p.description(), benefits(p, null)))
                .orElse(null);
        return new MemberBenefits(premium, benefits(own, userId), offer);
    }

    private List<Benefit> benefits(PlanRow plan, UUID userId) {
        Map<String, EntitlementRow> rows = repository.entitlements(plan.id());
        var out = new ArrayList<Benefit>();
        for (PlanFeature f : PlanFeatures.forAccount(plan.accountType())) {
            EntitlementRow row = rows.get(f.key());
            if (row == null || !row.enabled() || !row.active()) {
                continue;
            }
            Long remaining = null;
            if (userId != null && f.kind() == Kind.QUOTA && "ACCOUNT".equals(row.quotaScope())) {
                var preview = billing.preview(userId, null, f.key(), null, null, 1);
                remaining = preview.availableCredits() != null ? preview.availableCredits()
                        : preview.remainingFreeQuota();
            }
            var settings = new LinkedHashMap<String, Integer>();
            f.settings().forEach(s -> settings.put(s.name(), setting(row.config(), s)));
            out.add(new Benefit(f.key(), row.quantityLimit(), row.resetPeriod(), row.quotaScope(),
                    remaining, settings));
        }
        return List.copyOf(out);
    }

    // ---- helpers ----

    private static int setting(Map<String, Object> config, Setting s) {
        return config.get(s.name()) instanceof Number n ? n.intValue() : s.defaultValue();
    }

    private PlanRow plan(String planKey) {
        String key = upper(planKey);
        return repository.plans().stream().filter(p -> p.planKey().equals(key)).findFirst()
                .orElseThrow(() -> bad("BILLING_PLAN_NOT_FOUND"));
    }

    private static String upper(String value) {
        return value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
    }

    private static ResponseStatusException bad(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }
}
