-- Dating "Not for now": a member can put a discovery candidate aside without
-- passing on them.
--
--   * A deferral is the viewer's private note that they want to see the
--     candidate again later. It is neither a swipe nor history: it costs no
--     quota, the candidate never learns about it, and rewind does not touch it.
--   * Discovery shows every candidate without a deferral first, then the
--     deferred ones, oldest deferral first. Deferring again moves the candidate
--     to the back (deferred_at = now()).
--   * A LIKE or PASS on the candidate deletes the deferral; the decision
--     replaces it. Every other discovery exclusion (blocks, swipes, matches,
--     eligibility, compatibility) still applies to deferred candidates.
--   * Rows go with either profile (FK cascade) and with the viewer's or the
--     candidate's dating-data erasure (matchmaking_erase_profile_data below).

CREATE TABLE matchmaking_deferrals (
    viewer_user_id uuid NOT NULL REFERENCES matchmaking_profiles(user_id) ON DELETE CASCADE,
    target_user_id uuid NOT NULL REFERENCES matchmaking_profiles(user_id) ON DELETE CASCADE,
    deferred_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT matchmaking_deferrals_pkey PRIMARY KEY (viewer_user_id, target_user_id),
    CONSTRAINT matchmaking_deferrals_not_self CHECK (viewer_user_id <> target_user_id)
);

COMMENT ON TABLE matchmaking_deferrals IS
    'Dating candidates a viewer put aside with "Not for now". Discovery shows them after every candidate without a deferral, ordered by deferred_at. A LIKE or PASS deletes the row.';

-- Cascading deletes and erasure look rows up by the candidate.
CREATE INDEX matchmaking_deferrals_target_idx ON matchmaking_deferrals(target_user_id);

-- V99's erasure, plus deferrals in both directions.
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
        willing_to_relocate=NULL, anonymous_alias='Diasporum member', bio=NULL,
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
