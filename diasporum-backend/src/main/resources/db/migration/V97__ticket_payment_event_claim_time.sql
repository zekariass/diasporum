-- Ticket payment webhook events: remember when a delivery claimed the row (PROCESSING).
--
-- A delivery claims a RECEIVED/FAILED event by setting it PROCESSING; a crashed worker's claim
-- is taken over after 10 minutes. The age was measured from received_at (the first delivery), so
-- a redelivery long after the first receipt could take over a row another delivery was still
-- working on, and two dispatches ran at once (review P3-2). The claim time is its own column.
ALTER TABLE ticket_payment_events ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
