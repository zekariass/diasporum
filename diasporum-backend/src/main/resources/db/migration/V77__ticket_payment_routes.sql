-- PAY-P1-11: ticket payments were hard-wired to Stripe in code. The collecting provider is now
-- chosen per event country from this table (country-specific rows win over the global row, then
-- priority), and each order keeps the provider it was routed to for every later operation.
-- The global STRIPE row keeps today's behaviour; a country gets another provider (e.g. ArifPay
-- in Ethiopia) by adding a row once that provider has a ticket adapter.
CREATE TABLE ticket_payment_routes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    country_id uuid REFERENCES countries(id) ON DELETE CASCADE,
    provider_key text NOT NULL REFERENCES payment_providers(provider_key) ON DELETE RESTRICT,
    priority integer NOT NULL DEFAULT 100,
    is_active boolean NOT NULL DEFAULT true,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_ticket_payment_routes ON ticket_payment_routes(country_id, provider_key) NULLS NOT DISTINCT;

INSERT INTO ticket_payment_routes(country_id, provider_key, priority, notes)
SELECT NULL, 'STRIPE', 100, 'Global default: Stripe PaymentIntents on the platform account.'
WHERE EXISTS (SELECT 1 FROM payment_providers WHERE provider_key = 'STRIPE');
