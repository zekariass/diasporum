-- =====================================================================
-- V41 — Provider-independent payment collection, payout routing and
--       payee payout accounts (payments module)
-- =====================================================================
-- Design: docs/shop-payments/ADR-001-collection-vs-payout.md
--
-- Principle: buyer payment COLLECTION and seller PAYOUT are separate
-- capabilities. A provider that can collect in a country is never assumed
-- to be able to pay out there, nor to fund another provider's payouts.
--
-- Reuses (does not duplicate):
--   * payment_providers (V35) — the provider registry, now shared by the
--     billing and marketplace flows. Ownership moves to the payments module;
--     billing keeps reading it.
--   * countries, marketplace_country_settings, marketplace_sellers,
--     seller_payment_accounts (Stripe Connect onboarding state), users.
--
-- Safety rules enforced in the database, not only in services:
--   * a capability can be enabled only when VERIFIED_SUPPORTED with a
--     documentation source and verification date;
--   * a provider account, corridor or settlement funding route can be ACTIVE
--     only after a recorded compliance approval;
--   * a collection/payout route can be activated only if every capability it
--     needs is enabled for the account's merchant country, the route's
--     country and currency (trigger);
--   * SAME_PROVIDER_BALANCE funding is only possible within one account —
--     funds are never assumed to move between providers implicitly;
--   * capability, payout-account and payout histories are append-only.
--
-- No secrets are stored: payment_provider_accounts.secret_reference names
-- the configuration key / secret-manager entry that holds the credential.

-- ---------------------------------------------------------------- currencies
CREATE TABLE IF NOT EXISTS currencies (
    currency_code char(3) PRIMARY KEY CHECK (currency_code ~ '^[A-Z]{3}$'),
    display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 80),
    minor_unit smallint NOT NULL CHECK (minor_unit BETWEEN 0 AND 4),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE currencies IS
    'ISO 4217 reference. minor_unit = digits after the decimal point; every *_amount_minor column is scaled by it.';

-- ---------------------------------------------------------------- provider registry
ALTER TABLE payment_providers
    ADD COLUMN IF NOT EXISTS adapter_status text NOT NULL DEFAULT 'NOT_IMPLEMENTED',
    ADD COLUMN IF NOT EXISTS operational_status text NOT NULL DEFAULT 'OPERATIONAL',
    ADD COLUMN IF NOT EXISTS operational_note text,
    ADD COLUMN IF NOT EXISTS documentation_url text;
ALTER TABLE payment_providers DROP CONSTRAINT IF EXISTS ck_payment_providers_adapter_status;
ALTER TABLE payment_providers ADD CONSTRAINT ck_payment_providers_adapter_status
    CHECK (adapter_status IN ('IMPLEMENTED','PARTIAL','NOT_IMPLEMENTED'));
ALTER TABLE payment_providers DROP CONSTRAINT IF EXISTS ck_payment_providers_operational_status;
ALTER TABLE payment_providers ADD CONSTRAINT ck_payment_providers_operational_status
    CHECK (operational_status IN ('OPERATIONAL','DEGRADED','SUSPENDED'));
COMMENT ON COLUMN payment_providers.adapter_status IS
    'Whether Diasporum code implements this provider. Routes to NOT_IMPLEMENTED providers are never offered.';
COMMENT ON COLUMN payment_providers.operational_status IS
    'Runtime kill switch: SUSPENDED removes every route of the provider without a deployment.';

-- ---------------------------------------------------------------- capabilities
-- Country references on configuration tables CASCADE (V35 convention: a country's config goes with it);
-- financial records (provider accounts, payee payout accounts, payouts) RESTRICT.
CREATE TABLE IF NOT EXISTS payment_provider_capabilities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_key text NOT NULL REFERENCES payment_providers(provider_key) ON DELETE RESTRICT,
    capability text NOT NULL CHECK (capability IN ('COLLECT_PAYMENT','CONNECTED_ACCOUNT_ONBOARDING',
        'CREATE_TRANSFER','PAYOUT_TO_BANK','PAYOUT_TO_MOBILE_MONEY','REFUND','DISPUTE_HANDLING','FX_CONVERSION')),
    platform_country_id uuid NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    country_id uuid NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    currency_code char(3) NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
    payment_method text CHECK (payment_method IS NULL OR payment_method ~ '^[A-Z][A-Z0-9_]*$'),
    verification_status text NOT NULL DEFAULT 'UNKNOWN' CHECK (verification_status IN
        ('VERIFIED_SUPPORTED','NOT_SUPPORTED','REQUIRES_PROVIDER_CONFIRMATION','UNKNOWN')),
    source_url text,
    verified_on date,
    verification_notes text,
    min_amount_minor bigint CHECK (min_amount_minor IS NULL OR min_amount_minor >= 0),
    max_amount_minor bigint CHECK (max_amount_minor IS NULL OR max_amount_minor > 0),
    is_enabled boolean NOT NULL DEFAULT false,
    disabled_reason text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_capability_enable_requires_verification
        CHECK (NOT is_enabled OR verification_status = 'VERIFIED_SUPPORTED'),
    CONSTRAINT ck_capability_verified_has_source
        CHECK (verification_status <> 'VERIFIED_SUPPORTED' OR (source_url IS NOT NULL AND verified_on IS NOT NULL)),
    CHECK (min_amount_minor IS NULL OR max_amount_minor IS NULL OR max_amount_minor >= min_amount_minor)
);
COMMENT ON TABLE payment_provider_capabilities IS
    'One verified fact per row: provider P, contracted by a merchant entity in platform_country, can perform '
    'CAPABILITY for country (buyer country for COLLECT_PAYMENT; recipient/payee country otherwise) in currency, '
    'optionally for one payment_method (CARD, APPLE_PAY, MPESA, ...). Never inferred.';
CREATE UNIQUE INDEX IF NOT EXISTS ux_payment_provider_capabilities
    ON payment_provider_capabilities(provider_key, capability, platform_country_id, country_id, currency_code, payment_method)
    NULLS NOT DISTINCT;
CREATE INDEX IF NOT EXISTS ix_payment_provider_capabilities_lookup
    ON payment_provider_capabilities(capability, country_id, currency_code) WHERE is_enabled;
CREATE INDEX IF NOT EXISTS ix_payment_provider_capabilities_platform
    ON payment_provider_capabilities(platform_country_id);

CREATE TABLE IF NOT EXISTS payment_provider_capability_history (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    capability_id uuid NOT NULL REFERENCES payment_provider_capabilities(id) ON DELETE CASCADE,
    changed_at timestamptz NOT NULL DEFAULT now(),
    changed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    old_verification_status text,
    new_verification_status text NOT NULL,
    old_is_enabled boolean,
    new_is_enabled boolean NOT NULL,
    source_url text,
    verified_on date,
    note text
);
CREATE INDEX IF NOT EXISTS ix_capability_history_capability
    ON payment_provider_capability_history(capability_id, changed_at DESC);

-- Actor attribution for trigger-written history: services run
--   SELECT set_config('diasporum.actor_user_id', '<uuid>', true)
-- inside the transaction; absent ⇒ NULL (system/migration).
CREATE OR REPLACE FUNCTION diasporum_current_actor() RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE v text := current_setting('diasporum.actor_user_id', true);
BEGIN
    IF v IS NULL OR v = '' THEN RETURN NULL; END IF;
    RETURN v::uuid;
EXCEPTION WHEN others THEN RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION record_capability_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' OR NEW.verification_status IS DISTINCT FROM OLD.verification_status
       OR NEW.is_enabled IS DISTINCT FROM OLD.is_enabled OR NEW.source_url IS DISTINCT FROM OLD.source_url
       OR NEW.verified_on IS DISTINCT FROM OLD.verified_on THEN
        INSERT INTO payment_provider_capability_history(capability_id, changed_by_user_id, old_verification_status,
            new_verification_status, old_is_enabled, new_is_enabled, source_url, verified_on, note)
        VALUES (NEW.id, diasporum_current_actor(),
            CASE WHEN TG_OP = 'UPDATE' THEN OLD.verification_status END, NEW.verification_status,
            CASE WHEN TG_OP = 'UPDATE' THEN OLD.is_enabled END, NEW.is_enabled,
            NEW.source_url, NEW.verified_on, COALESCE(NEW.disabled_reason, NEW.verification_notes));
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_capability_history ON payment_provider_capabilities;
CREATE TRIGGER trg_capability_history AFTER INSERT OR UPDATE ON payment_provider_capabilities
    FOR EACH ROW EXECUTE FUNCTION record_capability_history();

-- Append-only: no UPDATE, no direct DELETE. A DELETE cascaded from a parent row (pg_trigger_depth() > 1,
-- e.g. removing a country removes its capability facts and their history) is allowed so that the
-- country-config ON DELETE CASCADE convention documented in V35 keeps working.
CREATE OR REPLACE FUNCTION prevent_append_only_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '23514';
END $$;
DROP TRIGGER IF EXISTS trg_capability_history_immutable ON payment_provider_capability_history;
CREATE TRIGGER trg_capability_history_immutable BEFORE UPDATE OR DELETE ON payment_provider_capability_history
    FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

-- ---------------------------------------------------------------- platform provider accounts
CREATE TABLE IF NOT EXISTS payment_provider_accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    provider_key text NOT NULL REFERENCES payment_providers(provider_key) ON DELETE RESTRICT,
    account_label text NOT NULL CHECK (account_label ~ '^[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}$'),
    merchant_country_id uuid NOT NULL REFERENCES countries(id) ON DELETE RESTRICT,
    environment text NOT NULL CHECK (environment IN ('TEST','LIVE')),
    secret_reference text NOT NULL CHECK (secret_reference ~ '^[A-Za-z0-9_.-]{1,120}$'),
    non_secret_config jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(non_secret_config) = 'object'),
    status text NOT NULL DEFAULT 'INACTIVE' CHECK (status IN ('ACTIVE','INACTIVE','SUSPENDED')),
    status_reason text,
    compliance_approved_at timestamptz,
    compliance_approved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    compliance_reference text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider_key, account_label, environment),
    CONSTRAINT ck_provider_account_active_requires_approval
        CHECK (status <> 'ACTIVE' OR (compliance_approved_at IS NOT NULL AND compliance_reference IS NOT NULL))
);
COMMENT ON TABLE payment_provider_accounts IS
    'Diasporum''s own merchant/platform accounts with providers. merchant_country = the legal entity''s country. '
    'secret_reference names the config key / secret-manager entry; the secret itself is never stored here.';
CREATE INDEX IF NOT EXISTS ix_payment_provider_accounts_provider ON payment_provider_accounts(provider_key, status);
CREATE INDEX IF NOT EXISTS ix_payment_provider_accounts_country ON payment_provider_accounts(merchant_country_id);
CREATE INDEX IF NOT EXISTS ix_payment_provider_accounts_approver ON payment_provider_accounts(compliance_approved_by_user_id)
    WHERE compliance_approved_by_user_id IS NOT NULL;

-- ---------------------------------------------------------------- collection routes (buyer payment methods)
CREATE TABLE IF NOT EXISTS marketplace_collection_routes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    market_country_id uuid NOT NULL REFERENCES marketplace_country_settings(country_id) ON DELETE RESTRICT,
    buyer_country_id uuid REFERENCES countries(id) ON DELETE CASCADE,
    currency_code char(3) NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
    payment_method text NOT NULL CHECK (payment_method ~ '^[A-Z][A-Z0-9_]*$'),
    provider_account_id uuid NOT NULL REFERENCES payment_provider_accounts(id) ON DELETE RESTRICT,
    priority integer NOT NULL DEFAULT 100 CHECK (priority BETWEEN 0 AND 10000),
    min_amount_minor bigint CHECK (min_amount_minor IS NULL OR min_amount_minor >= 0),
    max_amount_minor bigint CHECK (max_amount_minor IS NULL OR max_amount_minor > 0),
    is_active boolean NOT NULL DEFAULT false,
    effective_from timestamptz NOT NULL DEFAULT now(),
    effective_until timestamptz,
    suspended_reason text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (effective_until IS NULL OR effective_until > effective_from),
    CHECK (min_amount_minor IS NULL OR max_amount_minor IS NULL OR max_amount_minor >= min_amount_minor)
);
COMMENT ON TABLE marketplace_collection_routes IS
    'Admin-configured buyer payment methods per market. buyer_country NULL = any buyer of the market '
    '(capabilities are then checked against the market country). Eligibility is re-checked at runtime.';
CREATE UNIQUE INDEX IF NOT EXISTS ux_marketplace_collection_routes
    ON marketplace_collection_routes(market_country_id, buyer_country_id, currency_code, payment_method,
        provider_account_id, effective_from) NULLS NOT DISTINCT;
CREATE INDEX IF NOT EXISTS ix_marketplace_collection_routes_lookup
    ON marketplace_collection_routes(market_country_id, currency_code, priority) WHERE is_active;
CREATE INDEX IF NOT EXISTS ix_marketplace_collection_routes_account ON marketplace_collection_routes(provider_account_id);
CREATE INDEX IF NOT EXISTS ix_marketplace_collection_routes_buyer ON marketplace_collection_routes(buyer_country_id)
    WHERE buyer_country_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_collection_routes_creator ON marketplace_collection_routes(created_by_user_id)
    WHERE created_by_user_id IS NOT NULL;

-- ---------------------------------------------------------------- payout routes (seller payout methods)
CREATE TABLE IF NOT EXISTS marketplace_payout_routes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payee_country_id uuid NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    currency_code char(3) NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
    destination_type text NOT NULL CHECK (destination_type IN ('CONNECTED_ACCOUNT','BANK_ACCOUNT','MOBILE_MONEY')),
    provider_account_id uuid NOT NULL REFERENCES payment_provider_accounts(id) ON DELETE RESTRICT,
    priority integer NOT NULL DEFAULT 100 CHECK (priority BETWEEN 0 AND 10000),
    min_amount_minor bigint CHECK (min_amount_minor IS NULL OR min_amount_minor >= 0),
    max_amount_minor bigint CHECK (max_amount_minor IS NULL OR max_amount_minor > 0),
    is_active boolean NOT NULL DEFAULT false,
    effective_from timestamptz NOT NULL DEFAULT now(),
    effective_until timestamptz,
    suspended_reason text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (effective_until IS NULL OR effective_until > effective_from),
    CHECK (min_amount_minor IS NULL OR max_amount_minor IS NULL OR max_amount_minor >= min_amount_minor)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_marketplace_payout_routes
    ON marketplace_payout_routes(payee_country_id, currency_code, destination_type, provider_account_id, effective_from);
CREATE INDEX IF NOT EXISTS ix_marketplace_payout_routes_lookup
    ON marketplace_payout_routes(payee_country_id, currency_code, priority) WHERE is_active;
CREATE INDEX IF NOT EXISTS ix_marketplace_payout_routes_account ON marketplace_payout_routes(provider_account_id);
CREATE INDEX IF NOT EXISTS ix_marketplace_payout_routes_creator ON marketplace_payout_routes(created_by_user_id)
    WHERE created_by_user_id IS NOT NULL;

-- Route activation guard: every required capability must be enabled for
-- (provider, account merchant country, route country, currency[, method]).
CREATE OR REPLACE FUNCTION payment_capability_enabled(p_provider text, p_capability text, p_platform_country uuid,
        p_country uuid, p_currency char(3), p_method text) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM payment_provider_capabilities c
        WHERE c.provider_key = p_provider AND c.capability = p_capability AND c.is_enabled
          AND c.platform_country_id = p_platform_country AND c.country_id = p_country
          AND c.currency_code = p_currency AND (c.payment_method IS NULL OR c.payment_method = p_method))
$$;

CREATE OR REPLACE FUNCTION validate_collection_route_activation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a record;
BEGIN
    IF NOT NEW.is_active THEN RETURN NEW; END IF;
    SELECT provider_key, merchant_country_id, status INTO a FROM payment_provider_accounts WHERE id = NEW.provider_account_id;
    IF a.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'ROUTE_PROVIDER_ACCOUNT_NOT_ACTIVE' USING ERRCODE = '23514';
    END IF;
    IF NOT payment_capability_enabled(a.provider_key, 'COLLECT_PAYMENT', a.merchant_country_id,
            COALESCE(NEW.buyer_country_id, NEW.market_country_id), NEW.currency_code, NEW.payment_method) THEN
        RAISE EXCEPTION 'ROUTE_CAPABILITY_NOT_ENABLED' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_validate_collection_route ON marketplace_collection_routes;
CREATE TRIGGER trg_validate_collection_route BEFORE INSERT OR UPDATE ON marketplace_collection_routes
    FOR EACH ROW EXECUTE FUNCTION validate_collection_route_activation();

CREATE OR REPLACE FUNCTION validate_payout_route_activation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a record;
BEGIN
    IF NOT NEW.is_active THEN RETURN NEW; END IF;
    SELECT provider_key, merchant_country_id, status INTO a FROM payment_provider_accounts WHERE id = NEW.provider_account_id;
    IF a.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'ROUTE_PROVIDER_ACCOUNT_NOT_ACTIVE' USING ERRCODE = '23514';
    END IF;
    IF NEW.destination_type = 'CONNECTED_ACCOUNT' AND NOT (
            payment_capability_enabled(a.provider_key, 'CONNECTED_ACCOUNT_ONBOARDING', a.merchant_country_id,
                NEW.payee_country_id, NEW.currency_code, NULL)
            AND payment_capability_enabled(a.provider_key, 'CREATE_TRANSFER', a.merchant_country_id,
                NEW.payee_country_id, NEW.currency_code, NULL)) THEN
        RAISE EXCEPTION 'ROUTE_CAPABILITY_NOT_ENABLED' USING ERRCODE = '23514';
    END IF;
    IF NEW.destination_type = 'BANK_ACCOUNT' AND NOT payment_capability_enabled(a.provider_key, 'PAYOUT_TO_BANK',
            a.merchant_country_id, NEW.payee_country_id, NEW.currency_code, NULL) THEN
        RAISE EXCEPTION 'ROUTE_CAPABILITY_NOT_ENABLED' USING ERRCODE = '23514';
    END IF;
    IF NEW.destination_type = 'MOBILE_MONEY' AND NOT payment_capability_enabled(a.provider_key,
            'PAYOUT_TO_MOBILE_MONEY', a.merchant_country_id, NEW.payee_country_id, NEW.currency_code, NULL) THEN
        RAISE EXCEPTION 'ROUTE_CAPABILITY_NOT_ENABLED' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_validate_payout_route ON marketplace_payout_routes;
CREATE TRIGGER trg_validate_payout_route BEFORE INSERT OR UPDATE ON marketplace_payout_routes
    FOR EACH ROW EXECUTE FUNCTION validate_payout_route_activation();

-- ---------------------------------------------------------------- cross-border corridors
CREATE TABLE IF NOT EXISTS marketplace_payment_corridors (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    market_country_id uuid NOT NULL REFERENCES marketplace_country_settings(country_id) ON DELETE RESTRICT,
    payee_country_id uuid NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    transaction_currency char(3) NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
    settlement_currency char(3) NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
    is_active boolean NOT NULL DEFAULT false,
    compliance_approved_at timestamptz,
    compliance_approved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    compliance_reference text,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (market_country_id, payee_country_id, transaction_currency, settlement_currency),
    CHECK (market_country_id <> payee_country_id),
    CONSTRAINT ck_corridor_active_requires_approval
        CHECK (NOT is_active OR (compliance_approved_at IS NOT NULL AND compliance_reference IS NOT NULL))
);
COMMENT ON TABLE marketplace_payment_corridors IS
    'Explicit permission for a buyer in market M to pay a seller whose payout country is P. Domestic sales '
    '(M = P) need no corridor; every cross-border pair does. settlement_currency <> transaction_currency '
    'additionally requires an enabled FX_CONVERSION capability on the payout route.';
CREATE INDEX IF NOT EXISTS ix_marketplace_payment_corridors_payee ON marketplace_payment_corridors(payee_country_id);
CREATE INDEX IF NOT EXISTS ix_marketplace_payment_corridors_settlement ON marketplace_payment_corridors(settlement_currency);
CREATE INDEX IF NOT EXISTS ix_marketplace_payment_corridors_txn ON marketplace_payment_corridors(transaction_currency);
CREATE INDEX IF NOT EXISTS ix_marketplace_payment_corridors_approver ON marketplace_payment_corridors(compliance_approved_by_user_id)
    WHERE compliance_approved_by_user_id IS NOT NULL;

-- ---------------------------------------------------------------- settlement / treasury funding routes
CREATE TABLE IF NOT EXISTS settlement_funding_routes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    collection_account_id uuid NOT NULL REFERENCES payment_provider_accounts(id) ON DELETE RESTRICT,
    payout_account_id uuid NOT NULL REFERENCES payment_provider_accounts(id) ON DELETE RESTRICT,
    currency_code char(3) NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
    funding_mechanism text NOT NULL CHECK (funding_mechanism IN ('SAME_PROVIDER_BALANCE','PLATFORM_TREASURY_TRANSFER')),
    is_active boolean NOT NULL DEFAULT false,
    compliance_approved_at timestamptz,
    compliance_approved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    compliance_reference text,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (collection_account_id, payout_account_id, currency_code),
    CONSTRAINT ck_funding_same_balance_same_account
        CHECK (funding_mechanism <> 'SAME_PROVIDER_BALANCE' OR collection_account_id = payout_account_id),
    CONSTRAINT ck_funding_active_requires_approval
        CHECK (NOT is_active OR (compliance_approved_at IS NOT NULL AND compliance_reference IS NOT NULL))
);
COMMENT ON TABLE settlement_funding_routes IS
    'How money collected on one provider account funds payouts from another. Without an ACTIVE row, a '
    'collection/payout provider pair is not an eligible route. PLATFORM_TREASURY_TRANSFER is an operational, '
    'audited treasury movement — never performed implicitly by code.';
CREATE INDEX IF NOT EXISTS ix_settlement_funding_routes_payout ON settlement_funding_routes(payout_account_id);
CREATE INDEX IF NOT EXISTS ix_settlement_funding_routes_currency ON settlement_funding_routes(currency_code);
CREATE INDEX IF NOT EXISTS ix_settlement_funding_routes_approver ON settlement_funding_routes(compliance_approved_by_user_id)
    WHERE compliance_approved_by_user_id IS NOT NULL;

-- ---------------------------------------------------------------- payee payout accounts
CREATE TABLE IF NOT EXISTS payee_payout_accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payee_type text NOT NULL CHECK (payee_type IN ('MARKETPLACE_SELLER')),
    marketplace_seller_id uuid REFERENCES marketplace_sellers(id) ON DELETE RESTRICT,
    provider_key text NOT NULL REFERENCES payment_providers(provider_key) ON DELETE RESTRICT,
    provider_account_id uuid REFERENCES payment_provider_accounts(id) ON DELETE RESTRICT,
    destination_type text NOT NULL CHECK (destination_type IN ('CONNECTED_ACCOUNT','BANK_ACCOUNT','MOBILE_MONEY')),
    destination_country_id uuid NOT NULL REFERENCES countries(id) ON DELETE RESTRICT,
    currency_code char(3) REFERENCES currencies(currency_code) ON DELETE RESTRICT,
    seller_payment_account_id uuid REFERENCES seller_payment_accounts(id) ON DELETE RESTRICT,
    provider_reference text,
    display_label text CHECK (display_label IS NULL OR length(display_label) <= 120),
    verification_status text NOT NULL DEFAULT 'PENDING_VERIFICATION' CHECK (verification_status IN
        ('PENDING_VERIFICATION','VERIFIED','REJECTED','RESTRICTED','SUSPENDED','EXPIRED','REVOKED')),
    onboarding_status text NOT NULL DEFAULT 'NOT_STARTED' CHECK (onboarding_status IN ('NOT_STARTED','IN_PROGRESS','COMPLETE')),
    is_default boolean NOT NULL DEFAULT false,
    verified_at timestamptz,
    expires_at timestamptz,
    revoked_at timestamptz,
    status_reason text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (payee_type <> 'MARKETPLACE_SELLER' OR marketplace_seller_id IS NOT NULL),
    CHECK (destination_type <> 'CONNECTED_ACCOUNT' OR seller_payment_account_id IS NOT NULL),
    CHECK (destination_type = 'CONNECTED_ACCOUNT' OR currency_code IS NOT NULL),
    CHECK ((verification_status = 'REVOKED') = (revoked_at IS NOT NULL)),
    CHECK (verification_status <> 'VERIFIED' OR verified_at IS NOT NULL),
    CHECK (NOT is_default OR verification_status NOT IN ('REVOKED','REJECTED'))
);
COMMENT ON TABLE payee_payout_accounts IS
    'Payout destinations of a payee (marketplace seller now; event organisers later). Stores provider '
    'references (connected account, beneficiary, subaccount ids) and a masked display_label — never raw '
    'account numbers. currency NULL only for multi-currency connected accounts.';
CREATE UNIQUE INDEX IF NOT EXISTS ux_payee_payout_accounts_seller_default
    ON payee_payout_accounts(marketplace_seller_id) WHERE is_default AND marketplace_seller_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_payee_payout_accounts_provider_ref
    ON payee_payout_accounts(provider_key, provider_reference) WHERE provider_reference IS NOT NULL AND revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_payee_payout_accounts_connected
    ON payee_payout_accounts(seller_payment_account_id) WHERE seller_payment_account_id IS NOT NULL AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_payee_payout_accounts_seller ON payee_payout_accounts(marketplace_seller_id, verification_status);
CREATE INDEX IF NOT EXISTS ix_payee_payout_accounts_provider_account ON payee_payout_accounts(provider_account_id)
    WHERE provider_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_payee_payout_accounts_country ON payee_payout_accounts(destination_country_id);
CREATE INDEX IF NOT EXISTS ix_payee_payout_accounts_currency ON payee_payout_accounts(currency_code) WHERE currency_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_payee_payout_accounts_creator ON payee_payout_accounts(created_by_user_id)
    WHERE created_by_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payee_payout_account_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payout_account_id uuid NOT NULL REFERENCES payee_payout_accounts(id) ON DELETE RESTRICT,
    event_type text NOT NULL CHECK (event_type IN ('CREATED','STATUS_CHANGED','DEFAULT_SET','DEFAULT_CLEARED',
        'DETAILS_CHANGED','ONBOARDING_CHANGED')),
    from_value text,
    to_value text,
    actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    reason text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_payee_payout_account_events_account ON payee_payout_account_events(payout_account_id, created_at);
CREATE INDEX IF NOT EXISTS ix_payee_payout_account_events_actor ON payee_payout_account_events(actor_user_id)
    WHERE actor_user_id IS NOT NULL;
DROP TRIGGER IF EXISTS trg_payee_payout_account_events_immutable ON payee_payout_account_events;
CREATE TRIGGER trg_payee_payout_account_events_immutable BEFORE UPDATE OR DELETE ON payee_payout_account_events
    FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE OR REPLACE FUNCTION record_payout_account_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO payee_payout_account_events(payout_account_id, event_type, to_value, actor_user_id)
        VALUES (NEW.id, 'CREATED', NEW.verification_status, diasporum_current_actor());
        RETURN NEW;
    END IF;
    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
        INSERT INTO payee_payout_account_events(payout_account_id, event_type, from_value, to_value, actor_user_id, reason)
        VALUES (NEW.id, 'STATUS_CHANGED', OLD.verification_status, NEW.verification_status, diasporum_current_actor(),
            NEW.status_reason);
    END IF;
    IF NEW.onboarding_status IS DISTINCT FROM OLD.onboarding_status THEN
        INSERT INTO payee_payout_account_events(payout_account_id, event_type, from_value, to_value, actor_user_id)
        VALUES (NEW.id, 'ONBOARDING_CHANGED', OLD.onboarding_status, NEW.onboarding_status, diasporum_current_actor());
    END IF;
    IF NEW.is_default IS DISTINCT FROM OLD.is_default THEN
        INSERT INTO payee_payout_account_events(payout_account_id, event_type, actor_user_id)
        VALUES (NEW.id, CASE WHEN NEW.is_default THEN 'DEFAULT_SET' ELSE 'DEFAULT_CLEARED' END, diasporum_current_actor());
    END IF;
    IF NEW.provider_reference IS DISTINCT FROM OLD.provider_reference
       OR NEW.destination_country_id IS DISTINCT FROM OLD.destination_country_id
       OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
       OR NEW.marketplace_seller_id IS DISTINCT FROM OLD.marketplace_seller_id THEN
        INSERT INTO payee_payout_account_events(payout_account_id, event_type, actor_user_id, reason)
        VALUES (NEW.id, 'DETAILS_CHANGED', diasporum_current_actor(), 'provider reference, country, currency or owner changed');
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_payee_payout_account_events ON payee_payout_accounts;
CREATE TRIGGER trg_payee_payout_account_events AFTER INSERT OR UPDATE ON payee_payout_accounts
    FOR EACH ROW EXECUTE FUNCTION record_payout_account_event();

-- Ownership never changes in place: re-pointing an account to another payee is refused.
CREATE OR REPLACE FUNCTION prevent_payout_account_owner_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.marketplace_seller_id IS DISTINCT FROM OLD.marketplace_seller_id OR NEW.payee_type IS DISTINCT FROM OLD.payee_type THEN
        RAISE EXCEPTION 'PAYOUT_ACCOUNT_OWNER_IMMUTABLE' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_payee_payout_account_owner ON payee_payout_accounts;
CREATE TRIGGER trg_payee_payout_account_owner BEFORE UPDATE ON payee_payout_accounts
    FOR EACH ROW EXECUTE FUNCTION prevent_payout_account_owner_change();

-- Backfill: every existing Stripe Connect account becomes a payee payout account (no data is guessed:
-- currency stays NULL = multi-currency connected account; status mirrors the provider flags).
INSERT INTO payee_payout_accounts(payee_type, marketplace_seller_id, provider_key, destination_type,
        destination_country_id, seller_payment_account_id, provider_reference, display_label, verification_status,
        onboarding_status, is_default, verified_at)
SELECT 'MARKETPLACE_SELLER', spa.seller_id, spa.provider_key, 'CONNECTED_ACCOUNT',
       COALESCE(spa.account_country_id, ms.legal_country_id), spa.id, spa.connected_account_id,
       initcap(lower(spa.provider_key)) || ' connected account',
       CASE WHEN spa.payouts_enabled AND spa.charges_enabled THEN 'VERIFIED'
            WHEN spa.onboarding_status = 'REJECTED' THEN 'REJECTED'
            WHEN spa.onboarding_status = 'RESTRICTED' THEN 'RESTRICTED'
            ELSE 'PENDING_VERIFICATION' END,
       CASE WHEN spa.onboarding_status = 'COMPLETE' THEN 'COMPLETE'
            WHEN spa.onboarding_status = 'NOT_STARTED' THEN 'NOT_STARTED' ELSE 'IN_PROGRESS' END,
       spa.payouts_enabled AND spa.charges_enabled,
       CASE WHEN spa.payouts_enabled AND spa.charges_enabled THEN COALESCE(spa.last_synced_at, spa.updated_at) END
FROM seller_payment_accounts spa JOIN marketplace_sellers ms ON ms.id = spa.seller_id
WHERE provider_key IN (SELECT provider_key FROM payment_providers)
  AND NOT EXISTS (SELECT 1 FROM payee_payout_accounts p WHERE p.seller_payment_account_id = spa.id);

-- ---------------------------------------------------------------- generic payouts (non-transfer rails)
CREATE TABLE IF NOT EXISTS marketplace_payouts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    marketplace_seller_id uuid NOT NULL REFERENCES marketplace_sellers(id) ON DELETE RESTRICT,
    payee_payout_account_id uuid REFERENCES payee_payout_accounts(id) ON DELETE RESTRICT,
    payout_route_id uuid REFERENCES marketplace_payout_routes(id) ON DELETE RESTRICT,
    settlement_funding_route_id uuid REFERENCES settlement_funding_routes(id) ON DELETE RESTRICT,
    provider_key text REFERENCES payment_providers(provider_key) ON DELETE RESTRICT,
    currency_code char(3) NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
    amount_minor bigint NOT NULL CHECK (amount_minor > 0),
    status text NOT NULL DEFAULT 'BLOCKED' CHECK (status IN ('BLOCKED','PENDING','PROCESSING','SUCCEEDED',
        'FAILED','CANCELLED','REVERSED')),
    blocked_reason text,
    provider_payout_id text,
    idempotency_key text NOT NULL UNIQUE,
    attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    failure_code text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz,
    CHECK (status <> 'BLOCKED' OR blocked_reason IS NOT NULL),
    CHECK (status NOT IN ('PENDING','PROCESSING','SUCCEEDED') OR (payee_payout_account_id IS NOT NULL
        AND provider_key IS NOT NULL AND payout_route_id IS NOT NULL AND settlement_funding_route_id IS NOT NULL)),
    CHECK (status <> 'SUCCEEDED' OR (completed_at IS NOT NULL AND provider_payout_id IS NOT NULL))
);
COMMENT ON TABLE marketplace_payouts IS
    'Seller payouts on rails other than same-provider connected-account transfers (seller_transfers). '
    'BLOCKED rows make releasable earnings with no compliant route visible to sellers and admins.';
CREATE UNIQUE INDEX IF NOT EXISTS ux_marketplace_payouts_provider_id
    ON marketplace_payouts(provider_key, provider_payout_id) WHERE provider_payout_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_payouts_seller ON marketplace_payouts(marketplace_seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_marketplace_payouts_due ON marketplace_payouts(status, created_at)
    WHERE status IN ('BLOCKED','PENDING','FAILED');
CREATE INDEX IF NOT EXISTS ix_marketplace_payouts_account ON marketplace_payouts(payee_payout_account_id)
    WHERE payee_payout_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_payouts_route ON marketplace_payouts(payout_route_id) WHERE payout_route_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_payouts_funding ON marketplace_payouts(settlement_funding_route_id)
    WHERE settlement_funding_route_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS marketplace_payout_items (
    payout_id uuid NOT NULL REFERENCES marketplace_payouts(id) ON DELETE RESTRICT,
    seller_order_id uuid NOT NULL REFERENCES seller_orders(id) ON DELETE RESTRICT,
    amount_minor bigint NOT NULL CHECK (amount_minor > 0),
    PRIMARY KEY (payout_id, seller_order_id)
);
CREATE INDEX IF NOT EXISTS ix_marketplace_payout_items_seller_order ON marketplace_payout_items(seller_order_id);

CREATE TABLE IF NOT EXISTS marketplace_payout_attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payout_id uuid NOT NULL REFERENCES marketplace_payouts(id) ON DELETE RESTRICT,
    attempt_number integer NOT NULL CHECK (attempt_number > 0),
    outcome text NOT NULL CHECK (outcome IN ('SUCCEEDED','PENDING','FAILED','UNCERTAIN')),
    provider_reference text,
    error_code text,
    requested_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (payout_id, attempt_number)
);
DROP TRIGGER IF EXISTS trg_marketplace_payout_attempts_immutable ON marketplace_payout_attempts;
CREATE TRIGGER trg_marketplace_payout_attempts_immutable BEFORE UPDATE OR DELETE ON marketplace_payout_attempts
    FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

-- ---------------------------------------------------------------- reconciliation
CREATE TABLE IF NOT EXISTS payment_reconciliation_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    scope text NOT NULL CHECK (scope IN ('INTERNAL_LEDGER','PROVIDER_STATEMENT')),
    provider_key text REFERENCES payment_providers(provider_key) ON DELETE RESTRICT,
    period_start timestamptz NOT NULL,
    period_end timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING','COMPLETED','FAILED')),
    started_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    summary jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(summary) = 'object'),
    CHECK (period_end > period_start),
    CHECK (scope <> 'PROVIDER_STATEMENT' OR provider_key IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS ix_payment_reconciliation_runs_recent ON payment_reconciliation_runs(started_at DESC);
CREATE INDEX IF NOT EXISTS ix_payment_reconciliation_runs_provider ON payment_reconciliation_runs(provider_key)
    WHERE provider_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_payment_reconciliation_runs_starter ON payment_reconciliation_runs(started_by_user_id)
    WHERE started_by_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_reconciliation_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id uuid NOT NULL REFERENCES payment_reconciliation_runs(id) ON DELETE RESTRICT,
    item_type text NOT NULL CHECK (item_type IN ('PAYMENT','REFUND','TRANSFER','TRANSFER_REVERSAL','PAYOUT','DISPUTE','FEE')),
    reference_id uuid,
    provider_reference text,
    currency_code char(3) NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
    expected_amount_minor bigint,
    actual_amount_minor bigint,
    status text NOT NULL CHECK (status IN ('MATCHED','AMOUNT_MISMATCH','MISSING_IN_LEDGER','MISSING_AT_PROVIDER')),
    resolved_at timestamptz,
    resolved_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    resolution_note text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((resolved_at IS NULL) = (resolved_by_user_id IS NULL)),
    CHECK (resolved_at IS NULL OR resolution_note IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS ix_payment_reconciliation_items_run ON payment_reconciliation_items(run_id, status);
CREATE INDEX IF NOT EXISTS ix_payment_reconciliation_items_open ON payment_reconciliation_items(status, created_at)
    WHERE status <> 'MATCHED' AND resolved_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_payment_reconciliation_items_currency ON payment_reconciliation_items(currency_code);
CREATE INDEX IF NOT EXISTS ix_payment_reconciliation_items_resolver ON payment_reconciliation_items(resolved_by_user_id)
    WHERE resolved_by_user_id IS NOT NULL;
