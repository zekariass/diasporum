-- =============================================================================
-- V56: Business messaging identity — staff attribution preference and the
-- send-time role snapshot used for audit and optional customer-facing
-- attribution ("Reply by Daniel · Customer Support").
--
-- Identity model recap (already enforced by earlier migrations):
--   direct_conversations.participant_{a,b}_business_account_id — business side
--   direct_messages.sender_business_account_id                 — message sent AS
--   direct_messages.sender_id                                  — ACTUAL actor
-- This migration adds the send-time role snapshot plus the account-level
-- preference controlling whether the actor is ever shown to the counterparty.
-- =============================================================================

-- Customer-facing staff attribution. When false (default) the counterparty only
-- ever sees the business identity; when true the API may disclose the acting
-- member's display name and role as supporting attribution. Internal audit
-- (sender_id) is recorded either way.
ALTER TABLE business_accounts
    ADD COLUMN show_staff_identity boolean NOT NULL DEFAULT false;

-- The member role held at send time. Nullable for pre-V56 rows or when the
-- membership row has since been removed — live membership is never required to
-- READ history. A non-null role always implies a business sender.
ALTER TABLE direct_messages
    ADD COLUMN sender_business_role_key text
    CHECK (sender_business_role_key IS NULL OR sender_business_role_key IN
           ('OWNER','ADMINISTRATOR','EDITOR','LISTING_MANAGER','BILLING_MANAGER'));
ALTER TABLE direct_messages
    ADD CONSTRAINT ck_direct_messages_role_implies_business
    CHECK (sender_business_role_key IS NULL OR sender_business_account_id IS NOT NULL);

-- Backfill from the membership row where it still exists.
UPDATE direct_messages m
   SET sender_business_role_key = (
       SELECT mem.role_key FROM business_account_members mem
        WHERE mem.business_account_id = m.sender_business_account_id
          AND mem.user_id = m.sender_id)
 WHERE m.sender_business_account_id IS NOT NULL;

-- Staff-activity audit queries ("which member sent what for account X").
CREATE INDEX ix_direct_messages_business_actor
    ON direct_messages(sender_business_account_id, sender_id, created_at DESC)
    WHERE sender_business_account_id IS NOT NULL;

COMMENT ON COLUMN business_accounts.show_staff_identity IS
    'When true, messaging may disclose the acting member (name + role) to the counterparty. The actual actor is always recorded internally regardless.';
COMMENT ON COLUMN direct_messages.sender_business_role_key IS
    'Role the acting member held at send time; snapshot for audit and optional staff attribution. Never updated.';
