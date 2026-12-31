package com.diasporum.backend.communitychat.internal.application;

import com.diasporum.backend.identity.IdentityApi.AccountErasedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * An erased account leaves every group (handing on the admin role or closing the group as a
 * normal leave would), declines its pending invites and has its group messages deleted.
 */
@Component
class GroupAccountErasureListener {

    private final GroupService groups;

    GroupAccountErasureListener(GroupService groups) {
        this.groups = groups;
    }

    @EventListener
    void onAccountErased(AccountErasedEvent event) {
        groups.eraseMember(event.userId());
    }
}
