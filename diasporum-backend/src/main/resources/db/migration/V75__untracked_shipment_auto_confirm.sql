-- PAY-P2-16: a seller who marks an order dispatched with a manual carrier (free-text tracking or
-- none) must not be paid as fast as one whose parcel a carrier integration tracks. Untracked
-- dispatches are auto-confirmed after this longer per-market window instead of
-- auto_confirm_delivery_days; the buyer can still confirm receipt earlier.
ALTER TABLE marketplace_country_settings
    ADD COLUMN IF NOT EXISTS untracked_auto_confirm_days integer NOT NULL DEFAULT 45;

UPDATE marketplace_country_settings
SET untracked_auto_confirm_days = GREATEST(untracked_auto_confirm_days, auto_confirm_delivery_days);

ALTER TABLE marketplace_country_settings
    ADD CONSTRAINT ck_mcs_untracked_auto_confirm_days CHECK (
        untracked_auto_confirm_days BETWEEN 1 AND 365
        AND untracked_auto_confirm_days >= auto_confirm_delivery_days);

COMMENT ON COLUMN marketplace_country_settings.untracked_auto_confirm_days IS
    'Days after dispatch before a seller order without carrier tracking is auto-confirmed as delivered. '
    'Tracked = every outbound shipment has a carrier integration (provider_key other than MANUAL) and a tracking number.';
