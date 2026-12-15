-- Dating redesign: platform avatars, nicknames, two-level photo reveal, videos and
-- a separate chat thread per match.
--
--   * Every dating profile has a platform avatar (matchmaking_avatars). It is what
--     other members see until photos are revealed, so a photo is no longer needed
--     to activate a profile.
--   * photos_public is the public level: photos and videos are shown to everyone
--     who can see the profile. It replaces blur_photos_until_match; blurred
--     renditions are no longer served.
--   * matchmaking_photo_reveals is the match level: one member asks, the other
--     accepts, and both see each other's photos. locked_until is fixed when the
--     reveal is accepted, so changing the configured lock never shortens or
--     extends one that already started.
--   * show_real_name replaces hide_name_until_match. Matching no longer reveals
--     the name: the nickname (anonymous_alias) stays until the member opts in.
--   * bio and show_city belong to the dating profile, so that a nickname is not
--     undone by text copied from the member's named community profile.
--   * A match gets its own conversation (context type MATCHMAKING_MATCH). It used
--     to reuse the pair's personal thread, which names both members.

-- ---------------------------------------------------------------- avatars
CREATE TABLE matchmaking_avatars (
    avatar_key  text PRIMARY KEY CHECK (avatar_key ~ '^[a-z0-9-]{1,40}$'),
    label       text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
    gender_key  text REFERENCES matchmaking_genders(gender_key) ON DELETE RESTRICT,
    sort_order  integer NOT NULL DEFAULT 0,
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE matchmaking_avatars IS
    'Platform avatars for dating profiles. Artwork: classpath matchmaking/avatars/{avatar_key}.png. Deactivate rather than delete; profiles keep the key.';

INSERT INTO matchmaking_avatars(avatar_key,label,gender_key,sort_order) VALUES
    ('shawl','White shawl','FEMALE',1),
    ('afro','Afro and hoops','FEMALE',2),
    ('hijab-teal','Teal hijab','FEMALE',3),
    ('braids','Beaded braids','FEMALE',4),
    ('long-hair','Long dark hair','FEMALE',5),
    ('headwrap','Orange headwrap','FEMALE',6),
    ('bob-glasses','Bob and glasses','FEMALE',7),
    ('curls','Auburn curls','FEMALE',8),
    ('bun','Cornrows and bun','FEMALE',9),
    ('hijab-rose','Rose hijab','FEMALE',10),
    ('curls-glasses','Curls and glasses','FEMALE',11),
    ('straight-hair','Light brown hair','FEMALE',12),
    ('fade','Short fade','MALE',13),
    ('twists','Short twists','MALE',14),
    ('beard','Dark beard','MALE',15),
    ('cap-woven','Woven cap and beard','MALE',16),
    ('locs','Locs','MALE',17),
    ('turban','Orange turban','MALE',18),
    ('fade-glasses','Fade and glasses','MALE',19),
    ('side-part','Brown side part','MALE',20),
    ('bald-beard','Bald with beard','MALE',21),
    ('short-curls','Short curls','MALE',22),
    ('cap-red','Red cap','MALE',23),
    ('silver','Silver hair and glasses','MALE',24);

-- A stable starting avatar for members who have not chosen one.
CREATE FUNCTION matchmaking_default_avatar(p_user_id uuid, p_gender_key text) RETURNS text
    LANGUAGE sql STABLE
    AS $$
    SELECT a.avatar_key FROM matchmaking_avatars a
     WHERE a.is_active
     ORDER BY (a.gender_key IS NOT DISTINCT FROM p_gender_key) DESC,
              (a.gender_key IS NULL) DESC,
              md5(p_user_id::text || a.avatar_key), a.avatar_key
     LIMIT 1;
$$;

-- ---------------------------------------------------------------- profile columns
ALTER TABLE matchmaking_profiles
    ADD COLUMN avatar_key     text REFERENCES matchmaking_avatars(avatar_key) ON DELETE RESTRICT,
    ADD COLUMN bio            text CHECK (bio IS NULL OR length(bio) <= 500),
    ADD COLUMN photos_public  boolean NOT NULL DEFAULT false,
    ADD COLUMN show_real_name boolean NOT NULL DEFAULT false,
    ADD COLUMN show_city      boolean NOT NULL DEFAULT true;

-- Carry over what each member already shows. Triggers stay off so this neither
-- re-validates old rows nor changes updated_at.
ALTER TABLE matchmaking_profiles DISABLE TRIGGER USER;
UPDATE matchmaking_profiles mp SET
    avatar_key     = matchmaking_default_avatar(mp.user_id, mp.gender_key),
    photos_public  = NOT mp.blur_photos_until_match AND EXISTS (
                         SELECT 1 FROM matchmaking_profile_photos pp WHERE pp.user_id = mp.user_id),
    show_real_name = NOT mp.hide_name_until_match,
    bio            = CASE WHEN mp.status <> 'DELETED' THEN
                         (SELECT NULLIF(left(trim(p.bio), 500), '') FROM profiles p WHERE p.id = mp.user_id) END,
    show_city      = COALESCE((SELECT ups.show_city FROM user_privacy_settings ups
                                WHERE ups.user_id = mp.user_id), false);
ALTER TABLE matchmaking_profiles ENABLE TRIGGER USER;

ALTER TABLE matchmaking_profiles
    ALTER COLUMN avatar_key SET NOT NULL,
    DROP COLUMN blur_photos_until_match,
    DROP COLUMN hide_name_until_match;

COMMENT ON COLUMN matchmaking_profiles.anonymous_alias IS 'Nickname shown everywhere in dating unless show_real_name is on.';
COMMENT ON COLUMN matchmaking_profiles.photos_public IS 'Public reveal: photos and videos are visible to everyone who can see the profile.';

CREATE OR REPLACE FUNCTION validate_matchmaking_profile() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE v_owner uuid; v_address_visibility address_visibility;
BEGIN
    IF NEW.avatar_key IS NULL THEN
        NEW.avatar_key := matchmaking_default_avatar(NEW.user_id, NEW.gender_key);
    END IF;
    IF NEW.status='ACTIVE' AND NOT matchmaking_account_is_adult(NEW.user_id) THEN
        RAISE EXCEPTION 'Matchmaking requires an active account, confirmed date of birth and age 18+' USING ERRCODE='23514';
    END IF;
    IF NEW.status='ACTIVE' AND NEW.gender_key NOT IN ('MALE','FEMALE') THEN
        RAISE EXCEPTION 'Matchmaking gender must be MALE or FEMALE' USING ERRCODE='23514';
    END IF;
    IF NEW.status='ACTIVE' AND NOT EXISTS (SELECT 1 FROM matchmaking_preferences pref WHERE pref.user_id=NEW.user_id) THEN
        RAISE EXCEPTION 'Matchmaking preferences must be configured before profile activation' USING ERRCODE='23514';
    END IF;
    IF NEW.address_id IS NOT NULL THEN
        SELECT visibility,owner_user_id INTO v_address_visibility,v_owner FROM addresses WHERE id=NEW.address_id;
        IF v_address_visibility IS DISTINCT FROM 'PRIVATE' OR v_owner IS DISTINCT FROM NEW.user_id THEN
            RAISE EXCEPTION 'Matchmaking location must be a private address owned by this user' USING ERRCODE='23514';
        END IF;
    END IF;
    IF EXISTS (
        SELECT 1 FROM matchmaking_preferences pref
        JOIN user_privacy_settings ups ON ups.user_id=pref.user_id
        WHERE pref.user_id=NEW.user_id AND pref.max_distance_km IS NOT NULL
          AND ups.allow_matchmaking_discovery=true
    ) AND NOT EXISTS (SELECT 1 FROM user_discovery_locations dl WHERE dl.user_id=NEW.user_id) THEN
        RAISE EXCEPTION 'A profile using distance-based matchmaking requires an opted-in approximate discovery location' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------- videos
ALTER TABLE media_objects DROP CONSTRAINT media_objects_purpose_check;
ALTER TABLE media_objects ADD CONSTRAINT media_objects_purpose_check CHECK (purpose IN (
    'AVATAR','FEED_IMAGE','FEED_VIDEO','FEED_AUDIO','BUSINESS','EVENT','JOB',
    'MATCHMAKING_PROFILE_PHOTO','MATCHMAKING_PROFILE_BLURRED','MATCHMAKING_PROFILE_VIDEO',
    'CHAT_ATTACHMENT','SPARE_BAG_LISTING','SPARE_BAG_SENDER','SPARE_BAG_TRAVELLER','SHOP','PRODUCT',
    'AD_CREATIVE','TICKET','MODERATION_EVIDENCE','DOCUMENT','OTHER','PROPERTY','VEHICLE',
    'SERVICE_REQUEST','MESSAGE_AUDIO','MESSAGE_IMAGE','MESSAGE_DOCUMENT'));

ALTER TABLE matchmaking_profile_photos
    ADD COLUMN media_kind text NOT NULL DEFAULT 'PHOTO' CHECK (media_kind IN ('PHOTO','VIDEO')),
    ADD CONSTRAINT ck_matchmaking_profile_photos_primary_is_photo
        CHECK (NOT is_primary OR media_kind = 'PHOTO');

CREATE OR REPLACE FUNCTION validate_matchmaking_profile_photo() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE v_owner uuid; v_purpose text;
BEGIN
    SELECT owner_user_id,purpose INTO v_owner,v_purpose FROM media_objects WHERE id=NEW.media_id;
    IF v_owner IS DISTINCT FROM NEW.user_id
       OR v_purpose IS DISTINCT FROM 'MATCHMAKING_PROFILE_' || NEW.media_kind THEN
        RAISE EXCEPTION 'Matchmaking profile media must be owned by the user and match its kind' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION matchmaking_photo_promote_primary() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF OLD.is_primary THEN
        UPDATE matchmaking_profile_photos SET is_primary=true
        WHERE id = (SELECT id FROM matchmaking_profile_photos
                    WHERE user_id=OLD.user_id AND media_kind='PHOTO'
                    ORDER BY sort_order, created_at LIMIT 1);
    END IF;
    RETURN OLD;
END;
$$;

-- ---------------------------------------------------------------- match-level reveal
CREATE TABLE matchmaking_photo_reveals (
    match_id      uuid PRIMARY KEY REFERENCES matchmaking_matches(id) ON DELETE CASCADE,
    status        text NOT NULL CHECK (status IN ('REQUESTED','ACCEPTED','DECLINED','CANCELLED','HIDDEN')),
    requested_by  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    requested_at  timestamptz NOT NULL DEFAULT now(),
    responded_at  timestamptz,
    locked_until  timestamptz,
    hidden_by     uuid REFERENCES users(id) ON DELETE SET NULL,
    hidden_at     timestamptz,
    -- The member who must wait before asking again (after a decline or a hide).
    cooldown_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    cooldown_until   timestamptz,
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_matchmaking_photo_reveals_accepted
        CHECK (status <> 'ACCEPTED' OR (responded_at IS NOT NULL AND locked_until IS NOT NULL))
);
COMMENT ON TABLE matchmaking_photo_reveals IS
    'Match-level photo reveal, one row per match. ACCEPTED shows both members each other''s photos while the match is MATCHED; neither can hide before locked_until.';

-- Only used at runtime, so adding them here keeps this migration transactional.
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'MATCHMAKING_REVEAL_REQUEST';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'MATCHMAKING_REVEAL_ACCEPTED';

-- ---------------------------------------------------------------- erasure
CREATE OR REPLACE FUNCTION matchmaking_erase_profile_data(p_user_id uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
    -- Current decisions in both directions (likes received are stale once the
    -- profile is gone) and the member's own decision history.
    DELETE FROM matchmaking_swipes WHERE swiper_user_id=p_user_id OR target_user_id=p_user_id;
    DELETE FROM matchmaking_swipe_history WHERE swiper_user_id=p_user_id;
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

-- ---------------------------------------------------------------- one thread per match
ALTER TABLE direct_conversations DROP CONSTRAINT ck_direct_conversations_context_type_v10_15;
ALTER TABLE direct_conversations ADD CONSTRAINT ck_direct_conversations_context_type_v10_15 CHECK (context_type IN (
    'GENERAL','PROPERTY_LISTING','VEHICLE_LISTING','BUSINESS_PROFILE','EVENT','JOB_LISTING',
    'SPARE_BAG_CONTACT','SERVICE_REQUEST','COMMUNITY_HELP_POST','SHOP','SHOP_PRODUCT','SHOP_ORDER',
    'SPARE_BAG_SENDER_REQUEST','SPARE_BAG_TRAVELLER_JOURNEY','AD_CAMPAIGN','MATCHMAKING_MATCH'));

COMMENT ON COLUMN direct_conversations.context_type IS 'GENERAL, PROPERTY_LISTING, VEHICLE_LISTING, BUSINESS_PROFILE, EVENT, JOB_LISTING, SPARE_BAG_CONTACT, SERVICE_REQUEST, COMMUNITY_HELP_POST, SHOP, SHOP_PRODUCT, SHOP_ORDER or MATCHMAKING_MATCH. A match has its own thread (context_id = matchmaking_match_id), apart from any personal thread of the same two members.';

CREATE OR REPLACE FUNCTION close_chat_for_match() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW.status<>'MATCHED' THEN
        UPDATE direct_conversations SET status='CLOSED',updated_at=now()
          WHERE matchmaking_match_id=NEW.id AND status<>'CLOSED';
    END IF;
    RETURN NEW;
END;
$$;

-- A personal thread older than its match stays personal and keeps its history.
UPDATE direct_conversations dc SET matchmaking_match_id=NULL
  FROM matchmaking_matches m
 WHERE m.id=dc.matchmaking_match_id AND dc.created_at < m.matched_at;

-- Threads that the match created become dating threads. The context is immutable
-- in normal use, so only its guard is lifted, for this statement alone.
ALTER TABLE direct_conversations DISABLE TRIGGER trg_direct_conversation_pair_immutable;
UPDATE direct_conversations SET context_type='MATCHMAKING_MATCH', context_id=matchmaking_match_id
 WHERE matchmaking_match_id IS NOT NULL;
ALTER TABLE direct_conversations ENABLE TRIGGER trg_direct_conversation_pair_immutable;

-- Live matches left without a thread get a new one.
INSERT INTO direct_conversations(participant_a_id,participant_b_id,context_type,context_id,
                                 matchmaking_match_id,status,created_by)
SELECT m.user_a_id, m.user_b_id, 'MATCHMAKING_MATCH', m.id, m.id, 'ACCEPTED', m.user_a_id
  FROM matchmaking_matches m
 WHERE m.status='MATCHED' AND matchmaking_chat_is_accessible(m.id)
   AND NOT EXISTS (SELECT 1 FROM direct_conversations dc WHERE dc.matchmaking_match_id=m.id);
