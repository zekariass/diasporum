-- S7: ticket payments through ArifPay's hosted checkout (Ethiopia, ETB).
-- The order keeps the provider's payment page so a buyer who leaves checkout can reopen it.
ALTER TABLE ticket_orders ADD COLUMN payment_redirect_url text
    CHECK (payment_redirect_url IS NULL OR payment_redirect_url LIKE 'https://%');

-- Owner decision Q3: ArifPay in Ethiopia. Routing tries this row first for Ethiopian events and
-- falls back to the global row when ArifPay is not configured, suspended, or the event is not
-- priced in ETB.
INSERT INTO ticket_payment_routes(country_id, provider_key, priority, notes)
SELECT c.id, 'ARIFPAY', 10, 'Ethiopia: ArifPay hosted checkout (telebirr, CBE Birr, cards), ETB only.'
FROM countries c
WHERE c.iso2 = 'ET' AND EXISTS (SELECT 1 FROM payment_providers WHERE provider_key = 'ARIFPAY')
ON CONFLICT DO NOTHING;
