package com.diasporum.backend.ads.internal.application;

import static com.diasporum.backend.ads.internal.application.AdAccess.bad;
import static com.diasporum.backend.ads.internal.application.AdAccess.conflict;
import static com.diasporum.backend.ads.internal.application.AdAccess.notFound;

import com.diasporum.backend.ads.internal.domain.AdModels.BoostPackInput;
import com.diasporum.backend.ads.internal.domain.AdModels.BoostPackView;
import com.diasporum.backend.ads.internal.domain.AdModels.CampaignRow;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdBoostPackRepository;
import com.diasporum.backend.billing.BillingPurchasesApi;
import com.diasporum.backend.billing.BillingPurchasesApi.PaymentOption;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Packs of views members buy through the App Store and Google Play. The stores set and collect
 * the price; for the campaign a pack is worth its views at the campaign's own CPM rate.
 */
@Service
public class AdBoostPackService {

    public static final String STORE = "STORE";
    public static final String LOCAL = "LOCAL";

    private final AdBoostPackRepository packs;
    private final AdAccess access;
    private final BillingPurchasesApi purchases;

    public AdBoostPackService(AdBoostPackRepository packs, AdAccess access, BillingPurchasesApi purchases) {
        this.packs = packs;
        this.access = access;
        this.purchases = purchases;
    }

    /**
     * How a member pays for ads in the app they are using: {@code route} is STORE (buy one of
     * {@code packs}, which may be none), LOCAL (pay any amount with one of {@code options}) or null
     * when they cannot.
     */
    public record PayWith(String route, List<PaymentOption> options, List<BoostPackView> packs) {
    }

    public PayWith payWith(UUID actor, String currencyCode, String platform) {
        List<PaymentOption> options = purchases.oneTimePaymentOptions(actor, currencyCode, platform);
        if (options.stream().noneMatch(PaymentOption::store)) {
            return new PayWith(options.isEmpty() ? null : LOCAL, options, List.of());
        }
        return new PayWith(STORE, options, packs.all().stream().filter(BoostPackView::active).toList());
    }

    /**
     * The pack an unpaid boost was made with, as it was agreed: it pays for exactly what is due,
     * even when the pack has since been changed or switched off.
     */
    Optional<BoostPackView> agreed(CampaignRow row, long due) {
        if (row.boostPackId() == null || row.budgetLimitMinor() == null || due != row.budgetLimitMinor()
                || row.bidAmountMinor() == null) {
            return Optional.empty();
        }
        return packs.pack(row.boostPackId()).map(p -> new BoostPackView(p.id(),
                (int) (due * 1000 / row.bidAmountMinor()), p.days(), p.storeProductId(), true));
    }

    public BoostPackView require(UUID packId) {
        return packs.pack(packId).filter(BoostPackView::active)
                .orElseThrow(() -> conflict("AD_BOOST_PACK_NOT_AVAILABLE"));
    }

    static long worthMinor(BoostPackView pack, long cpmRateMinor) {
        return Math.max(1, Math.ceilDiv(pack.views() * cpmRateMinor, 1000));
    }

    // ------------------------------------------------------------------ admin

    public List<BoostPackView> list(UUID admin) {
        access.requireAdmin(admin);
        return packs.all();
    }

    @Transactional
    public BoostPackView save(UUID admin, UUID id, BoostPackInput input) {
        access.requireAdmin(admin);
        String product = input == null || input.storeProductId() == null ? "" : input.storeProductId().trim();
        if (input == null || input.views() < 100 || input.views() > 10_000_000 || input.days() < 1
                || input.days() > AdBoostService.MAX_DAYS || !product.matches("[A-Za-z0-9._:-]{1,200}")) {
            throw bad("AD_BOOST_PACK_INVALID");
        }
        BoostPackInput clean = new BoostPackInput(input.views(), input.days(), product, input.active());
        UUID saved;
        try {
            saved = id == null ? packs.insert(clean) : packs.update(id, clean) ? id : null;
        } catch (DuplicateKeyException e) {
            throw conflict("AD_BOOST_PACK_DUPLICATE");
        }
        if (saved == null) throw notFound("AD_BOOST_PACK_NOT_FOUND");
        access.audit(admin, "AD_BOOST_PACK_SAVED", "AD_BOOST_PACK", saved, Map.of("views", clean.views(),
                "days", clean.days(), "storeProductId", product, "active", clean.active()));
        return packs.pack(saved).orElseThrow();
    }

    @Transactional
    public void delete(UUID admin, UUID id) {
        access.requireAdmin(admin);
        if (packs.awaited(id)) throw conflict("AD_BOOST_PACK_IN_USE");
        if (!packs.delete(id)) throw notFound("AD_BOOST_PACK_NOT_FOUND");
        access.audit(admin, "AD_BOOST_PACK_DELETED", "AD_BOOST_PACK", id, Map.of());
    }
}
