-- PAY-P2-4: the provider's hosted checkout used to be created inside the place-order transaction,
-- while it held row locks on the checkout session and the reserved inventory rows, so a slow
-- provider call blocked every other buyer of the same items. The order is now committed first
-- (payment row without a provider checkout), the provider is called with no transaction open, and
-- the result is recorded in a short second transaction.
--
-- checkout_attempts / checkout_requested_at claim the provider call: only one request at a time
-- creates the checkout for a payment, and a payment whose checkout was never created is failed by
-- the expiry job once its stock hold lapses (no buyer ever received a payment link for it).
ALTER TABLE marketplace_payments
    ADD COLUMN checkout_attempts integer NOT NULL DEFAULT 0 CHECK (checkout_attempts >= 0),
    ADD COLUMN checkout_requested_at timestamptz;
