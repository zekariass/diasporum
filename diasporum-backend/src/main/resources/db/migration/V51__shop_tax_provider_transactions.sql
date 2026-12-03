-- Shop marketplace: record committed tax calculations as provider-side tax transactions
-- (Stripe Tax "create_from_calculation") once the order is paid, so tax liability is reported
-- to the provider and not only calculated. A background job records them with retry tracking.

ALTER TABLE tax_calculations
    ADD COLUMN IF NOT EXISTS provider_transaction_id text,
    ADD COLUMN IF NOT EXISTS transaction_recorded_at timestamptz,
    ADD COLUMN IF NOT EXISTS transaction_attempts integer NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS transaction_last_error text;

ALTER TABLE tax_calculations DROP CONSTRAINT IF EXISTS ck_tax_calculations_transaction_attempts;
ALTER TABLE tax_calculations ADD CONSTRAINT ck_tax_calculations_transaction_attempts
    CHECK (transaction_attempts >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS ux_tax_calculations_provider_transaction
    ON tax_calculations(provider_key, provider_transaction_id) WHERE provider_transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_tax_calculations_unrecorded
    ON tax_calculations(committed_at) WHERE status = 'COMMITTED' AND provider_transaction_id IS NULL;
