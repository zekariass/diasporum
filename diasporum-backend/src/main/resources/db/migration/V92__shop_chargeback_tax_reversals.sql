-- Lost chargebacks on platform-liable orders reverse the platform's tax filing.
--
-- A chargeback is split across the seller orders its payment funded (marketplace_chargeback_allocations).
-- On a platform-liable seller order (seller_orders.tax_liable_party = 'PLATFORM') the tax part of the
-- disputed amount was never the seller's: the hold excludes it and the platform bears it. When the
-- dispute is lost that sale is undone, so:
--   * the allocation keeps its tax part (tax_share_minor, pro rata like marketplace_refunds.tax_share_minor);
--   * the ledger moves it out of PLATFORM.TAX_PAYABLE (DISPUTE_LOST: DR TAX_PAYABLE / CR DISPUTE_LOSSES),
--     the tax no longer owed reducing the platform's chargeback loss (the cash left at DISPUTE_OPENED);
--   * the order's filed tax transaction (Stripe Tax) gets a partial reversal for the disputed amount, queued
--     in tax_transaction_reversals like a refund's, with the allocation as its unique reference.
-- Won chargebacks and seller-liable orders reverse nothing.

ALTER TABLE marketplace_chargeback_allocations
    ADD COLUMN IF NOT EXISTS tax_share_minor bigint NOT NULL DEFAULT 0;
ALTER TABLE marketplace_chargeback_allocations DROP CONSTRAINT IF EXISTS ck_marketplace_chargeback_allocations_tax_share;
ALTER TABLE marketplace_chargeback_allocations ADD CONSTRAINT ck_marketplace_chargeback_allocations_tax_share
    CHECK (tax_share_minor >= 0 AND seller_share_minor + tax_share_minor <= allocated_amount_minor);
COMMENT ON COLUMN marketplace_chargeback_allocations.tax_share_minor IS
    'Platform-liable tax part of allocated_amount_minor (0 on seller-liable orders). The platform bears it; a lost '
    'dispute takes it out of PLATFORM.TAX_PAYABLE and reverses it in the provider tax filing.';

-- Allocations made before V92: the tax part the hold already excluded (same formula as at hold time).
UPDATE marketplace_chargeback_allocations ca
SET tax_share_minor = LEAST(ca.allocated_amount_minor - ca.seller_share_minor,
        (so.tax_amount_minor * ca.allocated_amount_minor)
            / (so.subtotal_amount_minor + so.shipping_amount_minor - so.discount_amount_minor + so.tax_amount_minor))
FROM seller_orders so
WHERE so.id = ca.seller_order_id AND so.tax_liable_party = 'PLATFORM' AND so.tax_amount_minor > 0
  AND ca.tax_share_minor = 0
  AND so.subtotal_amount_minor + so.shipping_amount_minor - so.discount_amount_minor + so.tax_amount_minor > 0;

-- A provider tax reversal is for a refund or for a lost chargeback's allocation, never both.
ALTER TABLE tax_transaction_reversals ALTER COLUMN refund_id DROP NOT NULL;
ALTER TABLE tax_transaction_reversals
    ADD COLUMN IF NOT EXISTS chargeback_allocation_id uuid
        REFERENCES marketplace_chargeback_allocations(id) ON DELETE RESTRICT;
ALTER TABLE tax_transaction_reversals DROP CONSTRAINT IF EXISTS uq_tax_transaction_reversals_chargeback_allocation;
ALTER TABLE tax_transaction_reversals ADD CONSTRAINT uq_tax_transaction_reversals_chargeback_allocation
    UNIQUE (chargeback_allocation_id);
ALTER TABLE tax_transaction_reversals DROP CONSTRAINT IF EXISTS ck_tax_transaction_reversals_source;
ALTER TABLE tax_transaction_reversals ADD CONSTRAINT ck_tax_transaction_reversals_source
    CHECK ((refund_id IS NULL) <> (chargeback_allocation_id IS NULL));
COMMENT ON TABLE tax_transaction_reversals IS
    'Provider tax-transaction reversals for refunds and lost chargebacks (amount is tax-inclusive, as refunded or '
    'disputed). An uncertain provider outcome stays PENDING and is resent with the same idempotency key and '
    'reference; FAILED = gave up (definite rejections, or uncertain past the key window); needs manual filing.';
-- The ledger posting uses event type DISPUTE_LOST, already allowed by ck_marketplace_ledger_event_type (V88).
