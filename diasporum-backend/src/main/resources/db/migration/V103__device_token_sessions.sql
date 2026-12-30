-- A push token follows the session that registered it: once that session is
-- signed out, revoked or expired, the phone stops receiving pushes even if the
-- app never managed to unregister the token. NULL = registered without a known
-- session.
ALTER TABLE device_tokens
    ADD COLUMN session_id uuid REFERENCES user_sessions(id) ON DELETE CASCADE;

CREATE INDEX ix_device_tokens_session ON device_tokens(session_id)
    WHERE session_id IS NOT NULL;
