-- Public web listing for events.
--
-- Until now an event was visible only inside the app (COMMUNITY, SELECTED_COMMUNITIES, COUNTRY, ORIGIN).
-- The public web event pages need a deliberate organiser opt-in, kept apart from the audience scope so
-- that widening in-app reach never publishes anything on the open web by accident.
--
--   public_listing = false  (default) the event is never returned by the unauthenticated public API
--   public_listing = true   the event may be returned by GET /api/v1/public/events[/{id}] while it is
--                           PUBLISHED, not cancelled and not deleted
--
-- Only events already open to a whole country (visibility_scope = 'COUNTRY') can be listed publicly;
-- community-only, selected-community and origin-scoped events can never be.
ALTER TABLE events
    ADD COLUMN IF NOT EXISTS public_listing boolean NOT NULL DEFAULT false;

ALTER TABLE events
    DROP CONSTRAINT IF EXISTS ck_events_public_listing_country_scope;
ALTER TABLE events
    ADD CONSTRAINT ck_events_public_listing_country_scope
        CHECK (NOT public_listing OR visibility_scope = 'COUNTRY');

CREATE INDEX IF NOT EXISTS ix_events_public_listing
    ON events (starts_at, id)
    WHERE public_listing AND status = 'PUBLISHED' AND cancelled_at IS NULL;
