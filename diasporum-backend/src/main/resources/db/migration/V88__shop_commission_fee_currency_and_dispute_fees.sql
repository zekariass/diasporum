-- 1. A commission rule's fixed fee is an amount in the rule's currency. A fee without a currency used to
--    be added to orders in every currency (100 = 1.00 USD and 100 JPY alike); it is now only applied to
--    orders in its own currency, and new or changed rules with a fixed fee must name the currency.
--    NOT VALID: rules saved before V88 are left as they are (the code no longer applies a fee without a
--    currency); an INACTIVE rule may keep one, so such a legacy rule can still be deactivated.
ALTER TABLE marketplace_commission_rules DROP CONSTRAINT IF EXISTS ck_marketplace_commission_rules_fee_currency;
ALTER TABLE marketplace_commission_rules ADD CONSTRAINT ck_marketplace_commission_rules_fee_currency
    CHECK (fixed_fee_minor IS NULL OR currency_code IS NOT NULL OR status = 'INACTIVE') NOT VALID;

-- 2. Chargeback (dispute) fees. The provider charges the platform a fee per dispute (and may give it back
--    when the dispute is won); it is booked to PLATFORM.DISPUTE_FEES so the ledger matches the provider
--    balance. The platform bears it: it is never charged to the seller.
ALTER TABLE marketplace_disputes
    ADD COLUMN IF NOT EXISTS provider_fee_minor bigint,
    ADD COLUMN IF NOT EXISTS provider_fee_currency_code char(3);
ALTER TABLE marketplace_disputes DROP CONSTRAINT IF EXISTS ck_marketplace_disputes_provider_fee;
ALTER TABLE marketplace_disputes ADD CONSTRAINT ck_marketplace_disputes_provider_fee
    CHECK ((provider_fee_minor IS NULL) = (provider_fee_currency_code IS NULL)
        AND (provider_fee_currency_code IS NULL OR provider_fee_currency_code ~ '^[A-Z]{3}$'));
COMMENT ON COLUMN marketplace_disputes.provider_fee_minor IS
    'Net dispute fee the provider reported (its balance transactions), in provider_fee_currency_code. Booked to '
    'PLATFORM.DISPUTE_FEES when it is in the payment currency (the ledger books no FX).';

INSERT INTO marketplace_ledger_accounts(account_code, account_type, entity_scope, normal_side, description) VALUES
    ('PLATFORM.DISPUTE_FEES', 'EXPENSE', 'PLATFORM', 'DEBIT', 'Payment provider chargeback (dispute) fees')
ON CONFLICT (account_code) DO NOTHING;

ALTER TABLE marketplace_ledger_transactions DROP CONSTRAINT IF EXISTS ck_marketplace_ledger_event_type;
ALTER TABLE marketplace_ledger_transactions ADD CONSTRAINT ck_marketplace_ledger_event_type CHECK (event_type IN (
    'ORDER_PAYMENT','SELLER_ORDER_SPLIT','REFUND','REFUND_FAILED','LATE_PAYMENT_REFUND',
    'EARNINGS_RELEASE','PAYOUT_RESERVATION','PAYOUT_RESERVATION_RELEASE','SELLER_TRANSFER','PAYOUT_COMPLETED',
    'TRANSFER_REVERSAL','DISPUTE_OPENED','DISPUTE_WON','DISPUTE_LOST','PROVIDER_FEE','FX_CONVERSION',
    'MANUAL_ADJUSTMENT','SHIPPING_LABEL','CHARGEBACK_HOLD','CHARGEBACK_HOLD_RETURNED','DISPUTE_FEE'));
