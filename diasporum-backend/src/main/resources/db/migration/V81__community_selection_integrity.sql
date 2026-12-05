-- A deactivated community must not freeze its members: only a selection that is
-- being changed is checked, so they can still switch, leave or move country.
CREATE OR REPLACE FUNCTION validate_user_settings_community_membership()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.default_community_id IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.user_id <> OLD.user_id
            OR NEW.default_community_id IS DISTINCT FROM OLD.default_community_id)
       AND NOT EXISTS (
        SELECT 1 FROM community_memberships cm JOIN communities c ON c.id=cm.community_id
        WHERE cm.user_id=NEW.user_id AND cm.community_id=NEW.default_community_id
          AND cm.status='ACTIVE' AND c.is_active=true
    ) THEN
        RAISE EXCEPTION 'Default community must be an active membership' USING ERRCODE='23514';
    END IF;
    IF NEW.active_community_id IS NOT NULL
       AND (TG_OP = 'INSERT' OR NEW.user_id <> OLD.user_id
            OR NEW.active_community_id IS DISTINCT FROM OLD.active_community_id)
       AND NOT EXISTS (
        SELECT 1 FROM community_memberships cm JOIN communities c ON c.id=cm.community_id
        WHERE cm.user_id=NEW.user_id AND cm.community_id=NEW.active_community_id
          AND cm.status='ACTIVE' AND c.is_active=true
    ) THEN
        RAISE EXCEPTION 'Active community must be an active membership' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION validate_membership_v10_15()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_user_origin uuid;
    v_user_current uuid;
    v_community_origin uuid;
    v_community_destination uuid;
    v_community_active boolean;
BEGIN
    SELECT origin_country_id, current_country_id
      INTO v_user_origin, v_user_current
      FROM profiles WHERE id = NEW.user_id;

    SELECT origin_country_id, destination_country_id, is_active
      INTO v_community_origin, v_community_destination, v_community_active
      FROM communities WHERE id = NEW.community_id;

    IF v_user_origin IS NULL THEN
        RAISE EXCEPTION 'User must have a completed profile to join a community' USING ERRCODE = '23514';
    END IF;
    -- Giving up a home in a community that has since been deactivated is allowed.
    IF NOT COALESCE(v_community_active, false) THEN
        IF NOT (TG_OP = 'UPDATE' AND NEW.membership_type = 'SECONDARY'
                AND NEW.community_id = OLD.community_id) THEN
            RAISE EXCEPTION 'Community must be active' USING ERRCODE = '23514';
        END IF;
    END IF;

    -- PRIMARY membership must match user origin + current country
    IF NEW.membership_type = 'PRIMARY' THEN
        IF v_community_origin <> v_user_origin OR v_community_destination <> v_user_current THEN
            RAISE EXCEPTION 'Primary community must match user origin and current country'
                USING ERRCODE = '23514';
        END IF;
    END IF;

    -- SECONDARY membership: any active community is allowed (entitlement checked by app)
    RETURN NEW;
END;
$$;

-- Members left with no browsing community were sent back to onboarding. Point them
-- at their home, or without one at the community they joined most recently.
UPDATE user_settings s SET
    active_community_id = f.community_id,
    default_community_id = (
        SELECT m.community_id FROM community_memberships m
          JOIN communities c ON c.id = m.community_id
         WHERE m.user_id = s.user_id AND m.status = 'ACTIVE'
           AND m.membership_type = 'PRIMARY' AND c.is_active),
    updated_at = now()
FROM (
    SELECT DISTINCT ON (m.user_id) m.user_id, m.community_id
      FROM community_memberships m JOIN communities c ON c.id = m.community_id
     WHERE m.status = 'ACTIVE' AND c.is_active
     ORDER BY m.user_id, (m.membership_type = 'PRIMARY') DESC, m.joined_at DESC, m.community_id
) f
WHERE s.user_id = f.user_id AND s.active_community_id IS NULL;
