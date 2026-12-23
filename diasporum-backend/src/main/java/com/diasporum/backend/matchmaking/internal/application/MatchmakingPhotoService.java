package com.diasporum.backend.matchmaking.internal.application;

import static com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PHOTO;
import static com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.VIDEO;

import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfilePhotoListView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfilePhotoRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfilePhotoView;
import com.diasporum.backend.matchmaking.internal.infrastructure.persistence.MatchmakingRepository;
import com.diasporum.backend.media.MediaApi;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Owner-side management of the photo and video gallery. All mutations run in one
 * transaction; the configured limits ({@link MatchmakingProperties}) are enforced
 * here — never by the client. Media ownership, purpose and READY status are
 * validated through {@link MediaApi} and the
 * {@code validate_matchmaking_profile_photo} trigger. Who may see the gallery is
 * decided by {@link MatchmakingProfileVisibilityService}.
 */
@Service
@EnableConfigurationProperties(MatchmakingProperties.class)
public class MatchmakingPhotoService {

    private static final Set<String> BLOCKED_STATUSES = Set.of("SUSPENDED", "DELETED");

    private final MatchmakingRepository repository;
    private final MatchmakingAccess access;
    private final MediaApi media;
    private final MatchmakingProperties properties;

    public MatchmakingPhotoService(MatchmakingRepository repository,
            MatchmakingAccess access, MediaApi media,
            MatchmakingProperties properties) {
        this.repository = repository;
        this.access = access;
        this.media = media;
        this.properties = properties;
    }

    @Transactional(readOnly = true)
    public ProfilePhotoListView photos(UUID actor) {
        access.requireAdult(actor);
        repository.profile(actor).orElseThrow(
                () -> MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND"));
        return view(actor);
    }

    @Transactional
    public ProfilePhotoListView add(UUID actor, UUID mediaId) {
        access.requireAdult(actor);
        var profile = repository.profile(actor).orElseThrow(
                () -> MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND"));
        if (BLOCKED_STATUSES.contains(profile.status())) {
            throw MatchmakingSupport.conflict("MATCHMAKING_PROFILE_NOT_EDITABLE");
        }
        if (mediaId == null) {
            throw MatchmakingSupport.bad("INVALID_MATCHMAKING_MEDIA");
        }
        if (repository.photoCount(actor) >= properties.maxProfilePhotos()) {
            throw MatchmakingSupport.conflict("MATCHMAKING_PHOTO_LIMIT_REACHED");
        }
        String kind = kindOf(actor, mediaId);
        var gallery = repository.photos(actor);
        if (gallery.stream().anyMatch(p -> p.mediaId().equals(mediaId))) {
            throw MatchmakingSupport.conflict("MATCHMAKING_PHOTO_ALREADY_ATTACHED");
        }
        if (VIDEO.equals(kind)) {
            requireVideoAllowed(gallery, mediaId);
        }
        // The first photo leads the gallery; a video never does.
        boolean primary = PHOTO.equals(kind) && gallery.stream().noneMatch(ProfilePhotoRow::isPrimary);
        repository.insertPhoto(actor, mediaId, kind, primary);
        return view(actor);
    }

    private String kindOf(UUID actor, UUID mediaId) {
        if (media.isReady(mediaId)) {
            if (media.validateForAttach(mediaId, actor, "MATCHMAKING_PROFILE_PHOTO")) {
                return PHOTO;
            }
            if (media.validateForAttach(mediaId, actor, "MATCHMAKING_PROFILE_VIDEO")) {
                return VIDEO;
            }
        }
        throw MatchmakingSupport.bad("INVALID_MATCHMAKING_MEDIA");
    }

    private void requireVideoAllowed(List<ProfilePhotoRow> gallery, UUID mediaId) {
        if (gallery.stream().filter(p -> VIDEO.equals(p.kind())).count()
                >= properties.maxProfileVideos()) {
            throw MatchmakingSupport.conflict("MATCHMAKING_VIDEO_LIMIT_REACHED");
        }
        Long durationMs = media.asset(mediaId).map(MediaApi.AssetView::durationMs).orElse(null);
        if (durationMs == null || durationMs > properties.maxVideoDuration().toMillis()) {
            throw MatchmakingSupport.bad("MATCHMAKING_VIDEO_TOO_LONG");
        }
    }

    @Transactional
    public ProfilePhotoListView setPrimary(UUID actor, UUID photoId) {
        access.requireAdult(actor);
        var item = repository.photo(actor, photoId).orElseThrow(
                () -> MatchmakingSupport.notFound("MATCHMAKING_PHOTO_NOT_FOUND"));
        if (!PHOTO.equals(item.kind())) {
            throw MatchmakingSupport.bad("MATCHMAKING_PRIMARY_MUST_BE_PHOTO");
        }
        repository.setPrimaryPhoto(actor, photoId);
        return view(actor);
    }

    @Transactional
    public ProfilePhotoListView reorder(UUID actor, List<UUID> photoIds) {
        access.requireAdult(actor);
        var existing = repository.photos(actor);
        var existingIds = existing.stream().map(ProfilePhotoRow::id)
                .collect(Collectors.toSet());
        if (photoIds == null || photoIds.size() != existing.size()
                || !existingIds.containsAll(photoIds)
                || photoIds.size() != Set.copyOf(photoIds).size()) {
            throw MatchmakingSupport.bad("INVALID_MATCHMAKING_PHOTO_ORDER");
        }
        repository.reorderPhotos(actor, photoIds);
        return view(actor);
    }

    @Transactional
    public ProfilePhotoListView delete(UUID actor, UUID photoId) {
        access.requireAdult(actor);
        repository.profile(actor).orElseThrow(
                () -> MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND"));
        repository.photo(actor, photoId).orElseThrow(
                () -> MatchmakingSupport.notFound("MATCHMAKING_PHOTO_NOT_FOUND"));
        // The media object stays under the owner's account; only the gallery
        // attachment is removed. The AFTER DELETE trigger promotes the next
        // photo when the primary is deleted.
        repository.deletePhoto(actor, photoId);
        if (!repository.hasReadyPhoto(actor)) {
            // Nothing left to show. Turning the public reveal off means a photo
            // added later is not published without the member choosing it again.
            repository.hidePublicPhotos(actor);
        }
        return view(actor);
    }

    private ProfilePhotoListView view(UUID actor) {
        var rows = repository.photos(actor);
        // Only READY assets are presignable; items still processing return a
        // null url so the client can show its pending state.
        var assets = media.assets(rows.stream().map(ProfilePhotoRow::mediaId).toList())
                .stream().filter(a -> "READY".equals(a.status()))
                .collect(Collectors.toMap(MediaApi.AssetView::id, Function.identity()));
        var urls = media.authorizedDownloadUrls(assets.keySet());
        var views = rows.stream()
                .map(row -> new ProfilePhotoView(row.id(), row.mediaId(), row.kind(),
                        row.sortOrder(), row.isPrimary(), urls.get(row.mediaId()),
                        assets.containsKey(row.mediaId())
                                ? assets.get(row.mediaId()).durationMs() : null))
                .toList();
        return new ProfilePhotoListView(views, properties.maxProfilePhotos(),
                properties.maxProfileVideos(), properties.maxVideoDuration().toMillis(),
                repository.profile(actor).map(p -> p.photosPublic()).orElse(false));
    }
}
