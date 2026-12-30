-- RevenueCat payment provider (wraps Apple IAP + Google Play).
INSERT INTO payment_providers (provider_key, display_name, integration_type, is_active)
VALUES ('REVENUECAT', 'RevenueCat (Apple / Google)', 'SDK_RECEIPT', true)
ON CONFLICT (provider_key) DO UPDATE SET display_name = EXCLUDED.display_name,
    integration_type = EXCLUDED.integration_type, is_active = EXCLUDED.is_active;

-- Enable for all countries that have billing settings.
INSERT INTO payment_provider_country_capabilities
    (country_id, provider_key, is_enabled, supports_one_time, supports_recurring,
     supports_refund, requires_manual_verification,
     supported_currencies, supported_methods, notes)
SELECT cbs.country_id, 'REVENUECAT', true, false, true, false, false,
    ARRAY[cbs.default_currency], ARRAY['APPLE_IAP', 'GOOGLE_PLAY'],
    'RevenueCat in-app purchase via Apple or Google'
FROM country_billing_settings cbs
ON CONFLICT (country_id, provider_key) DO UPDATE SET
    is_enabled = EXCLUDED.is_enabled, supported_methods = EXCLUDED.supported_methods,
    notes = EXCLUDED.notes;
