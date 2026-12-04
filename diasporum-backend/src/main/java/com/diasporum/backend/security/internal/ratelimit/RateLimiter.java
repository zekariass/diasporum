package com.diasporum.backend.security.internal.ratelimit;

import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Fixed-window counter in PostgreSQL. One upsert per limited request; shared by every
 * application instance, so limits hold behind a load balancer without extra
 * infrastructure. A database error fails open: throttling must never take the API down.
 */
@Component
public class RateLimiter {

    private static final Logger log = LoggerFactory.getLogger(RateLimiter.class);

    private final JdbcTemplate jdbc;

    public RateLimiter(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Result of one attempt; {@code retryAfterSeconds} is the time left in the window. */
    public record Decision(boolean allowed, long retryAfterSeconds) {
    }

    public Decision tryAcquire(String bucket, String subject, int limit, Duration window) {
        long seconds = window.toSeconds();
        try {
            return jdbc.queryForObject("WITH w AS (SELECT to_timestamp(floor(extract(epoch FROM now()) / ?) * ?)"
                            + " AS start) INSERT INTO rate_limit_counters(bucket,subject,window_start,hits)"
                            + " SELECT ?,?,w.start,1 FROM w ON CONFLICT (bucket,subject,window_start)"
                            + " DO UPDATE SET hits=rate_limit_counters.hits+1"
                            + " RETURNING hits, ceil(extract(epoch FROM (window_start"
                            + " + make_interval(secs => ?) - now())))::bigint",
                    (rs, i) -> new Decision(rs.getInt(1) <= limit, Math.max(1, rs.getLong(2))),
                    (double) seconds, (double) seconds, bucket, subject, (double) seconds);
        } catch (RuntimeException e) {
            log.warn("Rate limiter unavailable for bucket {}: {}", bucket, e.getMessage());
            return new Decision(true, 0);
        }
    }

    @Scheduled(fixedDelayString = "${diasporum.rate-limit.purge-interval:PT1H}")
    public void purge() {
        jdbc.update("DELETE FROM rate_limit_counters WHERE window_start < now() - interval '1 day'");
    }
}
