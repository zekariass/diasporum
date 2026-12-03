-- V60: Dating community selection — the member chooses which same-origin
-- communities they date in (multi-select, any origin-matched community —
-- membership is not required).
--
-- Semantics (both directions): the selection decides whose profiles the member
-- sees AND where their own profile is visible — the two directions share the
-- same rule so discovery stays reciprocal. The dating pool of a community is
--   pool(c) = ACTIVE members of c ∪ members who selected c
-- and the viewer sees profiles in any selected community whose pool contains
-- them. An empty selection keeps the pre-V60 behaviour: the viewer's active
-- community only (pool = its ACTIVE members).
--
-- Validation is application-side (community exists, is active and shares the
-- member's origin country) so the table itself stays a plain join row —
-- consistent with matchmaking_preference_religions / _languages. Erasure on
-- profile deletion cascades from matchmaking_preferences automatically.

CREATE TABLE matchmaking_preference_communities (
    user_id uuid NOT NULL REFERENCES matchmaking_preferences(user_id) ON DELETE CASCADE,
    community_id uuid NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(user_id, community_id)
);
CREATE INDEX ix_matchmaking_pref_communities_community
    ON matchmaking_preference_communities(community_id, user_id);

COMMENT ON TABLE matchmaking_preference_communities IS
    'Dating community selection: communities whose members/profiles the owner wants in their discovery pool and where their own profile is visible. Empty = active community only. Rows are validated application-side (active community sharing the owner''s origin); CASCADEs remove them on community delete or preference erasure.';
