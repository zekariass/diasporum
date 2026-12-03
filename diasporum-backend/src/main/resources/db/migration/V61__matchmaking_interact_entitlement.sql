-- Launch default for dating interactions.
--
-- billing_features seeds MATCHMAKING_INTERACT but no plan entitlement was ever
-- seeded for it, and BillingService denies unconfigured personal features, so
-- every swipe billed to the personal quota (DEFAULT/PRIMARY community, or a
-- dating community the member selected without joining) failed with
-- FEATURE_NOT_ENTITLED. Extended-community likes were unaffected because
-- EXTENDED_MATCHMAKING_LIKE has an unconfiguredFree feature_access_rules row.
-- Enable the feature, unlimited, on all personal plans; administrators can
-- introduce per-plan quotas later by setting quantity_limit.
INSERT INTO billing_plan_entitlements(plan_id, feature_id, enabled,
        quantity_limit, reset_period, config)
SELECT p.id, f.id, true, NULL, 'MONTH',
       jsonb_build_object('note',
           'Launch default: matchmaking interactions are unlimited on personal plans; set quantity_limit to introduce a quota.')
FROM billing_plans p
CROSS JOIN billing_features f
WHERE p.account_type = 'PERSONAL'
  AND f.feature_key = 'MATCHMAKING_INTERACT'
ON CONFLICT(plan_id, feature_id) DO NOTHING;
