-- Manual payout rail: seller payouts that finance staff pay outside Diasporum (a bank transfer or a
-- mobile-money send from the platform treasury), for countries no automated payout provider covers.
--
-- * MANUAL_PAYOUT is a payment provider like any other. It is inactive until a platform admin
--   activates it, records its capabilities (PAYOUT_TO_BANK / PAYOUT_TO_MOBILE_MONEY), creates and
--   approves a provider account, a payout route and a PLATFORM_TREASURY_TRANSFER funding route.
--   Routing, eligibility and readiness then work unchanged.
-- * Sellers register their bank / mobile-money details. They are stored encrypted (AES-256-GCM,
--   the same "v1:" format and PAYOUT_DATA_ENCRYPTION_KEY as organiser payout details, V38); APIs
--   return masked values only. A details row never changes: new details are a new payout account
--   that must be verified again, so verified details can never be swapped in place.
-- * Payouts on this rail wait in AWAITING_MANUAL_PAYMENT, reserved in the ledger like a transfer,
--   until a platform admin marks each one paid (with the bank / mobile-money reference) or failed.

INSERT INTO payment_providers(provider_key, display_name, integration_type, is_active, adapter_status,
        operational_status, operational_note)
VALUES ('MANUAL_PAYOUT', 'Manual payout', 'MANUAL', false, 'IMPLEMENTED', 'OPERATIONAL',
        'Marketplace seller payouts paid by finance staff outside Diasporum (bank or mobile money); '
        'each payout is marked paid or failed in the finance console.')
ON CONFLICT (provider_key) DO NOTHING;

-- ---------------------------------------------------------------- encrypted payout details
CREATE TABLE IF NOT EXISTS payee_manual_payout_details (
    payout_account_id uuid PRIMARY KEY REFERENCES payee_payout_accounts(id) ON DELETE RESTRICT,
    bank_name text CHECK (bank_name IS NULL OR length(trim(bank_name)) BETWEEN 2 AND 120),
    account_holder_name text NOT NULL CHECK (length(trim(account_holder_name)) BETWEEN 2 AND 140),
    account_number_encrypted text CHECK (account_number_encrypted IS NULL OR account_number_encrypted LIKE 'v1:%'),
    account_number_last4 text CHECK (account_number_last4 IS NULL OR account_number_last4 ~ '^[A-Z0-9]{1,4}$'),
    mobile_money_number_encrypted text
        CHECK (mobile_money_number_encrypted IS NULL OR mobile_money_number_encrypted LIKE 'v1:%'),
    mobile_money_last4 text CHECK (mobile_money_last4 IS NULL OR mobile_money_last4 ~ '^[0-9]{1,4}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_manual_payout_details_destination
        CHECK (account_number_encrypted IS NOT NULL OR mobile_money_number_encrypted IS NOT NULL),
    CONSTRAINT ck_manual_payout_details_last4
        CHECK ((account_number_encrypted IS NULL) = (account_number_last4 IS NULL)
            AND (mobile_money_number_encrypted IS NULL) = (mobile_money_last4 IS NULL))
);
COMMENT ON TABLE payee_manual_payout_details IS
    'Bank / mobile-money details of a MANUAL_PAYOUT payee payout account. Numbers are AES-256-GCM encrypted '
    '("v1:" format, PAYOUT_DATA_ENCRYPTION_KEY); only the last four characters are kept in clear for masked '
    'display. Rows are immutable: changed details are a new payout account, verified again.';
DROP TRIGGER IF EXISTS trg_payee_manual_payout_details_immutable ON payee_manual_payout_details;
CREATE TRIGGER trg_payee_manual_payout_details_immutable BEFORE UPDATE OR DELETE ON payee_manual_payout_details
    FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

-- ---------------------------------------------------------------- payouts awaiting a manual payment
ALTER TABLE marketplace_payouts
    ADD COLUMN IF NOT EXISTS settlement_reference text
        CHECK (settlement_reference IS NULL OR length(trim(settlement_reference)) BETWEEN 3 AND 120),
    ADD COLUMN IF NOT EXISTS settlement_note text CHECK (settlement_note IS NULL OR length(settlement_note) <= 1000),
    ADD COLUMN IF NOT EXISTS settled_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS settled_at timestamptz;

ALTER TABLE marketplace_payouts DROP CONSTRAINT IF EXISTS marketplace_payouts_status_check;
ALTER TABLE marketplace_payouts DROP CONSTRAINT IF EXISTS ck_marketplace_payouts_status;
ALTER TABLE marketplace_payouts ADD CONSTRAINT ck_marketplace_payouts_status
    CHECK (status IN ('BLOCKED','PENDING','AWAITING_MANUAL_PAYMENT','PROCESSING','SUCCEEDED','FAILED','CANCELLED',
        'REVERSED'));
-- A payout waiting for finance staff is fully routed and only ever on the manual rail.
ALTER TABLE marketplace_payouts DROP CONSTRAINT IF EXISTS ck_marketplace_payouts_manual_routed;
ALTER TABLE marketplace_payouts ADD CONSTRAINT ck_marketplace_payouts_manual_routed
    CHECK (status <> 'AWAITING_MANUAL_PAYMENT' OR (provider_key = 'MANUAL_PAYOUT'
        AND payee_payout_account_id IS NOT NULL AND payout_route_id IS NOT NULL
        AND settlement_funding_route_id IS NOT NULL));
-- A manual payout marked paid carries the payment reference the finance team recorded.
ALTER TABLE marketplace_payouts DROP CONSTRAINT IF EXISTS ck_marketplace_payouts_manual_settled;
ALTER TABLE marketplace_payouts ADD CONSTRAINT ck_marketplace_payouts_manual_settled
    CHECK (provider_key IS DISTINCT FROM 'MANUAL_PAYOUT' OR status <> 'SUCCEEDED'
        OR (settlement_reference IS NOT NULL AND settled_at IS NOT NULL));
-- A sweep knows its connected account, except on the manual rail (paid to registered details).
ALTER TABLE marketplace_payouts DROP CONSTRAINT IF EXISTS ck_marketplace_payouts_sweep_account;
ALTER TABLE marketplace_payouts ADD CONSTRAINT ck_marketplace_payouts_sweep_account
    CHECK (payout_type <> 'BALANCE_SWEEP' OR (status <> 'BLOCKED'
        AND (seller_payment_account_id IS NOT NULL OR provider_key = 'MANUAL_PAYOUT')));

-- Still at most one unpaid sweep per seller and currency, whichever rail it is on.
DROP INDEX IF EXISTS uq_marketplace_payouts_pending_sweep;
CREATE UNIQUE INDEX IF NOT EXISTS uq_marketplace_payouts_pending_sweep
    ON marketplace_payouts(marketplace_seller_id, currency_code)
    WHERE payout_type = 'BALANCE_SWEEP' AND status IN ('PENDING','AWAITING_MANUAL_PAYMENT');
CREATE INDEX IF NOT EXISTS ix_marketplace_payouts_awaiting_manual ON marketplace_payouts(created_at)
    WHERE status = 'AWAITING_MANUAL_PAYMENT';
CREATE INDEX IF NOT EXISTS ix_marketplace_payouts_settled_by ON marketplace_payouts(settled_by_user_id)
    WHERE settled_by_user_id IS NOT NULL;

COMMENT ON COLUMN marketplace_payouts.settlement_reference IS
    'Manual rail: the bank / mobile-money reference finance staff recorded when marking the payout paid.';
COMMENT ON COLUMN marketplace_payouts.settlement_note IS
    'Manual rail: proof note when paid, or the failure reason when marked failed.';
