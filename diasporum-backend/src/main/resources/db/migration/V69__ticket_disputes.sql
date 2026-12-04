-- V69: Ticket chargebacks (2026-12 review, finding PAY-P1-5).
--
-- charge.dispute.* webhooks for ticket payments were ignored: the tickets stayed
-- valid, the organiser was never debited and payouts were not held, so a
-- chargeback after a payout came entirely out of the platform. Disputes are now
-- recorded, the disputed order's tickets are cancelled, the organiser's share is
-- debited (DISPUTE) and credited back if the dispute is won (DISPUTE_REVERSAL),
-- and payouts are held while any dispute on the event is open.

CREATE TABLE ticket_disputes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES ticket_orders(id) ON DELETE RESTRICT,
    provider_key text NOT NULL,
    provider_dispute_id text NOT NULL,
    amount numeric(12,2) NOT NULL CHECK (amount >= 0),
    currency_code char(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
    reason text,
    status varchar(10) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','WON','LOST')),
    organiser_debit numeric(12,2) NOT NULL DEFAULT 0 CHECK (organiser_debit >= 0),
    cancelled_ticket_ids uuid[] NOT NULL DEFAULT '{}',
    opened_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz,
    UNIQUE (provider_key, provider_dispute_id),
    CHECK ((status = 'OPEN') = (closed_at IS NULL))
);
CREATE INDEX ix_ticket_disputes_order ON ticket_disputes(order_id, status);

ALTER TABLE ticket_organiser_ledger DROP CONSTRAINT IF EXISTS ticket_organiser_ledger_entry_type_check;
ALTER TABLE ticket_organiser_ledger ADD CONSTRAINT ticket_organiser_ledger_entry_type_check
    CHECK (entry_type IN ('TICKET_SALE','PLATFORM_FEE','REFUND_DEDUCTION',
        'FEE_REFUND','PAYOUT','ADJUSTMENT','DISPUTE','DISPUTE_REVERSAL'));
ALTER TABLE ticket_organiser_ledger ADD CONSTRAINT ck_ticket_ledger_dispute_order
    CHECK (entry_type NOT IN ('DISPUTE','DISPUTE_REVERSAL') OR order_id IS NOT NULL);
