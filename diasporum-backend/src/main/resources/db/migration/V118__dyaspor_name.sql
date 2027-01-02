-- The app is now called Dyaspor. This renames the text the database writes or shows.
-- Earlier migrations keep the old name: Flyway checksums them, so they are never edited.

-- ---------------------------------------------------------------- dating nickname

-- The nickname a dating profile gets until the member picks one.
ALTER TABLE matchmaking_profiles ALTER COLUMN anonymous_alias SET DEFAULT 'Dyaspor member';

-- Profiles still on the old default. Only the nickname changes, so the profile triggers are
-- skipped for this one statement: the integrity check must not fail the migration over an
-- unrelated field, and updated_at must not make every such profile look freshly edited.
ALTER TABLE matchmaking_profiles DISABLE TRIGGER trg_matchmaking_profile_integrity;
ALTER TABLE matchmaking_profiles DISABLE TRIGGER trg_matchmaking_profiles_updated_at;
UPDATE matchmaking_profiles SET anonymous_alias = 'Dyaspor member' WHERE anonymous_alias = 'Diasporum member';
ALTER TABLE matchmaking_profiles ENABLE TRIGGER trg_matchmaking_profiles_updated_at;
ALTER TABLE matchmaking_profiles ENABLE TRIGGER trg_matchmaking_profile_integrity;

-- V105's erasure, with the new nickname on the tombstone.
CREATE OR REPLACE FUNCTION matchmaking_erase_profile_data(p_user_id uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
    -- Current decisions in both directions (likes received are stale once the
    -- profile is gone) and the member's own decision history.
    DELETE FROM matchmaking_swipes WHERE swiper_user_id=p_user_id OR target_user_id=p_user_id;
    DELETE FROM matchmaking_swipe_history WHERE swiper_user_id=p_user_id;
    DELETE FROM matchmaking_deferrals WHERE viewer_user_id=p_user_id OR target_user_id=p_user_id;
    DELETE FROM matchmaking_photo_reveals r USING matchmaking_matches m
     WHERE m.id=r.match_id AND (m.user_a_id=p_user_id OR m.user_b_id=p_user_id);
    DELETE FROM matchmaking_profile_photos WHERE user_id=p_user_id;
    DELETE FROM matchmaking_profile_boosts WHERE user_id=p_user_id;
    DELETE FROM matchmaking_extra_filters WHERE user_id=p_user_id;
    DELETE FROM matchmaking_preferences WHERE user_id=p_user_id; -- cascades religion/language prefs
    -- Minimal tombstone: special-category and identifying attributes removed.
    -- A MODERATION suspension survives deletion (no delete-and-recreate
    -- bypass); verification_status is kept for the same reason. System
    -- suspensions end with the profile (status DELETED).
    UPDATE matchmaking_profiles SET
        address_id=NULL, nationality_country_id=NULL, religion_id=NULL,
        education_level=NULL, occupation=NULL, relationship_intention=NULL,
        marital_status=NULL, has_children=NULL, wants_children=NULL, smoking=NULL,
        drinking=NULL, activity_level=NULL, height_cm=NULL, marriage_timeline=NULL,
        long_distance_relationship=NULL, religion_importance=NULL,
        willing_to_relocate=NULL, anonymous_alias='Dyaspor member', bio=NULL,
        avatar_key=matchmaking_default_avatar(p_user_id, gender_key),
        photos_public=false, show_real_name=false, show_city=false,
        matchmaking_visibility='OWN_COMMUNITY', activated_at=NULL, last_active_at=NULL,
        status=CASE WHEN suspension_reason='MODERATION' THEN status
                    ELSE 'DELETED'::matchmaking_profile_status END,
        suspension_reason=CASE WHEN suspension_reason='MODERATION'
                               THEN suspension_reason END,
        updated_at=now()
    WHERE user_id=p_user_id;
END;
$$;

-- ---------------------------------------------------------------- payment provider notes

-- Notes the admin console shows. Only the seeded wording changes: a note an admin has
-- rewritten is theirs and is left alone.
UPDATE payment_providers
SET operational_note = 'Transfer to a Dyaspor account with a reference that veritas.et checks; an admin decides the rest.',
    updated_at = now()
WHERE provider_key = 'BANK_TRANSFER'
  AND operational_note = 'Transfer to a Diasporum account with a reference that veritas.et checks; an admin decides the rest.';

UPDATE payment_providers
SET operational_note = 'Marketplace seller payouts paid by finance staff outside Dyaspor (bank or mobile money); '
        'each payout is marked paid or failed in the finance console.',
    updated_at = now()
WHERE provider_key = 'MANUAL_PAYOUT'
  AND operational_note = 'Marketplace seller payouts paid by finance staff outside Diasporum (bank or mobile money); '
        'each payout is marked paid or failed in the finance console.';

-- ---------------------------------------------------------------- schema comments

COMMENT ON TABLE payment_provider_accounts IS
    'Dyaspor''s own merchant/platform accounts with providers. merchant_country = the legal entity''s country. secret_reference names the config key / secret-manager entry; the secret itself is never stored here.';
COMMENT ON COLUMN payment_providers.adapter_status IS
    'Whether Dyaspor code implements this provider. Routes to NOT_IMPLEMENTED providers are never offered.';
