-- Post search. ix_feed_posts_search (V1) matches English word forms; this one
-- matches words as written: half-typed words and languages other than English.
CREATE INDEX IF NOT EXISTS ix_feed_posts_search_plain
    ON feed_posts USING gin(to_tsvector('simple', coalesce(title,'') || ' ' || body));
