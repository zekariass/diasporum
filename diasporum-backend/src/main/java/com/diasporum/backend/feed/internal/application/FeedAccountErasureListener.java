package com.diasporum.backend.feed.internal.application;

import com.diasporum.backend.identity.IdentityApi.AccountErasedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Removes an erased account's posts, comments, reactions, saves and poll votes from the feed. */
@Component
class FeedAccountErasureListener {

    private final JdbcTemplate jdbc;

    FeedAccountErasureListener(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @EventListener
    void onAccountErased(AccountErasedEvent event) {
        jdbc.update("UPDATE feed_posts SET status='DELETED',deleted_at=COALESCE(deleted_at,now()),"
                + "updated_at=now() WHERE author_id=? AND status<>'DELETED'", event.userId());
        jdbc.update("UPDATE feed_post_comments SET status='DELETED',deleted_at=COALESCE(deleted_at,now()),"
                + "updated_at=now() WHERE author_id=? AND status<>'DELETED'", event.userId());
        jdbc.update("DELETE FROM post_saves WHERE user_id=?", event.userId());
    }
}
