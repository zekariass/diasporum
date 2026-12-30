package com.diasporum.backend.ads.internal.application;

import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository.GlobalFlag;
import com.diasporum.backend.ads.internal.infrastructure.persistence.AdsRepository.Viewer;
import com.diasporum.backend.billing.BillingApi;
import java.time.Instant;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Ad-network fill: feed ad slots that members' own campaigns leave empty may be
 * filled by an ad network (Google AdMob) in the app.
 * <p>
 * Members' ads always come first; the network only gets what is left over, never
 * shows to premium subscribers, and only in the feed. It is off unless the
 * {@code ADS_NETWORK_FILL} feature flag is on for the viewer's community, its
 * destination country, or globally (most specific row wins), so it can be turned
 * off for everyone at once without an app release.
 */
@Service
public class AdNetworkFillService {

    public static final String FLAG = "ADS_NETWORK_FILL";
    public static final String PROVIDER = "ADMOB";
    /** Placements a network ad may fill. */
    static final Set<String> PLACEMENTS = Set.of("FEED_NATIVE");

    private final AdsRepository repository;
    private final AdAccess access;
    private final BillingApi billing;

    public AdNetworkFillService(AdsRepository repository, AdAccess access, BillingApi billing) {
        this.repository = repository;
        this.access = access;
        this.billing = billing;
    }

    /** How many of the {@code requested} slots the network may fill after {@code served} own ads. */
    int slots(Viewer viewer, String placementCode, int requested, int served) {
        int left = requested - served;
        if (left <= 0 || placementCode == null || !PLACEMENTS.contains(placementCode)) return 0;
        if (!repository.networkFillEnabled(FLAG, viewer.community())) return 0;
        if (billing.hasActivePremium(viewer.userId())) return 0;
        return left;
    }

    public record Setting(boolean enabled, Instant updatedAt) {
    }

    /** The global switch (country and community rows, if any, override it). */
    public Setting setting(UUID admin) {
        access.requireAdmin(admin);
        return repository.globalFlag(FLAG).map(f -> new Setting(f.enabled(), f.updatedAt()))
                .orElse(new Setting(false, null));
    }

    @Transactional
    public Setting set(UUID admin, boolean enabled) {
        access.requireAdmin(admin);
        repository.setGlobalFlag(FLAG, enabled, admin);
        access.audit(admin, "ADS_NETWORK_FILL_UPDATED", "FEATURE_FLAG", null, Map.of("enabled", enabled));
        GlobalFlag flag = repository.globalFlag(FLAG).orElseThrow();
        return new Setting(flag.enabled(), flag.updatedAt());
    }
}
