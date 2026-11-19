-- =====================================================================
-- V40 — Shop marketplace payment-lifecycle correctness
-- =====================================================================
-- Schema support for the money-safety fixes in OrderLifecycleService /
-- PaymentService (see docs/shop-payments/ADR-001 and the 2026-11 audit):
--
--  1. seller_transfers can be CANCELLED before they are sent (refund or
--     cancellation of a seller order whose transfer is still queued).
--  2. marketplace_refunds carry a caller-supplied logical idempotency key so
--     a retried refund maps to the same provider idempotency key and the
--     same row (no double refund), and record the commission share the
--     platform gives back so the seller share is reproducible.
--  3. seller_orders.refund_status separates refund progress from the
--     fulfilment/return status (refunds no longer overwrite RETURN_* states).
--  4. At most one settled customer payment per order.
--  5. The no-op CHECK (num_nonnulls(seller_order_id,order_item_id)<=2) on
--     marketplace_refunds is replaced by a real rule.
--  6. Indexes on foreign keys that are used by lifecycle / earnings queries
--     and had no leading index.
--
-- Additive and idempotent; existing rows keep their meaning.

-- ---------------------------------------------------------------- helpers
-- Drops CHECK constraints on a table whose definition contains a marker.
-- Inline V28 CHECKs are system-named, so they are discovered, not named.
CREATE OR REPLACE FUNCTION pg_temp.drop_checks_matching(p_table regclass, p_marker text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
    FOR r IN SELECT conname FROM pg_constraint
             WHERE conrelid = p_table AND contype = 'c'
               AND pg_get_constraintdef(oid) LIKE '%' || p_marker || '%'
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', p_table, r.conname);
    END LOOP;
END $$;

-- ---------------------------------------------------------------- 1. transfers
SELECT pg_temp.drop_checks_matching('seller_transfers', '''PARTIALLY_REVERSED''');
ALTER TABLE seller_transfers
    ADD CONSTRAINT ck_seller_transfers_status_v40
    CHECK (status IN ('PENDING','PROCESSING','SUCCEEDED','FAILED','PARTIALLY_REVERSED','REVERSED','CANCELLED'));
ALTER TABLE seller_transfers
    ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
    ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz;
ALTER TABLE seller_transfers DROP CONSTRAINT IF EXISTS ck_seller_transfers_cancelled_at;
ALTER TABLE seller_transfers ADD CONSTRAINT ck_seller_transfers_cancelled_at
    CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL));
COMMENT ON COLUMN seller_transfers.adjustment_amount_minor IS
    'Seller share of refunds deducted before the transfer was sent; transfer_amount = net - adjustment.';

-- ---------------------------------------------------------------- 2. refunds
ALTER TABLE marketplace_refunds
    ADD COLUMN IF NOT EXISTS idempotency_key text,
    ADD COLUMN IF NOT EXISTS commission_reversal_minor bigint NOT NULL DEFAULT 0
        CHECK (commission_reversal_minor >= 0),
    ADD COLUMN IF NOT EXISTS seller_share_minor bigint CHECK (seller_share_minor IS NULL OR seller_share_minor >= 0),
    ADD COLUMN IF NOT EXISTS failure_code text,
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX IF NOT EXISTS ux_marketplace_refunds_idempotency
    ON marketplace_refunds(idempotency_key) WHERE idempotency_key IS NOT NULL;
SELECT pg_temp.drop_checks_matching('marketplace_refunds', 'num_nonnulls');
ALTER TABLE marketplace_refunds DROP CONSTRAINT IF EXISTS ck_marketplace_refunds_item_needs_seller_order;
ALTER TABLE marketplace_refunds ADD CONSTRAINT ck_marketplace_refunds_item_needs_seller_order
    CHECK (order_item_id IS NULL OR seller_order_id IS NOT NULL);
ALTER TABLE marketplace_refunds DROP CONSTRAINT IF EXISTS ck_marketplace_refunds_shares;
ALTER TABLE marketplace_refunds ADD CONSTRAINT ck_marketplace_refunds_shares
    CHECK (seller_share_minor IS NULL OR seller_share_minor + commission_reversal_minor = amount_minor);
COMMENT ON COLUMN marketplace_refunds.idempotency_key IS
    'Logical refund identity (e.g. so-cancel:{id}, return:{id}); also the provider idempotency key suffix.';
COMMENT ON COLUMN marketplace_refunds.seller_order_id IS
    'NULL only for whole-payment refunds of a payment that settled after its order was cancelled.';

-- ---------------------------------------------------------------- 3. refund status
ALTER TABLE seller_orders
    ADD COLUMN IF NOT EXISTS refund_status text NOT NULL DEFAULT 'NONE',
    ADD COLUMN IF NOT EXISTS refunded_amount_minor bigint NOT NULL DEFAULT 0;
ALTER TABLE seller_orders DROP CONSTRAINT IF EXISTS ck_seller_orders_refund_status;
ALTER TABLE seller_orders ADD CONSTRAINT ck_seller_orders_refund_status
    CHECK (refund_status IN ('NONE','PARTIALLY_REFUNDED','REFUNDED'));
ALTER TABLE seller_orders DROP CONSTRAINT IF EXISTS ck_seller_orders_refunded_amount;
ALTER TABLE seller_orders ADD CONSTRAINT ck_seller_orders_refunded_amount
    CHECK (refunded_amount_minor >= 0 AND refunded_amount_minor
        <= subtotal_amount_minor + shipping_amount_minor - discount_amount_minor + tax_amount_minor);
-- Backfill from existing refunds so the new columns agree with history.
UPDATE seller_orders so SET refunded_amount_minor = r.total,
    refund_status = CASE WHEN r.total >= so.subtotal_amount_minor + so.shipping_amount_minor
        - so.discount_amount_minor + so.tax_amount_minor THEN 'REFUNDED' ELSE 'PARTIALLY_REFUNDED' END
FROM (SELECT seller_order_id, sum(amount_minor) AS total FROM marketplace_refunds
      WHERE seller_order_id IS NOT NULL AND status IN ('REQUESTED','PENDING','SUCCEEDED')
      GROUP BY seller_order_id) r
WHERE r.seller_order_id = so.id AND r.total > 0;

-- ---------------------------------------------------------------- 4. one settled payment per order
CREATE UNIQUE INDEX IF NOT EXISTS ux_marketplace_payments_settled_per_order
    ON marketplace_payments(order_id) WHERE status IN ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED');
ALTER TABLE marketplace_payments DROP CONSTRAINT IF EXISTS ck_marketplace_payments_paid_at;
ALTER TABLE marketplace_payments ADD CONSTRAINT ck_marketplace_payments_paid_at
    CHECK (status NOT IN ('SUCCEEDED','PARTIALLY_REFUNDED','REFUNDED') OR paid_at IS NOT NULL) NOT VALID;
ALTER TABLE marketplace_payments ADD COLUMN IF NOT EXISTS provider_checkout_id text;
COMMENT ON COLUMN marketplace_payments.provider_checkout_id IS
    'Hosted checkout/session id. provider_payment_intent_id holds the payment intent once known.';
UPDATE marketplace_payments SET provider_checkout_id = provider_payment_intent_id
WHERE provider_checkout_id IS NULL AND provider_payment_intent_id LIKE 'cs\_%';
CREATE INDEX IF NOT EXISTS ix_marketplace_payments_checkout_id
    ON marketplace_payments(provider_key, provider_checkout_id) WHERE provider_checkout_id IS NOT NULL;

-- ---------------------------------------------------------------- 5. webhook retries
ALTER TABLE marketplace_webhook_events ADD COLUMN IF NOT EXISTS claimed_at timestamptz;

-- ---------------------------------------------------------------- 6. FK indexes
CREATE INDEX IF NOT EXISTS ix_marketplace_refunds_seller_order ON marketplace_refunds(seller_order_id) WHERE seller_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_refunds_order_item ON marketplace_refunds(order_item_id) WHERE order_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_order_items_checkout_item ON order_items(checkout_item_id) WHERE checkout_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_order_items_variant ON order_items(variant_id) WHERE variant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_return_request_items_order_item ON return_request_items(order_item_id);
CREATE INDEX IF NOT EXISTS ix_seller_transfers_payment ON seller_transfers(payment_id);
CREATE INDEX IF NOT EXISTS ix_seller_transfers_due ON seller_transfers(status, created_at) WHERE status IN ('PENDING','FAILED');
CREATE INDEX IF NOT EXISTS ix_discount_redemptions_order ON discount_redemptions(order_id);
CREATE INDEX IF NOT EXISTS ix_marketplace_disputes_payment ON marketplace_disputes(payment_id);
CREATE INDEX IF NOT EXISTS ix_marketplace_disputes_seller_order ON marketplace_disputes(seller_order_id) WHERE seller_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_shopping_cart_items_variant ON shopping_cart_items(variant_id);
CREATE INDEX IF NOT EXISTS ix_checkout_sessions_cart ON checkout_sessions(cart_id) WHERE cart_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_checkout_items_variant ON checkout_items(variant_id) WHERE variant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_checkout_items_product ON checkout_items(product_id) WHERE product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_checkout_items_seller ON checkout_items(seller_id);
CREATE INDEX IF NOT EXISTS ix_order_addresses_seller_order ON order_addresses(seller_order_id) WHERE seller_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_product_variant_prices_market ON product_variant_prices(market_country_id);
CREATE INDEX IF NOT EXISTS ix_orders_market ON orders(market_country_id);
CREATE INDEX IF NOT EXISTS ix_product_variants_seller ON product_variants(seller_id);
CREATE INDEX IF NOT EXISTS ix_marketplace_ledger_transactions_payment ON marketplace_ledger_transactions(payment_id) WHERE payment_id IS NOT NULL;
-- (V28 already indexes marketplace_ledger_transactions.seller_order_id and marketplace_ledger_entries.seller_id.)
CREATE INDEX IF NOT EXISTS ix_marketplace_commission_rules_category ON marketplace_commission_rules(category_id) WHERE category_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_promotion_products_product ON promotion_products(product_id);
CREATE INDEX IF NOT EXISTS ix_inventory_locations_address ON inventory_locations(address_id);
CREATE INDEX IF NOT EXISTS ix_shop_media_media ON shop_media(media_id);
CREATE INDEX IF NOT EXISTS ix_product_media_media ON product_media(media_id);
CREATE INDEX IF NOT EXISTS ix_product_reviews_reviewer ON product_reviews(reviewer_user_id);
CREATE INDEX IF NOT EXISTS ix_shipments_inventory_location ON shipments(inventory_location_id) WHERE inventory_location_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_shipping_rate_quotes_method ON shipping_rate_quotes(shipping_method_id) WHERE shipping_method_id IS NOT NULL;
