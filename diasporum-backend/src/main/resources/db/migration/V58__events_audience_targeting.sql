-- =============================================================================
-- V58: Event audience targeting — schema for SELECTED_COMMUNITIES and ORIGIN.
--
-- events.community_id stays mandatory for the community-scoped modes: it is the
-- organising (hosting) community — ownership, moderation and the country/origin
-- derivation anchor. event_listing_communities (provisioned in V1 as the
-- reusable audience mapping) stores the explicit audience for
-- SELECTED_COMMUNITIES; the organising community is always inserted so a host
-- can never lock its own members out.
--
-- events.origin_country_id snapshots the organising community's origin country
-- at creation — the same derivation pattern as country_id/destination. ORIGIN
-- rows are matched against profiles.origin_country_id, mirroring how COUNTRY
-- rows match profiles.current_country_id.
-- =============================================================================

ALTER TABLE events
    ADD COLUMN IF NOT EXISTS origin_country_id uuid REFERENCES countries(id);

-- Community_id stays required for every member-targeted scope; ORIGIN also
-- requires the origin snapshot. The scope CHECK from V1 is anonymous
-- (Postgres auto-names it events_checkN), so drop whichever CHECK references
-- visibility_scope — same pattern as V28 for direct_conversations.
DO $$
DECLARE v_name text;
BEGIN
    FOR v_name IN
        SELECT conname FROM pg_constraint
         WHERE conrelid='events'::regclass AND contype='c'
           AND pg_get_constraintdef(oid) LIKE '%visibility_scope%'
    LOOP
        EXECUTE format('ALTER TABLE events DROP CONSTRAINT %I', v_name);
    END LOOP;
END $$;
ALTER TABLE events ADD CONSTRAINT events_visibility_scope_check CHECK (
    (visibility_scope='COMMUNITY' AND community_id IS NOT NULL)
    OR visibility_scope='COUNTRY'
    OR (visibility_scope='SELECTED_COMMUNITIES' AND community_id IS NOT NULL)
    OR (visibility_scope='ORIGIN' AND community_id IS NOT NULL
        AND origin_country_id IS NOT NULL));

-- Listing lookup used by community event feeds and viewer-membership matching.
CREATE INDEX IF NOT EXISTS ix_event_listing_communities_community
    ON event_listing_communities(community_id,event_id);

-- Origin-scope discovery: match on the snapshot, ordered like the country index.
CREATE INDEX IF NOT EXISTS ix_events_origin_scope
    ON events(origin_country_id,status,starts_at) WHERE visibility_scope='ORIGIN';
