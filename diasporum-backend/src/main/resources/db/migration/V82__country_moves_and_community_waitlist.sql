-- A country change that moves the home community is limited to once per waiting
-- period, so nobody can hop between homes to post for free. Support can waive it.
CREATE TABLE community_country_changes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    previous_origin_country_id uuid REFERENCES countries(id) ON DELETE SET NULL,
    previous_current_country_id uuid REFERENCES countries(id) ON DELETE SET NULL,
    origin_country_id uuid REFERENCES countries(id) ON DELETE SET NULL,
    current_country_id uuid REFERENCES countries(id) ON DELETE SET NULL,
    changed_at timestamptz NOT NULL DEFAULT now(),
    waived_at timestamptz,
    waived_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX ix_community_country_changes_user
    ON community_country_changes(user_id, changed_at DESC) WHERE waived_at IS NULL;

-- Members waiting for a community for their pair of countries to open.
CREATE TABLE community_waitlist (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    origin_country_id uuid NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    destination_country_id uuid NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    notified_at timestamptz
);
CREATE INDEX ix_community_waitlist_pending
    ON community_waitlist(origin_country_id, destination_country_id) WHERE notified_at IS NULL;
