-- Shop order lifecycle: ship-by deadlines, cancelled item quantities and fulfilment status that
-- refunds no longer overwrite.
--
-- ship_by_at: when the seller must have dispatched a paid seller order (paid time + the shop's
-- maximum handling time + a small grace). Past it, the buyer may cancel whatever has not been
-- dispatched and get it refunded; some days later a job does it for them. A parcel that fails,
-- comes back or is lost pushes the deadline out by a fresh handling window so it can be reshipped.
--
-- order_items.cancelled_quantity: units cancelled (and refunded) before they were dispatched. They
-- no longer need shipping, so the rest of the seller order can still be delivered and paid out.

ALTER TABLE seller_orders ADD COLUMN IF NOT EXISTS ship_by_at timestamptz;

ALTER TABLE order_items ADD COLUMN IF NOT EXISTS cancelled_quantity integer NOT NULL DEFAULT 0;
ALTER TABLE order_items DROP CONSTRAINT IF EXISTS ck_order_items_cancelled_quantity;
ALTER TABLE order_items ADD CONSTRAINT ck_order_items_cancelled_quantity
    CHECK (cancelled_quantity BETWEEN 0 AND quantity);

CREATE INDEX IF NOT EXISTS ix_seller_orders_ship_by
    ON seller_orders(ship_by_at) WHERE status IN ('PLACED','ACCEPTED','PROCESSING','PARTIALLY_DISPATCHED');

-- Refunds used to overwrite the fulfilment status with PARTIALLY_REFUNDED/REFUNDED, which froze the
-- order (it could no longer be shipped). refund_status carries the refund state; the fulfilment
-- status goes back to the last one recorded before the refund (or is derived from the dispatch and
-- delivery times). The two values stay allowed by the check constraint but are no longer written.
UPDATE seller_orders so SET status = COALESCE(
        (SELECT h.to_status FROM seller_order_status_history h WHERE h.seller_order_id = so.id
            AND h.to_status NOT IN ('PARTIALLY_REFUNDED','REFUNDED','PAYMENT_PENDING')
            ORDER BY h.created_at DESC LIMIT 1),
        CASE WHEN so.delivered_at IS NOT NULL THEN 'DELIVERED'
             WHEN so.dispatched_at IS NOT NULL THEN 'DISPATCHED'
             ELSE 'PLACED' END),
    updated_at = now()
WHERE so.status IN ('PARTIALLY_REFUNDED','REFUNDED');

-- A fully refunded seller order nothing of which was dispatched has nothing left to fulfil.
UPDATE seller_orders so SET status = 'CANCELLED', updated_at = now()
WHERE so.refund_status = 'REFUNDED' AND so.status IN ('PLACED','ACCEPTED','PROCESSING')
  AND NOT EXISTS (SELECT 1 FROM shipments sh WHERE sh.seller_order_id = so.id
      AND sh.status NOT IN ('CANCELLED','FAILED','RETURNED_TO_SENDER','LOST','LABEL_PENDING'));

-- Existing paid orders that are still open get a fresh deadline counted from this migration, so no
-- seller is cancelled the moment the rule ships; settled ones get the deadline they would have had.
UPDATE seller_orders so SET ship_by_at = CASE
        WHEN so.status IN ('PLACED','ACCEPTED','PROCESSING','PARTIALLY_DISPATCHED') THEN now()
        ELSE COALESCE(o.placed_at, so.created_at) END
    + make_interval(days => COALESCE((SELECT sp.handling_time_max_days FROM shop_shipping_profiles sp
        WHERE sp.shop_id = so.shop_id AND sp.status = 'ACTIVE' ORDER BY sp.is_default DESC, sp.created_at
        LIMIT 1), 3) + 1)
FROM orders o
WHERE o.id = so.order_id AND so.ship_by_at IS NULL AND so.status NOT IN ('PAYMENT_PENDING','CANCELLED');

COMMENT ON COLUMN seller_orders.ship_by_at IS
    'Dispatch deadline: paid time + shop max handling days + grace. Past it the buyer may cancel the undispatched items; diasporum.shop.fulfilment.auto-cancel-after-ship-by later cancels them automatically.';
COMMENT ON COLUMN order_items.cancelled_quantity IS
    'Units cancelled and refunded before dispatch; they are no longer shipped, returned or counted as unshipped.';
