-- =====================================================================
-- V43 — Currencies, provider registry and capability matrix seeds
-- =====================================================================
-- Source of every capability row: official provider documentation, checked
-- 2026-11-17 (docs/shop-payments/provider-capability-matrix.md). The platform
-- (merchant) country for these rows is GB — the assumed operating entity.
--
-- Nothing here activates a payment or payout ROUTE: routes, provider
-- accounts, corridors and settlement funding routes are created by admins
-- after commercial/compliance approval. Only VERIFIED_SUPPORTED rows are
-- enabled; everything else is recorded with its status so the admin console
-- shows why a country/provider is unavailable.
--
-- Countries are resolved by ISO2; a missing country row is skipped (no
-- invented ids). Idempotent: ON CONFLICT DO NOTHING throughout.

-- ---------------------------------------------------------------- currencies (ISO 4217 minor units)
INSERT INTO currencies(currency_code, display_name, minor_unit) VALUES
    ('GBP','Pound sterling',2), ('USD','US dollar',2), ('EUR','Euro',2), ('CAD','Canadian dollar',2),
    ('AUD','Australian dollar',2), ('CHF','Swiss franc',2), ('SEK','Swedish krona',2), ('NOK','Norwegian krone',2),
    ('DKK','Danish krone',2), ('PLN','Polish zloty',2), ('CZK','Czech koruna',2), ('HUF','Hungarian forint',2),
    ('RON','Romanian leu',2), ('AED','UAE dirham',2), ('SAR','Saudi riyal',2), ('QAR','Qatari riyal',2),
    ('KWD','Kuwaiti dinar',3), ('BHD','Bahraini dinar',3), ('OMR','Omani rial',3), ('ILS','Israeli new shekel',2),
    ('TRY','Turkish lira',2), ('INR','Indian rupee',2), ('JPY','Japanese yen',0), ('CNY','Chinese yuan',2),
    ('ETB','Ethiopian birr',2), ('KES','Kenyan shilling',2), ('NGN','Nigerian naira',2), ('GHS','Ghanaian cedi',2),
    ('UGX','Ugandan shilling',0), ('TZS','Tanzanian shilling',2), ('RWF','Rwandan franc',0), ('ZAR','South African rand',2),
    ('XOF','West African CFA franc',0), ('XAF','Central African CFA franc',0), ('EGP','Egyptian pound',2),
    ('MAD','Moroccan dirham',2), ('SOS','Somali shilling',2), ('ERN','Eritrean nakfa',2), ('SDG','Sudanese pound',2),
    ('MXN','Mexican peso',2), ('BRL','Brazilian real',2)
ON CONFLICT (currency_code) DO NOTHING;

-- ---------------------------------------------------------------- provider registry
INSERT INTO payment_providers(provider_key, display_name, integration_type, is_active, documentation_url) VALUES
    ('FLUTTERWAVE', 'Flutterwave', 'API', false, 'https://developer.flutterwave.com/docs'),
    ('PAYSTACK', 'Paystack', 'API', false, 'https://paystack.com/docs/api/'),
    ('PESAPAL', 'Pesapal', 'API', false, 'https://developer.pesapal.com/'),
    ('MPESA_DARAJA', 'M-Pesa (Safaricom Daraja)', 'API', false, 'https://developer.safaricom.co.ke/')
ON CONFLICT (provider_key) DO NOTHING;
UPDATE payment_providers SET documentation_url = 'https://docs.stripe.com/connect' WHERE provider_key = 'STRIPE' AND documentation_url IS NULL;
UPDATE payment_providers SET documentation_url = 'https://developer.chapa.co/' WHERE provider_key = 'CHAPA' AND documentation_url IS NULL;
-- What Diasporum code actually implements (adapter_status is a fact about this codebase).
UPDATE payment_providers SET adapter_status = 'PARTIAL',
    operational_note = 'Marketplace: hosted checkout, Connect onboarding, transfers, refunds, reversals. Billing: no adapter.'
    WHERE provider_key = 'STRIPE';
UPDATE payment_providers SET adapter_status = 'IMPLEMENTED',
    operational_note = 'Billing subscriptions only: manual bank transfer with staff-verified proof.'
    WHERE provider_key = 'BANK_TRANSFER';

-- ---------------------------------------------------------------- capability seeding helper
CREATE OR REPLACE FUNCTION pg_temp.seed_capability(p_provider text, p_capability text, p_platform_iso2 text,
        p_country_iso2 text, p_currency text, p_method text, p_status text, p_url text, p_notes text,
        p_min bigint DEFAULT NULL, p_max bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_platform uuid; v_country uuid;
BEGIN
    SELECT id INTO v_platform FROM countries WHERE iso2 = p_platform_iso2;
    SELECT id INTO v_country FROM countries WHERE iso2 = p_country_iso2;
    IF v_platform IS NULL OR v_country IS NULL THEN
        RETURN;
    END IF;
    INSERT INTO payment_provider_capabilities(provider_key, capability, platform_country_id, country_id, currency_code,
            payment_method, verification_status, source_url, verified_on, verification_notes,
            min_amount_minor, max_amount_minor, is_enabled)
    VALUES (p_provider, p_capability, v_platform, v_country, p_currency, p_method, p_status, p_url,
            DATE '2026-11-17', p_notes, p_min, p_max, p_status = 'VERIFIED_SUPPORTED')
    ON CONFLICT DO NOTHING;
END $$;

-- ---------------------------------------------------------------- Stripe / Stripe Connect (GB platform)
SELECT pg_temp.seed_capability('STRIPE','COLLECT_PAYMENT','GB','GB','GBP','CARD','VERIFIED_SUPPORTED',
    'https://docs.stripe.com/payments/payment-methods/payment-method-support', 'Cards via hosted Checkout.');
SELECT pg_temp.seed_capability('STRIPE','COLLECT_PAYMENT','GB','GB','GBP','APPLE_PAY','VERIFIED_SUPPORTED',
    'https://docs.stripe.com/payments/payment-methods/payment-method-support', 'Wallet; "most currencies".');
SELECT pg_temp.seed_capability('STRIPE','COLLECT_PAYMENT','GB','GB','GBP','GOOGLE_PAY','VERIFIED_SUPPORTED',
    'https://docs.stripe.com/payments/payment-methods/payment-method-support', 'Wallet; "most currencies".');
SELECT pg_temp.seed_capability('STRIPE','COLLECT_PAYMENT','GB','US','USD','CARD','VERIFIED_SUPPORTED',
    'https://docs.stripe.com/payments/payment-methods/payment-method-support', 'US buyers paying a GB platform by card.');
SELECT pg_temp.seed_capability('STRIPE','CONNECTED_ACCOUNT_ONBOARDING','GB','GB','GBP',NULL,'VERIFIED_SUPPORTED',
    'https://docs.stripe.com/connect/separate-charges-and-transfers', 'GB in the separate-charges-and-transfers region list.');
SELECT pg_temp.seed_capability('STRIPE','CREATE_TRANSFER','GB','GB','GBP',NULL,'VERIFIED_SUPPORTED',
    'https://docs.stripe.com/connect/separate-charges-and-transfers', 'Platform → GB connected account transfer.');
SELECT pg_temp.seed_capability('STRIPE','CONNECTED_ACCOUNT_ONBOARDING','GB','US','USD',NULL,'VERIFIED_SUPPORTED',
    'https://docs.stripe.com/connect/cross-border-payouts',
    'Self-serve cross-border GB→US. Only separate charges and transfers or destination charges without on_behalf_of; not for the recipient service agreement.');
SELECT pg_temp.seed_capability('STRIPE','CREATE_TRANSFER','GB','US','USD',NULL,'VERIFIED_SUPPORTED',
    'https://docs.stripe.com/connect/cross-border-payouts', 'Cross-border transfer GB platform → US connected account.');
SELECT pg_temp.seed_capability('STRIPE','REFUND','GB','GB','GBP',NULL,'VERIFIED_SUPPORTED',
    'https://docs.stripe.com/connect/separate-charges-and-transfers', 'Platform balance bears refunds; recover via transfer reversal.');
SELECT pg_temp.seed_capability('STRIPE','REFUND','GB','US','USD',NULL,'VERIFIED_SUPPORTED',
    'https://docs.stripe.com/connect/separate-charges-and-transfers', 'Platform balance bears refunds; recover via transfer reversal.');
SELECT pg_temp.seed_capability('STRIPE','DISPUTE_HANDLING','GB','GB','GBP',NULL,'VERIFIED_SUPPORTED',
    'https://docs.stripe.com/connect/separate-charges-and-transfers', 'Chargebacks debit the platform balance.');
SELECT pg_temp.seed_capability('STRIPE','CONNECTED_ACCOUNT_ONBOARDING','GB','ET','ETB',NULL,'NOT_SUPPORTED',
    'https://docs.stripe.com/connect/cross-border-payouts', 'ET is outside the Connect regions and the cross-border list.');
SELECT pg_temp.seed_capability('STRIPE','CONNECTED_ACCOUNT_ONBOARDING','GB','KE','KES',NULL,'NOT_SUPPORTED',
    'https://docs.stripe.com/connect/cross-border-payouts', 'KE is "Extended network" (Paystack), not a Connect region.');
SELECT pg_temp.seed_capability('STRIPE','CONNECTED_ACCOUNT_ONBOARDING','GB','NG','NGN',NULL,'NOT_SUPPORTED',
    'https://docs.stripe.com/connect/separate-charges-and-transfers', 'NG is not a Connect region.');
SELECT pg_temp.seed_capability('STRIPE','CONNECTED_ACCOUNT_ONBOARDING','GB','GH','GHS',NULL,'NOT_SUPPORTED',
    'https://docs.stripe.com/connect/separate-charges-and-transfers', 'GH is not a Connect region.');
SELECT pg_temp.seed_capability('STRIPE','PAYOUT_TO_BANK','GB','ET','ETB','GLOBAL_PAYOUTS','REQUIRES_PROVIDER_CONFIRMATION',
    'https://docs.stripe.com/global-payouts/recipient-requirements',
    'Rail exists (GB sender → ETB wire, min 1 ETB) but needs Treasury; Stripe positions it for businesses holding money-transmission licences. Marketplace use unconfirmed.');
SELECT pg_temp.seed_capability('STRIPE','PAYOUT_TO_BANK','GB','KE','KES','GLOBAL_PAYOUTS','REQUIRES_PROVIDER_CONFIRMATION',
    'https://docs.stripe.com/global-payouts/recipient-requirements',
    'Rail exists (KES wire, 20–1,000,000 KES) with the same Treasury/licensing caveats.', 2000, 100000000);
SELECT pg_temp.seed_capability('STRIPE','PAYOUT_TO_BANK','GB','NG','NGN','GLOBAL_PAYOUTS','NOT_SUPPORTED',
    'https://docs.stripe.com/global-payouts/recipient-requirements', 'NG absent from Global Payouts recipient countries.');
SELECT pg_temp.seed_capability('STRIPE','PAYOUT_TO_BANK','GB','GH','GHS','GLOBAL_PAYOUTS','NOT_SUPPORTED',
    'https://docs.stripe.com/global-payouts/recipient-requirements', 'GH absent from Global Payouts recipient countries.');

-- ---------------------------------------------------------------- Flutterwave (GB platform eligibility unconfirmed)
SELECT pg_temp.seed_capability('FLUTTERWAVE','PAYOUT_TO_BANK','GB','NG','NGN',NULL,'REQUIRES_PROVIDER_CONFIRMATION',
    'https://developer.flutterwave.com/docs/payout-outflow/bank-account-transfer',
    'NGN bank payouts documented; whether a GB entity can hold the merchant account is undocumented.');
SELECT pg_temp.seed_capability('FLUTTERWAVE','PAYOUT_TO_BANK','GB','GH','GHS',NULL,'REQUIRES_PROVIDER_CONFIRMATION',
    'https://developer.flutterwave.com/docs/payout-outflow/bank-account-transfer',
    'GHS bank payouts documented (KYC + Transfer via API); GB merchant eligibility undocumented.');
SELECT pg_temp.seed_capability('FLUTTERWAVE','PAYOUT_TO_MOBILE_MONEY','GB','GH','GHS',NULL,'REQUIRES_PROVIDER_CONFIRMATION',
    'https://developer.flutterwave.com/docs/payout-outflow/mobile-money-transfer',
    'MTN / AirtelTigo / Telecel documented; GB merchant eligibility undocumented.');
SELECT pg_temp.seed_capability('FLUTTERWAVE','PAYOUT_TO_MOBILE_MONEY','GB','KE','KES','MPESA','REQUIRES_PROVIDER_CONFIRMATION',
    'https://developer.flutterwave.com/docs/payout-outflow/mobile-money-transfer',
    'M-Pesa (MPS) payouts documented; GB merchant eligibility undocumented.');
SELECT pg_temp.seed_capability('FLUTTERWAVE','PAYOUT_TO_BANK','GB','KE','KES',NULL,'REQUIRES_PROVIDER_CONFIRMATION',
    'https://developer.flutterwave.com/docs/payout-outflow/bank-account-transfer',
    'Kenyan bank transfers are "not available by default" — must be requested.');
SELECT pg_temp.seed_capability('FLUTTERWAVE','PAYOUT_TO_BANK','GB','ET','ETB',NULL,'REQUIRES_PROVIDER_CONFIRMATION',
    'https://developer.flutterwave.com/docs/payout-outflow/introduction', 'ET absent from documented coverage tables.');
SELECT pg_temp.seed_capability('FLUTTERWAVE','COLLECT_PAYMENT','GB','ET','ETB',NULL,'NOT_SUPPORTED',
    'https://developer.flutterwave.com/docs/collections-inflow/payment-methods', 'ET absent from payment-methods-by-region.');

-- ---------------------------------------------------------------- Chapa (Ethiopia; GB merchant eligibility unconfirmed)
SELECT pg_temp.seed_capability('CHAPA','PAYOUT_TO_BANK','GB','ET','ETB',NULL,'REQUIRES_PROVIDER_CONFIRMATION',
    'https://developer.chapa.co/transfer/transfers', 'ETB bank transfers documented for Chapa merchants; GB entity eligibility undocumented.');
SELECT pg_temp.seed_capability('CHAPA','PAYOUT_TO_MOBILE_MONEY','GB','ET','ETB','TELEBIRR','REQUIRES_PROVIDER_CONFIRMATION',
    'https://developer.chapa.co/payment-methods', 'Payout limits published (1–75,000 ETB); API addressing of wallets not shown.', 100, 7500000);
SELECT pg_temp.seed_capability('CHAPA','COLLECT_PAYMENT','GB','ET','ETB',NULL,'REQUIRES_PROVIDER_CONFIRMATION',
    'https://developer.chapa.co/payment-methods', 'Local methods documented for Ethiopian merchants.');

-- ---------------------------------------------------------------- Paystack (local merchant entity required)
SELECT pg_temp.seed_capability('PAYSTACK','PAYOUT_TO_BANK','GB','NG','NGN',NULL,'NOT_SUPPORTED',
    'https://paystack.com/docs/api/', 'Paystack merchants must be in NG/GH/KE/ZA/CI; no GB platform. Needs a local entity (add rows with that platform country).');
SELECT pg_temp.seed_capability('PAYSTACK','PAYOUT_TO_BANK','GB','GH','GHS',NULL,'NOT_SUPPORTED',
    'https://paystack.com/docs/api/', 'As above.');
SELECT pg_temp.seed_capability('PAYSTACK','PAYOUT_TO_BANK','GB','KE','KES',NULL,'NOT_SUPPORTED',
    'https://paystack.com/docs/api/', 'As above.');

-- ---------------------------------------------------------------- Pesapal / Daraja
SELECT pg_temp.seed_capability('PESAPAL','PAYOUT_TO_BANK','KE','KE','KES',NULL,'NOT_SUPPORTED',
    'https://www.pesapal.com/business/faqs', 'Settles only to the merchant''s own bank; no third-party payout or split API.');
SELECT pg_temp.seed_capability('PESAPAL','COLLECT_PAYMENT','KE','KE','KES',NULL,'REQUIRES_PROVIDER_CONFIRMATION',
    'https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/submitorderrequest',
    'Collection documented for a Kenyan merchant; no adapter and no marketplace model.');
SELECT pg_temp.seed_capability('MPESA_DARAJA','PAYOUT_TO_MOBILE_MONEY','KE','KE','KES','MPESA','REQUIRES_PROVIDER_CONFIRMATION',
    'https://developer.safaricom.co.ke/apis/BusinessToCustomer', 'B2C API exists; documentation body could not be retrieved.');
