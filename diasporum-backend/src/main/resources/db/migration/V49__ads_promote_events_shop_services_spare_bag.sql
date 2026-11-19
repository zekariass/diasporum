-- V49: Ads can promote events, shop products, service providers and spare-bag posts.
--
-- V48 limited promoted content to property, vehicle, job and business listings.
-- The ad_creative_sources.source_type CHECK (V31) already allows the new types;
-- this migration teaches the shared serving/counting rule when each is live and
-- openable by a viewer whose current country is p_viewer_country. Each branch
-- mirrors that module's own public discovery rules:
--   EVENT                       published, not cancelled, not over; COUNTRY scope in the viewer's
--                               country (community-only events are never shown outside members)
--   SHOP_PRODUCT                published product of an ACTIVE shop and ACTIVE seller, enabled for
--                               sale in the viewer's country (CatalogQueryService)
--   SERVICE_LISTING             ACTIVE, onboarding-APPROVED service provider; provider discovery
--                               is not country-scoped, so neither is this branch
--   SPARE_BAG_SENDER_REQUEST    published, open request from or to the viewer's country
--   SPARE_BAG_TRAVELLER_JOURNEY published, open, not yet travelled journey of an ACTIVE traveller,
--                               from or to the viewer's country
-- Existing branches are unchanged.

CREATE OR REPLACE FUNCTION ad_promoted_source_visible(p_type text, p_id uuid, p_viewer_country uuid)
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
        ELSE false
    END
$$;
