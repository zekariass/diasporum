-- V68: Fixed-window request counters for API rate limiting (2026-12 review,
-- findings SEC-P1-2 and DAT-05). No endpoint was throttled: login, password
-- reset, registration, dating discovery and ad events could be called without
-- limit. Counters are short-lived and losing them on a crash only resets the
-- current windows, so the table is UNLOGGED; a job purges old windows.

CREATE UNLOGGED TABLE rate_limit_counters (
    bucket text NOT NULL,
    subject text NOT NULL,
    window_start timestamptz NOT NULL,
    hits integer NOT NULL CHECK (hits > 0),
    PRIMARY KEY (bucket, subject, window_start)
);
CREATE INDEX ix_rate_limit_counters_window ON rate_limit_counters(window_start);
COMMENT ON TABLE rate_limit_counters IS
    'Per-bucket, per-subject (user id or client IP) hit counts for fixed rate-limit windows.';
