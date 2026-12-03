-- =============================================================================
-- V59: Open polls are always updatable — drop the per-poll vote-change and
-- vote-withdrawal gates from the vote integrity trigger.
--
-- Voting policy is now uniform: while a poll is ACTIVE a voter may switch or
-- withdraw their answer; once it is closed or expired every vote is frozen.
-- The feed_polls.allow_vote_change / allow_vote_withdraw columns are retained
-- (still written by create/update) but no longer enforced anywhere — service
-- layer checks were removed in the same change.
--
-- The function is replaced in full: the only deltas are the removed
-- v_allow_withdraw (DELETE path) and v_allow_change (UPDATE path) checks.
-- =============================================================================

CREATE OR REPLACE FUNCTION validate_feed_poll_vote()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_post_id uuid; v_old_post_id uuid; v_allow_multiple boolean; v_closes_at timestamptz; v_closed_at timestamptz;
    v_option_count integer; v_old_option_id uuid; v_old_user_id uuid;
BEGIN
    IF TG_OP='DELETE' THEN
        -- Cascaded cleanup on poll/option deletion bypasses the closed-poll guard.
        IF pg_trigger_depth()>1 THEN RETURN OLD; END IF;
        SELECT o.post_id,p.closed_at,p.closes_at
          INTO v_post_id,v_closed_at,v_closes_at
          FROM feed_poll_options o JOIN feed_polls p ON p.post_id=o.post_id WHERE o.id=OLD.option_id FOR UPDATE OF p;
        IF v_post_id IS NULL THEN RETURN OLD; END IF;
        IF v_closed_at IS NOT NULL OR (v_closes_at IS NOT NULL AND v_closes_at<=now()) THEN RAISE EXCEPTION 'Poll is closed' USING ERRCODE='23514'; END IF;
        RETURN OLD;
    END IF;
    IF TG_OP='UPDATE' THEN
        v_old_option_id:=OLD.option_id; v_old_user_id:=OLD.user_id;
        SELECT post_id INTO v_old_post_id FROM feed_poll_options WHERE id=OLD.option_id;
        IF v_old_post_id IS DISTINCT FROM (SELECT post_id FROM feed_poll_options WHERE id=NEW.option_id) THEN
            RAISE EXCEPTION 'A vote cannot be moved between polls' USING ERRCODE='23514';
        END IF;
        IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN RAISE EXCEPTION 'A vote cannot be reassigned to another user' USING ERRCODE='23514'; END IF;
    END IF;
    SELECT o.post_id,p.allow_multiple,p.closes_at,p.closed_at
      INTO v_post_id,v_allow_multiple,v_closes_at,v_closed_at
      FROM feed_poll_options o JOIN feed_polls p ON p.post_id=o.post_id WHERE o.id=NEW.option_id FOR UPDATE OF p;
    IF v_post_id IS NULL THEN RAISE EXCEPTION 'Poll option does not exist' USING ERRCODE='23503'; END IF;
    IF v_closed_at IS NOT NULL OR (v_closes_at IS NOT NULL AND v_closes_at<=now()) THEN RAISE EXCEPTION 'Poll is closed' USING ERRCODE='23514'; END IF;
    SELECT count(*) INTO v_option_count FROM feed_poll_options WHERE post_id=v_post_id;
    IF v_option_count<2 THEN RAISE EXCEPTION 'A poll must have at least two options before voting' USING ERRCODE='23514'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(v_post_id::text || ':' || NEW.user_id::text,0));
    IF NOT v_allow_multiple AND EXISTS (
        SELECT 1 FROM feed_poll_votes v JOIN feed_poll_options o ON o.id=v.option_id
        WHERE o.post_id=v_post_id AND v.user_id=NEW.user_id AND NOT (TG_OP='UPDATE' AND v.option_id=v_old_option_id AND v.user_id=v_old_user_id)
    ) THEN RAISE EXCEPTION 'This poll allows one option per user' USING ERRCODE='23505'; END IF;
    RETURN NEW;
END;
$$;
