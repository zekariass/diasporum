package com.diasporum.backend.matchmaking.internal.application;

import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfilePhotoRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PublicPhotoView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PublicProfileRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PublicProfileView;
import com.diasporum.backend.matchmaking.internal.infrastructure.persistence.MatchmakingRepository;
import com.diasporum.backend.media.MediaApi;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

/**
 * Central privacy policy: the only place that decides what one member may see of
 * another member's dating profile.
 *
 * <ul>
 *   <li><b>Photos and videos</b> are visible when the owner shows them to everyone
 *       ({@code photos_public}), or when the two members have a live match with an
 *       accepted reveal. Otherwise no media leaves the server, not even a blurred
 *       copy, and clients show the avatar. Liking or matching reveals nothing.</li>
 *   <li><b>Name</b> is the nickname unless the owner shows their real name. Neither a
 *       match nor a photo reveal changes that.</li>
 * </ul>
 *
 * Media ids and object keys are never exposed, only presigned URLs of allowed items.
 */
@Component
public class MatchmakingProfileVisibilityService {

    private final MatchmakingRepository repository;
    private final MediaApi media;

    public MatchmakingProfileVisibilityService(MatchmakingRepository repository,
            MediaApi media) {
        this.repository = repository;
        this.media = media;
    }

    /** Resolve one already-fetched row for {@code viewer}. */
    public PublicProfileView resolve(UUID viewer, PublicProfileRow row) {
        return resolveAll(viewer, List.of(row)).getFirst();
    }

    /** Batch resolution: one reveal, gallery and media lookup for the whole page. */
    public List<PublicProfileView> resolveAll(UUID viewer, List<PublicProfileRow> rows) {
        if (rows.isEmpty()) {
            return List.of();
        }
        List<UUID> ids = rows.stream().map(PublicProfileRow::userId).toList();
        Set<UUID> revealed = repository.revealedWith(viewer, ids);
        var galleries = new java.util.HashMap<>(repository.photosForUsers(ids));
        Map<UUID, MediaApi.AssetView> ready = media.assets(galleries.values().stream()
                        .flatMap(List::stream).map(ProfilePhotoRow::mediaId).toList())
                .stream().filter(a -> "READY".equals(a.status()))
                .collect(Collectors.toMap(MediaApi.AssetView::id, Function.identity()));
        // Not yet processed items are left out for everyone but the owner's own editor.
        galleries.replaceAll((id, items) -> items.stream()
                .filter(item -> ready.containsKey(item.mediaId())).toList());
        Map<UUID, String> urls = media.authorizedDownloadUrls(rows.stream()
                .filter(row -> row.photosPublic() || revealed.contains(row.userId()))
                .flatMap(row -> galleries.getOrDefault(row.userId(), List.of()).stream())
                .map(ProfilePhotoRow::mediaId).toList());
        return rows.stream().map(row -> view(row,
                row.photosPublic() || revealed.contains(row.userId()),
                galleries.getOrDefault(row.userId(), List.of()), ready, urls)).toList();
    }

    private static PublicProfileView view(PublicProfileRow row, boolean photosVisible,
            List<ProfilePhotoRow> gallery, Map<UUID, MediaApi.AssetView> assets,
            Map<UUID, String> urls) {
        List<PublicPhotoView> photos = !photosVisible ? List.of() : gallery.stream()
                .map(item -> new PublicPhotoView(urls.get(item.mediaId()), item.kind(),
                        item.isPrimary(), item.sortOrder(),
                        assets.get(item.mediaId()).durationMs()))
                .toList();
        String primaryUrl = photos.stream()
                .filter(item -> MatchmakingModels.PHOTO.equals(item.kind()))
                .min(java.util.Comparator.comparing((PublicPhotoView item) -> !item.isPrimary())
                        .thenComparing(PublicPhotoView::sortOrder))
                .map(PublicPhotoView::url).orElse(null);
        return new PublicProfileView(row.userId(),
                shownName(row), row.avatarKey(),
                primaryUrl, photos, !photosVisible && !gallery.isEmpty(), row.showRealName(),
                row.genderKey(), row.age(), row.nationalityCountryId(),
                row.religionId(), row.educationLevel(), row.occupation(),
                row.relationshipIntention(), row.maritalStatus(), row.hasChildren(),
                row.wantsChildren(), row.smoking(), row.drinking(), row.activityLevel(),
                row.heightCm(), row.marriageTimeline(), row.longDistanceRelationship(),
                row.religionImportance(), row.willingToRelocate(), row.verificationStatus(),
                row.bio(), row.city(), row.country(), row.interests(), row.languages(), null);
    }

    /** The only name of {@code row} that other members see anywhere in dating. */
    private static String shownName(PublicProfileRow row) {
        return row.showRealName() && row.displayName() != null && !row.displayName().isBlank()
                ? row.displayName() : row.anonymousAlias();
    }
}
