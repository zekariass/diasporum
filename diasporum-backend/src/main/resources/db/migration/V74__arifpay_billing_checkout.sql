-- ArifPay hosted checkout for subscriptions in Ethiopia.
--
-- The app opens ArifPay's hosted checkout page in a WebView. Nothing the client or the
-- (unsigned) notify callback says is trusted: the backend asks ArifPay for the session state
-- before it settles a payment. ArifPay documents no refund API, so refunds stay manual.
--
-- The adapter needs credentials (diasporum.billing.arifpay.*), so the provider stays inactive
-- until an admin activates it: PUT /api/v1/admin/billing/providers/ARIFPAY.
-- On a fresh install the countries are seeded after Flyway runs, so the ET capability row below
-- only lands on databases that already have countries; elsewhere an admin adds it with
-- PUT /api/v1/admin/billing/countries/{countryId}/providers/ARIFPAY.

-- A hosted checkout page is reused while it is still valid (an idempotent checkout replay must
-- not open a second payable session for the same payment).
ALTER TABLE billing_payments
    ADD COLUMN IF NOT EXISTS provider_checkout_url text,
    ADD COLUMN IF NOT EXISTS provider_checkout_expires_at timestamptz,
    ADD CONSTRAINT ck_billing_payments_checkout_url CHECK (
        provider_checkout_url IS NULL OR provider_checkout_url ~ '^https://');

CREATE INDEX IF NOT EXISTS ix_billing_payments_pending_provider
    ON billing_payments(provider_key, created_at) WHERE status = 'PENDING';

UPDATE payment_providers
SET adapter_status = 'PARTIAL',
    documentation_url = 'https://developer.arifpay.net/docs/checkout/overview',
    config = '{"adapter":"ArifPayPaymentProvider","note":"Hosted checkout with server-side verification. Credentials come from diasporum.billing.arifpay.*. Refunds are manual (no documented refund API)."}'::jsonb,
    updated_at = now()
WHERE provider_key = 'ARIFPAY';

INSERT INTO payment_provider_country_capabilities(provider_key, country_id, is_enabled,
        supports_one_time, supports_recurring, supports_refund,
        requires_manual_verification, supported_currencies, supported_methods, notes)
SELECT 'ARIFPAY', c.id, true, true, false, false, false,
    ARRAY['ETB']::text[], ARRAY['MOBILE_MONEY', 'CARD', 'BANK_TRANSFER']::text[],
    'Hosted checkout (telebirr, CBE Birr, cards and banks as enabled on the merchant account). One-time prepaid terms only; refunds are processed manually.'
FROM countries c WHERE c.iso2 = 'ET'
ON CONFLICT (provider_key, country_id) DO NOTHING;
