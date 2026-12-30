-- V106: One-time purchases through the subscription checkout rails.
--
-- A billing order used to mean "a subscription term". Ad budget deposits (the
-- ads module's in-app "Add funds") are paid through the same country-aware
-- checkout: the same billing_orders / billing_payments rows, the same provider
-- adapters (ArifPay hosted checkout, manual bank transfer with a proof that a
-- platform admin verifies) and the same confirmation paths. What differs is
-- what happens once the payment settles, which purpose decides:
--
--   SUBSCRIPTION  activate or extend the order's subscription (existing rows)
--   AD_DEPOSIT    credit the ad campaign named by purpose_reference_id with a
--                 DEPOSIT on its append-only budget ledger (ads module listener)
--
-- purpose_reference_id is the purchased thing in the owning module (the ad
-- campaign id for AD_DEPOSIT). It is deliberately not a foreign key: billing
-- must not depend on another module's tables, and the ledger row written on
-- settlement carries the real FK back to this order.
ALTER TABLE billing_orders
    ADD COLUMN purpose text NOT NULL DEFAULT 'SUBSCRIPTION',
    ADD COLUMN purpose_reference_id uuid,
    ADD COLUMN description text,
    ADD CONSTRAINT ck_billing_orders_purpose
        CHECK (purpose IN ('SUBSCRIPTION','AD_DEPOSIT')),
    ADD CONSTRAINT ck_billing_orders_purpose_reference
        CHECK (purpose = 'SUBSCRIPTION' OR (purpose_reference_id IS NOT NULL AND subscription_id IS NULL)),
    ADD CONSTRAINT ck_billing_orders_description
        CHECK (description IS NULL OR length(description) <= 200);

-- The advertiser's own deposit list and the per-campaign lookup.
CREATE INDEX ix_billing_orders_purpose_reference
    ON billing_orders(purpose, purpose_reference_id) WHERE purpose <> 'SUBSCRIPTION';
CREATE INDEX ix_billing_orders_user_purpose
    ON billing_orders(user_id, purpose, created_at DESC) WHERE purpose <> 'SUBSCRIPTION';

COMMENT ON COLUMN billing_orders.purpose IS
    'What a paid order buys: SUBSCRIPTION (a term of billing_subscriptions) or AD_DEPOSIT (ad campaign budget).';
COMMENT ON COLUMN billing_orders.purpose_reference_id IS
    'The purchased thing in the owning module (AD_DEPOSIT: ad_campaigns.id). Not a foreign key on purpose.';
