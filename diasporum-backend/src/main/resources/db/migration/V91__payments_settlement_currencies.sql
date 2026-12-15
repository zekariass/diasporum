-- Settlement-currency guard: Diasporum books no FX, so a provider account may only collect (or a
-- corridor only carry) a currency the platform's account can settle in as it is.
--
-- payment_provider_accounts.settlement_currencies lists the currencies the account settles to its
-- balance / bank account without conversion (e.g. a GB Stripe account with GBP, USD and EUR balances).
-- NULL = not declared yet (accounts created before V91): no check is made for them, and the admin
-- console shows them as undeclared. Once declared, the database refuses to activate a collection route
-- in any other currency (ROUTE_SETTLEMENT_CURRENCY_NOT_SUPPORTED), and a corridor whose settlement
-- currency differs from its transaction currency can no longer be activated (it would need FX).

ALTER TABLE payment_provider_accounts ADD COLUMN IF NOT EXISTS settlement_currencies char(3)[];
ALTER TABLE payment_provider_accounts DROP CONSTRAINT IF EXISTS ck_provider_account_settlement_currencies;
ALTER TABLE payment_provider_accounts ADD CONSTRAINT ck_provider_account_settlement_currencies
    CHECK (settlement_currencies IS NULL OR (cardinality(settlement_currencies) BETWEEN 1 AND 50
        AND array_to_string(settlement_currencies, ',') ~ '^[A-Z]{3}(,[A-Z]{3})*$'));
COMMENT ON COLUMN payment_provider_accounts.settlement_currencies IS
    'Currencies this account settles without FX. NULL = undeclared (legacy, unchecked). A collection route '
    'can only be activated in a declared currency.';

CREATE OR REPLACE FUNCTION validate_collection_route_activation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a record;
BEGIN
    IF NOT NEW.is_active THEN RETURN NEW; END IF;
    SELECT provider_key, merchant_country_id, status, settlement_currencies INTO a
        FROM payment_provider_accounts WHERE id = NEW.provider_account_id;
    IF a.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'ROUTE_PROVIDER_ACCOUNT_NOT_ACTIVE' USING ERRCODE = '23514';
    END IF;
    IF NOT payment_capability_enabled(a.provider_key, 'COLLECT_PAYMENT', a.merchant_country_id,
            COALESCE(NEW.buyer_country_id, NEW.market_country_id), NEW.currency_code, NEW.payment_method) THEN
        RAISE EXCEPTION 'ROUTE_CAPABILITY_NOT_ENABLED' USING ERRCODE = '23514';
    END IF;
    IF a.settlement_currencies IS NOT NULL AND NOT (NEW.currency_code = ANY (a.settlement_currencies)) THEN
        RAISE EXCEPTION 'ROUTE_SETTLEMENT_CURRENCY_NOT_SUPPORTED' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;

-- No FX: an active corridor settles in its transaction currency. NOT VALID keeps any existing
-- (inactive or legacy) row readable; every new or changed row is checked.
ALTER TABLE marketplace_payment_corridors DROP CONSTRAINT IF EXISTS ck_corridor_no_fx;
ALTER TABLE marketplace_payment_corridors ADD CONSTRAINT ck_corridor_no_fx
    CHECK (NOT is_active OR settlement_currency = transaction_currency) NOT VALID;
