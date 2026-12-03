-- =====================================================================
-- V42 — Shop marketplace design hardening, fund holds and ledger chart
-- =====================================================================
-- 1. Chart of accounts for the marketplace ledger; entries must use a
--    declared account (FK). Seller balances are split into PENDING (held),
--    PAYABLE (available), RESERVED (in-flight payout); paid-out amounts are
--    derived from SELLER_TRANSFER / PAYOUT_COMPLETED postings; a negative
--    PAYABLE is a refund/chargeback receivable.
-- 2. Ledger transaction event types are an explicit, checked list; manual
--    adjustments require an actor and a reason.
-- 3. Fund-release policy per market: seller earnings stay PENDING until the
--    seller order is delivered (or auto-confirmed after a maximum window from
--    dispatch) plus a hold period; only then do they become payable.
-- 4. Arithmetic and currency consistency between money rows and their parents.
-- 5. Shop ↔ community targeting (community shops selling to their own and
--    other communities) — the V31 table comment promised community filtering
--    that had no schema behind it.
-- 6. Only one open-ended active price per variant/market/currency.
--
-- Additive; existing data is preserved and validated by the new constraints.

-- ---------------------------------------------------------------- 1. chart of accounts
CREATE TABLE IF NOT EXISTS marketplace_ledger_accounts (
    account_code text PRIMARY KEY CHECK (account_code = upper(trim(account_code)) AND account_code ~ '^[A-Z][A-Z0-9_.-]*$'),
    account_type text NOT NULL CHECK (account_type IN ('ASSET','LIABILITY','REVENUE','EXPENSE','CLEARING')),
    entity_scope text NOT NULL CHECK (entity_scope IN ('PLATFORM','SELLER')),
    normal_side text NOT NULL CHECK (normal_side IN ('DEBIT','CREDIT')),
    description text NOT NULL
);
INSERT INTO marketplace_ledger_accounts(account_code, account_type, entity_scope, normal_side, description) VALUES
    ('PLATFORM.CASH', 'ASSET', 'PLATFORM', 'DEBIT', 'Funds held on platform provider balances'),
    ('PLATFORM.CLEARING', 'CLEARING', 'PLATFORM', 'CREDIT', 'Customer payments not yet allocated to seller orders'),
    ('PLATFORM.COMMISSION_REVENUE', 'REVENUE', 'PLATFORM', 'CREDIT', 'Marketplace commission earned'),
    ('PLATFORM.PROVIDER_FEES', 'EXPENSE', 'PLATFORM', 'DEBIT', 'Payment provider processing fees'),
    ('PLATFORM.DISPUTE_LOSSES', 'EXPENSE', 'PLATFORM', 'DEBIT', 'Chargebacks/disputes borne by the platform'),
    ('PLATFORM.FX', 'EXPENSE', 'PLATFORM', 'DEBIT', 'Currency conversion gains/losses and FX fees'),
    ('PLATFORM.ADJUSTMENTS', 'EXPENSE', 'PLATFORM', 'DEBIT', 'Manual, audited corrections'),
    ('SELLER.PENDING', 'LIABILITY', 'SELLER', 'CREDIT', 'Seller earnings on hold until release'),
    ('SELLER.PAYABLE', 'LIABILITY', 'SELLER', 'CREDIT', 'Seller earnings available for payout (negative = receivable)'),
    ('SELLER.RESERVED', 'LIABILITY', 'SELLER', 'CREDIT', 'Seller earnings reserved for an in-flight payout')
ON CONFLICT (account_code) DO NOTHING;

ALTER TABLE marketplace_ledger_entries DROP CONSTRAINT IF EXISTS fk_marketplace_ledger_entries_account;
ALTER TABLE marketplace_ledger_entries ADD CONSTRAINT fk_marketplace_ledger_entries_account
    FOREIGN KEY (ledger_account_code) REFERENCES marketplace_ledger_accounts(account_code) ON DELETE RESTRICT;

-- Entity scope of the line must match the account's scope.
CREATE OR REPLACE FUNCTION validate_ledger_entry_scope() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE scope text;
BEGIN
    SELECT entity_scope INTO scope FROM marketplace_ledger_accounts WHERE account_code = NEW.ledger_account_code;
    IF scope = 'SELLER' AND NEW.seller_id IS NULL THEN
        RAISE EXCEPTION 'SELLER ledger account % requires seller_id', NEW.ledger_account_code USING ERRCODE = '23514';
    END IF;
    IF scope = 'PLATFORM' AND NEW.seller_id IS NOT NULL THEN
        RAISE EXCEPTION 'PLATFORM ledger account % must not carry seller_id', NEW.ledger_account_code USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_validate_ledger_entry_scope ON marketplace_ledger_entries;
CREATE TRIGGER trg_validate_ledger_entry_scope BEFORE INSERT ON marketplace_ledger_entries
    FOR EACH ROW EXECUTE FUNCTION validate_ledger_entry_scope();

-- ---------------------------------------------------------------- 2. event types and manual adjustments
ALTER TABLE marketplace_ledger_transactions
    ADD COLUMN IF NOT EXISTS actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS adjustment_reason text,
    ADD COLUMN IF NOT EXISTS seller_id uuid REFERENCES marketplace_sellers(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS marketplace_payout_id uuid REFERENCES marketplace_payouts(id) ON DELETE RESTRICT;
ALTER TABLE marketplace_ledger_transactions DROP CONSTRAINT IF EXISTS ck_marketplace_ledger_event_type;
ALTER TABLE marketplace_ledger_transactions ADD CONSTRAINT ck_marketplace_ledger_event_type CHECK (event_type IN (
    'ORDER_PAYMENT','SELLER_ORDER_SPLIT','REFUND','REFUND_FAILED','LATE_PAYMENT_REFUND',
    'EARNINGS_RELEASE','PAYOUT_RESERVATION','PAYOUT_RESERVATION_RELEASE','SELLER_TRANSFER','PAYOUT_COMPLETED',
    'TRANSFER_REVERSAL','DISPUTE_OPENED','DISPUTE_WON','DISPUTE_LOST','PROVIDER_FEE','FX_CONVERSION',
    'MANUAL_ADJUSTMENT'));
ALTER TABLE marketplace_ledger_transactions DROP CONSTRAINT IF EXISTS ck_marketplace_ledger_manual_adjustment;
ALTER TABLE marketplace_ledger_transactions ADD CONSTRAINT ck_marketplace_ledger_manual_adjustment
    CHECK (event_type <> 'MANUAL_ADJUSTMENT' OR (actor_user_id IS NOT NULL AND length(trim(adjustment_reason)) >= 10));
DO $$
DECLARE r record;
BEGIN
    FOR r IN SELECT conname FROM pg_constraint WHERE conrelid = 'marketplace_ledger_transactions'::regclass
               AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%num_nonnulls(order_id, seller_order_id, payment_id)%'
    LOOP
        EXECUTE format('ALTER TABLE marketplace_ledger_transactions DROP CONSTRAINT %I', r.conname);
    END LOOP;
END $$;
ALTER TABLE marketplace_ledger_transactions DROP CONSTRAINT IF EXISTS ck_marketplace_ledger_tx_reference;
ALTER TABLE marketplace_ledger_transactions ADD CONSTRAINT ck_marketplace_ledger_tx_reference
    CHECK (num_nonnulls(order_id, seller_order_id, payment_id, seller_id, marketplace_payout_id) >= 1);
CREATE INDEX IF NOT EXISTS ix_marketplace_ledger_transactions_seller ON marketplace_ledger_transactions(seller_id)
    WHERE seller_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_ledger_transactions_payout ON marketplace_ledger_transactions(marketplace_payout_id)
    WHERE marketplace_payout_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_ledger_transactions_actor ON marketplace_ledger_transactions(actor_user_id)
    WHERE actor_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_ledger_transactions_event ON marketplace_ledger_transactions(event_type, created_at);

-- ---------------------------------------------------------------- 3. fund release policy
ALTER TABLE marketplace_country_settings
    ADD COLUMN IF NOT EXISTS payout_hold_days integer NOT NULL DEFAULT 7,
    ADD COLUMN IF NOT EXISTS auto_confirm_delivery_days integer NOT NULL DEFAULT 30,
    ADD COLUMN IF NOT EXISTS min_payout_amount_minor bigint NOT NULL DEFAULT 0;
ALTER TABLE marketplace_country_settings DROP CONSTRAINT IF EXISTS ck_mcs_payout_hold_days;
ALTER TABLE marketplace_country_settings ADD CONSTRAINT ck_mcs_payout_hold_days CHECK (payout_hold_days BETWEEN 0 AND 120);
ALTER TABLE marketplace_country_settings DROP CONSTRAINT IF EXISTS ck_mcs_auto_confirm_days;
ALTER TABLE marketplace_country_settings ADD CONSTRAINT ck_mcs_auto_confirm_days CHECK (auto_confirm_delivery_days BETWEEN 1 AND 180);
ALTER TABLE marketplace_country_settings DROP CONSTRAINT IF EXISTS ck_mcs_min_payout;
ALTER TABLE marketplace_country_settings ADD CONSTRAINT ck_mcs_min_payout CHECK (min_payout_amount_minor >= 0);
COMMENT ON COLUMN marketplace_country_settings.payout_hold_days IS
    'Days after delivery (or auto-confirmation) before seller earnings become payable — the dispute/return window.';
COMMENT ON COLUMN marketplace_country_settings.auto_confirm_delivery_days IS
    'If a dispatched seller order never reports delivery, it is treated as delivered this many days after dispatch.';

ALTER TABLE seller_orders
    ADD COLUMN IF NOT EXISTS funds_release_eligible_at timestamptz,
    ADD COLUMN IF NOT EXISTS funds_released_at timestamptz;
CREATE INDEX IF NOT EXISTS ix_seller_orders_release_due ON seller_orders(funds_release_eligible_at)
    WHERE funds_released_at IS NULL AND funds_release_eligible_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_seller_orders_dispatched_unreleased ON seller_orders(dispatched_at)
    WHERE funds_released_at IS NULL AND dispatched_at IS NOT NULL AND delivered_at IS NULL;
COMMENT ON COLUMN seller_orders.funds_released_at IS
    'When the seller''s earnings moved SELLER.PENDING → SELLER.PAYABLE. Pre-V42 orders were paid immediately and '
    'are back-filled as released.';
-- Pre-V42 seller orders already had their transfers queued at payment time: mark them released so the
-- release job never moves them again (their ledger lines are on SELLER.PAYABLE already).
UPDATE seller_orders SET funds_released_at = COALESCE(updated_at, created_at)
WHERE funds_released_at IS NULL AND status NOT IN ('PAYMENT_PENDING','CANCELLED')
  AND EXISTS (SELECT 1 FROM marketplace_ledger_transactions t WHERE t.seller_order_id = seller_orders.id
              AND t.event_type = 'SELLER_ORDER_SPLIT');

-- ---------------------------------------------------------------- 4. arithmetic and currency consistency
ALTER TABLE seller_orders DROP CONSTRAINT IF EXISTS ck_seller_orders_net_plus_commission;
ALTER TABLE seller_orders ADD CONSTRAINT ck_seller_orders_net_plus_commission
    CHECK (seller_net_amount_minor + commission_amount_minor
        = subtotal_amount_minor + shipping_amount_minor - discount_amount_minor + tax_amount_minor);
ALTER TABLE seller_transfers DROP CONSTRAINT IF EXISTS ck_seller_transfers_amount_formula;
ALTER TABLE seller_transfers ADD CONSTRAINT ck_seller_transfers_amount_formula
    CHECK (transfer_amount_minor + adjustment_amount_minor = gross_amount_minor - commission_amount_minor);

CREATE OR REPLACE FUNCTION validate_marketplace_child_currency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_currency text;
BEGIN
    IF TG_TABLE_NAME = 'order_items' THEN
        SELECT currency_code INTO parent_currency FROM seller_orders WHERE id = NEW.seller_order_id;
    ELSIF TG_TABLE_NAME = 'marketplace_payments' THEN
        SELECT currency_code INTO parent_currency FROM orders WHERE id = NEW.order_id;
    ELSIF TG_TABLE_NAME = 'marketplace_refunds' THEN
        SELECT currency_code INTO parent_currency FROM marketplace_payments WHERE id = NEW.payment_id;
    ELSIF TG_TABLE_NAME = 'seller_transfers' THEN
        SELECT currency_code INTO parent_currency FROM seller_orders WHERE id = NEW.seller_order_id;
    END IF;
    IF parent_currency IS NOT NULL AND parent_currency <> NEW.currency_code THEN
        RAISE EXCEPTION '% currency % differs from its parent (%)', TG_TABLE_NAME, NEW.currency_code, parent_currency
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_order_items_currency ON order_items;
CREATE TRIGGER trg_order_items_currency BEFORE INSERT OR UPDATE OF currency_code, seller_order_id ON order_items
    FOR EACH ROW EXECUTE FUNCTION validate_marketplace_child_currency();
DROP TRIGGER IF EXISTS trg_marketplace_payments_currency ON marketplace_payments;
CREATE TRIGGER trg_marketplace_payments_currency BEFORE INSERT OR UPDATE OF currency_code, order_id ON marketplace_payments
    FOR EACH ROW EXECUTE FUNCTION validate_marketplace_child_currency();
DROP TRIGGER IF EXISTS trg_marketplace_refunds_currency ON marketplace_refunds;
CREATE TRIGGER trg_marketplace_refunds_currency BEFORE INSERT OR UPDATE OF currency_code, payment_id ON marketplace_refunds
    FOR EACH ROW EXECUTE FUNCTION validate_marketplace_child_currency();
DROP TRIGGER IF EXISTS trg_seller_transfers_currency ON seller_transfers;
CREATE TRIGGER trg_seller_transfers_currency BEFORE INSERT OR UPDATE OF currency_code, seller_order_id ON seller_transfers
    FOR EACH ROW EXECUTE FUNCTION validate_marketplace_child_currency();

-- Collection route used for a payment (routing audit trail).
ALTER TABLE marketplace_payments
    ADD COLUMN IF NOT EXISTS collection_route_id uuid REFERENCES marketplace_collection_routes(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS provider_account_id uuid REFERENCES payment_provider_accounts(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS payment_method text CHECK (payment_method IS NULL OR payment_method ~ '^[A-Z][A-Z0-9_]*$');
CREATE INDEX IF NOT EXISTS ix_marketplace_payments_collection_route ON marketplace_payments(collection_route_id)
    WHERE collection_route_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_marketplace_payments_provider_account ON marketplace_payments(provider_account_id)
    WHERE provider_account_id IS NOT NULL;

-- Payout destination used for a transfer, and whether its amount was moved into SELLER.RESERVED when
-- it was queued (pre-V42 transfers were not, and settle directly against SELLER.PAYABLE).
ALTER TABLE seller_transfers
    ADD COLUMN IF NOT EXISTS payee_payout_account_id uuid REFERENCES payee_payout_accounts(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS ledger_reserved boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS idempotency_generation integer NOT NULL DEFAULT 0 CHECK (idempotency_generation >= 0);
COMMENT ON COLUMN seller_transfers.idempotency_generation IS
    'Incremented only when an admin re-queues a transfer after a DEFINITE provider rejection, so the retry '
    'uses a fresh provider idempotency key; uncertain outcomes are always retried with the same key.';
CREATE INDEX IF NOT EXISTS ix_seller_transfers_payee_account ON seller_transfers(payee_payout_account_id)
    WHERE payee_payout_account_id IS NOT NULL;

-- ---------------------------------------------------------------- 5. shop ↔ community targeting
CREATE TABLE IF NOT EXISTS shop_communities (
    shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    community_id uuid NOT NULL REFERENCES communities(id) ON DELETE RESTRICT,
    is_home boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (shop_id, community_id)
);
COMMENT ON TABLE shop_communities IS
    'Communities a shop markets to. is_home = the shop''s own community. Discovery is cross-community: buyers can '
    'filter by community but are never blocked from buying outside their own. Payments still follow the market '
    'and corridor rules, independent of community.';
CREATE UNIQUE INDEX IF NOT EXISTS ux_shop_communities_home ON shop_communities(shop_id) WHERE is_home;
CREATE INDEX IF NOT EXISTS ix_shop_communities_community ON shop_communities(community_id, shop_id);

-- ---------------------------------------------------------------- 6. price uniqueness
CREATE UNIQUE INDEX IF NOT EXISTS ux_product_variant_prices_open_active
    ON product_variant_prices(variant_id, market_country_id, currency_code)
    WHERE status = 'ACTIVE' AND effective_until IS NULL;
