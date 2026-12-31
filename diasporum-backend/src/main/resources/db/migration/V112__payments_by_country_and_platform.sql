-- V112: Who pays how, by country and app platform.
--
-- Outside the countries listed below, Premium and ad boosts are bought through the app stores
-- (RevenueCat). A country can switch its own payment methods (ArifPay, manual transfer) on per
-- platform; on those platforms they replace the store. Ethiopia starts with both on.

ALTER TABLE country_billing_settings
    ADD COLUMN local_payment_platforms text[] NOT NULL DEFAULT '{}'::text[],
    ADD CONSTRAINT ck_country_billing_local_payment_platforms
        CHECK (local_payment_platforms <@ ARRAY['IOS','ANDROID']::text[]);

UPDATE country_billing_settings s
SET local_payment_platforms = ARRAY['IOS','ANDROID']::text[], updated_at = now()
FROM countries c WHERE c.id = s.country_id AND c.iso2 = 'ET';

COMMENT ON COLUMN country_billing_settings.local_payment_platforms IS
    'App platforms (IOS, ANDROID) where the country''s own payment methods are used for Premium and ad funds instead of the app store.';

-- ---------------------------------------------------------------- manual transfer

-- The provider key stays BANK_TRANSFER (it is on existing orders); only its name changes.
UPDATE payment_providers
SET display_name = 'Manual transfer',
    operational_note = 'Transfer to a Diasporum account with a reference that veritas.et checks; an admin decides the rest.',
    updated_at = now()
WHERE provider_key = 'BANK_TRANSFER';

ALTER TABLE billing_payment_proofs
    -- The receiving account the member says they paid into (CBE, TELEBIRR, ...).
    ADD COLUMN bank text,
    -- Last digits of the payer's account, or their phone number: some banks need it to find a receipt.
    ADD COLUMN payer_detail text,
    ADD COLUMN check_status text,
    ADD COLUMN check_detail text,
    ADD COLUMN check_attempts integer NOT NULL DEFAULT 0,
    ADD COLUMN checked_at timestamptz,
    ADD COLUMN verified_automatically boolean NOT NULL DEFAULT false,
    -- The bank's own reference on the receipt that settled the payment.
    ADD COLUMN settled_reference text;

-- VERIFIED needed an admin; an automatic check has none.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid = 'billing_payment_proofs'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%verified_by_user_id IS NOT NULL%'
  LOOP EXECUTE format('ALTER TABLE billing_payment_proofs DROP CONSTRAINT %I', c.conname); END LOOP;
END $$;
ALTER TABLE billing_payment_proofs
    ADD CONSTRAINT ck_billing_payment_proofs_verified_by
        CHECK (status <> 'VERIFIED' OR verified_by_user_id IS NOT NULL OR verified_automatically);

-- One transfer pays for one thing.
CREATE UNIQUE INDEX ux_billing_payment_proofs_settled_reference
    ON billing_payment_proofs(settled_reference) WHERE settled_reference IS NOT NULL;
CREATE INDEX ix_billing_payment_proofs_recheck
    ON billing_payment_proofs(checked_at) WHERE status = 'PENDING' AND bank IS NOT NULL;

-- ---------------------------------------------------------------- one-time store purchases

ALTER TABLE billing_orders ADD COLUMN store_product_id text;
COMMENT ON COLUMN billing_orders.store_product_id IS
    'One-time purchase through an app store: the App Store / Google Play product. The amount is what it is worth to the campaign; the store sets and collects the price.';

-- What members can buy for a boost through the stores. The price lives in the stores.
CREATE TABLE ad_boost_packs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    views integer NOT NULL CHECK (views BETWEEN 100 AND 10000000),
    days integer NOT NULL CHECK (days BETWEEN 1 AND 30),
    store_product_id text NOT NULL CHECK (length(store_product_id) BETWEEN 1 AND 200),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_ad_boost_packs_store_product ON ad_boost_packs(store_product_id);
CREATE UNIQUE INDEX ux_ad_boost_packs_views ON ad_boost_packs(views);

-- A boost promises days of running, so its schedule starts when it is approved and paid.
ALTER TABLE ad_campaigns ADD COLUMN is_boost boolean NOT NULL DEFAULT false;
UPDATE ad_campaigns SET is_boost = true WHERE benefit_feature_key = 'POST_BOOST_FREE';
