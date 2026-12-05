package com.diasporum.backend.community.internal.application;

import com.diasporum.backend.identity.IdentityApi.AccountErasedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Ends an erased account's community memberships, keeping the history rows,
 * and removes its country history and waitlist entry. */
@Component
class CommunityAccountErasureListener {

    private final JdbcTemplate jdbc;

    CommunityAccountErasureListener(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @EventListener
    void onAccountErased(AccountErasedEvent event) {
        jdbc.update("UPDATE community_memberships SET status='LEFT',left_at=COALESCE(left_at,now()),"
                + "updated_at=now() WHERE user_id=? AND status='ACTIVE'", event.userId());
        jdbc.update("DELETE FROM community_country_changes WHERE user_id=?", event.userId());
        jdbc.update("DELETE FROM community_waitlist WHERE user_id=?", event.userId());
    }
}
