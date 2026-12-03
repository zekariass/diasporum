-- V50: Ads can promote feed posts ("boost a post").
--
-- The ad_creative_sources.source_type CHECK (V31) already allows FEED_POST;
-- this migration teaches the shared serving/counting rule when a promoted
-- post is live and openable by the viewer. Feed posts scope their audience by
-- visibility_scope, so the function gains p_community — the viewer's browsing
-- community, the same value serving and counting already resolve:
--   FEED_POST (COUNTRY)     published, not deleted; COUNTRY scope in the
--                           viewer's country — same as the other listings
--   FEED_POST (COMMUNITY)   published, not deleted; serves only in the post's
--                           own community, where feed engagement (react,
--                           comment, save, share) is guaranteed to work
-- Existing branches are unchanged; callers pass NULL for p_community only
-- where the source type never uses it.

DROP FUNCTION ad_promoted_source_visible(text,uuid,uuid);
CREATE FUNCTION ad_promoted_source_visible(p_type text, p_id uuid, p_viewer_country uuid, p_community uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT CASE p_type
        WHEN 'PROPERTY_LISTING' THEN EXISTS(SELECT 1 FROM property_listings x WHERE x.id = p_id
            AND x.status = 'PUBLISHED' AND (x.expires_at IS NULL OR x.expires_at > now())
            AND x.visibility_scope = 'COUNTRY' AND x.country_id = p_viewer_country)
        WHEN 'VEHICLE_LISTING' THEN EXISTS(SELECT 1 FROM vehicle_listings x WHERE x.id = p_id
            AND x.status = 'PUBLISHED' AND (x.expires_at IS NULL OR x.expires_at > now())
            AND x.visibility_scope = 'COUNTRY' AND x.country_id = p_viewer_country)
        WHEN 'JOB_LISTING' THEN EXISTS(SELECT 1 FROM job_listings x WHERE x.id = p_id
            AND x.status = 'PUBLISHED' AND x.deleted_at IS NULL AND (x.closes_at IS NULL OR x.closes_at > now())
            AND x.visibility_scope = 'COUNTRY' AND x.country_id = p_viewer_country)
        WHEN 'BUSINESS_PROFILE' THEN EXISTS(SELECT 1 FROM business_listings x WHERE x.id = p_id
            AND x.status = 'PUBLISHED' AND x.deleted_at IS NULL
            AND x.visibility_scope = 'COUNTRY' AND x.country_id = p_viewer_country)
        WHEN 'EVENT' THEN EXISTS(SELECT 1 FROM events x WHERE x.id = p_id
            AND x.status = 'PUBLISHED' AND x.cancelled_at IS NULL
            AND COALESCE(x.ends_at, x.starts_at) > now()
            AND x.visibility_scope = 'COUNTRY' AND x.country_id = p_viewer_country)
        WHEN 'SHOP_PRODUCT' THEN EXISTS(SELECT 1 FROM products x
            JOIN shops s ON s.id = x.shop_id AND s.status = 'ACTIVE'
            JOIN marketplace_sellers ms ON ms.id = s.seller_id AND ms.status = 'ACTIVE'
            WHERE x.id = p_id AND x.status = 'PUBLISHED' AND x.deleted_at IS NULL
            AND EXISTS(SELECT 1 FROM product_market_availability pma WHERE pma.product_id = x.id
                AND pma.country_id = p_viewer_country AND pma.availability_status = 'ENABLED'
                AND pma.effective_from <= now() AND (pma.effective_until IS NULL OR pma.effective_until > now())))
        WHEN 'SERVICE_LISTING' THEN EXISTS(SELECT 1 FROM service_providers x WHERE x.id = p_id
            AND x.status = 'ACTIVE' AND x.onboarding_status = 'APPROVED')
        WHEN 'SPARE_BAG_SENDER_REQUEST' THEN EXISTS(SELECT 1 FROM spare_bag_sender_requests x WHERE x.id = p_id
            AND x.status = 'PUBLISHED' AND x.deleted_at IS NULL AND (x.closes_at IS NULL OR x.closes_at > now())
            AND (x.from_country_id = p_viewer_country OR x.to_country_id = p_viewer_country))
        WHEN 'SPARE_BAG_TRAVELLER_JOURNEY' THEN EXISTS(SELECT 1 FROM spare_bag_traveller_journeys x
            JOIN spare_bag_traveller_profiles tp ON tp.id = x.traveller_profile_id AND tp.status = 'ACTIVE'
            WHERE x.id = p_id AND x.status = 'PUBLISHED' AND x.deleted_at IS NULL
            AND (x.closes_at IS NULL OR x.closes_at > now())
            AND COALESCE(x.travel_date_end, x.travel_date) >= CURRENT_DATE
            AND (x.from_country_id = p_viewer_country OR x.to_country_id = p_viewer_country))
        WHEN 'FEED_POST' THEN EXISTS(SELECT 1 FROM feed_posts x WHERE x.id = p_id
            AND x.status = 'PUBLISHED' AND x.deleted_at IS NULL
            AND ((x.visibility_scope = 'COUNTRY' AND x.country_id = p_viewer_country)
                OR (x.visibility_scope = 'COMMUNITY' AND x.community_id = p_community)))
        ELSE false
    END
$$;
