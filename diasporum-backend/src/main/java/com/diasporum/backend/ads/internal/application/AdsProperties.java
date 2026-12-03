package com.diasporum.backend.ads.internal.application;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/**
 * Ads operational configuration ({@code diasporum.ads.*}).
 * {@code moderationMode} MANUAL (default) routes submitted campaigns and
 * creatives through the admin review queue; AUTO_APPROVE approves them on
 * submit (local dev while the admin console is unfinished, like the shop's
 * {@code diasporum.shop.moderation-mode}). {@code fundingMode} MANUAL (default)
 * consumes the AD_CAMPAIGN_CREATE entitlement on submit and requires an
 * admin-recorded deposit before a campaign can go ACTIVE; AUTO_FUND skips the
 * entitlement consume and posts a DEPOSIT ledger entry covering the campaign's
 * own fee/budget so it activates and serves without payment (local dev only).
 */
@ConfigurationProperties(prefix = "diasporum.ads")
public record AdsProperties(String moderationMode, String fundingMode) {

    public AdsProperties {
        moderationMode = moderationMode == null || moderationMode.isBlank()
                ? "MANUAL" : moderationMode.trim().toUpperCase();
        fundingMode = fundingMode == null || fundingMode.isBlank()
                ? "MANUAL" : fundingMode.trim().toUpperCase();
    }

    public boolean autoApprove() {
        return "AUTO_APPROVE".equals(moderationMode);
    }

    public boolean autoFund() {
        return "AUTO_FUND".equals(fundingMode);
    }

    @Configuration
    @EnableConfigurationProperties(AdsProperties.class)
    static class AdsConfiguration {
    }
}
