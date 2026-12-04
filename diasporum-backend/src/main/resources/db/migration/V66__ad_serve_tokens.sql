-- V66: Server-issued serve tokens for ad delivery (2026-12 review, finding ADS-01).
--
-- Impressions and clicks used to be counted from a client-supplied
-- (campaign, creative, placement, community) reference, so any member of a
-- targeted community could bill an advertiser by replaying that reference.
-- Every slot returned by GET /api/v1/ads/serve now gets a row here; its id is
-- the serve token. An impression or click counts only when it presents an
-- unexpired token issued to the same viewer, at most once each per token, and
-- never for the advertiser's own traffic. Rows are purged after expiry.

CREATE TABLE ad_serves (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id uuid NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
    creative_id uuid NOT NULL REFERENCES ad_creatives(id) ON DELETE CASCADE,
    placement_type_id uuid NOT NULL REFERENCES ad_placement_types(id) ON DELETE CASCADE,
    community_id uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    viewer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    self_traffic boolean NOT NULL DEFAULT false,
    served_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    impression_counted_at timestamptz,
    click_counted_at timestamptz,
    CHECK (expires_at > served_at)
);
CREATE INDEX ix_ad_serves_expires ON ad_serves(expires_at);
CREATE INDEX ix_ad_serves_campaign ON ad_serves(campaign_id);

COMMENT ON TABLE ad_serves IS
    'One row per served ad slot; id is the single-use serve token required to count an impression or click.';
