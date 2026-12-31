package com.diasporum.backend.identity.internal.api.rest;

/**
 * Own-user privacy settings response — self-view only.
 * {@code allowGroupAddByFollowing}: people this user follows can add them to a group
 * straight away; off, they get an invite instead.
 */
public record PrivacySettingsResponse(boolean profileDiscoverable,
        boolean showProfileToCommunity, boolean showCity,
        boolean showOnlineStatus, boolean allowFollowers,
        boolean allowMessageRequests, String dmPermission,
        boolean allowPeopleSuggestions, boolean allowMatchmakingDiscovery,
        boolean showPremiumBadge, boolean allowGroupAddByFollowing) {
}
