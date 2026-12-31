-- V113: What settling, refunding and re-offering a payment needs to remember.

-- When the member last opened the store for this payment. A store purchase belongs to the attempt
-- it was made in, not to an older one the member closed.
ALTER TABLE billing_payments
    ADD COLUMN last_attempt_at timestamptz NOT NULL DEFAULT now(),
    -- The store's own transaction and time, to recognise the purchase when the store refunds it.
    ADD COLUMN store_transaction_id text,
    ADD COLUMN store_purchased_at timestamptz;
UPDATE billing_payments SET last_attempt_at = created_at;

-- The reference on the receipt the check found. A member may have entered a link instead.
ALTER TABLE billing_payment_proofs ADD COLUMN receipt_reference text;

-- The pack a boost was made with: it stays payable as agreed when the pack changes.
ALTER TABLE ad_campaigns ADD COLUMN boost_pack_id uuid REFERENCES ad_boost_packs(id) ON DELETE SET NULL;
CREATE INDEX ix_ad_campaigns_boost_pack ON ad_campaigns(boost_pack_id) WHERE boost_pack_id IS NOT NULL;
