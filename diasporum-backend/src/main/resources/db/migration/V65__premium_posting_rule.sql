-- V65: Publishing outside the default community is a premium-subscription right.
--
-- V24 seeded "unconfigured means free" rules for the Extended posting features,
-- which made posting into any joined community free until an administrator
-- configured plan entitlements — and kept it free for FREE-plan users even
-- after a premium plan was configured. Product rule (2026-12 review, finding
-- CF-F-1): posting to a non-default community requires an active paid personal
-- subscription (ACTIVE or TRIALING); there is no per-post or one-time payment.
--
-- The application now enforces this with BillingApi.hasActivePremium() in
-- FeedService.requirePostingRight() and no longer reads these rules for posting.
-- This migration aligns the stored rules with that behaviour so admin tooling
-- does not report the features as free. EXTENDED_MATCHMAKING_LIKE is untouched.

UPDATE feature_access_rules
SET access_type = 'PREMIUM',
    config = config - 'unconfiguredFree',
    updated_at = now()
WHERE feature_key IN ('EXTENDED_FEED_POST_PUBLISH',
                      'EXTENDED_REEL_PUBLISH',
                      'EXTENDED_COMMUNITY_HELP_REQUEST_PUBLISH')
  AND access_type = 'FREE'
  AND COALESCE((config->>'unconfiguredFree')::boolean, false);
