-- PAY-P2-4: a Shippo label used to be bought inside the database transaction that recorded it.
-- If that transaction rolled back after Shippo charged for the label, nothing recorded it and a
-- retry bought a second one (Shippo has no idempotency keys). The purchase is now two-phase: this
-- intent is committed first, the provider is called outside any transaction with a deterministic
-- metadata key, and the label is recorded in a second transaction. An attempt whose outcome is
-- unknown is resolved by looking the key up at the provider before anything is bought again.
CREATE TABLE shipping_label_purchases (
    shipment_id uuid PRIMARY KEY REFERENCES shipments(id) ON DELETE RESTRICT,
    provider_key text NOT NULL,
    provider_rate_id text NOT NULL,
    purchase_key text NOT NULL UNIQUE,
    status text NOT NULL CHECK (status IN ('REQUESTED', 'COMPLETED', 'FAILED')),
    attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count > 0),
    failure_message text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
