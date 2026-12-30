-- =============================================================================
-- STRIPE BILLING ADAPTER (prepaid Premium terms through Stripe Checkout)
--
-- StripeBillingPaymentProvider now sells prepaid subscription terms by card on a
-- Stripe-hosted Checkout page. This migration only records that fact; it does
-- NOT activate anything:
--
--   * payment_providers.is_active is left as it is. STRIPE is one row shared by
--     the shop, ticketing and billing, and is switched on by a platform admin
--     (PUT /api/v1/admin/payments/providers/STRIPE). Billing additionally needs
--     STRIPE_SECRET_KEY, STRIPE_BILLING_WEBHOOK_SECRET and an HTTPS
--     DIASPORUM_BILLING_STRIPE_RETURN_URL; until all three are set the adapter
--     reports itself unavailable and is never offered (fail closed).
--   * adapter_status stays PARTIAL: Stripe Global Payouts and auto-renewing
--     Stripe Billing subscriptions are still not implemented.
--   * The V36 GB/US capability rows promised recurring card billing. Auto-renewing
--     Stripe Billing subscriptions are not implemented, so rows still carrying
--     the V36 seed note stop advertising recurring support. Rows an admin has
--     since edited are left alone.
-- =============================================================================

UPDATE payment_providers
   SET operational_note = 'Marketplace: hosted checkout, Connect onboarding, transfers, refunds, reversals, '
           || 'balance-transaction statements. Billing: prepaid subscription terms by card through Stripe '
           || 'Checkout (StripeBillingPaymentProvider); auto-renewing Stripe subscriptions are not implemented.',
       config = config || jsonb_build_object(
           'adapter', 'StripeBillingPaymentProvider',
           'note', 'Billing sells prepaid terms only. Needs STRIPE_SECRET_KEY, STRIPE_BILLING_WEBHOOK_SECRET '
               || 'and DIASPORUM_BILLING_STRIPE_RETURN_URL, then is_active=true here.'),
       updated_at = now()
 WHERE provider_key = 'STRIPE';

UPDATE payment_provider_country_capabilities
   SET supports_recurring = false,
       notes = 'Prepaid terms by card through Stripe Checkout. Offered once STRIPE_SECRET_KEY, '
           || 'STRIPE_BILLING_WEBHOOK_SECRET and DIASPORUM_BILLING_STRIPE_RETURN_URL are configured and '
           || 'payment_providers.is_active is true for STRIPE. Auto-renewing Stripe subscriptions are not implemented.',
       updated_at = now()
 WHERE provider_key = 'STRIPE'
   AND notes = 'Configuration only — the Stripe adapter is not implemented, so payment_providers.is_active is false.';
