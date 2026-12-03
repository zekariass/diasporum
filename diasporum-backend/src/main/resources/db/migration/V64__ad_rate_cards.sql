-- V64: Platform-owned ad rate cards. Pricing is configuration keyed by country and
-- charge model, replacing the advertiser-entered bid/fee/currency of V48 (see
-- docs/ads/rate-card-pricing.md). Campaign rows are untouched: they already carry
-- the pricing columns, which now become server-resolved snapshots.

CREATE TABLE ad_rate_cards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- NULL = the global default row used when the advertiser's country has no row
    -- for that charge model. CASCADE follows the V35/V41 configuration-table
    -- convention: a country's configuration goes with the country.
    country_id uuid REFERENCES countries(id) ON DELETE CASCADE,
    charge_model varchar(10) NOT NULL CHECK(charge_model IN ('FLAT','CPM','CPC')),
    rate_minor bigint NOT NULL CHECK(rate_minor > 0),
    currency_code char(3) NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
-- One row per market+model; NULLS NOT DISTINCT gives exactly one global default per model.
CREATE UNIQUE INDEX ux_ad_rate_cards_country_model
    ON ad_rate_cards(country_id,charge_model) NULLS NOT DISTINCT;
CREATE INDEX ix_ad_rate_cards_country ON ad_rate_cards(country_id) WHERE country_id IS NOT NULL;

COMMENT ON TABLE ad_rate_cards IS
    'Platform-owned ad prices per market: FLAT = fixed-fee daily rate, CPM = per 1,000 counted impressions, CPC = per billable click. NULL country_id is the global default. Which charge models a market offers is implicit in which rows are active. Snapshotted onto campaigns at save time; editing a row never affects existing campaigns.';
COMMENT ON COLUMN ad_rate_cards.rate_minor IS
    'Minor units of currency_code. CPM: per 1,000 counted impressions (fractional per-impression costs accrue exactly through cumulative-unit flooring). CPC: per billable click. FLAT: per billable day, ceil((ends_at-starts_at)/24h), minimum 1.';

-- All rows of one market (a country, or the global default) share one currency:
-- mixed currencies would make the market's pricing offer incoherent.
CREATE OR REPLACE FUNCTION validate_ad_rate_card_currency()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS(SELECT 1 FROM ad_rate_cards r
              WHERE r.id IS DISTINCT FROM NEW.id
                AND r.country_id IS NOT DISTINCT FROM NEW.country_id
                AND r.currency_code <> NEW.currency_code) THEN
        RAISE EXCEPTION 'AD_RATE_CURRENCY_MISMATCH' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER trg_ad_rate_cards_currency BEFORE INSERT OR UPDATE OF country_id,currency_code
    ON ad_rate_cards FOR EACH ROW EXECUTE FUNCTION validate_ad_rate_card_currency();
CREATE TRIGGER trg_ad_rate_cards_updated_at BEFORE UPDATE ON ad_rate_cards
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Global defaults so a fresh environment can price campaigns out of the box.
-- Placeholder starting points (USD: $10/day flat, $5 CPM, $0.50 CPC); admins are
-- expected to add country rows and revise the defaults for their markets.
INSERT INTO ad_rate_cards(country_id,charge_model,rate_minor,currency_code) VALUES
    (NULL,'FLAT',1000,'USD'),
    (NULL,'CPM',500,'USD'),
    (NULL,'CPC',50,'USD');
