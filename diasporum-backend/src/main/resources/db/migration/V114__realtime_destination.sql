-- =============================================================================
-- Realtime transport moved from Ably to a self-hosted Centrifugo server.
-- The outbox destination for live events becomes transport-neutral:
-- 'REALTIME'. 'ABLY' stays in the enum as the legacy label for the same
-- destination (PostgreSQL cannot drop an enum label in place), and the
-- dispatcher still claims it so rows written by an older instance during a
-- rolling deploy go out.
--
-- A label added by ALTER TYPE ... ADD VALUE cannot be used in the transaction
-- that added it. Flyway runs each migration in its own transaction
-- (spring.flyway.group stays off), so the column default, the trigger
-- functions and the queued rows switch to 'REALTIME' in V115.
-- =============================================================================

ALTER TYPE outbox_destination ADD VALUE IF NOT EXISTS 'REALTIME';
