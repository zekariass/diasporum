-- V54: Dedicated ad creatives get a hidden feed-post backing so they can carry
-- real engagement (like, reply, share, save) like Threads/X ads.
--
-- ads owns the lifecycle: a DEDICATED creative materializes a feed_posts row
-- flagged is_sponsored=true (COUNTRY scope, never listed organically — every
-- feed listing query excludes is_sponsored) and keeps its id here. The served
-- slot exposes it as engagementPostId, so the mobile ad card can wire the
-- normal post action row without treating the creative as promoted content.
-- feed_posts.is_sponsored predates the ads module and was never set; this is
-- its first use, so the comment now documents the contract.
ALTER TABLE ad_creatives
    ADD COLUMN feed_post_id uuid REFERENCES feed_posts(id) ON DELETE SET NULL;

COMMENT ON COLUMN ad_creatives.feed_post_id IS
    'Hidden feed post materialized for DEDICATED creatives to carry engagement; NULL for PROMOTED_CONTENT (the boosted post is the source) and before materialization.';

COMMENT ON COLUMN feed_posts.is_sponsored IS
    'Backing post for a dedicated ad creative — excluded from every organic listing but still viewable/interactable through the sponsored slot.';
