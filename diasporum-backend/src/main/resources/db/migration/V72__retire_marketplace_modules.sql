-- V72: Retire the standalone marketplaces (owner decision Q1, 2026-12-04).
--
-- The jobs, property, vehicle, spare-bag and service-marketplace backends were
-- removed. Their tables are kept untouched for history (conversations and reports
-- still reference them); nothing writes to them any more. This migration only
-- stops what would otherwise keep running against retired content:
--   * ad creatives promoting retired listings are archived, so they stop serving;
--   * the community-module rollout flags for the retired modules are disabled.

UPDATE ad_creatives SET status = 'ARCHIVED', updated_at = now()
WHERE status <> 'ARCHIVED'
  AND id IN (SELECT creative_id FROM ad_creative_sources
             WHERE source_type IN ('PROPERTY_LISTING','VEHICLE_LISTING','JOB_LISTING',
                                   'SERVICE_LISTING','SPARE_BAG_SENDER_REQUEST',
                                   'SPARE_BAG_TRAVELLER_JOURNEY'));

UPDATE feature_flags SET is_enabled = false, updated_at = now()
WHERE flag_key IN ('COMMUNITY_MODULE_JOBS','COMMUNITY_MODULE_PROPERTY','COMMUNITY_MODULE_VEHICLE',
                   'COMMUNITY_MODULE_SPARE_BAG','COMMUNITY_MODULE_SERVICE_MARKETPLACE')
  AND is_enabled;
