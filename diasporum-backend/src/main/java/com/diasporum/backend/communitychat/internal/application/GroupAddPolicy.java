package com.diasporum.backend.communitychat.internal.application;

import com.diasporum.backend.communitychat.internal.domain.GroupModels;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.AddMode;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.AddReason;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.MemberRow;
import com.diasporum.backend.communitychat.internal.domain.GroupModels.Status;
import com.diasporum.backend.communitychat.internal.infrastructure.persistence.GroupRepository;
import com.diasporum.backend.identity.IdentityApi;
import com.diasporum.backend.messaging.MessagingApi;
import com.diasporum.backend.social.SocialApi;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * The one server-side decision on who may be added to a group, {@code addMode(actor, target)}
 * (design §1). Clients only display it; every add re-runs it.
 *
 * <ul>
 *   <li>{@code DIRECT}: the target follows the actor, has "people I follow can add me" on,
 *       and no block exists either way. They join at once.</li>
 *   <li>{@code INVITE}: otherwise, when the target's DM privacy would let the actor message
 *       them or send a message request, and no block exists either way. They get an invite.</li>
 *   <li>{@code NOT_ALLOWED}: anything else, including an inactive account. Also when the
 *       target blocked group invites from the actor, or declined an invite to this group in
 *       the last 30 days: both stop direct adds as well as invites.</li>
 * </ul>
 * Someone already ACTIVE or INVITED in the group is NOT_ALLOWED with ALREADY_MEMBER or
 * INVITE_PENDING.
 */
@Component
class GroupAddPolicy {

    record Decision(AddMode mode, AddReason reason) {
        static final Decision DIRECT = new Decision(AddMode.DIRECT, AddReason.FOLLOWS_YOU);
        static final Decision INVITE = new Decision(AddMode.INVITE, AddReason.NEEDS_INVITE);
        static final Decision REFUSED = new Decision(AddMode.NOT_ALLOWED, AddReason.NOT_ACCEPTING);
        static final Decision MEMBER = new Decision(AddMode.NOT_ALLOWED, AddReason.ALREADY_MEMBER);
        static final Decision PENDING = new Decision(AddMode.NOT_ALLOWED, AddReason.INVITE_PENDING);
    }

    private final GroupRepository repo;
    private final SocialApi social;
    private final MessagingApi messaging;
    private final IdentityApi identity;

    GroupAddPolicy(GroupRepository repo, SocialApi social, MessagingApi messaging,
            IdentityApi identity) {
        this.repo = repo;
        this.social = social;
        this.messaging = messaging;
        this.identity = identity;
    }

    Decision decide(UUID actor, UUID target, UUID roomId) {
        return decide(actor, List.of(target), roomId).get(target);
    }

    /**
     * Decisions for each of {@code targets}, in order. {@code roomId} is the group they would
     * join, or null while it is being chosen for a new group.
     */
    Map<UUID, Decision> decide(UUID actor, Collection<UUID> targets, UUID roomId) {
        List<UUID> ids = targets.stream().distinct().toList();
        Map<UUID, Decision> out = new LinkedHashMap<>();
        if (ids.isEmpty()) {
            return out;
        }
        Set<UUID> active = new HashSet<>();
        for (IdentityApi.ProfileSummary p : identity.profileSummaries(ids)) {
            if ("ACTIVE".equals(p.accountStatus())) {
                active.add(p.id());
            }
        }
        Map<UUID, MemberRow> existing = repo.membersOf(roomId, ids);
        Set<UUID> blocked = social.blockedWith(actor, ids);
        Set<UUID> refuseInvites = repo.blockingInvitesFrom(actor, ids);
        Set<UUID> declined = repo.declinedRecently(roomId, ids, GroupModels.DECLINE_COOLDOWN_DAYS);
        Set<UUID> refuseDirect = repo.refusingDirectAdds(ids);
        for (UUID target : ids) {
            MemberRow m = existing.get(target);
            if (m != null && m.status() == Status.ACTIVE) {
                out.put(target, Decision.MEMBER);
            } else if (m != null && m.status() == Status.INVITED) {
                out.put(target, Decision.PENDING);
            } else if (target.equals(actor) || !active.contains(target) || blocked.contains(target)
                    || refuseInvites.contains(target) || declined.contains(target)) {
                out.put(target, Decision.REFUSED);
            } else if (!refuseDirect.contains(target) && social.isFollowing(target, actor)) {
                out.put(target, Decision.DIRECT);
            } else {
                var reach = messaging.dmReach(actor, target);
                out.put(target, reach.directAllowed() || reach.requestAllowed()
                        ? Decision.INVITE : Decision.REFUSED);
            }
        }
        return out;
    }
}
