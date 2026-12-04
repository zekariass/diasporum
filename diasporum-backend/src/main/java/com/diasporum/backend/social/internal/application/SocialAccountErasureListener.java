package com.diasporum.backend.social.internal.application;

import com.diasporum.backend.identity.IdentityApi.AccountErasedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Removes an erased account's follow and friendship edges. Blocks the account made are
 * removed too; blocks against it are kept so it can never reappear for those users.
 */
@Component
class SocialAccountErasureListener {

    private final JdbcTemplate jdbc;

    SocialAccountErasureListener(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @EventListener
    void onAccountErased(AccountErasedEvent event) {
        jdbc.update("DELETE FROM user_follows WHERE follower_user_id=? OR followed_user_id=?",
                event.userId(), event.userId());
        jdbc.update("DELETE FROM friendships WHERE user_a_id=? OR user_b_id=?", event.userId(), event.userId());
        jdbc.update("DELETE FROM user_blocks WHERE blocker_user_id=?", event.userId());
    }
}
