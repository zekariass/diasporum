package com.diasporum.backend.matchmaking.internal.application;

import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.MatchRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.ProfileView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.RevealRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.RevealView;
import com.diasporum.backend.matchmaking.internal.infrastructure.persistence.MatchmakingRepository;
import com.diasporum.backend.notifications.NotificationsApi;
import com.diasporum.backend.notifications.NotificationsApi.NotificationCommand;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Match-level photo reveal: one member asks, the other accepts, and both see each
 * other's photos. Once accepted neither can take it back before the configured lock
 * ends; after that either can, and it hides both galleries. Unmatching, blocking and
 * deleting the profile end visibility at once, whatever the lock says.
 *
 * <p>It only exists for photos that are still hidden: a member who already shows
 * their photos to everyone has nothing left to reveal to a match.
 */
@Service
public class PhotoRevealService {

    private final MatchmakingRepository repository;
    private final MatchmakingAccess access;
    private final MatchmakingProperties properties;
    private final NotificationsApi notifications;

    public PhotoRevealService(MatchmakingRepository repository, MatchmakingAccess access,
            MatchmakingProperties properties, NotificationsApi notifications) {
        this.repository = repository;
        this.access = access;
        this.properties = properties;
        this.notifications = notifications;
    }

    /** Asks to exchange photos. Asking while the other member's request is open accepts it. */
    @Transactional
    public void request(UUID actor, UUID matchId) {
        MatchRow match = lockedMatch(actor, matchId);
        UUID other = match.other(actor);
        RevealView view = view(actor, match, repository.reveal(matchId).orElse(null));
        switch (view.state()) {
            case "REVEALED", "REQUEST_SENT" -> {
                return; // a retry changes nothing
            }
            case "REQUEST_RECEIVED" -> {
                accept(actor, match);
                return;
            }
            default -> requireRequestable(view);
        }
        Instant now = now();
        repository.requestReveal(matchId, actor, now);
        // One notification per hour at most, so cancelling and asking again cannot nag.
        notifications.create(new NotificationCommand(other, "MATCHMAKING_REVEAL_REQUEST",
                "Photo request", "One of your matches would like to exchange photos",
                "MATCHMAKING_MATCH", matchId, "matchmaking-reveal-request:" + matchId + ":"
                + other + ":" + now.truncatedTo(ChronoUnit.HOURS)));
        publish(match, now);
    }

    @Transactional
    public void accept(UUID actor, UUID matchId) {
        MatchRow match = lockedMatch(actor, matchId);
        requireState(actor, match, "REQUEST_RECEIVED", "MATCHMAKING_REVEAL_NOT_REQUESTED");
        accept(actor, match);
    }

    private void accept(UUID actor, MatchRow match) {
        if (!repository.hasReadyPhoto(actor)) {
            throw MatchmakingSupport.bad("MATCHMAKING_PHOTO_REQUIRED");
        }
        UUID requester = match.other(actor);
        if (!repository.hasReadyPhoto(requester)) {
            // They removed their photos after asking; accepting would be one-sided.
            throw MatchmakingSupport.conflict("MATCHMAKING_REVEAL_OTHER_PHOTO_MISSING");
        }
        Instant now = now();
        repository.acceptReveal(match.id(), now, now.plus(properties.revealLock()));
        notifications.create(new NotificationCommand(requester, "MATCHMAKING_REVEAL_ACCEPTED",
                "Photos revealed", "You and your match can now see each other's photos",
                "MATCHMAKING_MATCH", match.id(), "matchmaking-reveal-accepted:" + match.id()
                + ":" + now.toEpochMilli()));
        publish(match, now);
    }

    /** Declines quietly: the other member sees the request close but gets no notification. */
    @Transactional
    public void decline(UUID actor, UUID matchId) {
        MatchRow match = lockedMatch(actor, matchId);
        requireState(actor, match, "REQUEST_RECEIVED", "MATCHMAKING_REVEAL_NOT_REQUESTED");
        Instant now = now();
        repository.declineReveal(matchId, now, match.other(actor),
                now.plus(properties.revealRequestCooldown()));
        publish(match, now);
    }

    @Transactional
    public void cancel(UUID actor, UUID matchId) {
        MatchRow match = lockedMatch(actor, matchId);
        requireState(actor, match, "REQUEST_SENT", "MATCHMAKING_REVEAL_NOT_REQUESTED");
        Instant now = now();
        repository.cancelReveal(matchId, now);
        publish(match, now);
    }

    /** Hides both galleries again, once the lock is over. */
    @Transactional
    public void hide(UUID actor, UUID matchId) {
        MatchRow match = lockedMatch(actor, matchId);
        RevealView view = requireState(actor, match, "REVEALED", "MATCHMAKING_REVEAL_NOT_ACTIVE");
        if (!view.canHide()) {
            throw MatchmakingSupport.conflict("MATCHMAKING_REVEAL_LOCKED");
        }
        Instant now = now();
        repository.hideReveal(matchId, actor, now, match.other(actor),
                now.plus(properties.revealRequestCooldown()));
        publish(match, now);
    }

    /** The reveal state of a live match for {@code viewer}; null once the match is over. */
    RevealView view(UUID viewer, MatchRow match, RevealRow row) {
        if (!"MATCHED".equals(match.status())) {
            return null;
        }
        Instant now = now();
        boolean ownPublic = photosPublic(viewer);
        long lockSeconds = properties.revealLock().toSeconds();
        String status = row == null ? "NONE" : row.status();
        if ("REQUESTED".equals(status)) {
            return new RevealView(row.requestedBy().equals(viewer) ? "REQUEST_SENT"
                    : "REQUEST_RECEIVED", row.requestedAt(), null, null, false, false, null,
                    null, lockSeconds, ownPublic);
        }
        if ("ACCEPTED".equals(status)) {
            return new RevealView("REVEALED", row.requestedAt(), row.respondedAt(),
                    row.lockedUntil(), !now.isBefore(row.lockedUntil()), false, null, null,
                    lockSeconds, ownPublic);
        }
        boolean cooling = row != null && viewer.equals(row.cooldownUserId())
                && row.cooldownUntil() != null && now.isBefore(row.cooldownUntil());
        String blockedBy = photosPublic(match.other(viewer)) ? "PHOTOS_ALREADY_VISIBLE"
                : !repository.hasReadyPhoto(viewer) ? "OWN_PHOTO_REQUIRED"
                : cooling ? "COOLDOWN" : null;
        return new RevealView("NONE", null, null, null, false, blockedBy == null, blockedBy,
                cooling ? row.cooldownUntil() : null, lockSeconds, ownPublic);
    }

    private static void requireRequestable(RevealView view) {
        if (view.blockedBy() == null) {
            return;
        }
        throw switch (view.blockedBy()) {
            case "PHOTOS_ALREADY_VISIBLE" ->
                    MatchmakingSupport.conflict("MATCHMAKING_PHOTOS_ALREADY_VISIBLE");
            case "OWN_PHOTO_REQUIRED" -> MatchmakingSupport.bad("MATCHMAKING_PHOTO_REQUIRED");
            default -> MatchmakingSupport.conflict("MATCHMAKING_REVEAL_COOLDOWN");
        };
    }

    private RevealView requireState(UUID actor, MatchRow match, String state, String error) {
        RevealView view = view(actor, match, repository.reveal(match.id()).orElse(null));
        if (!state.equals(view.state())) {
            throw MatchmakingSupport.conflict(error);
        }
        return view;
    }

    /** The actor's live match, with the pair locked so both sides' actions serialise. */
    private MatchRow lockedMatch(UUID actor, UUID matchId) {
        access.requireAdult(actor);
        MatchRow found = repository.match(matchId).filter(m -> m.includes(actor)).orElseThrow(
                () -> MatchmakingSupport.notFound("MATCHMAKING_MATCH_NOT_FOUND"));
        repository.pairLock(found.userAId(), found.userBId());
        MatchRow match = repository.matchForUpdate(matchId).orElseThrow(
                () -> MatchmakingSupport.notFound("MATCHMAKING_MATCH_NOT_FOUND"));
        if (!"MATCHED".equals(match.status())) {
            throw MatchmakingSupport.conflict("MATCHMAKING_MATCH_NOT_ACTIVE");
        }
        access.requireUnblocked(actor, match.other(actor));
        return match;
    }

    private boolean photosPublic(UUID userId) {
        return repository.profile(userId).map(ProfileView::photosPublic).orElse(false)
                && repository.hasReadyPhoto(userId);
    }

    /** Tells both members' devices to reload the match. */
    private void publish(MatchRow match, Instant now) {
        for (UUID member : new UUID[]{match.userAId(), match.userBId()}) {
            repository.outbox(member, "MATCHMAKING_REVEAL_UPDATED", match.id(),
                    "matchmaking-reveal:" + match.id() + ":" + member + ":" + now.toEpochMilli());
        }
    }

    /** PostgreSQL keeps microseconds; matching it keeps stored and returned times equal. */
    private static Instant now() {
        return Instant.now().truncatedTo(ChronoUnit.MICROS);
    }
}
