package com.diasporum.backend.matchmaking.internal.application;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Administrator-tunable dating limits ({@code diasporum.matchmaking.*}); changing
 * one needs no code change or migration.
 *
 * @param maxProfilePhotos      gallery size, photos and videos together. Profiles
 *                              above a lowered limit keep their items but cannot add more.
 * @param maxProfileVideos      how many of those items may be videos (0 turns videos off)
 * @param maxVideoDuration      longest accepted profile video
 * @param revealLock            how long after a match-level reveal neither member can hide
 *                              their photos again. Fixed per reveal when it is accepted.
 * @param revealRequestCooldown how long a member waits before asking the same match again
 *                              after a decline, or after the other member hid the photos
 */
@ConfigurationProperties(prefix = "diasporum.matchmaking")
public record MatchmakingProperties(@DefaultValue("6") int maxProfilePhotos,
        @DefaultValue("2") int maxProfileVideos,
        @DefaultValue("PT30S") Duration maxVideoDuration,
        @DefaultValue("PT24H") Duration revealLock,
        @DefaultValue("PT24H") Duration revealRequestCooldown) {

    public MatchmakingProperties {
        if (maxProfilePhotos < 1 || maxProfilePhotos > 20) {
            throw new IllegalArgumentException(
                    "diasporum.matchmaking.max-profile-photos must be between 1 and 20");
        }
        if (maxProfileVideos < 0 || maxProfileVideos > maxProfilePhotos) {
            throw new IllegalArgumentException("diasporum.matchmaking.max-profile-videos"
                    + " must be between 0 and max-profile-photos");
        }
        if (maxVideoDuration.isNegative() || maxVideoDuration.isZero()) {
            throw new IllegalArgumentException(
                    "diasporum.matchmaking.max-video-duration must be positive");
        }
        if (revealLock.isNegative() || revealRequestCooldown.isNegative()) {
            throw new IllegalArgumentException("diasporum.matchmaking.reveal-lock and"
                    + " reveal-request-cooldown cannot be negative");
        }
    }
}
