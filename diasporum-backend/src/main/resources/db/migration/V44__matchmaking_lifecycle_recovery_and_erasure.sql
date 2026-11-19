-- V44: Matchmaking lifecycle integrity — reversible system suspensions and
-- real erasure when a member deletes their dating profile.
--
-- Fixes two design defects of the dating module (V1/V12/V23/V26):
--
-- 1. System-initiated suspensions were terminal. When age eligibility or the
--    account status changed (incl. V23's forced age re-confirmation cohort),
--    the profile became SUSPENDED and every live match CLOSED — attributed to
--    the member themselves (closed_by = user). Nothing ever restored them: the
--    member stayed locked out after re-confirming age / reactivation, and the
--    pair could never match again (one match row per pair).
--    → Record WHY a profile is suspended / a match was closed by the system,
--      and restore both automatically once the member is eligible again
--      (profile → PAUSED so the member chooses when to reappear; matches →
--      MATCHED with their chat reopened, unless the pair is blocked or either
--      side is otherwise restricted). Moderation suspensions never auto-restore.
--
-- 2. "Delete my dating profile" only flipped status to DELETED. Religion,
--    marital status, children, lifestyle, private location, photos,
--    preferences and swipe behaviour were all retained indefinitely, and the
--    member could never create a profile again.
--    → matchmaking_erase_profile_data(): scrubs the profile to a minimal
--      tombstone (kept only so matches/history/reports stay referentially
--      intact and verification rejections/moderation suspensions can't be
--      bypassed by delete-and-recreate) and removes photos, preferences and
--      the member's own swipe behaviour. Media blobs are deleted by the
--      application through MediaApi; already-deleted profiles are backfilled
--      here (media rows flagged DELETED + storage DELETE_OBJECT jobs).

-- ---------------------------------------------------------------------------
-- 1. Suspension / system-closure provenance
-- ---------------------------------------------------------------------------
ALTER TABLE matchmaking_profiles
    ADD COLUMN IF NOT EXISTS suspension_reason text
        CHECK (suspension_reason IS NULL
               OR suspension_reason IN ('ELIGIBILITY','ACCOUNT','MODERATION'));

ALTER TABLE matchmaking_matches
    ADD COLUMN IF NOT EXISTS system_close_reason text
        CHECK (system_close_reason IS NULL
               OR system_close_reason IN ('ELIGIBILITY','ACCOUNT'));

-- Backfill (metadata only — bypass the profile integrity trigger, whose
-- activation/location checks are unrelated to this provenance column).
-- No application path sets SUSPENDED, so existing rows came from the two
-- system triggers.
ALTER TABLE matchmaking_profiles DISABLE TRIGGER trg_matchmaking_profile_integrity;
UPDATE matchmaking_profiles mp
   SET suspension_reason = CASE
         WHEN EXISTS (SELECT 1 FROM users u WHERE u.id=mp.user_id
                      AND (u.account_status<>'ACTIVE' OR u.deleted_at IS NOT NULL))
         THEN 'ACCOUNT' ELSE 'ELIGIBILITY' END
 WHERE mp.status='SUSPENDED' AND mp.suspension_reason IS NULL;
ALTER TABLE matchmaking_profiles ENABLE TRIGGER trg_matchmaking_profile_integrity;

ALTER TABLE matchmaking_profiles
    ADD CONSTRAINT ck_matchmaking_profiles_suspension_reason
    CHECK ((status='SUSPENDED') = (suspension_reason IS NOT NULL));

-- System closures were recorded with the member as closed_by; they were not
-- the member's decision.
UPDATE matchmaking_matches
   SET system_close_reason = CASE close_reason
         WHEN 'Profile eligibility changed' THEN 'ELIGIBILITY'
         ELSE 'ACCOUNT' END,
       closed_by = NULL,
       updated_at = now()
 WHERE status='CLOSED'
   AND close_reason IN ('Profile eligibility changed','Account status changed')
   AND system_close_reason IS NULL;

-- A system closure is never on a live match. (A later block may still move a
-- system-closed match to BLOCKED; restore only considers CLOSED rows.)
ALTER TABLE matchmaking_matches
    ADD CONSTRAINT ck_matchmaking_matches_system_close
    CHECK (system_close_reason IS NULL OR status<>'MATCHED');

COMMENT ON COLUMN matchmaking_profiles.suspension_reason IS
    'Why the profile is SUSPENDED (required iff status=SUSPENDED). ELIGIBILITY/ACCOUNT are system suspensions restored to PAUSED automatically once matchmaking_account_is_adult() holds again; MODERATION is never auto-restored.';
COMMENT ON COLUMN matchmaking_matches.system_close_reason IS
    'Set when the system (not a participant) closed the match because a participant became ineligible (ELIGIBILITY) or inactive (ACCOUNT). Such matches are restored to MATCHED when both sides are eligible again. closed_by is NULL for system closures.';

-- ---------------------------------------------------------------------------
-- 2. Suspend / restore helpers shared by the profile and account triggers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION matchmaking_system_suspend(p_user_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    UPDATE matchmaking_profiles
       SET status='SUSPENDED', suspension_reason=p_reason, updated_at=now()
     WHERE user_id=p_user_id AND status='ACTIVE';
    -- The close_chat_for_match trigger (V23) closes the linked conversations.
    UPDATE matchmaking_matches
       SET status='CLOSED', closed_at=now(), closed_by=NULL,
           close_reason=CASE p_reason WHEN 'ELIGIBILITY' THEN 'Profile eligibility changed'
                                      ELSE 'Account status changed' END,
           system_close_reason=p_reason, updated_at=now()
     WHERE status='MATCHED' AND (user_a_id=p_user_id OR user_b_id=p_user_id);
END;
$$;

-- Restores system suspensions/closures once the member is an eligible adult
-- again. Never raises: identity flows (age confirmation, reactivation) must
-- not fail because a dating profile cannot be restored right now.
CREATE OR REPLACE FUNCTION matchmaking_system_restore(p_user_id uuid)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_reopened uuid[];
BEGIN
    IF NOT matchmaking_account_is_adult(p_user_id) THEN
        RETURN;
    END IF;
    BEGIN
        -- PAUSED, not ACTIVE: the member decides when to reappear in discovery.
        UPDATE matchmaking_profiles
           SET status='PAUSED', suspension_reason=NULL, updated_at=now()
         WHERE user_id=p_user_id AND status='SUSPENDED'
           AND suspension_reason IN ('ELIGIBILITY','ACCOUNT');
    EXCEPTION WHEN check_violation THEN
        RETURN; -- profile cannot be restored yet; matches stay closed
    END;

    -- Reopen matches the system closed, for pairs where neither side is still
    -- restricted and nobody blocked the other in the meantime. Two statements:
    -- the chat re-open guard (V23) must see the match as MATCHED.
    WITH restorable AS (
        SELECT m.id
          FROM matchmaking_matches m
          JOIN matchmaking_profiles a ON a.user_id=m.user_a_id
          JOIN matchmaking_profiles b ON b.user_id=m.user_b_id
         WHERE m.status='CLOSED' AND m.system_close_reason IS NOT NULL
           AND (m.user_a_id=p_user_id OR m.user_b_id=p_user_id)
           AND a.status NOT IN ('SUSPENDED','DELETED')
           AND b.status NOT IN ('SUSPENDED','DELETED')
           AND a.verification_status NOT IN ('REJECTED','REVOKED')
           AND b.verification_status NOT IN ('REJECTED','REVOKED')
           AND matchmaking_account_is_adult(m.user_a_id)
           AND matchmaking_account_is_adult(m.user_b_id)
           AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE
                 (ub.blocker_user_id=m.user_a_id AND ub.blocked_user_id=m.user_b_id)
              OR (ub.blocker_user_id=m.user_b_id AND ub.blocked_user_id=m.user_a_id))
    ), reopened AS (
        UPDATE matchmaking_matches m
           SET status='MATCHED', closed_at=NULL, closed_by=NULL, close_reason=NULL,
               system_close_reason=NULL, updated_at=now()
          FROM restorable r
         WHERE m.id=r.id AND m.status='CLOSED'
        RETURNING m.id
    )
    SELECT array_agg(id) INTO v_reopened FROM reopened;

    IF v_reopened IS NOT NULL THEN
        UPDATE direct_conversations
           SET status='ACCEPTED', updated_at=now()
         WHERE matchmaking_match_id = ANY(v_reopened) AND status='CLOSED';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION suspend_ineligible_matchmaking_profile()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.date_of_birth IS NULL OR NEW.date_of_birth > (CURRENT_DATE - INTERVAL '18 years')::date
       OR NEW.age_eligibility_confirmed_at IS NULL THEN
        PERFORM matchmaking_system_suspend(NEW.id, 'ELIGIBILITY');
    ELSE
        PERFORM matchmaking_system_restore(NEW.id);
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION suspend_matchmaking_for_inactive_account()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.account_status<>'ACTIVE' OR NEW.deleted_at IS NOT NULL THEN
        PERFORM matchmaking_system_suspend(NEW.id, 'ACCOUNT');
    ELSE
        PERFORM matchmaking_system_restore(NEW.id);
    END IF;
    RETURN NEW;
END;
$$;

-- Members who are already eligible again (e.g. re-confirmed after V23) get
-- their profile and system-closed matches back now.
DO $$
DECLARE r record;
BEGIN
    FOR r IN SELECT DISTINCT user_id FROM (
                 SELECT user_id FROM matchmaking_profiles
                  WHERE status='SUSPENDED' AND suspension_reason IN ('ELIGIBILITY','ACCOUNT')
                 UNION
                 SELECT unnest(ARRAY[user_a_id,user_b_id]) FROM matchmaking_matches
                  WHERE system_close_reason IS NOT NULL) s
    LOOP
        PERFORM matchmaking_system_restore(r.user_id);
    END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Erasure on "delete my dating profile"
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION matchmaking_erase_profile_data(p_user_id uuid)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    -- Current decisions in both directions (likes received are stale once the
    -- profile is gone) and the member's own decision history.
    DELETE FROM matchmaking_swipes WHERE swiper_user_id=p_user_id OR target_user_id=p_user_id;
    DELETE FROM matchmaking_swipe_history WHERE swiper_user_id=p_user_id;
    DELETE FROM matchmaking_profile_photos WHERE user_id=p_user_id;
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
        willing_to_relocate=NULL, anonymous_alias='Diasporum member',
        blur_photos_until_match=true, hide_name_until_match=true,
        matchmaking_visibility='OWN_COMMUNITY', activated_at=NULL, last_active_at=NULL,
        status=CASE WHEN suspension_reason='MODERATION' THEN status
                    ELSE 'DELETED'::matchmaking_profile_status END,
        suspension_reason=CASE WHEN suspension_reason='MODERATION'
                               THEN suspension_reason END,
        updated_at=now()
    WHERE user_id=p_user_id;
END;
$$;

COMMENT ON FUNCTION matchmaking_erase_profile_data(uuid) IS
    'Erases a member''s dating data on profile deletion, leaving a minimal tombstone row. The caller closes live matches and deletes the member''s matchmaking media through MediaApi.';

-- Backfill: profiles already "deleted" still hold all their data.
INSERT INTO media_processing_jobs(media_id, operation_key)
SELECT m.id, 'DELETE_OBJECT'
  FROM media_objects m
  JOIN matchmaking_profiles mp ON mp.user_id=m.owner_user_id AND mp.status='DELETED'
 WHERE m.purpose IN ('MATCHMAKING_PROFILE_PHOTO','MATCHMAKING_PROFILE_BLURRED')
   AND m.status<>'DELETED'
ON CONFLICT DO NOTHING;
UPDATE media_objects m SET status='DELETED', deleted_at=now()
  FROM matchmaking_profiles mp
 WHERE mp.user_id=m.owner_user_id AND mp.status='DELETED'
   AND m.purpose IN ('MATCHMAKING_PROFILE_PHOTO','MATCHMAKING_PROFILE_BLURRED')
   AND m.status<>'DELETED';
DO $$
DECLARE r record;
BEGIN
    FOR r IN SELECT user_id FROM matchmaking_profiles WHERE status='DELETED' LOOP
        PERFORM matchmaking_erase_profile_data(r.user_id);
    END LOOP;
END;
$$;
