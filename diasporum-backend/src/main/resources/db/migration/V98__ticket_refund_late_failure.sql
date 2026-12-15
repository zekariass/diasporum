-- A refund the provider first reported as succeeded can still fail later (the buyer's bank sends the
-- money back). The refund is then reopened (status PROCESSING) with the failure recorded here and
-- waits for an admin to pay the buyer another way. Its ledger entries stay as they were booked.
ALTER TABLE ticket_refunds ADD COLUMN provider_failed_at timestamptz;
ALTER TABLE ticket_refunds ADD COLUMN provider_failure_code text;
