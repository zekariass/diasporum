-- V107: Click-through conversion attribution for ads.
--
-- Definition (also documented on AdConversionService): a conversion is a
-- member who made a valid click on an ad and then, within 7 days of that
-- click, performs the ad's target action:
--   CONTACT   sends a direct message to the advertiser (the individual
--             advertiser, or the advertising business account)
--   PURCHASE  pays for the promoted shop product, or gets a ticket for the
--             promoted event
--   SAVE      saves the promoted business profile
-- Attribution is last click: one action credits only the most recently
-- clicked matching campaign. Each (viewer, campaign) converts at most once.
--
-- Privacy: who converted is never stored long term and never exposed. The
-- click row below is the only place a viewer id appears; it lives at most
-- 8 days (7-day window + slack) and is deleted as soon as it converts. The
-- conversion row keeps a SHA-256 of (campaign, viewer) purely so the same
-- viewer cannot convert twice, and is purged once the campaign has ended and
-- its attribution window has passed. Reporting reads only the daily
-- aggregate ad_campaign_metrics.conversions_count.

-- One row per (campaign, viewer): the viewer's latest valid click.
CREATE TABLE ad_click_attributions (
    campaign_id uuid NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
    viewer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    creative_id uuid NOT NULL REFERENCES ad_creatives(id) ON DELETE CASCADE,
    placement_type_id uuid REFERENCES ad_placement_types(id) ON DELETE SET NULL,
    community_id uuid REFERENCES communities(id) ON DELETE SET NULL,
    clicked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id, viewer_user_id)
);
CREATE INDEX ix_ad_click_attributions_viewer ON ad_click_attributions(viewer_user_id, clicked_at DESC);
CREATE INDEX ix_ad_click_attributions_clicked ON ad_click_attributions(clicked_at);

COMMENT ON TABLE ad_click_attributions IS
    'Latest valid ad click per (campaign, viewer) for 7-day click-through attribution. Purged after 8 days or on conversion.';

-- SAVE is the business-profile target action; the V31 vocabulary had no such value.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid = 'ad_conversion_events'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%conversion_type%'
  LOOP EXECUTE format('ALTER TABLE ad_conversion_events DROP CONSTRAINT %I', c.conname); END LOOP;
END $$;

ALTER TABLE ad_conversion_events
    ADD CONSTRAINT ck_ad_conversion_events_type
        CHECK (conversion_type IN ('SIGN_UP','PURCHASE','LEAD','PAGE_VIEW','ADD_TO_CART',
            'CHECKOUT','CONTACT','DOWNLOAD','SAVE','OTHER')),
    ADD CONSTRAINT ck_ad_conversion_events_reference_hash
        CHECK (attribution_reference_hash IS NULL OR octet_length(attribution_reference_hash) = 32);

COMMENT ON TABLE ad_conversion_events IS
    'One row per attributed conversion (no viewer id: attribution_reference_hash is SHA-256 of campaign and viewer, '
    'used only to count each viewer once). Purged 8 days after the campaign ends; reports read ad_campaign_metrics.';
