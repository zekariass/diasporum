-- V63: Feed performance indexes.
--
-- NOTE — no CONCURRENTLY here, deliberately. Flyway's bookkeeping connection
-- keeps a transaction (and its snapshot) open across a non-transactional
-- migration, and CREATE INDEX CONCURRENTLY must wait for every pre-existing
-- snapshot in the database: the migration deadlocks against Flyway itself
-- whenever it runs as part of a batch (tests, fresh installs). Session-level
-- advisory locks (spring.flyway.postgresql.transactional-lock=false) do not
-- save it. Plain CREATE INDEX makes this migration transactional and instant
-- on pre-launch data volumes; if production tables are ever large enough to
-- need CONCURRENTLY, rebuild the indexes in a dedicated later migration.
--
-- 1. Community feed ordering index.
--    The community feed query orders by published_at, but the only existing
--    community-scoped index (ix_feed_posts_community_created) sorts by
--    created_at. For DRAFT-first posts (polls, community help) created_at and
--    published_at diverge, so Postgres cannot use the old index to avoid a
--    full sort. This index lets both LATEST and FOR_YOU mode use a keyset scan
--    for the initial filter and avoid an in-memory sort pass.
CREATE INDEX IF NOT EXISTS ix_feed_posts_community_published
    ON feed_posts(community_id, published_at DESC, id DESC)
    WHERE status = 'PUBLISHED' AND deleted_at IS NULL AND NOT is_sponsored;

-- 2. View-awareness join index.
--    The FOR_YOU mode LEFT-joins user_content_views on
--    (user_id, content_type='FEED_POST', content_id). The existing indexes
--    are (user_id, last_viewed_at) and (content_type, content_id); neither
--    covers the join predicate efficiently, so Postgres builds a hash of
--    the viewer's entire view history. This composite index allows a direct
--    point-lookup per row and also covers the per-page view-flag batch query
--    used by toItems().
CREATE INDEX IF NOT EXISTS ix_user_content_views_user_type_content
    ON user_content_views(user_id, content_type, content_id);
