-- Shop transfer reversals whose outcome is unknown (timeout, network error, Stripe 409/429/5xx).
--
-- A refund or a lost chargeback reverses the seller's share from a transfer that was already sent.
-- When the provider's answer is lost, the reversal may still have happened, so it is neither booked
-- nor written off: transfer_reversal_status stays PENDING with the amount that was sent, and a job
-- resends it with the same idempotency key and the same amount until the provider gives a definite
-- answer (PAY-P2-14). A definite rejection stays FAILED: the seller then has a receivable that is
-- netted from later payouts.

ALTER TABLE marketplace_refunds
    ADD COLUMN IF NOT EXISTS transfer_reversal_amount_minor bigint
        CHECK (transfer_reversal_amount_minor IS NULL OR transfer_reversal_amount_minor > 0);

ALTER TABLE marketplace_chargeback_allocations
    ADD COLUMN IF NOT EXISTS transfer_reversal_amount_minor bigint
        CHECK (transfer_reversal_amount_minor IS NULL OR transfer_reversal_amount_minor > 0);

-- V73 declared the status check inline, so its generated name is looked up rather than guessed.
DO $$
DECLARE
    existing text;
BEGIN
    FOR existing IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'marketplace_chargeback_allocations'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%transfer_reversal_status%'
    LOOP
        EXECUTE format('ALTER TABLE marketplace_chargeback_allocations DROP CONSTRAINT %I', existing);
    END LOOP;
END $$;

ALTER TABLE marketplace_chargeback_allocations
    ADD CONSTRAINT ck_marketplace_chargeback_allocations_reversal_status
        CHECK (transfer_reversal_status IN ('NOT_REQUIRED', 'PENDING', 'SUCCEEDED', 'FAILED'));

CREATE INDEX IF NOT EXISTS ix_marketplace_refunds_uncertain_reversal
    ON marketplace_refunds(created_at) WHERE transfer_reversal_status = 'PENDING' AND transfer_reversal_amount_minor IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_chargeback_allocations_uncertain_reversal
    ON marketplace_chargeback_allocations(resolved_at) WHERE transfer_reversal_status = 'PENDING';
