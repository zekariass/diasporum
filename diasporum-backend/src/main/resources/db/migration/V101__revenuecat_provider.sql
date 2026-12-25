-- RevenueCat payment provider (wraps Apple IAP + Google Play).
INSERT INTO payment_providers (provider_key, display_name, integration_type, is_active,
    supports_one_time, supports_recurring, supports_refund, requires_manual_verification, notes)
VALUES ('REVENUECAT', 'RevenueCat (Apple / Google)', 'SDK_RECEIPT', true,
    false, true, false, false, 'RevenueCat SDK handles Apple IAP and Google Play subscriptions.')
ON CONFLICT (provider_key) DO UPDATE SET display_name = EXCLUDED.display_name,
    integration_type = EXCLUDED.integration_type, is_active = EXCLUDED.is_active,
    supports_one_time = EXCLUDED.supports_one_time, supports_recurring = EXCLUDED.supports_recurring,
    notes = EXCLUDED.notes;

-- Enable for all countries that have billing settings.
INSERT INTO payment_provider_country_capabilities
    (country_id, provider_key, currency_code, methods, is_active, priority, notes)
SELECT cbs.country_id, 'REVENUECAT', cbs.default_currency_code,
    ARRAY['APPLE_IAP', 'GOOGLE_PLAY'], true, 10,
    'RevenueCat in-app purchase via Apple or Google'
FROM country_billing_settings cbs
ON CONFLICT (country_id, provider_key) DO UPDATE SET
    is_active = EXCLUDED.is_active, methods = EXCLUDED.methods, notes = EXCLUDED.notes;
