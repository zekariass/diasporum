-- ArifPay hosted checkout for shop orders (Ethiopia, ETB).
--
-- Collection is chosen by the existing routing tables: an active ARIFPAY provider, a COLLECT_PAYMENT
-- capability, an approved ArifPay provider account and an active collection route for the market
-- (e.g. ET + ETB). Nothing is activated here; see docs/shop-payments/arifpay.md for the admin calls.
-- Sellers are paid on the MANUAL_PAYOUT rail (V90): the money lands in the platform's ArifPay account.
--
-- ArifPay has no refund API, so a refund of an ArifPay order is booked as owed and finance staff send
-- it by hand (bank or mobile money) and mark it sent:
--   decided  REFUND / LATE_PAYMENT_REFUND  ... CR PLATFORM.REFUNDS_PAYABLE   (instead of CR PLATFORM.CASH)
--   sent     MANUAL_REFUND_PAID            DR PLATFORM.REFUNDS_PAYABLE  CR PLATFORM.CASH

-- ---------------------------------------------------------------- manual refunds
ALTER TABLE marketplace_refunds
    ADD COLUMN IF NOT EXISTS settlement_mode text NOT NULL DEFAULT 'PROVIDER'
        CHECK (settlement_mode IN ('PROVIDER','MANUAL')),
    ADD COLUMN IF NOT EXISTS manual_reference text
        CHECK (manual_reference IS NULL OR length(trim(manual_reference)) BETWEEN 3 AND 120),
    ADD COLUMN IF NOT EXISTS manual_note text CHECK (manual_note IS NULL OR length(manual_note) <= 1000),
    ADD COLUMN IF NOT EXISTS manually_settled_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS manually_settled_at timestamptz;

ALTER TABLE marketplace_refunds DROP CONSTRAINT IF EXISTS ck_marketplace_refunds_manual_settlement;
ALTER TABLE marketplace_refunds ADD CONSTRAINT ck_marketplace_refunds_manual_settlement CHECK (
    (settlement_mode = 'MANUAL' OR (manual_reference IS NULL AND manually_settled_at IS NULL))
    AND (settlement_mode <> 'MANUAL' OR status <> 'SUCCEEDED'
        OR (manual_reference IS NOT NULL AND manually_settled_at IS NOT NULL)));

COMMENT ON COLUMN marketplace_refunds.settlement_mode IS
    'PROVIDER: sent through the collecting provider''s refund API. MANUAL: the provider has no refund API '
    '(ArifPay); the refund is owed (PLATFORM.REFUNDS_PAYABLE) until finance staff send it and mark it sent.';
COMMENT ON COLUMN marketplace_refunds.manual_reference IS
    'Bank / mobile-money / ArifPay dashboard reference of a manually sent refund.';

CREATE INDEX IF NOT EXISTS ix_marketplace_refunds_manual_queue ON marketplace_refunds(created_at)
    WHERE settlement_mode = 'MANUAL' AND status IN ('REQUESTED','PENDING');
CREATE INDEX IF NOT EXISTS ix_marketplace_refunds_settled_by ON marketplace_refunds(manually_settled_by_user_id)
    WHERE manually_settled_by_user_id IS NOT NULL;

-- ---------------------------------------------------------------- ledger
INSERT INTO marketplace_ledger_accounts(account_code, account_type, entity_scope, normal_side, description) VALUES
    ('PLATFORM.REFUNDS_PAYABLE', 'LIABILITY', 'PLATFORM', 'CREDIT',
     'Refunds owed to buyers that finance staff still have to send by hand (no provider refund API)')
ON CONFLICT (account_code) DO NOTHING;

ALTER TABLE marketplace_ledger_transactions DROP CONSTRAINT IF EXISTS ck_marketplace_ledger_event_type;
ALTER TABLE marketplace_ledger_transactions ADD CONSTRAINT ck_marketplace_ledger_event_type CHECK (event_type IN (
    'ORDER_PAYMENT','SELLER_ORDER_SPLIT','REFUND','REFUND_FAILED','LATE_PAYMENT_REFUND',
    'EARNINGS_RELEASE','PAYOUT_RESERVATION','PAYOUT_RESERVATION_RELEASE','SELLER_TRANSFER','PAYOUT_COMPLETED',
    'TRANSFER_REVERSAL','DISPUTE_OPENED','DISPUTE_WON','DISPUTE_LOST','PROVIDER_FEE','FX_CONVERSION',
    'MANUAL_ADJUSTMENT','SHIPPING_LABEL','CHARGEBACK_HOLD','CHARGEBACK_HOLD_RETURNED','DISPUTE_FEE',
    'MANUAL_REFUND_PAID'));

-- ---------------------------------------------------------------- provider note (no activation)
UPDATE payment_providers
SET operational_note = 'Ethiopia (ETB): billing, event tickets and shop hosted checkout. Payments are confirmed '
        'with the ArifPay API only; refunds are sent by hand (no refund API); no chargebacks.',
    updated_at = now()
WHERE provider_key = 'ARIFPAY' AND operational_note IS NULL;
