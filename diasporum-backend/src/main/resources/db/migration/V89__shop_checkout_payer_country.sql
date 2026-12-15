-- Payer country separate from the delivery market. The delivery address must still be in the market,
-- but the payment methods offered (COLLECT_PAYMENT capabilities and collection routes) follow the
-- country the buyer pays from: a diaspora member in GB can pay by card for delivery in ET. The quote
-- records the payer country it used; placing the order re-resolves payment eligibility for that same
-- country. NULL on sessions quoted before V89 (they used the delivery country).

ALTER TABLE checkout_sessions
    ADD COLUMN IF NOT EXISTS payer_country_id uuid REFERENCES countries(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS ix_checkout_sessions_payer_country ON checkout_sessions(payer_country_id)
    WHERE payer_country_id IS NOT NULL;
COMMENT ON COLUMN checkout_sessions.payer_country_id IS
    'Country the buyer pays from (payment routing); may differ from the delivery country. NULL = delivery country (pre-V89).';
