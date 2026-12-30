package com.diasporum.backend.matchmaking.internal.api.rest;

import com.diasporum.backend.matchmaking.internal.application.CancelLikeService;
import com.diasporum.backend.matchmaking.internal.application.CandidateHandles;
import com.diasporum.backend.matchmaking.internal.application.DeferCandidateService;
import com.diasporum.backend.matchmaking.internal.application.DiscoveryService;
import com.diasporum.backend.matchmaking.internal.application.EligibilityService;
import com.diasporum.backend.matchmaking.internal.application.MatchService;
import com.diasporum.backend.matchmaking.internal.application.MatchmakingPhotoService;
import com.diasporum.backend.matchmaking.internal.application.MatchmakingProfileService;
import com.diasporum.backend.matchmaking.internal.application.PhotoRevealService;
import com.diasporum.backend.matchmaking.internal.application.PreferenceService;
import com.diasporum.backend.matchmaking.internal.application.PremiumDatingService;
import com.diasporum.backend.matchmaking.internal.application.RecordSwipeService;
import com.diasporum.backend.matchmaking.internal.application.ReferenceDataService;
import com.diasporum.backend.matchmaking.internal.application.RewindSwipeService;
import com.diasporum.backend.matchmaking.internal.application.UnmatchService;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.DiscoveryOptionsView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.EligibilityView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ExtraFilters;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ExtraFiltersView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.MatchView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.Page;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PreferenceCommand;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PreferenceView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfileBoostView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfileCommand;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfilePhotoListView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfileView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PublicProfileView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ReferenceDataView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.SwipeResult;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Versioned Matchmaking API. The authenticated principal is the only actor source. */
@RestController
@RequestMapping("/api/v1/matchmaking")
public class MatchmakingController {

    private final MatchmakingProfileService profiles;
    private final EligibilityService eligibility;
    private final PreferenceService preferences;
    private final DiscoveryService discovery;
    private final RecordSwipeService swipes;
    private final CancelLikeService cancelLikes;
    private final RewindSwipeService rewinds;
    private final MatchService matches;
    private final UnmatchService unmatches;
    private final ReferenceDataService referenceData;
    private final MatchmakingPhotoService photoService;
    private final CandidateHandles handles;
    private final PhotoRevealService reveals;
    private final DeferCandidateService deferrals;
    private final PremiumDatingService premium;

    public MatchmakingController(MatchmakingProfileService profiles,
            EligibilityService eligibility, PreferenceService preferences, DiscoveryService discovery,
            RecordSwipeService swipes, CancelLikeService cancelLikes,
            RewindSwipeService rewinds, MatchService matches, UnmatchService unmatches,
            ReferenceDataService referenceData, MatchmakingPhotoService photoService,
            CandidateHandles handles, PhotoRevealService reveals,
            DeferCandidateService deferrals, PremiumDatingService premium) {
        this.premium = premium;
        this.deferrals = deferrals;
        this.reveals = reveals;
        this.handles = handles;
        this.profiles = profiles;
        this.photoService = photoService;
        this.eligibility = eligibility;
        this.preferences = preferences;
        this.discovery = discovery;
        this.swipes = swipes;
        this.cancelLikes = cancelLikes;
        this.rewinds = rewinds;
        this.matches = matches;
        this.unmatches = unmatches;
        this.referenceData = referenceData;
    }

    /**
     * Photos are managed exclusively through /profile/photos endpoints. Null
     * avatar and privacy choices keep what is stored; a null bio clears it.
     */
    public record ProfileRequest(@NotBlank String genderKey, UUID addressId,
            UUID nationalityCountryId, UUID religionId, String educationLevel,
            @Size(max = 160) String occupation, String relationshipIntention, String maritalStatus,
            Boolean hasChildren, String wantsChildren, String smoking, String drinking,
            String activityLevel, @Min(80) @Max(250) Integer heightCm, String marriageTimeline,
            Boolean longDistanceRelationship, String religionImportance, Boolean willingToRelocate,
            @NotBlank @Size(max = 80) String anonymousAlias,
            @Size(max = 40) String avatarKey, @Size(max = 500) String bio,
            Boolean photosPublic, Boolean showRealName, Boolean showCity,
            @NotBlank String status) {
    }

    /** Gender is derived from the caller's profile — not selectable.
     * {@code communityIds} is the dating community multi-select (same-origin
     * only, membership not required; empty = active community). */
    public record PreferenceRequest(@NotNull @Min(18) @Max(110) Integer minAge,
            @NotNull @Min(18) @Max(110) Integer maxAge,
            @Min(1) @Max(20000) Integer maxDistanceKm, @NotNull Boolean showVerifiedOnly,
            @NotBlank String hasChildrenPreference, @NotBlank String wantsChildrenPreference,
            @NotNull List<@NotNull UUID> religionIds,
            @NotNull List<@NotNull UUID> languageIds,
            @NotNull List<@NotNull UUID> communityIds) {
    }

    public record AddPhotoRequest(@NotNull UUID mediaId) {
    }

    public record ReorderPhotosRequest(@NotNull List<@NotNull UUID> photoIds) {
    }

    public record SwipeRequest(@NotNull UUID targetUserId, @NotBlank String action) {
    }

    public record DeferralRequest(@NotNull UUID targetUserId) {
    }

    public record UnmatchRequest(@Size(max = 500) String reason) {
    }

    public record ReportRequest(@NotBlank String reason, @Size(max = 4000) String details) {
    }

    @GetMapping("/reference-data")
    public ReferenceDataView referenceData(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return referenceData.referenceData(principal.userId());
    }

    /** Server-side entry decision: profile existence, lifecycle and eligibility in one read. */
    @GetMapping("/eligibility")
    public EligibilityView entryState(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return eligibility.eligibility(principal.userId());
    }

    @GetMapping("/profile")
    public ProfileView profile(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return profiles.profile(principal.userId());
    }

    @GetMapping("/profile/preview")
    public PublicProfileView preview(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return discovery.preview(principal.userId());
    }

    @PutMapping("/profile")
    public ProfileView saveProfile(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @Valid @RequestBody ProfileRequest request) {
        return profiles.save(principal.userId(), new ProfileCommand(request.genderKey(),
                request.addressId(), request.nationalityCountryId(), request.religionId(),
                request.educationLevel(), request.occupation(), request.relationshipIntention(),
                request.maritalStatus(), request.hasChildren(), request.wantsChildren(),
                request.smoking(), request.drinking(), request.activityLevel(), request.heightCm(),
                request.marriageTimeline(), request.longDistanceRelationship(),
                request.religionImportance(), request.willingToRelocate(),
                request.anonymousAlias(), request.avatarKey(), request.bio(),
                request.photosPublic(), request.showRealName(), request.showCity(),
                request.status()));
    }

    // ---- photo gallery ----

    @GetMapping("/profile/photos")
    public ProfilePhotoListView photos(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return photoService.photos(principal.userId());
    }

    @PostMapping("/profile/photos")
    public ProfilePhotoListView addPhoto(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @Valid @RequestBody AddPhotoRequest request) {
        return photoService.add(principal.userId(), request.mediaId());
    }

    @PutMapping("/profile/photos/order")
    public ProfilePhotoListView reorderPhotos(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @Valid @RequestBody ReorderPhotosRequest request) {
        return photoService.reorder(principal.userId(), request.photoIds());
    }

    @PutMapping("/profile/photos/{photoId}/primary")
    public ProfilePhotoListView primaryPhoto(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID photoId) {
        return photoService.setPrimary(principal.userId(), photoId);
    }

    @DeleteMapping("/profile/photos/{photoId}")
    public ProfilePhotoListView deletePhoto(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID photoId) {
        return photoService.delete(principal.userId(), photoId);
    }

    /** Profile summaries of users the caller blocked (management view). */
    @GetMapping("/blocked")
    public Map<String, Object> blocked(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return Map.of("items", matches.blockedUsers(principal.userId(), handles));
    }

    /** Blocks a candidate by handle. Enforced everywhere; never listed with a name. */
    @PostMapping("/blocks/{handle}")
    public Map<String, Object> block(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID handle) {
        matches.block(principal.userId(), handles.fromHandle(principal.userId(), handle));
        return Map.of("blocked", true);
    }

    @DeleteMapping("/blocks/{handle}")
    public ResponseEntity<Void> unblock(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID handle) {
        matches.unblock(principal.userId(), handles.fromHandle(principal.userId(), handle));
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/profile")
    public ResponseEntity<Void> deleteProfile(
            @AuthenticationPrincipal DiasporumUserPrincipal principal) {
        profiles.delete(principal.userId());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/preferences")
    public PreferenceView preferences(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return preferences.preferences(principal.userId());
    }

    @PutMapping("/preferences")
    public PreferenceView savePreferences(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @Valid @RequestBody PreferenceRequest request) {
        return preferences.replace(principal.userId(), new PreferenceCommand(request.minAge(),
                request.maxAge(), request.maxDistanceKm(), request.showVerifiedOnly(),
                request.hasChildrenPreference(), request.wantsChildrenPreference(),
                request.religionIds(), request.languageIds(), request.communityIds()));
    }

    @GetMapping("/discover")
    public Page<PublicProfileView> discover(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam(required = false) UUID countryId,
            @RequestParam(required = false) UUID communityId,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "20") int limit) {
        return masked(principal.userId(), discovery.discover(principal.userId(), countryId,
                communityId, cursor, limit));
    }

    /** Countries and communities for the discovery pickers. */
    @GetMapping("/discovery-options")
    public DiscoveryOptionsView discoveryOptions(
            @AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return discovery.options(principal.userId());
    }

    // Candidate ids are per-viewer handles on the wire (CandidateHandles): every
    // {targetUserId} below is a handle, decoded for the authenticated viewer only.

    @GetMapping("/profiles/{targetUserId}")
    public PublicProfileView candidate(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID targetUserId) {
        UUID viewer = principal.userId();
        return masked(viewer, discovery.profile(viewer, handles.fromHandle(viewer, targetUserId)));
    }

    @PostMapping("/profiles/{targetUserId}/report")
    public ResponseEntity<Map<String, UUID>> reportProfile(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID targetUserId, @Valid @RequestBody ReportRequest request) {
        UUID id = matches.reportProfile(principal.userId(),
                handles.fromHandle(principal.userId(), targetUserId), request.reason(), request.details());
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("id", id));
    }

    @PostMapping("/swipes")
    public SwipeResult swipe(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @Valid @RequestBody SwipeRequest request) {
        return swipes.record(principal.userId(),
                handles.fromHandle(principal.userId(), request.targetUserId()), request.action());
    }

    /** "Not for now": discovery shows the candidate again after everyone not yet seen. */
    @PostMapping("/deferrals")
    public ResponseEntity<Void> defer(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @Valid @RequestBody DeferralRequest request) {
        deferrals.defer(principal.userId(),
                handles.fromHandle(principal.userId(), request.targetUserId()));
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/likes/{targetUserId}")
    public SwipeResult cancelLike(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID targetUserId) {
        return cancelLikes.cancel(principal.userId(), handles.fromHandle(principal.userId(), targetUserId));
    }

    @PostMapping("/rewind")
    public SwipeResult rewind(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return rewinds.rewind(principal.userId());
    }

    @GetMapping("/likes/received")
    public Page<PublicProfileView> receivedLikes(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "20") int limit) {
        return masked(principal.userId(), discovery.receivedLikes(principal.userId(), cursor, limit));
    }

    @GetMapping("/likes/sent")
    public Page<PublicProfileView> sentLikes(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "20") int limit) {
        return masked(principal.userId(), discovery.sentLikes(principal.userId(), cursor, limit));
    }

    // ---- plan extras ----

    @GetMapping("/passes")
    public Page<PublicProfileView> passes(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "20") int limit) {
        return masked(principal.userId(), discovery.passes(principal.userId(), cursor, limit));
    }

    /** Takes a pass back; the person is shown in discovery again. */
    @DeleteMapping("/passes/{targetUserId}")
    public SwipeResult bringBack(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID targetUserId) {
        return premium.bringBack(principal.userId(), handles.fromHandle(principal.userId(), targetUserId));
    }

    @GetMapping("/extra-filters")
    public ExtraFiltersView extraFilters(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return premium.filters(principal.userId());
    }

    @PutMapping("/extra-filters")
    public ExtraFiltersView saveExtraFilters(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestBody ExtraFilters request) {
        return premium.saveFilters(principal.userId(), request);
    }

    @GetMapping("/boost")
    public ProfileBoostView boost(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return premium.boost(principal.userId());
    }

    @PostMapping("/boost")
    public ProfileBoostView startBoost(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return premium.startBoost(principal.userId());
    }

    @GetMapping("/matches")
    public Page<MatchView> matches(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "20") int limit) {
        Page<MatchView> page = matches.matches(principal.userId(), cursor, limit);
        return new Page<>(page.items().stream().map(m -> masked(principal.userId(), m)).toList(),
                page.nextCursor());
    }

    @GetMapping("/matches/{matchId}")
    public MatchView match(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID matchId) {
        return masked(principal.userId(), matches.detail(principal.userId(), matchId));
    }

    @PostMapping("/matches/{matchId}/report")
    public ResponseEntity<Map<String, UUID>> report(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID matchId, @Valid @RequestBody ReportRequest request) {
        UUID id = matches.report(principal.userId(), matchId, request.reason(), request.details());
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("id", id));
    }

    @PostMapping("/matches/{matchId}/unmatch")
    public MatchView unmatch(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID matchId, @Valid @RequestBody(required = false) UnmatchRequest request) {
        return masked(principal.userId(), unmatches.unmatch(principal.userId(), matchId,
                request == null ? null : request.reason()));
    }

    // ---- match-level photo reveal ----

    @PostMapping("/matches/{matchId}/reveal")
    public MatchView requestReveal(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID matchId) {
        reveals.request(principal.userId(), matchId);
        return match(principal, matchId);
    }

    @PostMapping("/matches/{matchId}/reveal/accept")
    public MatchView acceptReveal(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID matchId) {
        reveals.accept(principal.userId(), matchId);
        return match(principal, matchId);
    }

    @PostMapping("/matches/{matchId}/reveal/decline")
    public MatchView declineReveal(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID matchId) {
        reveals.decline(principal.userId(), matchId);
        return match(principal, matchId);
    }

    @PostMapping("/matches/{matchId}/reveal/cancel")
    public MatchView cancelReveal(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID matchId) {
        reveals.cancel(principal.userId(), matchId);
        return match(principal, matchId);
    }

    @PostMapping("/matches/{matchId}/reveal/hide")
    public MatchView hideReveal(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @PathVariable UUID matchId) {
        reveals.hide(principal.userId(), matchId);
        return match(principal, matchId);
    }

    private PublicProfileView masked(UUID viewer, PublicProfileView profile) {
        return profile == null ? null : profile.withUserId(handles.toHandle(viewer, profile.userId()));
    }

    private Page<PublicProfileView> masked(UUID viewer, Page<PublicProfileView> page) {
        return new Page<>(page.items().stream().map(p -> masked(viewer, p)).toList(), page.nextCursor());
    }

    /** A match keeps the handle too: matching reveals neither photos nor identity. */
    private MatchView masked(UUID viewer, MatchView match) {
        return new MatchView(match.id(), match.status(), masked(viewer, match.other()),
                match.matchedAt(), match.closedAt(), match.conversationId(), match.reveal());
    }
}
