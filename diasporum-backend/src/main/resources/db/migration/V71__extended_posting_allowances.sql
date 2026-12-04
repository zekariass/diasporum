-- V71: Default posting allowances for premium members in non-default communities
-- (owner decision Q4, 2026-12-04).
--
-- Posting outside the default community requires an active premium subscription
-- (V65) and is then limited by the plan's allowance for EXTENDED_FEED_POST_PUBLISH
-- (posts, polls, help posts) and EXTENDED_REEL_PUBLISH (reels). The feature's
-- quota_scope is PER_TARGET, so each allowance applies per community per period.
-- These are starting values only: administrators change quantity, reset period or
-- scope in billing configuration without a release. Existing rows are left alone.

INSERT INTO billing_plan_entitlements(plan_id, feature_id, enabled, quantity_limit, reset_period)
SELECT p.id, f.id, true, v.quantity, 'MONTH'
FROM (VALUES ('SILVER','EXTENDED_FEED_POST_PUBLISH',30),
             ('SILVER','EXTENDED_REEL_PUBLISH',10),
             ('GOLD','EXTENDED_FEED_POST_PUBLISH',100),
             ('GOLD','EXTENDED_REEL_PUBLISH',30)) AS v(plan_key, feature_key, quantity)
JOIN billing_plans p ON p.plan_key = v.plan_key
JOIN billing_features f ON f.feature_key = v.feature_key
ON CONFLICT (plan_id, feature_id) DO NOTHING;
