-- Account erasure for manual-rail payout details (GDPR Art. 17 / App Store 5.1.1(v)).
--
-- payee_manual_payout_details (V90) was fully immutable: the append-only guard refused every UPDATE
-- and DELETE, which would keep an erased seller's bank / mobile-money details (even encrypted) for
-- ever. UPDATE stays refused - verified details can still never be swapped in place. DELETE is now
-- allowed in exactly two cases: as a cascade from another trigger (as before), or when the
-- transaction has switched on diasporum.erase_payout_details, which only
-- PaymentsApi.erasePayeePayoutData does, for a payee that has no payout in flight. The payout
-- account row, its audit trail and every payout / ledger row stay.
CREATE OR REPLACE FUNCTION prevent_manual_payout_details_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND (pg_trigger_depth() > 1
            OR COALESCE(current_setting('diasporum.erase_payout_details', true), 'off') = 'on') THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '23514';
END $$;

DROP TRIGGER IF EXISTS trg_payee_manual_payout_details_immutable ON payee_manual_payout_details;
CREATE TRIGGER trg_payee_manual_payout_details_immutable BEFORE UPDATE OR DELETE ON payee_manual_payout_details
    FOR EACH ROW EXECUTE FUNCTION prevent_manual_payout_details_mutation();

COMMENT ON TABLE payee_manual_payout_details IS
    'Bank / mobile-money details of a MANUAL_PAYOUT payee payout account. Numbers are AES-256-GCM encrypted '
    '("v1:" format, PAYOUT_DATA_ENCRYPTION_KEY); only the last four characters are kept in clear for masked '
    'display. Rows never change: changed details are a new payout account, verified again. A row is deleted '
    'only when its account holder is erased (V93).';
