-- =============================================================================
-- Live events are written for the 'REALTIME' destination (added in V114).
-- The three trigger functions below are their V1 definitions unchanged
-- except for the destination label; CREATE OR REPLACE keeps their triggers
-- and comments. Rows still waiting under the legacy 'ABLY' label move over;
-- delivered rows keep their history.
-- =============================================================================

ALTER TABLE outbox_events ALTER COLUMN destination SET DEFAULT 'REALTIME';

CREATE OR REPLACE FUNCTION enqueue_service_response_notification()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_customer_user_id uuid;
BEGIN
    IF TG_OP='INSERT' AND NEW.status='SENT' THEN
        SELECT customer_user_id INTO v_customer_user_id FROM service_requests WHERE id=NEW.service_request_id;
        IF v_customer_user_id IS NULL THEN RAISE EXCEPTION 'Service response request does not exist' USING ERRCODE='23503'; END IF;
        INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,destination,destination_key,payload,event_dedupe_key)
        VALUES('SERVICE_REQUEST_RESPONSE',NEW.id,'SERVICE_RESPONSE_CREATED','REALTIME',
          'user:'||v_customer_user_id::text||':notifications',
          jsonb_build_object('responseId',NEW.id,'serviceRequestId',NEW.service_request_id,
            'serviceProviderId',NEW.service_provider_id,'responseType',NEW.response_type,'createdAt',NEW.created_at),
          'service-response-created:'||NEW.id::text)
        ON CONFLICT(event_dedupe_key) DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enqueue_voice_room_comment_event()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_room_id uuid;
BEGIN
    SELECT room_id INTO v_room_id FROM voice_room_sessions WHERE id=NEW.session_id;
    IF v_room_id IS NULL THEN RAISE EXCEPTION 'Voice comment session does not exist' USING ERRCODE='23503'; END IF;
    INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,destination,destination_key,payload,event_dedupe_key)
    VALUES('VOICE_ROOM_MESSAGE',NEW.id,'VOICE_ROOM_COMMENT_CREATED','REALTIME',
      'voice-room:'||v_room_id::text||':session:'||NEW.session_id::text,
      jsonb_build_object('messageId',NEW.id,'roomId',v_room_id,'sessionId',NEW.session_id,'senderId',NEW.sender_id,'body',NEW.body,'createdAt',NEW.created_at),
      'voice-room-comment-created:'||NEW.id::text)
    ON CONFLICT(event_dedupe_key) DO NOTHING;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION purge_voice_room_comments_on_session_end()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_room_id uuid;
BEGIN
    IF NEW.status IN ('ENDED','EXPIRED') AND OLD.status IS DISTINCT FROM NEW.status THEN
       SELECT room_id INTO v_room_id FROM voice_room_sessions WHERE id=NEW.id;
       DELETE FROM voice_room_messages WHERE session_id=NEW.id;
       -- Discard comment events that have not yet been delivered; clients clear any cached feed on the clear event.
       DELETE FROM outbox_events WHERE aggregate_type='VOICE_ROOM_MESSAGE' AND published_at IS NULL
         AND payload->>'sessionId'=NEW.id::text;
       INSERT INTO outbox_events(aggregate_type,aggregate_id,event_type,destination,destination_key,payload,event_dedupe_key)
       VALUES('VOICE_ROOM_SESSION',NEW.id,'VOICE_ROOM_COMMENTS_CLEARED','REALTIME',
         'voice-room:'||v_room_id::text||':session:'||NEW.id::text,
         jsonb_build_object('roomId',v_room_id,'sessionId',NEW.id,'cleared',true,'endedAt',COALESCE(NEW.ended_at,now())),
         'voice-room-comments-cleared:'||NEW.id::text)
       ON CONFLICT(event_dedupe_key) DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$;

UPDATE outbox_events SET destination='REALTIME'
WHERE destination='ABLY' AND published_at IS NULL;
