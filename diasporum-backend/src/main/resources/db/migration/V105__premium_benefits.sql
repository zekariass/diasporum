-- Premium benefits. Every benefit is a row in billing_plan_entitlements, so a platform
-- admin can turn it on or off, change its limit and change its settings (config) per plan
-- without an app release.

-- ---- plans: one personal plan on sale ----

ALTER TABLE billing_plans ADD COLUMN is_purchasable boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN billing_plans.is_purchasable IS
    'Whether new subscriptions can be bought. Existing subscribers keep the plan and can renew it.';

UPDATE billing_plans SET display_name='Premium',
    description='Post in more communities, get more from dating and reach more people'
WHERE plan_key='SILVER';
UPDATE billing_plans SET is_purchasable=false WHERE plan_key='GOLD';

COMMENT ON COLUMN billing_plan_prices.provider_price_id IS
    'Store product id sold at this price (RevenueCat / App Store / Google Play).';

-- ---- features ----

INSERT INTO billing_features(feature_key,display_name,description,feature_kind,reset_period,quota_scope) VALUES
 ('POST_BOOST_FREE','Free post boosts','Boosts of the member''s own posts that need no payment','QUOTA','MONTH','ACCOUNT'),
 ('POST_STATS_BREAKDOWN','Detailed post stats','Which communities and countries saw a post','BOOLEAN',NULL,'ACCOUNT'),
 ('PREMIUM_BADGE','Premium badge','Badge next to the member''s name; the member can hide it','BOOLEAN',NULL,'ACCOUNT'),
 ('MATCHMAKING_SECOND_LOOK','Second look','See and bring back people the member passed on','BOOLEAN',NULL,'ACCOUNT'),
 ('MATCHMAKING_EXTRA_FILTERS','More dating filters','Filter by intention, education, habits and height','BOOLEAN',NULL,'ACCOUNT'),
 ('MATCHMAKING_PROFILE_BOOST','Dating profile boosts','Shows the member''s dating profile earlier for a while','QUOTA','MONTH','ACCOUNT'),
 ('BUSINESS_AD_CREDIT','Ad credit (views)','Ad views paid for by the plan','QUOTA','MONTH','ACCOUNT')
ON CONFLICT (feature_key) DO NOTHING;

INSERT INTO billing_plan_entitlements(plan_id,feature_id,enabled,quantity_limit,reset_period,config)
SELECT p.id,f.id,v.enabled,v.quantity,v.period,v.config::jsonb
FROM (VALUES
  ('FREE','POST_BOOST_FREE',false,NULL::bigint,'MONTH','{"views":2000,"days":3}'),
  ('FREE','POST_STATS_BREAKDOWN',false,NULL,NULL,'{}'),
  ('FREE','PREMIUM_BADGE',false,NULL,NULL,'{}'),
  ('FREE','MATCHMAKING_SECOND_LOOK',false,NULL,NULL,'{}'),
  ('FREE','MATCHMAKING_EXTRA_FILTERS',false,NULL,NULL,'{}'),
  ('FREE','MATCHMAKING_PROFILE_BOOST',false,NULL,'MONTH','{"hours":24}'),
  ('SILVER','POST_BOOST_FREE',true,1,'MONTH','{"views":2000,"days":3}'),
  ('SILVER','POST_STATS_BREAKDOWN',true,NULL,NULL,'{}'),
  ('SILVER','PREMIUM_BADGE',true,NULL,NULL,'{}'),
  ('SILVER','MATCHMAKING_SECOND_LOOK',true,NULL,NULL,'{}'),
  ('SILVER','MATCHMAKING_EXTRA_FILTERS',true,NULL,NULL,'{}'),
  ('SILVER','MATCHMAKING_PROFILE_BOOST',true,1,'MONTH','{"hours":24}'),
  ('GOLD','POST_BOOST_FREE',true,2,'MONTH','{"views":2000,"days":3}'),
  ('GOLD','POST_STATS_BREAKDOWN',true,NULL,NULL,'{}'),
  ('GOLD','PREMIUM_BADGE',true,NULL,NULL,'{}'),
  ('GOLD','MATCHMAKING_SECOND_LOOK',true,NULL,NULL,'{}'),
  ('GOLD','MATCHMAKING_EXTRA_FILTERS',true,NULL,NULL,'{}'),
  ('GOLD','MATCHMAKING_PROFILE_BOOST',true,2,'MONTH','{"hours":24}'),
  ('BUSINESS_FREE','BUSINESS_AD_CREDIT',false,NULL,'MONTH','{}'),
  ('BUSINESS_SILVER','BUSINESS_AD_CREDIT',true,5000,'MONTH','{}'),
  ('BUSINESS_GOLD','BUSINESS_AD_CREDIT',true,20000,'MONTH','{}')
) AS v(plan_key,feature_key,enabled,quantity,period,config)
JOIN billing_plans p ON p.plan_key=v.plan_key
JOIN billing_features f ON f.feature_key=v.feature_key
ON CONFLICT (plan_id,feature_id) DO NOTHING;

-- Real contents for the business plans. Only rows an admin has not configured yet.
UPDATE billing_plan_entitlements e
SET enabled=true,quantity_limit=v.quantity,reset_period=v.period,config='{}'::jsonb
FROM (VALUES
  ('BUSINESS_FREE','BUSINESS_TEAM_SEATS',3::bigint,'NEVER'),
  ('BUSINESS_FREE','BUSINESS_LOCATION_CREATE',3,'NEVER'),
  ('BUSINESS_SILVER','BUSINESS_TEAM_SEATS',10,'NEVER'),
  ('BUSINESS_SILVER','BUSINESS_PROFILE_CREATE',3,'NEVER'),
  ('BUSINESS_SILVER','BUSINESS_LOCATION_CREATE',10,'NEVER'),
  ('BUSINESS_SILVER','AD_CAMPAIGN_CREATE',30,'MONTH'),
  ('BUSINESS_GOLD','BUSINESS_TEAM_SEATS',30,'NEVER'),
  ('BUSINESS_GOLD','BUSINESS_PROFILE_CREATE',10,'NEVER'),
  ('BUSINESS_GOLD','BUSINESS_LOCATION_CREATE',50,'NEVER'),
  ('BUSINESS_GOLD','AD_CAMPAIGN_CREATE',100,'MONTH')
) AS v(plan_key,feature_key,quantity,period)
JOIN billing_plans p ON p.plan_key=v.plan_key
JOIN billing_features f ON f.feature_key=v.feature_key
WHERE e.plan_id=p.id AND e.feature_id=f.id AND NOT e.enabled AND e.quantity_limit IS NULL;

-- ---- ads paid for by a plan ----

ALTER TABLE ad_campaigns ADD COLUMN benefit_feature_key text;
ALTER TABLE ad_campaigns ADD COLUMN benefit_usage_id uuid REFERENCES billing_usage_records(id) ON DELETE SET NULL;
COMMENT ON COLUMN ad_campaigns.benefit_feature_key IS
    'Plan feature that pays for the campaign: POST_BOOST_FREE (all of it) or BUSINESS_AD_CREDIT (as much as was left).';

-- ---- badge ----

ALTER TABLE user_privacy_settings ADD COLUMN show_premium_badge boolean NOT NULL DEFAULT true;

-- ---- dating ----

CREATE TABLE matchmaking_profile_boosts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    started_at timestamptz NOT NULL DEFAULT now(),
    ends_at timestamptz NOT NULL,
    CHECK (ends_at > started_at)
);
CREATE INDEX ix_matchmaking_profile_boosts_user_end ON matchmaking_profile_boosts(user_id, ends_at DESC);

CREATE TABLE matchmaking_extra_filters (
    user_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    relationship_intentions text[] NOT NULL DEFAULT '{}',
    marriage_timelines text[] NOT NULL DEFAULT '{}',
    education_levels text[] NOT NULL DEFAULT '{}',
    smoking text[] NOT NULL DEFAULT '{}',
    drinking text[] NOT NULL DEFAULT '{}',
    min_height_cm smallint CHECK (min_height_cm BETWEEN 80 AND 250),
    max_height_cm smallint CHECK (max_height_cm BETWEEN 80 AND 250),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (min_height_cm IS NULL OR max_height_cm IS NULL OR min_height_cm <= max_height_cm)
);

-- V100's erasure, plus boosts and extra filters.
CREATE OR REPLACE FUNCTION matchmaking_erase_profile_data(p_user_id uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
    -- Current decisions in both directions (likes received are stale once the
    -- profile is gone) and the member's own decision history.
    DELETE FROM matchmaking_swipes WHERE swiper_user_id=p_user_id OR target_user_id=p_user_id;
    DELETE FROM matchmaking_swipe_history WHERE swiper_user_id=p_user_id;
    DELETE FROM matchmaking_deferrals WHERE viewer_user_id=p_user_id OR target_user_id=p_user_id;
    DELETE FROM matchmaking_photo_reveals r USING matchmaking_matches m
     WHERE m.id=r.match_id AND (m.user_a_id=p_user_id OR m.user_b_id=p_user_id);
    DELETE FROM matchmaking_profile_photos WHERE user_id=p_user_id;
    DELETE FROM matchmaking_profile_boosts WHERE user_id=p_user_id;
    DELETE FROM matchmaking_extra_filters WHERE user_id=p_user_id;
    DELETE FROM matchmaking_preferences WHERE user_id=p_user_id; -- cascades religion/language prefs
    -- Minimal tombstone: special-category and identifying attributes removed.
    -- A MODERATION suspension survives deletion (no delete-and-recreate
    -- bypass); verification_status is kept for the same reason. System
    -- suspensions end with the profile (status DELETED).
    UPDATE matchmaking_profiles SET
        address_id=NULL, nationality_country_id=NULL, religion_id=NULL,
        education_level=NULL, occupation=NULL, relationship_intention=NULL,
        marital_status=NULL, has_children=NULL, wants_children=NULL, smoking=NULL,
        drinking=NULL, activity_level=NULL, height_cm=NULL, marriage_timeline=NULL,
        long_distance_relationship=NULL, religion_importance=NULL,
        willing_to_relocate=NULL, anonymous_alias='Diasporum member', bio=NULL,
        avatar_key=matchmaking_default_avatar(p_user_id, gender_key),
        photos_public=false, show_real_name=false, show_city=false,
        matchmaking_visibility='OWN_COMMUNITY', activated_at=NULL, last_active_at=NULL,
        status=CASE WHEN suspension_reason='MODERATION' THEN status
                    ELSE 'DELETED'::matchmaking_profile_status END,
        suspension_reason=CASE WHEN suspension_reason='MODERATION'
                               THEN suspension_reason END,
        updated_at=now()
    WHERE user_id=p_user_id;
END;
$$;

-- ---- who a boosted post reaches ----

-- A boosted feed post used to be served only where the post was already visible, so a boost
-- could never reach a new community. The author picks the audience when boosting: the
-- campaign's targeting now decides it. Other source types are unchanged.
CREATE OR REPLACE FUNCTION ad_promoted_source_visible(p_type text, p_id uuid, p_viewer_country uuid, p_community uuid)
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
            AND x.status = 'PUBLISHED' AND x.deleted_at IS NULL AND NOT x.is_sponsored)
        ELSE false
    END
$$;

-- True while an active boost of the post is aimed at a community the user belongs to, so
-- people who are shown a boosted post can also open, like and answer it.
CREATE FUNCTION ad_feed_post_boosted_to(p_post uuid, p_user uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS(SELECT 1 FROM ad_creative_sources s
        JOIN ad_creatives cr ON cr.id=s.creative_id AND cr.status='APPROVED'
        JOIN ad_campaigns c ON c.id=cr.campaign_id AND c.status='ACTIVE'
            AND c.starts_at<=now() AND c.ends_at>now()
        JOIN community_memberships m ON m.user_id=p_user AND m.status='ACTIVE'
        JOIN communities co ON co.id=m.community_id AND co.is_active
        WHERE s.source_type='FEED_POST' AND s.source_id=p_post
          AND ad_campaign_targets_viewer(c.id,co.id,co.origin_country_id,co.destination_country_id,'{}'::uuid[]))
$$;

-- Views of a post per community: in the feed, and as a boosted post.
CREATE FUNCTION feed_post_views(p_post uuid)
RETURNS TABLE(community_id uuid, feed_views bigint, boost_views bigint) LANGUAGE sql STABLE AS $$
    SELECT v.community_id, sum(v.feed)::bigint, sum(v.boost)::bigint FROM (
        SELECT f.community_id, f.impressions_count AS feed, 0::bigint AS boost
        FROM feed_post_community_stats f WHERE f.post_id=p_post
        UNION ALL
        SELECT m.community_id, 0::bigint, m.impressions_count
        FROM ad_campaign_metrics m JOIN ad_creative_sources s ON s.creative_id=m.creative_id
        WHERE s.source_type='FEED_POST' AND s.source_id=p_post
    ) v GROUP BY v.community_id
$$;
