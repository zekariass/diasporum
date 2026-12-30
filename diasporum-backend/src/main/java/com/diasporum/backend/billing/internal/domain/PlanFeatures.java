package com.diasporum.backend.billing.internal.domain;

import java.util.List;
import java.util.Optional;

/**
 * The plan features an admin may configure, in display order, and what can be set on each.
 * The values themselves live in {@code billing_plan_entitlements}.
 */
public final class PlanFeatures {

    private PlanFeatures() {
    }

    public enum Kind {
        /** Included or not. */
        SWITCH,
        /** Uses per period. */
        QUOTA,
        /** How many can exist at once. */
        LIMIT
    }

    /** An extra number stored in the entitlement's config. */
    public record Setting(String name, String label, int min, int max, int defaultValue) {
    }

    /** {@code limitRequired}: "no limit" would make no sense, so a number must be given. */
    public record PlanFeature(String key, String accountType, String group, Kind kind,
            boolean limitRequired, List<Setting> settings) {
    }

    private static final String PERSONAL = "PERSONAL";
    private static final String BUSINESS = "BUSINESS";

    private static PlanFeature of(String key, String account, String group, Kind kind, boolean required,
            Setting... settings) {
        return new PlanFeature(key, account, group, kind, required, List.of(settings));
    }

    public static final List<PlanFeature> ALL = List.of(
            of("EXTENDED_FEED_POST_PUBLISH", PERSONAL, "Posting", Kind.QUOTA, true),
            of("EXTENDED_REEL_PUBLISH", PERSONAL, "Posting", Kind.QUOTA, true),
            of("EXTENDED_COMMUNITY_HELP_REQUEST_PUBLISH", PERSONAL, "Posting", Kind.QUOTA, true),
            of("TARGET_ALL_SAME_ORIGIN_COMMUNITIES", PERSONAL, "Posting", Kind.QUOTA, true),
            of("TARGET_ALL_SAME_CURRENT_COUNTRY_COMMUNITIES", PERSONAL, "Posting", Kind.QUOTA, true),
            of("POST_BOOST_FREE", PERSONAL, "Reach", Kind.QUOTA, true,
                    new Setting("views", "Views per boost", 100, 1_000_000, 2000),
                    new Setting("days", "Days per boost", 1, 30, 3)),
            of("POST_STATS_BREAKDOWN", PERSONAL, "Reach", Kind.SWITCH, false),
            of("AD_CAMPAIGN_CREATE", PERSONAL, "Reach", Kind.QUOTA, false),
            of("MATCHMAKING_INTERACT", PERSONAL, "Dating", Kind.QUOTA, false),
            of("EXTENDED_MATCHMAKING_LIKE", PERSONAL, "Dating", Kind.QUOTA, true),
            of("MATCHMAKING_SECOND_LOOK", PERSONAL, "Dating", Kind.SWITCH, false),
            of("MATCHMAKING_EXTRA_FILTERS", PERSONAL, "Dating", Kind.SWITCH, false),
            of("MATCHMAKING_PROFILE_BOOST", PERSONAL, "Dating", Kind.QUOTA, true,
                    new Setting("hours", "Hours per boost", 1, 168, 24)),
            of("PREMIUM_BADGE", PERSONAL, "Profile", Kind.SWITCH, false),
            of("BUSINESS_TEAM_SEATS", BUSINESS, "Workspace", Kind.LIMIT, false),
            of("BUSINESS_PROFILE_CREATE", BUSINESS, "Workspace", Kind.LIMIT, false),
            of("BUSINESS_LOCATION_CREATE", BUSINESS, "Workspace", Kind.LIMIT, false),
            of("BUSINESS_AD_CREDIT", BUSINESS, "Reach", Kind.QUOTA, true),
            of("AD_CAMPAIGN_CREATE", BUSINESS, "Reach", Kind.QUOTA, false));

    public static List<PlanFeature> forAccount(String accountType) {
        return ALL.stream().filter(f -> f.accountType().equals(accountType)).toList();
    }

    public static Optional<PlanFeature> find(String accountType, String key) {
        return forAccount(accountType).stream().filter(f -> f.key().equals(key)).findFirst();
    }
}
