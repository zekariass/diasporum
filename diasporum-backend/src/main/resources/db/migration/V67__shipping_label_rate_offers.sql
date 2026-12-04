-- V67: Shipping labels can only be bought at a rate the platform offered for
-- that shipment, and the label cost is charged to the seller (2026-12 review,
-- finding PAY-P0-1).
--
-- Labels are purchased on the platform's Shippo account. Previously the seller
-- could submit any Shippo rate id, the label cost was never recorded, and the
-- seller kept the buyer's shipping fee while the platform paid for the label.

CREATE TABLE shipment_label_rate_offers (
    shipment_id uuid NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
    provider_key text NOT NULL,
    provider_rate_id text NOT NULL,
    carrier_name text,
    service_name text,
    amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
    currency_code char(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    offered_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (shipment_id, provider_key, provider_rate_id),
    CHECK (expires_at > offered_at)
);
CREATE INDEX ix_shipment_label_rate_offers_expires ON shipment_label_rate_offers(expires_at);
COMMENT ON TABLE shipment_label_rate_offers IS
    'Carrier rates shown to a seller for one shipment; buyLabel only accepts an unexpired offered rate.';

-- SHIPPING_LABEL: the seller is debited the label cost the platform paid.
-- The full prior list (V42) is repeated so no existing event type is dropped.
ALTER TABLE marketplace_ledger_transactions DROP CONSTRAINT IF EXISTS ck_marketplace_ledger_event_type;
ALTER TABLE marketplace_ledger_transactions ADD CONSTRAINT ck_marketplace_ledger_event_type CHECK (event_type IN (
    'ORDER_PAYMENT','SELLER_ORDER_SPLIT','REFUND','REFUND_FAILED','LATE_PAYMENT_REFUND',
    'EARNINGS_RELEASE','PAYOUT_RESERVATION','PAYOUT_RESERVATION_RELEASE','SELLER_TRANSFER','PAYOUT_COMPLETED',
    'TRANSFER_REVERSAL','DISPUTE_OPENED','DISPUTE_WON','DISPUTE_LOST','PROVIDER_FEE','FX_CONVERSION',
    'MANUAL_ADJUSTMENT','SHIPPING_LABEL'));
