-- Shop chargebacks: the seller is liable (marketplace practice: hold on open, charge on loss).
--
-- When a chargeback opens, its amount is split across the seller orders the payment funded and each
-- seller's share (net of the platform commission share) is held: debited from the seller's held
-- (SELLER.PENDING) or available (SELLER.PAYABLE) earnings. Unsent transfers for those seller orders
-- wait while the chargeback is open.
--   WON  -> the hold is returned to the account it came from.
--   LOST -> the hold becomes a charge; an unsent transfer is reduced, a sent one is reversed. If the
--           reversal fails the seller has a receivable that is netted from later payouts.

CREATE TABLE marketplace_chargeback_allocations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_id uuid NOT NULL REFERENCES marketplace_disputes(id) ON DELETE RESTRICT,
    seller_order_id uuid NOT NULL REFERENCES seller_orders(id) ON DELETE RESTRICT,
    marketplace_seller_id uuid NOT NULL REFERENCES marketplace_sellers(id) ON DELETE RESTRICT,
    currency_code char(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    allocated_amount_minor bigint NOT NULL CHECK (allocated_amount_minor >= 0),
    seller_share_minor bigint NOT NULL CHECK (seller_share_minor >= 0 AND seller_share_minor <= allocated_amount_minor),
    held_from text NOT NULL CHECK (held_from IN ('SELLER.PENDING', 'SELLER.PAYABLE')),
    status text NOT NULL DEFAULT 'HELD' CHECK (status IN ('HELD', 'CHARGED', 'RETURNED')),
    transfer_reversal_status text NOT NULL DEFAULT 'NOT_REQUIRED'
        CHECK (transfer_reversal_status IN ('NOT_REQUIRED', 'SUCCEEDED', 'FAILED')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    resolved_at timestamptz,
    CONSTRAINT uq_marketplace_chargeback_allocations UNIQUE (dispute_id, seller_order_id),
    CONSTRAINT ck_marketplace_chargeback_allocations_resolved CHECK ((status = 'HELD') = (resolved_at IS NULL))
);

CREATE INDEX ix_marketplace_chargeback_allocations_seller_order
    ON marketplace_chargeback_allocations(seller_order_id, status);
CREATE INDEX ix_marketplace_chargeback_allocations_seller
    ON marketplace_chargeback_allocations(marketplace_seller_id, status);

ALTER TABLE marketplace_ledger_transactions DROP CONSTRAINT IF EXISTS ck_marketplace_ledger_event_type;
ALTER TABLE marketplace_ledger_transactions ADD CONSTRAINT ck_marketplace_ledger_event_type CHECK (event_type IN (
    'ORDER_PAYMENT','SELLER_ORDER_SPLIT','REFUND','REFUND_FAILED','LATE_PAYMENT_REFUND',
    'EARNINGS_RELEASE','PAYOUT_RESERVATION','PAYOUT_RESERVATION_RELEASE','SELLER_TRANSFER','PAYOUT_COMPLETED',
    'TRANSFER_REVERSAL','DISPUTE_OPENED','DISPUTE_WON','DISPUTE_LOST','PROVIDER_FEE','FX_CONVERSION',
    'MANUAL_ADJUSTMENT','SHIPPING_LABEL','CHARGEBACK_HOLD','CHARGEBACK_HOLD_RETURNED'));

INSERT INTO marketplace_ledger_accounts(account_code, account_type, entity_scope, normal_side, description) VALUES
    ('PLATFORM.CHARGEBACK_RECOVERY', 'EXPENSE', 'PLATFORM', 'CREDIT',
     'Contra to PLATFORM.DISPUTE_LOSSES: the seller-borne share of chargebacks')
ON CONFLICT (account_code) DO NOTHING;
