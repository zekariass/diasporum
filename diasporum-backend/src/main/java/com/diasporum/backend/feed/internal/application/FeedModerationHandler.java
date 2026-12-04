package com.diasporum.backend.feed.internal.application;

import com.diasporum.backend.community.CommunityApi;
import com.diasporum.backend.moderation.ModerationTargetHandler;
import com.diasporum.backend.notifications.NotificationsApi;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Lets the moderation queue show and take down posts and comments. */
@Component
public class FeedModerationHandler implements ModerationTargetHandler {

    private static final String POST = "FEED_POST";
    private static final String COMMENT = "FEED_COMMENT";

    private final JdbcTemplate jdbc;
    private final CommunityApi community;
    private final NotificationsApi notifications;

    public FeedModerationHandler(JdbcTemplate jdbc, CommunityApi community, NotificationsApi notifications) {
        this.jdbc = jdbc;
        this.community = community;
        this.notifications = notifications;
    }

    @Override
    public Set<String> targetTypes() {
        return Set.of(POST, COMMENT);
    }

    @Override
    public Optional<Target> describe(String targetType, UUID targetId) {
        String sql = POST.equals(targetType)
                ? "SELECT author_id,community_id,country_id,left(coalesce(title||' ','')||body,200),status::text"
                        + " FROM feed_posts WHERE id=?"
                : "SELECT c.author_id,p.community_id,p.country_id,left(c.body,200),c.status::text"
                        + " FROM feed_post_comments c JOIN feed_posts p ON p.id=c.post_id WHERE c.id=?";
        return jdbc.query(sql, (rs, i) -> new Target(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                rs.getObject(3, UUID.class), rs.getString(4), rs.getString(5)), targetId).stream().findFirst();
    }

    @Override
    public boolean isCommunityModerator(UUID actor, UUID communityId) {
        return community.isModeratorOrAbove(actor, communityId);
    }

    @Override
    @Transactional
    public void removeContent(String targetType, UUID targetId, String reason) {
        boolean post = POST.equals(targetType);
        String table = post ? "feed_posts" : "feed_post_comments";
        UUID author = jdbc.query("UPDATE " + table + " SET status='REMOVED',updated_at=now() WHERE id=?"
                + " AND status NOT IN ('REMOVED','DELETED') RETURNING author_id",
                rs -> rs.next() ? rs.getObject(1, UUID.class) : null, targetId);
        if (author == null) {
            return;
        }
        if (post) {
            jdbc.update("UPDATE feed_tags ft SET post_count=GREATEST(ft.post_count-1,0)"
                    + " FROM feed_post_tags fpt WHERE fpt.tag_id=ft.id AND fpt.post_id=?", targetId);
        }
        notifications.notify(author, "MODERATION", post ? "Your post was removed" : "Your comment was removed",
                reason, post ? "FEED_POST" : "FEED_COMMENT", targetId, "moderation-removed:" + targetId);
    }
}
