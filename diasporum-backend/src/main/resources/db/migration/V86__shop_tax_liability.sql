-- Who owes the tax collected on shop orders, decided per market.
--
-- PLATFORM: the platform is the liable party (marketplace facilitator). The tax is booked to
--           PLATFORM.TAX_PAYABLE, is not part of the seller's net or of any transfer, and the order is
--           filed in the platform's tax provider account (Stripe Tax). Refunds give the tax portion back
--           from PLATFORM.TAX_PAYABLE, never from the seller.
-- SELLER:   the seller is liable. The tax stays in the seller's net (the behaviour before V86) and the
--           platform never files the order in its own tax account.
--
-- marketplace_country_settings.tax_liable_party NULL means "automatic": PLATFORM when the market's tax
-- provider records transactions for the platform (Stripe Tax), SELLER otherwise. The decision is
-- snapshotted per seller order at checkout; orders placed before V86 are SELLER-liable, as they were.

ALTER TABLE marketplace_country_settings
    ADD COLUMN IF NOT EXISTS tax_liable_party text;
ALTER TABLE marketplace_country_settings DROP CONSTRAINT IF EXISTS ck_mcs_tax_liable_party;
ALTER TABLE marketplace_country_settings ADD CONSTRAINT ck_mcs_tax_liable_party
    CHECK (tax_liable_party IS NULL OR tax_liable_party IN ('PLATFORM', 'SELLER'));
COMMENT ON COLUMN marketplace_country_settings.tax_liable_party IS
    'PLATFORM or SELLER owes the tax collected in this market; NULL = PLATFORM when the market tax provider '
    'records transactions for the platform (Stripe Tax), SELLER otherwise.';

ALTER TABLE seller_orders
    ADD COLUMN IF NOT EXISTS tax_liable_party text NOT NULL DEFAULT 'SELLER';
ALTER TABLE seller_orders DROP CONSTRAINT IF EXISTS ck_seller_orders_tax_liable_party;
ALTER TABLE seller_orders ADD CONSTRAINT ck_seller_orders_tax_liable_party
    CHECK (tax_liable_party IN ('PLATFORM', 'SELLER'));
COMMENT ON COLUMN seller_orders.tax_liable_party IS
    'Liability for tax_amount_minor, snapshotted from the market at checkout. PLATFORM: the tax is excluded '
    'from seller_net_amount_minor and booked to PLATFORM.TAX_PAYABLE.';

-- Seller net = subtotal + shipping - discount (+ tax only when the seller is liable) - commission.
ALTER TABLE seller_orders DROP CONSTRAINT IF EXISTS ck_seller_orders_net_plus_commission;
ALTER TABLE seller_orders ADD CONSTRAINT ck_seller_orders_net_plus_commission
    CHECK (seller_net_amount_minor + commission_amount_minor
               + CASE WHEN tax_liable_party = 'PLATFORM' THEN tax_amount_minor ELSE 0 END
           = subtotal_amount_minor + shipping_amount_minor - discount_amount_minor + tax_amount_minor);

-- A refund is split into the seller's share, the commission given back and (platform-liable orders)
-- the tax given back from PLATFORM.TAX_PAYABLE.
ALTER TABLE marketplace_refunds
    ADD COLUMN IF NOT EXISTS tax_share_minor bigint NOT NULL DEFAULT 0;
ALTER TABLE marketplace_refunds DROP CONSTRAINT IF EXISTS ck_marketplace_refunds_tax_share;
ALTER TABLE marketplace_refunds ADD CONSTRAINT ck_marketplace_refunds_tax_share CHECK (tax_share_minor >= 0);
ALTER TABLE marketplace_refunds DROP CONSTRAINT IF EXISTS ck_marketplace_refunds_shares;
ALTER TABLE marketplace_refunds ADD CONSTRAINT ck_marketplace_refunds_shares
    CHECK (seller_share_minor IS NULL OR seller_share_minor + commission_reversal_minor + tax_share_minor = amount_minor);

INSERT INTO marketplace_ledger_accounts(account_code, account_type, entity_scope, normal_side, description) VALUES
    ('PLATFORM.TAX_PAYABLE', 'LIABILITY', 'PLATFORM', 'CREDIT',
     'Tax collected on platform-liable orders, owed to tax authorities by the platform')
ON CONFLICT (account_code) DO NOTHING;
