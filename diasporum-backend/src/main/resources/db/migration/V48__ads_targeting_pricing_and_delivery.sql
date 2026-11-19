-- V48: Ads module — viewer-based targeting, CPM/CPC pricing, enforced budgets,
-- creative review, frequency capping and a single promotion system.
--
-- The V31 advertising tables were never used by application code. This migration
-- reshapes them for the first `ads` module implementation:
--   * targeting is evaluated against the VIEWER's browsing community (community,
--     its origin country, its destination country, and opted-in interests), not
--     against the advertiser's own profile;
--   * pricing separates how a campaign is funded (pricing_model) from what each
--     delivery costs (charge_model + bid_amount_minor);
--   * spend is accrued from cumulative billable units, so sub-minor-unit CPM costs
--     never round to zero, and the budget ledger is immutable;
--   * campaign and creative statuses have an explicit review flow, and every
--     campaign status change is validated and recorded by the database.
-- Existing rows are migrated; in practice the tables are empty.

-- ---------------------------------------------------------------- 1. one promotion system
-- Paid promotion of a listing is an ad campaign with a PROMOTED_CONTENT creative.
-- featured_items remains for editorial curation only. NOT VALID: historical rows,
-- if any, are kept for audit; new paid rows are refused.
ALTER TABLE featured_items
    ADD CONSTRAINT ck_featured_items_editorial_only CHECK(feature_kind='EDITORIAL') NOT VALID;
COMMENT ON COLUMN business_listings.is_sponsored IS
    'Deprecated: sponsored business placement is an ad campaign promoting the BUSINESS_PROFILE (ads module). Not read by ad delivery.';

-- ---------------------------------------------------------------- 2. campaign pricing and status
UPDATE ad_campaigns SET status='ACTIVE' WHERE status IN ('APPROVED','SCHEDULED');

ALTER TABLE ad_campaigns
    DROP CONSTRAINT IF EXISTS ad_campaigns_status_check,
    ADD CONSTRAINT ck_ad_campaigns_status CHECK(status IN ('DRAFT','PENDING_REVIEW','REJECTED',
        'PENDING_PAYMENT','ACTIVE','PAUSED','BUDGET_EXHAUSTED','COMPLETED','CANCELLED'));

-- charge_model: what one delivery costs. FLAT = the fixed fee covers the whole
-- schedule; CPM = bid per 1,000 counted impressions; CPC = bid per billable click.
ALTER TABLE ad_campaigns
    ADD COLUMN charge_model varchar(10),
    ADD COLUMN bid_amount_minor bigint,
    ADD COLUMN billable_units bigint NOT NULL DEFAULT 0,
    ADD COLUMN reviewed_at timestamptz,
    ADD COLUMN reviewed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL;

UPDATE ad_campaigns SET charge_model=CASE WHEN pricing_model='FIXED_FEE' THEN 'FLAT' ELSE 'CPM' END;
-- A legacy PREPAID_BUDGET row has no rate; it must be re-priced before it can serve.
UPDATE ad_campaigns SET bid_amount_minor=1, status='DRAFT'
WHERE charge_model='CPM' AND status NOT IN ('COMPLETED','CANCELLED','DRAFT');
UPDATE ad_campaigns SET bid_amount_minor=1 WHERE charge_model='CPM' AND bid_amount_minor IS NULL;
UPDATE ad_campaigns SET reviewed_at=updated_at
WHERE status IN ('REJECTED','PENDING_PAYMENT','ACTIVE','PAUSED','BUDGET_EXHAUSTED');

ALTER TABLE ad_campaigns
    ALTER COLUMN charge_model SET NOT NULL,
    ADD CONSTRAINT ck_ad_campaigns_charge_model CHECK(charge_model IN ('FLAT','CPM','CPC')),
    ADD CONSTRAINT ck_ad_campaigns_pricing_charge CHECK(
        (pricing_model='FIXED_FEE' AND charge_model='FLAT' AND bid_amount_minor IS NULL)
     OR (pricing_model='PREPAID_BUDGET' AND charge_model IN ('CPM','CPC')
         AND bid_amount_minor IS NOT NULL AND bid_amount_minor > 0)),
    ADD CONSTRAINT ck_ad_campaigns_billable_units CHECK(billable_units >= 0),
    ADD CONSTRAINT ck_ad_campaigns_reviewed CHECK(
        status NOT IN ('REJECTED','PENDING_PAYMENT','ACTIVE','PAUSED','BUDGET_EXHAUSTED')
        OR reviewed_at IS NOT NULL),
    ADD CONSTRAINT ck_ad_campaigns_timezone CHECK(length(trim(timezone)) BETWEEN 1 AND 64),
    ADD CONSTRAINT uq_ad_campaigns_id_currency UNIQUE(id,currency_code),
    ADD CONSTRAINT fk_ad_campaigns_currency FOREIGN KEY(currency_code)
        REFERENCES currencies(currency_code) ON DELETE RESTRICT;

COMMENT ON COLUMN ad_campaigns.pricing_model IS
    'How the campaign is funded: FIXED_FEE (one payment, charge_model FLAT) or PREPAID_BUDGET (deposits drawn down by CPM/CPC delivery).';
COMMENT ON COLUMN ad_campaigns.bid_amount_minor IS
    'CPM: minor units per 1,000 counted impressions. CPC: minor units per billable click. NULL for FLAT.';
COMMENT ON COLUMN ad_campaigns.billable_units IS
    'Cumulative billable deliveries (impressions for CPM, billable clicks for CPC). total_spend_minor = floor(billable_units * bid / (CPM ? 1000 : 1)), so fractional per-impression costs never round to zero.';
COMMENT ON COLUMN ad_campaigns.total_spend_minor IS
    'Accrued spend, updated with each counted delivery. The budget ledger receives SPEND entries for the difference on each accrual run.';

-- ---------------------------------------------------------------- 3. viewer-based targeting
CREATE TABLE ad_campaign_targets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id uuid NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
    dimension varchar(30) NOT NULL
        CHECK(dimension IN ('COMMUNITY','ORIGIN_COUNTRY','DESTINATION_COUNTRY','INTEREST')),
    target_mode varchar(10) NOT NULL DEFAULT 'INCLUDE' CHECK(target_mode IN ('INCLUDE','EXCLUDE')),
    community_id uuid REFERENCES communities(id) ON DELETE CASCADE,
    country_id uuid REFERENCES countries(id) ON DELETE CASCADE,
    interest_id uuid REFERENCES interests(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK((dimension='COMMUNITY') = (community_id IS NOT NULL)),
    CHECK((dimension IN ('ORIGIN_COUNTRY','DESTINATION_COUNTRY')) = (country_id IS NOT NULL)),
    CHECK((dimension='INTEREST') = (interest_id IS NOT NULL))
);
CREATE UNIQUE INDEX ux_ad_campaign_targets_rule
    ON ad_campaign_targets(campaign_id,dimension,community_id,country_id,interest_id) NULLS NOT DISTINCT;
CREATE INDEX ix_ad_campaign_targets_community ON ad_campaign_targets(community_id) WHERE community_id IS NOT NULL;
CREATE INDEX ix_ad_campaign_targets_country ON ad_campaign_targets(country_id) WHERE country_id IS NOT NULL;
CREATE INDEX ix_ad_campaign_targets_interest ON ad_campaign_targets(interest_id) WHERE interest_id IS NOT NULL;
COMMENT ON TABLE ad_campaign_targets IS
    'Audience rules matched against the viewer''s browsing community. OR within a dimension, AND across dimensions; any matching EXCLUDE rule removes the viewer. '
    '"Ethiopians in the UK" = COMMUNITY rule, or ORIGIN_COUNTRY=ET plus DESTINATION_COUNTRY=GB. INTEREST rules only match viewers who opted in (ad_viewer_preferences).';

-- Carry over V31 targeting. Advertiser-relative scopes are resolved once from the
-- individual advertiser's profile; they cannot be resolved for business accounts.
INSERT INTO ad_campaign_targets(campaign_id,dimension,target_mode,community_id)
SELECT campaign_id,'COMMUNITY',target_mode,community_id FROM ad_campaign_community_targets
ON CONFLICT DO NOTHING;
INSERT INTO ad_campaign_targets(campaign_id,dimension,country_id)
SELECT c.id,'ORIGIN_COUNTRY',p.origin_country_id FROM ad_campaigns c JOIN profiles p ON p.id=c.individual_user_id
WHERE c.community_target_scope='ALL_SAME_ORIGIN' AND p.origin_country_id IS NOT NULL
ON CONFLICT DO NOTHING;
INSERT INTO ad_campaign_targets(campaign_id,dimension,country_id)
SELECT c.id,'DESTINATION_COUNTRY',p.current_country_id FROM ad_campaigns c JOIN profiles p ON p.id=c.individual_user_id
WHERE c.community_target_scope='ALL_SAME_CURRENT_COUNTRY' AND p.current_country_id IS NOT NULL
ON CONFLICT DO NOTHING;
-- Anything left without a geographic rule would now be platform-wide: send it back
-- to DRAFT so the advertiser chooses an audience explicitly.
UPDATE ad_campaigns c SET status='DRAFT'
WHERE c.status NOT IN ('DRAFT','COMPLETED','CANCELLED')
  AND NOT EXISTS(SELECT 1 FROM ad_campaign_targets t WHERE t.campaign_id=c.id AND t.target_mode='INCLUDE'
                 AND t.dimension IN ('COMMUNITY','ORIGIN_COUNTRY','DESTINATION_COUNTRY'));

DROP TABLE ad_campaign_community_targets;
ALTER TABLE ad_campaigns DROP COLUMN community_target_scope;

-- True when the campaign's audience rules admit a viewer browsing p_community.
CREATE OR REPLACE FUNCTION ad_campaign_targets_viewer(p_campaign uuid, p_community uuid,
        p_origin uuid, p_destination uuid, p_interests uuid[])
RETURNS boolean LANGUAGE sql STABLE AS $$
    WITH t AS (
        SELECT dimension, target_mode,
               COALESCE(CASE dimension
                   WHEN 'COMMUNITY' THEN community_id = p_community
                   WHEN 'ORIGIN_COUNTRY' THEN country_id = p_origin
                   WHEN 'DESTINATION_COUNTRY' THEN country_id = p_destination
                   WHEN 'INTEREST' THEN interest_id = ANY(COALESCE(p_interests, '{}'::uuid[]))
               END, false) AS hit
        FROM ad_campaign_targets WHERE campaign_id = p_campaign)
    SELECT NOT EXISTS(SELECT 1 FROM t WHERE target_mode = 'EXCLUDE' AND hit)
       AND NOT EXISTS(SELECT 1 FROM t WHERE target_mode = 'INCLUDE'
                      GROUP BY dimension HAVING NOT bool_or(hit))
$$;

-- Promoted content must still be live and visible to the viewer's country. Mirrors
-- the source modules' COUNTRY-visibility discovery rules; other source types are
-- not promotable yet and never serve.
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
        ELSE false
    END
$$;

-- ---------------------------------------------------------------- 4. creatives: format and review
UPDATE ad_creatives SET status='DRAFT' WHERE status='READY';
ALTER TABLE ad_creatives
    DROP CONSTRAINT IF EXISTS ad_creatives_status_check,
    ADD COLUMN format varchar(20) NOT NULL DEFAULT 'NATIVE_CARD',
    ADD COLUMN attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN rejection_reason text,
    ADD COLUMN reviewed_at timestamptz,
    ADD COLUMN reviewed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    ADD CONSTRAINT ck_ad_creatives_status
        CHECK(status IN ('DRAFT','PENDING_REVIEW','APPROVED','REJECTED','ARCHIVED')),
    ADD CONSTRAINT ck_ad_creatives_format
        CHECK(format IN ('NATIVE_CARD','BANNER','INTERSTITIAL','CAROUSEL','VIDEO')),
    ADD CONSTRAINT ck_ad_creatives_attributes CHECK(jsonb_typeof(attributes)='object'),
    ADD CONSTRAINT ck_ad_creatives_rejection CHECK(status<>'REJECTED' OR rejection_reason IS NOT NULL),
    ADD CONSTRAINT ck_ad_creatives_dedicated_headline
        CHECK(creative_type<>'DEDICATED' OR status IN ('DRAFT','ARCHIVED') OR headline IS NOT NULL);
COMMENT ON COLUMN ad_creatives.format IS
    'Must equal the placement''s format to be served there (ad_placement_types.format).';
COMMENT ON COLUMN ad_creatives.attributes IS
    'Format-specific payload (e.g. carousel captions, video poster time). New formats extend this object instead of adding columns.';
COMMENT ON COLUMN ad_creatives.status IS
    'Only APPROVED creatives serve. Editing an APPROVED creative returns it to PENDING_REVIEW.';

CREATE INDEX ix_ad_creatives_review ON ad_creatives(created_at) WHERE status='PENDING_REVIEW';
CREATE INDEX ix_ad_creatives_reviewed_by ON ad_creatives(reviewed_by_user_id) WHERE reviewed_by_user_id IS NOT NULL;
CREATE UNIQUE INDEX ux_ad_creative_assets_order ON ad_creative_assets(creative_id,display_order);
DROP INDEX IF EXISTS ix_ad_creative_assets_creative; -- superseded by the unique index above

-- ---------------------------------------------------------------- 5. budget ledger integrity
-- Ledger rows are financial records: they must outlive the campaign row (RESTRICT),
-- share its currency, never change, and adjustments must be attributable.
ALTER TABLE ad_campaign_budget_ledger
    DROP CONSTRAINT IF EXISTS ad_campaign_budget_ledger_campaign_id_fkey,
    ADD CONSTRAINT fk_ad_budget_ledger_campaign_currency FOREIGN KEY(campaign_id,currency_code)
        REFERENCES ad_campaigns(id,currency_code) ON DELETE RESTRICT,
    ADD CONSTRAINT ck_ad_budget_ledger_adjustment CHECK(entry_type<>'ADJUSTMENT'
        OR (amount_minor<>0 AND created_by_user_id IS NOT NULL
            AND adjustment_reason IS NOT NULL AND length(trim(adjustment_reason))>=10));

ALTER TABLE ad_campaign_metrics
    DROP CONSTRAINT IF EXISTS ad_campaign_metrics_campaign_id_fkey,
    ADD CONSTRAINT fk_ad_campaign_metrics_campaign_currency FOREIGN KEY(campaign_id,currency_code)
        REFERENCES ad_campaigns(id,currency_code) ON DELETE RESTRICT;
COMMENT ON COLUMN ad_campaign_metrics.currency_code IS
    'Always the campaign currency (composite FK). metric_date is the campaign-timezone date.';

CREATE TRIGGER trg_ad_budget_ledger_append_only
    BEFORE UPDATE OR DELETE ON ad_campaign_budget_ledger
    FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();
CREATE TRIGGER trg_ad_campaign_status_history_append_only
    BEFORE UPDATE OR DELETE ON ad_campaign_status_history
    FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

-- ---------------------------------------------------------------- 6. status transitions + history
-- Every status change is validated and recorded here, so history cannot be skipped.
-- The application sets diasporum.actor_user_id / diasporum.ad_change_source /
-- diasporum.ad_reason (transaction-local) before changing a status.
CREATE OR REPLACE FUNCTION ad_campaign_status_transition() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_allowed text[];
    v_source text := NULLIF(current_setting('diasporum.ad_change_source', true), '');
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'DRAFT' THEN
            RAISE EXCEPTION 'AD_CAMPAIGN_MUST_START_AS_DRAFT' USING ERRCODE = '23514';
        END IF;
    ELSE
        v_allowed := CASE OLD.status
            WHEN 'DRAFT' THEN ARRAY['PENDING_REVIEW','CANCELLED']
            WHEN 'PENDING_REVIEW' THEN ARRAY['DRAFT','REJECTED','PENDING_PAYMENT','ACTIVE','CANCELLED']
            WHEN 'REJECTED' THEN ARRAY['DRAFT','CANCELLED']
            WHEN 'PENDING_PAYMENT' THEN ARRAY['ACTIVE','CANCELLED']
            WHEN 'ACTIVE' THEN ARRAY['PAUSED','BUDGET_EXHAUSTED','COMPLETED','CANCELLED']
            WHEN 'PAUSED' THEN ARRAY['ACTIVE','BUDGET_EXHAUSTED','COMPLETED','CANCELLED']
            WHEN 'BUDGET_EXHAUSTED' THEN ARRAY['ACTIVE','PAUSED','COMPLETED','CANCELLED']
            ELSE ARRAY[]::text[]
        END;
        IF NOT (NEW.status = ANY(v_allowed)) THEN
            RAISE EXCEPTION 'AD_CAMPAIGN_INVALID_TRANSITION % -> %', OLD.status, NEW.status
                USING ERRCODE = '23514';
        END IF;
    END IF;
    INSERT INTO ad_campaign_status_history(campaign_id, previous_status, new_status, reason_code,
        reason_description, changed_by_user_id, change_source)
    VALUES (NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
        NULLIF(current_setting('diasporum.ad_reason_code', true), ''),
        NULLIF(current_setting('diasporum.ad_reason', true), ''),
        diasporum_current_actor(),
        CASE WHEN v_source IN ('USER','ADMIN','SYSTEM','AI_MODERATION') THEN v_source ELSE 'SYSTEM' END);
    RETURN NEW;
END $$;

CREATE TRIGGER trg_ad_campaign_status_insert
    AFTER INSERT ON ad_campaigns
    FOR EACH ROW EXECUTE FUNCTION ad_campaign_status_transition();
CREATE TRIGGER trg_ad_campaign_status_update
    AFTER UPDATE OF status ON ad_campaigns
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION ad_campaign_status_transition();

-- ---------------------------------------------------------------- 7. frequency capping and click dedupe
-- One row per campaign, viewer and time bucket (the frequency-cap window, or 24h).
-- Bounded: the accrual job purges buckets older than 8 days.
CREATE TABLE ad_viewer_counters (
    campaign_id uuid NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
    viewer_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    bucket_start timestamptz NOT NULL,
    impressions integer NOT NULL DEFAULT 0 CHECK(impressions >= 0),
    clicks integer NOT NULL DEFAULT 0 CHECK(clicks >= 0),
    PRIMARY KEY(campaign_id,viewer_user_id,bucket_start)
);
CREATE INDEX ix_ad_viewer_counters_bucket ON ad_viewer_counters(bucket_start);
CREATE INDEX ix_ad_viewer_counters_viewer ON ad_viewer_counters(viewer_user_id);

-- ---------------------------------------------------------------- 8. personalised-ads consent
-- No row = not opted in. Interest targeting never matches a viewer without opt-in.
CREATE TABLE ad_viewer_preferences (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    interest_targeting_opt_in boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- 9. delivery and job indexes
DROP INDEX IF EXISTS ix_ad_campaigns_active;
-- Serving (status='ACTIVE' AND ends_at>now()) and the completion sweep (ends_at<=now()).
CREATE INDEX ix_ad_campaigns_running ON ad_campaigns(ends_at)
    WHERE status IN ('ACTIVE','PAUSED','BUDGET_EXHAUSTED','PENDING_PAYMENT');
CREATE INDEX ix_ad_campaigns_review ON ad_campaigns(created_at) WHERE status='PENDING_REVIEW';
CREATE INDEX ix_ad_campaigns_reviewed_by ON ad_campaigns(reviewed_by_user_id) WHERE reviewed_by_user_id IS NOT NULL;

-- ---------------------------------------------------------------- 10. updated_at maintenance
CREATE OR REPLACE TRIGGER trg_ad_campaigns_updated_at BEFORE UPDATE ON ad_campaigns
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE OR REPLACE TRIGGER trg_ad_creatives_updated_at BEFORE UPDATE ON ad_creatives
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE OR REPLACE TRIGGER trg_ad_campaign_metrics_updated_at BEFORE UPDATE ON ad_campaign_metrics
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE OR REPLACE TRIGGER trg_ad_placement_types_updated_at BEFORE UPDATE ON ad_placement_types
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE OR REPLACE TRIGGER trg_ad_community_sponsorships_updated_at BEFORE UPDATE ON ad_community_sponsorships
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE ad_conversion_events IS
    'Not written by the ads module yet (no click-id attribution). Per-event rows: add a retention policy before enabling.';
