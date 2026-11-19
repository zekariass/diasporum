-- V47: Author timeline index for feed posts.
--
-- The following feed (author_id IN (<followed users>)) and the profile "my
-- posts" tabs (author_id = ?) both page newest-first on (published_at, id),
-- but feed_posts had no author index apart from the REEL-only partial index,
-- so both queries scanned every published post. Deleting a user (author_id
-- ON DELETE CASCADE) was a full scan for the same reason.
CREATE INDEX IF NOT EXISTS ix_feed_posts_author_published
    ON feed_posts(author_id,published_at DESC,id DESC)
    WHERE status='PUBLISHED' AND deleted_at IS NULL;
