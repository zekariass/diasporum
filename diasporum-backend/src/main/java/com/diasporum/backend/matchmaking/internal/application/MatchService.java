package com.diasporum.backend.matchmaking.internal.application;

import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.MatchPageRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.MatchRow;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.MatchView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.Page;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.PublicProfileView;
import com.diasporum.backend.matchmaking.internal.domain.MatchmakingModels.RevealRow;
import com.diasporum.backend.matchmaking.internal.infrastructure.persistence.MatchmakingRepository;
import com.diasporum.backend.messaging.MessagingApi;
import com.diasporum.backend.moderation.ModerationApi;
import com.diasporum.backend.social.SocialApi;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Participant-safe active match pages and match detail projections. */
@Service
public class MatchService {

    private static final Set<String> REPORT_REASONS = Set.of("SPAM", "SCAM", "HARASSMENT",
            "HATE", "SEXUAL_MISCONDUCT", "MISINFORMATION", "IMPERSONATION", "PRIVACY",
            "FAKE_PROFILE", "INAPPROPRIATE_PHOTOS", "UNDERAGE", "OTHER");

    private final MatchmakingRepository repository;
    private final MatchmakingAccess access;
    private final MatchmakingProfileVisibilityService visibility;
    private final MessagingApi messaging;
    private final ModerationApi moderation;
    private final SocialApi social;
    private final IdentityApi identity;
    private final PhotoRevealService reveals;

    public MatchService(MatchmakingRepository repository, MatchmakingAccess access,
            MatchmakingProfileVisibilityService visibility, MessagingApi messaging,
            ModerationApi moderation, SocialApi social, IdentityApi identity,
            PhotoRevealService reveals) {
        this.reveals = reveals;
        this.repository = repository;
        this.access = access;
        this.visibility = visibility;
        this.messaging = messaging;
        this.moderation = moderation;
        this.social = social;
        this.identity = identity;
    }

    @Transactional(readOnly = true)
    public Page<MatchView> matches(UUID actor, String cursor, int size) {
        access.requireAdult(actor);
        int limit = MatchmakingSupport.limit(size);
        var decoded = MatchmakingSupport.matchCursor(cursor);
        List<MatchPageRow> rows = repository.matches(actor,
                decoded == null ? null : decoded.matchedAt(),
                decoded == null ? null : decoded.matchId(), limit + 1);
        String next = null;
        if (rows.size() > limit) {
            rows = rows.subList(0, limit);
            var last = rows.get(rows.size() - 1).match();
            next = MatchmakingSupport.cursor(last.matchedAt(), last.id());
        }
        var resolved = visibility.resolveAll(actor,
                rows.stream().map(MatchPageRow::other).toList());
        var revealRows = repository.reveals(rows.stream().map(row -> row.match().id()).toList());
        var views = new java.util.ArrayList<MatchView>(rows.size());
        for (int i = 0; i < rows.size(); i++) {
            MatchRow match = rows.get(i).match();
            views.add(view(actor, match, resolved.get(i), revealRows.get(match.id())));
        }
        return new Page<>(views, next);
    }

    @Transactional
    public MatchView detail(UUID actor, UUID matchId) {
        access.requireAdult(actor);
        MatchRow match = repository.match(matchId).orElseThrow(
                () -> MatchmakingSupport.notFound("MATCHMAKING_MATCH_NOT_FOUND"));
        if (!match.includes(actor)) {
            throw MatchmakingSupport.notFound("MATCHMAKING_MATCH_NOT_FOUND");
        }
        UUID other = match.other(actor);
        access.requireUnblocked(actor, other);
        for (UUID user : List.of(actor, other)) {
            var state = repository.profile(user).orElseThrow(
                    () -> MatchmakingSupport.notFound("MATCHMAKING_MATCH_NOT_FOUND"));
            if (Set.of("SUSPENDED", "DELETED").contains(state.status())
                    || Set.of("REJECTED", "REVOKED").contains(state.verificationStatus())) {
                throw MatchmakingSupport.notFound("MATCHMAKING_MATCH_NOT_FOUND");
            }
        }
        var resolved = visibility.resolve(actor,
                repository.publicProfile(other).orElseThrow(
                        () -> MatchmakingSupport.notFound("MATCHMAKING_MATCH_NOT_FOUND")));
        return view(actor, match, resolved, repository.reveal(matchId).orElse(null));
    }

    @Transactional
    public UUID report(UUID actor, UUID matchId, String reason, String details) {
        access.requireAdult(actor);
        MatchRow match = repository.match(matchId).orElseThrow(
                () -> MatchmakingSupport.notFound("MATCHMAKING_MATCH_NOT_FOUND"));
        if (!match.includes(actor)) {
            throw MatchmakingSupport.notFound("MATCHMAKING_MATCH_NOT_FOUND");
        }
        String normalized = reason == null ? null : reason.trim().toUpperCase(Locale.ROOT);
        if (normalized == null || !REPORT_REASONS.contains(normalized)) {
            throw MatchmakingSupport.bad("INVALID_REPORT_REASON");
        }
        if (details != null && details.length() > 4000) {
            throw MatchmakingSupport.bad("REPORT_DETAILS_TOO_LONG");
        }
        return moderation.report(actor, "MATCHMAKING_MATCH", matchId, null, null, normalized, details);
    }

    @Transactional
    public UUID reportProfile(UUID actor, UUID target, String reason, String details) {
        access.requireAdult(actor);
        if (actor.equals(target) || repository.profile(target).isEmpty()) {
            throw MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND");
        }
        // Reporting remains available after blocking; never reveal reporter identity.
        String normalized = reason == null ? "" : reason.trim().toUpperCase(Locale.ROOT);
        return moderation.report(actor, "MATCHMAKING_PROFILE", target, null, null, normalized, details);
    }

    /** One dating block as the blocker sees it: never the real name. */
    public record BlockedProfileView(UUID id, String username, String displayName) {
    }

    /**
     * Users the caller blocked from Dating. Only the nickname is returned and
     * {@code id} is the viewer's candidate handle, so the list cannot unmask anyone.
     */
    @Transactional(readOnly = true)
    public List<BlockedProfileView> blockedUsers(UUID actor, CandidateHandles handles) {
        access.requireAdult(actor);
        List<UUID> ids = social.matchmakingBlockedIds(actor);
        var aliases = repository.aliases(ids);
        return ids.stream().map(id -> new BlockedProfileView(handles.toHandle(actor, id), null,
                aliases.getOrDefault(id, "Diasporum member"))).toList();
    }

    /** Blocks a dating candidate; enforced everywhere, hidden from the named social block list. */
    @Transactional
    public void block(UUID actor, UUID target) {
        access.requireAdult(actor);
        if (actor.equals(target) || repository.profile(target).isEmpty()) {
            throw MatchmakingSupport.notFound("MATCHMAKING_PROFILE_NOT_FOUND");
        }
        social.blockFromMatchmaking(actor, target);
    }

    @Transactional
    public void unblock(UUID actor, UUID target) {
        access.requireAdult(actor);
        social.unblock(actor, target);
    }

    private MatchView view(UUID viewer, MatchRow match, PublicProfileView other, RevealRow reveal) {
        return new MatchView(match.id(), match.status(), other,
                match.matchedAt(), match.closedAt(),
                "MATCHED".equals(match.status()) ? messaging.conversationIdForMatch(match.id()).orElse(null) : null,
                reveals.view(viewer, match, reveal));
    }
}
