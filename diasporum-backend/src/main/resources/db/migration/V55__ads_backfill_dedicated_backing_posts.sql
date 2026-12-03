-- V55: Backfill backing posts for dedicated creatives that predate V54 — the
-- service only materializes feed_post_id on create/edit, so existing creatives
-- would keep serving engagementPostId=null forever.
--
-- Mirrors FeedService.createSponsoredPost: COUNTRY-scope PUBLISHED GENERAL post,
-- is_sponsored=true (invisible to every organic listing, still viewable to any
-- non-blocking viewer so engagement works), title<-headline, body<-primary_text
-- (headline when primary text is absent), link_url<-CTA url. The author is the
-- campaign's individual owner or the business account's creator; the home
-- community follows the same default -> active -> PRIMARY -> any-membership
-- resolution. Creatives with no resolvable author, community or text keep
-- feed_post_id NULL and materialize lazily on their next edit instead.

WITH resolved AS (
    SELECT gen_random_uuid() AS post_id,
           cr.id AS creative_id,
           a.id AS author_id,
           COALESCE(us.default_community_id, us.active_community_id,
                    m_prim.community_id, m_any.community_id) AS community_id,
           cr.headline, cr.primary_text, cr.call_to_action_url
    FROM ad_creatives cr
    JOIN ad_campaigns c ON c.id = cr.campaign_id
    LEFT JOIN business_accounts ba ON ba.id = c.business_account_id
    JOIN users a ON a.id = COALESCE(c.individual_user_id, ba.created_by_user_id,
                                    c.created_by_user_id)
    LEFT JOIN user_settings us ON us.user_id = a.id
    LEFT JOIN LATERAL (
        SELECT cm.community_id FROM community_memberships cm
        WHERE cm.user_id = a.id AND cm.status = 'ACTIVE'
              AND cm.membership_type = 'PRIMARY' LIMIT 1) m_prim ON true
    LEFT JOIN LATERAL (
        SELECT cm.community_id FROM community_memberships cm
        WHERE cm.user_id = a.id AND cm.status = 'ACTIVE' LIMIT 1) m_any ON true
    WHERE cr.creative_type = 'DEDICATED'
      AND cr.feed_post_id IS NULL
      AND cr.status <> 'ARCHIVED'
      AND NULLIF(trim(COALESCE(cr.primary_text, cr.headline)), '') IS NOT NULL),
ins AS (
    INSERT INTO feed_posts(id, country_id, community_id, visibility_scope,
            author_id, post_type, title, body, link_url, status, published_at,
            is_sponsored, target_mode,
            author_origin_country_id, author_current_country_id)
    SELECT r.post_id, com.destination_country_id, r.community_id, 'COUNTRY',
           r.author_id, 'GENERAL',
           CASE WHEN r.primary_text IS NULL THEN NULL ELSE left(r.headline, 200) END,
           COALESCE(r.primary_text, r.headline), r.call_to_action_url,
           'PUBLISHED', now(), true, 'SINGLE_COMMUNITY',
           p.origin_country_id, p.current_country_id
    FROM resolved r
    JOIN communities com ON com.id = r.community_id
    JOIN profiles p ON p.id = r.author_id
    RETURNING id),
upd AS (
    UPDATE ad_creatives cr SET feed_post_id = r.post_id
    FROM resolved r
    WHERE cr.id = r.creative_id
      AND r.post_id IN (SELECT id FROM ins)
    RETURNING cr.id)
INSERT INTO feed_post_media(post_id, media_id, sort_order)
SELECT r.post_id, ca.media_asset_id,
       row_number() OVER (PARTITION BY r.creative_id
                          ORDER BY ca.display_order, ca.id) - 1
FROM resolved r
JOIN ad_creative_assets ca ON ca.creative_id = r.creative_id
                          AND ca.asset_role <> 'LOGO'
WHERE r.post_id IN (SELECT id FROM ins);
