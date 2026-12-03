-- V45: Property Marketplace query support and integrity hardening, aligned with
-- the vehicles marketplace (V11).
--
-- 1. Newest-first discovery orders by published_at (the moment a listing went
--    live). The previous cursor index was on created_at, which no query sorts
--    by, so every discovery page sorted the country's full published set.
--    A PUBLISHED listing must therefore always carry published_at.
UPDATE property_listings SET published_at=created_at
WHERE status='PUBLISHED' AND published_at IS NULL;

ALTER TABLE property_listings
    ADD CONSTRAINT ck_property_listing_published_at
        CHECK(status<>'PUBLISHED' OR published_at IS NOT NULL);

CREATE INDEX IF NOT EXISTS ix_property_browse_newest
    ON property_listings(country_id,published_at DESC,id DESC)
    WHERE status='PUBLISHED';

-- 2. Price sort is (price_amount,id) within the viewer's country; one index
--    serves ASC (forward scan), DESC (backward scan) and min/max price ranges.
--    It supersedes ix_property_search, whose leading status column is redundant
--    inside the status='PUBLISHED' predicate and whose listing_purpose prefix
--    prevented ordered scans whenever no purpose filter was supplied.
CREATE INDEX IF NOT EXISTS ix_property_browse_price
    ON property_listings(country_id,price_amount,id)
    WHERE status='PUBLISHED';

DROP INDEX IF EXISTS ix_property_discovery_cursor;
DROP INDEX IF EXISTS ix_property_search;

-- 3. Join-table lookups. The primary keys lead with property_listing_id, so the
--    "my saved properties" page (user_id, newest save first) and user/community
--    cascade deletes had no usable index.
CREATE INDEX IF NOT EXISTS ix_property_listing_saves_cursor
    ON property_listing_saves(user_id,created_at DESC,property_listing_id DESC);
CREATE INDEX IF NOT EXISTS ix_property_listing_communities_lookup
    ON property_listing_communities(community_id,property_listing_id);

-- 4. updated_at drives the owner management cursor; maintain it in the database
--    like every other marketplace listing table.
CREATE OR REPLACE TRIGGER trg_property_listings_updated_at
    BEFORE UPDATE ON property_listings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON COLUMN property_listings.published_at IS
    'First publication time; required while PUBLISHED and the newest-first discovery sort key.';
