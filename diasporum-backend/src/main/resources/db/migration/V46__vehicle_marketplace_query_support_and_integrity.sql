-- V46: Vehicle Marketplace query support and integrity hardening.
--
-- Aligns vehicles with the property marketplace (V45): discovery indexes lead with
-- the viewer's country, which every discovery query filters on, and invariants the
-- application already enforces are now also enforced by the database.

-- 1. A PUBLISHED listing must carry published_at. It is the newest-first sort key
--    and the discovery cursor; a NULL made VehicleRepository.page() throw on the
--    page boundary. transition() always sets it, so this only repairs legacy rows.
UPDATE vehicle_listings SET published_at=created_at
WHERE status='PUBLISHED' AND published_at IS NULL;

ALTER TABLE vehicle_listings
    ADD CONSTRAINT ck_vehicle_listing_published_at
        CHECK(status<>'PUBLISHED' OR published_at IS NOT NULL);

-- 2. SOLD applies only to SALE listings and RENTED only to RENT listings
--    (VehicleService.terminalSaleState).
ALTER TABLE vehicle_listings
    ADD CONSTRAINT ck_vehicle_listing_terminal_status_purpose
        CHECK((status<>'SOLD' OR listing_purpose='SALE')
          AND (status<>'RENTED' OR listing_purpose='RENT'));

-- 3. Rental-only terms are meaningless on a SALE listing and are rejected by the
--    application (INVALID_SALE_PRICING). Clear any legacy values, then enforce.
UPDATE vehicle_listings
SET rental_deposit=NULL, mileage_allowance=NULL, rental_conditions=NULL
WHERE listing_purpose='SALE'
  AND (rental_deposit IS NOT NULL OR mileage_allowance IS NOT NULL OR rental_conditions IS NOT NULL);

ALTER TABLE vehicle_listings
    ADD CONSTRAINT ck_vehicle_listing_sale_has_no_rental_terms
        CHECK(listing_purpose<>'SALE'
          OR (rental_deposit IS NULL AND mileage_allowance IS NULL AND rental_conditions IS NULL));

-- 4. The variant must belong to the listing's model, mirroring the existing
--    (model_id,make_id) composite FK. Previously variant_id referenced any variant.
--    Deleting a variant still clears only variant_id (PostgreSQL 15+ column list).
--    A mismatched legacy variant made the listing un-editable (catalogue
--    validation fails on every edit), so it is cleared rather than kept.
ALTER TABLE vehicle_variants
    ADD CONSTRAINT uq_vehicle_variants_id_model UNIQUE(id,model_id);

UPDATE vehicle_listings v SET variant_id=NULL
WHERE v.variant_id IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM vehicle_variants va WHERE va.id=v.variant_id AND va.model_id=v.model_id);

ALTER TABLE vehicle_listings DROP CONSTRAINT IF EXISTS vehicle_listings_variant_id_fkey;
ALTER TABLE vehicle_listings
    ADD CONSTRAINT fk_vehicle_listings_variant_model
        FOREIGN KEY(variant_id,model_id) REFERENCES vehicle_variants(id,model_id)
        ON DELETE SET NULL (variant_id);

-- 5. Discovery indexes. Every discovery query filters country_id = viewer's
--    country and status='PUBLISHED' (with an expiry predicate), then orders by one of:
--      NEWEST      published_at DESC, id DESC
--      PRICE_ASC   price_amount ASC,  id ASC   (currency filter is mandatory)
--      PRICE_DESC  price_amount DESC, id DESC  (currency filter is mandatory)
--    The V1/V11 indexes did not lead with country_id (newest, price), or put status
--    and listing_purpose ahead of the sort key (ix_vehicle_search), so pages sorted
--    the whole matching set instead of scanning in order. One price index serves
--    both directions (backward scan) and price range filters.
CREATE INDEX IF NOT EXISTS ix_vehicle_browse_newest
    ON vehicle_listings(country_id,published_at DESC,id DESC)
    WHERE status='PUBLISHED';

CREATE INDEX IF NOT EXISTS ix_vehicle_browse_price
    ON vehicle_listings(country_id,currency_code,price_amount,id)
    WHERE status='PUBLISHED';

-- Make/model is the most common narrowing filter; newest-first within it.
-- Supersedes ix_vehicle_make_model (no country, redundant status column).
CREATE INDEX IF NOT EXISTS ix_vehicle_browse_make_model
    ON vehicle_listings(country_id,make_id,model_id,published_at DESC,id DESC)
    WHERE status='PUBLISHED';

DROP INDEX IF EXISTS ix_vehicle_search;
DROP INDEX IF EXISTS ix_vehicle_listings_newest_discovery;
DROP INDEX IF EXISTS ix_vehicle_listings_price_asc_discovery;
DROP INDEX IF EXISTS ix_vehicle_listings_price_desc_discovery;
DROP INDEX IF EXISTS ix_vehicle_make_model;
-- Not country-scoped, and the mileage filter compares a unit-normalised
-- expression, so this index could only ever serve a cross-country year range.
DROP INDEX IF EXISTS ix_vehicle_model_year_mileage;

-- 6. FK lookup: deleting or cleaning up a media object (ON DELETE RESTRICT) had to
--    scan vehicle_listing_media, whose primary key leads with vehicle_listing_id.
CREATE INDEX IF NOT EXISTS ix_vehicle_listing_media_media
    ON vehicle_listing_media(media_id);

-- 7. Saved searches. VehicleService deduplicates by (user, filters) with a
--    check-then-insert, which raced under concurrent requests. Remove existing
--    duplicates (keeping the oldest), then enforce uniqueness so the insert can use
--    ON CONFLICT. Also enforce the shape the service already guarantees.
DELETE FROM vehicle_saved_searches s
USING vehicle_saved_searches keep
WHERE s.user_id=keep.user_id AND s.filters=keep.filters
  AND (keep.created_at,keep.id) < (s.created_at,s.id);

-- Hashed: a btree entry on the raw jsonb fails once a filter set exceeds the
-- index row-size limit. jsonb's text form is canonical (sorted keys, no
-- duplicate keys), so equal filter objects always produce equal hashes.
CREATE UNIQUE INDEX IF NOT EXISTS ux_vehicle_saved_searches_user_filters
    ON vehicle_saved_searches(user_id,md5(filters::text));

ALTER TABLE vehicle_saved_searches
    ALTER COLUMN id SET DEFAULT gen_random_uuid(),
    ADD CONSTRAINT ck_vehicle_saved_searches_filters_object
        CHECK(jsonb_typeof(filters)='object'),
    ADD CONSTRAINT ck_vehicle_saved_searches_name
        CHECK(length(trim(name)) BETWEEN 1 AND 160);

COMMENT ON COLUMN vehicle_listings.published_at IS
    'First publication time; required while PUBLISHED and the newest-first discovery sort key.';
COMMENT ON COLUMN vehicle_listings.variant_id IS
    'Optional trim/variant; must belong to model_id (composite FK to vehicle_variants(id,model_id)).';
