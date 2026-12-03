-- Shop marketplace: buyer-facing cases on marketplace_disputes, and Stripe Tax reversals for refunds.

-- ---------------------------------------------------------------- 1. buyer cases (BUYER_SELLER_CASE)
-- A buyer opens a case on one seller order; the seller answers once; a moderator resolves it with a
-- refund (through the normal refund path) or declines it. Chargebacks keep using the same table.
ALTER TABLE marketplace_disputes
    ADD COLUMN IF NOT EXISTS opened_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS buyer_statement text,
    ADD COLUMN IF NOT EXISTS seller_response text,
    ADD COLUMN IF NOT EXISTS seller_responded_at timestamptz,
    ADD COLUMN IF NOT EXISTS resolved_by_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS resolution_note text,
    ADD COLUMN IF NOT EXISTS refund_id uuid REFERENCES marketplace_refunds(id) ON DELETE RESTRICT;

ALTER TABLE marketplace_disputes
    ADD CONSTRAINT ck_marketplace_disputes_buyer_case CHECK (
        dispute_type <> 'BUYER_SELLER_CASE'
        OR (seller_order_id IS NOT NULL AND opened_by_user_id IS NOT NULL AND buyer_statement IS NOT NULL
            AND reason_code IN ('NOT_RECEIVED','NOT_AS_DESCRIBED','DAMAGED','RETURN_REFUSED','OTHER'))),
    ADD CONSTRAINT ck_marketplace_disputes_text_lengths CHECK (
        (buyer_statement IS NULL OR length(buyer_statement) BETWEEN 1 AND 5000)
        AND (seller_response IS NULL OR length(seller_response) BETWEEN 1 AND 5000)
        AND (resolution_note IS NULL OR length(resolution_note) <= 2000)),
    ADD CONSTRAINT ck_marketplace_disputes_seller_response CHECK (
        (seller_response IS NULL) = (seller_responded_at IS NULL)),
    ADD CONSTRAINT ck_marketplace_disputes_resolution CHECK (
        dispute_type <> 'BUYER_SELLER_CASE' OR status <> 'CLOSED'
        OR (resolved_at IS NOT NULL AND resolution IN ('REFUNDED','DECLINED','WITHDRAWN')
            AND (resolution <> 'REFUNDED' OR refund_id IS NOT NULL)));

COMMENT ON COLUMN marketplace_disputes.resolution IS
    'BUYER_SELLER_CASE: REFUNDED | DECLINED | WITHDRAWN once CLOSED. Chargebacks: provider outcome text.';
COMMENT ON COLUMN marketplace_disputes.evidence_due_at IS
    'Chargeback: provider evidence deadline. BUYER_SELLER_CASE: when the seller''s chance to respond ends.';

-- At most one open buyer case per seller order.
CREATE UNIQUE INDEX IF NOT EXISTS ux_marketplace_disputes_open_buyer_case ON marketplace_disputes(seller_order_id)
    WHERE dispute_type = 'BUYER_SELLER_CASE' AND status IN ('OPEN','NEEDS_RESPONSE','UNDER_REVIEW');
CREATE INDEX IF NOT EXISTS ix_marketplace_disputes_opened_by ON marketplace_disputes(opened_by_user_id, created_at DESC)
    WHERE opened_by_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_disputes_open_queue ON marketplace_disputes(dispute_type, status, created_at DESC)
    WHERE status IN ('OPEN','NEEDS_RESPONSE','UNDER_REVIEW');
CREATE INDEX IF NOT EXISTS ix_marketplace_disputes_resolved_by ON marketplace_disputes(resolved_by_user_id)
    WHERE resolved_by_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_disputes_refund ON marketplace_disputes(refund_id)
    WHERE refund_id IS NOT NULL;

-- ---------------------------------------------------------------- 2. tax reversals for refunds
-- One reversal per succeeded refund, filed against the order's recorded provider tax transaction
-- (tax_calculations.provider_transaction_id, V51). Retried up to a bounded number of attempts.
CREATE TABLE IF NOT EXISTS tax_transaction_reversals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tax_calculation_id uuid NOT NULL REFERENCES tax_calculations(id) ON DELETE RESTRICT,
    refund_id uuid NOT NULL UNIQUE REFERENCES marketplace_refunds(id) ON DELETE RESTRICT,
    amount_minor bigint NOT NULL CHECK (amount_minor > 0),
    currency_code char(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    provider_reversal_id text UNIQUE,
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','RECORDED','FAILED')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    last_error text CHECK (last_error IS NULL OR length(last_error) <= 500),
    created_at timestamptz NOT NULL DEFAULT now(),
    recorded_at timestamptz,
    CHECK ((status = 'RECORDED') = (provider_reversal_id IS NOT NULL AND recorded_at IS NOT NULL))
);
COMMENT ON TABLE tax_transaction_reversals IS
    'Provider tax-transaction reversals for refunds (amount is tax-inclusive, as refunded). FAILED = gave up after '
    'the maximum attempts; needs manual filing.';
CREATE INDEX IF NOT EXISTS ix_tax_transaction_reversals_calculation ON tax_transaction_reversals(tax_calculation_id);
CREATE INDEX IF NOT EXISTS ix_tax_transaction_reversals_pending ON tax_transaction_reversals(created_at)
    WHERE status = 'PENDING';
