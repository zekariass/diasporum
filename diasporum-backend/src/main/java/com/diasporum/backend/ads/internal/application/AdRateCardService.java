package com.diasporum.backend.ads.internal.application;

import static com.diasporum.backend.ads.internal.application.AdAccess.bad;
import static com.diasporum.backend.ads.internal.application.AdAccess.conflict;
import static com.diasporum.backend.ads.internal.application.AdAccess.notFound;

import com.diasporum.backend.ads.internal.domain.AdModels.PricingOfferView;
import com.diasporum.backend.ads.internal.domain.AdModels.PricingRateView;
import com.diasporum.backend.ads.internal.domain.AdModels.RateCardInput;
import com.diasporum.backend.ads.internal.domain.AdModels.RateCardRow;
import com.diasporum.backend.ads.internal.domain.AdModels.RateCardUpdate;
import com.diasporum.backend.ads.internal.domain.AdModels.RateCardView;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.identity.IdentityApi.ProfileSummary;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import com.diasporum.backend.taxonomy.TaxonomyApi.CountryView;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Platform-owned ad pricing (docs/ads/rate-card-pricing.md). Rates are configuration
 * keyed by country and charge model; the advertiser's country of residence — never
 * IP — selects the market, and the global default row fills per-model gaps. Campaigns
 * snapshot the resolved rate at save time, so editing a card never reprices existing
 * campaigns.
 */
@Service
public class AdRateCardService {

    static final Set<String> CHARGE_MODELS = Set.of("FLAT", "CPM", "CPC");
    /** Resolution order in the pricing offer: flat fee first, then per-delivery models. */
    static final List<String> OFFER_ORDER = List.of("FLAT", "CPM", "CPC");

    private final AdsRepository repository;
    private final AdAccess access;
    private final IdentityApi identity;
    private final TaxonomyApi taxonomy;

    public AdRateCardService(AdsRepository repository, AdAccess access, IdentityApi identity,
            TaxonomyApi taxonomy) {
        this.repository = repository;
        this.access = access;
        this.identity = identity;
        this.taxonomy = taxonomy;
    }

    // ------------------------------------------------------------------ resolution

    /**
     * The rate one charge model costs in the advertiser's market. Campaign saving
     * snapshots this onto the campaign row; {@code AD_RATE_UNAVAILABLE} when neither
     * the country nor the global default prices the model.
     */
    public RateCardRow resolve(UUID advertiserUserId, String chargeModel) {
        UUID countryId = pricingCountry(advertiserUserId);
        return repository.rateCard(countryId, chargeModel)
                .or(() -> repository.rateCard(null, chargeModel))
                .orElseThrow(() -> conflict("AD_RATE_UNAVAILABLE"));
    }

    /** The pricing offer the campaign editor presents for the caller's market. */
    public PricingOfferView offer(UUID userId) {
        UUID countryId = pricingCountry(userId);
        String countryName = taxonomy.findCountryById(countryId).map(CountryView::name).orElse(null);
        List<PricingRateView> rates = new ArrayList<>();
        for (String model : OFFER_ORDER) {
            repository.rateCard(countryId, model).or(() -> repository.rateCard(null, model))
                    .ifPresent(row -> rates.add(new PricingRateView(model, row.rateMinor(), row.currencyCode())));
        }
        return new PricingOfferView(countryId, countryName, List.copyOf(rates));
    }

    /** Country of residence on the profile — the same resolution rule as billing. */
    private UUID pricingCountry(UUID userId) {
        return identity.profileSummary(userId).map(ProfileSummary::currentCountryId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.UNPROCESSABLE_ENTITY, "AD_PRICING_COUNTRY_REQUIRED"));
    }

    // ------------------------------------------------------------------ admin CRUD

    public List<RateCardView> list(UUID admin) {
        access.requireAdmin(admin);
        return repository.rateCards();
    }

    @Transactional
    public RateCardView create(UUID admin, RateCardInput input) {
        access.requireAdmin(admin);
        String chargeModel = normalizeModel(input == null ? null : input.chargeModel());
        long rate = normalizeRate(input == null ? null : input.rateMinor());
        String currency = normalizeCurrency(input == null ? null : input.currencyCode());
        UUID country = normalizeCountry(input == null ? null : input.countryId());
        requireCurrencyConsistency(country, currency);
        UUID id;
        try {
            id = repository.insertRateCard(country, chargeModel, rate, currency);
        } catch (DuplicateKeyException e) {
            throw conflict("AD_RATE_DUPLICATE");
        }
        access.audit(admin, "AD_RATE_CARD_CREATED", "AD_RATE_CARD", id, Map.of(
                "countryId", country == null ? "" : country.toString(),
                "chargeModel", chargeModel, "rateMinor", rate, "currencyCode", currency));
        return repository.rateCardView(id).orElseThrow();
    }

    @Transactional
    public RateCardView update(UUID admin, UUID id, RateCardUpdate input) {
        access.requireAdmin(admin);
        RateCardView existing = repository.rateCardView(id).orElseThrow(() -> notFound("AD_RATE_CARD_NOT_FOUND"));
        long rate = input == null || input.rateMinor() == null ? existing.rateMinor() : input.rateMinor();
        if (rate <= 0) throw bad("AD_RATE_INVALID");
        boolean active = input == null || input.active() == null ? existing.active() : input.active();
        repository.updateRateCard(id, rate, active);
        access.audit(admin, "AD_RATE_CARD_UPDATED", "AD_RATE_CARD", id,
                Map.of("rateMinor", rate, "active", active));
        return repository.rateCardView(id).orElseThrow();
    }

    @Transactional
    public void delete(UUID admin, UUID id) {
        access.requireAdmin(admin);
        RateCardView existing = repository.rateCardView(id).orElseThrow(() -> notFound("AD_RATE_CARD_NOT_FOUND"));
        repository.deleteRateCard(id);
        access.audit(admin, "AD_RATE_CARD_DELETED", "AD_RATE_CARD", id, Map.of(
                "countryId", existing.countryId() == null ? "" : existing.countryId().toString(),
                "chargeModel", existing.chargeModel()));
    }

    // ------------------------------------------------------------------ validation

    private static String normalizeModel(String chargeModel) {
        String model = chargeModel == null || chargeModel.isBlank() ? null
                : chargeModel.trim().toUpperCase(java.util.Locale.ROOT);
        if (model == null || !CHARGE_MODELS.contains(model)) throw bad("AD_RATE_MODEL_INVALID");
        return model;
    }

    private static long normalizeRate(Long rateMinor) {
        if (rateMinor == null || rateMinor <= 0) throw bad("AD_RATE_INVALID");
        return rateMinor;
    }

    private String normalizeCurrency(String currencyCode) {
        String currency = currencyCode == null || currencyCode.isBlank() ? null
                : currencyCode.trim().toUpperCase(java.util.Locale.ROOT);
        if (currency == null || !currency.matches("[A-Z]{3}") || !repository.currencyActive(currency)) {
            throw bad("AD_RATE_CURRENCY_INVALID");
        }
        return currency;
    }

    private UUID normalizeCountry(UUID countryId) {
        if (countryId == null) return null;
        if (!taxonomy.isCountryActive(countryId)) throw bad("AD_RATE_COUNTRY_INVALID");
        return countryId;
    }

    /** Application-level mirror of the V64 trigger so the client gets the machine code, not a 500. */
    private void requireCurrencyConsistency(UUID countryId, String currency) {
        if (repository.exists("SELECT 1 FROM ad_rate_cards WHERE country_id IS NOT DISTINCT FROM ?"
                + " AND currency_code<>?", countryId, currency)) {
            throw conflict("AD_RATE_CURRENCY_MISMATCH");
        }
    }
}
