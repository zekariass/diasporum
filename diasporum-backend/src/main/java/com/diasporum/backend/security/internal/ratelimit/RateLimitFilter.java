package com.diasporum.backend.security.internal.ratelimit;

import com.diasporum.backend.security.DiasporumUserPrincipal;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.util.AntPathMatcher;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Throttles abuse-prone endpoints (2026-12 review, SEC-P1-2 / DAT-05). Runs after JWT
 * authentication so authenticated routes are limited per user; public routes are limited
 * per client IP. The client IP is {@code request.getRemoteAddr()}: behind a proxy, set
 * {@code server.forward-headers-strategy=framework} so it reflects the forwarded address
 * from the trusted proxy only. Not a Spring bean on purpose, so it is registered once,
 * inside the security chain.
 */
public class RateLimitFilter extends OncePerRequestFilter {

    enum Key { IP, USER }

    record Rule(String bucket, String method, String pattern, int limit, Duration window, Key key) {
    }

    static final List<Rule> RULES = List.of(
            // Credential and account-recovery endpoints: brute force and email bombing.
            new Rule("auth-login", "POST", "/api/v1/auth/login", 10, Duration.ofMinutes(5), Key.IP),
            new Rule("auth-register", "POST", "/api/v1/auth/register", 5, Duration.ofHours(1), Key.IP),
            new Rule("auth-recovery", "POST", "/api/v1/auth/forgot-password", 5, Duration.ofMinutes(15), Key.IP),
            new Rule("auth-recovery", "POST", "/api/v1/auth/resend-verification", 5, Duration.ofMinutes(15), Key.IP),
            new Rule("auth-reset", "POST", "/api/v1/auth/reset-password", 10, Duration.ofMinutes(15), Key.IP),
            new Rule("auth-verify", "POST", "/api/v1/auth/verify-email", 20, Duration.ofMinutes(15), Key.IP),
            new Rule("auth-provider", "POST", "/api/v1/auth/google", 30, Duration.ofMinutes(5), Key.IP),
            new Rule("auth-provider", "POST", "/api/v1/auth/apple", 30, Duration.ofMinutes(5), Key.IP),
            new Rule("auth-refresh", "POST", "/api/v1/auth/refresh", 60, Duration.ofMinutes(5), Key.IP),
            // Dating: scraping the pool and probing profiles.
            new Rule("dating-discover", "GET", "/api/v1/matchmaking/discover", 120, Duration.ofHours(1), Key.USER),
            new Rule("dating-profile", "GET", "/api/v1/matchmaking/profiles/*", 300, Duration.ofHours(1), Key.USER),
            new Rule("dating-swipe", "POST", "/api/v1/matchmaking/swipes", 300, Duration.ofHours(1), Key.USER),
            // Reports create moderation work for people.
            new Rule("reports", "POST", "/api/v1/matchmaking/profiles/*/report", 20, Duration.ofHours(1), Key.USER),
            new Rule("reports", "POST", "/api/v1/matchmaking/matches/*/report", 20, Duration.ofHours(1), Key.USER),
            new Rule("reports", "POST", "/api/v1/feed/posts/*/report", 20, Duration.ofHours(1), Key.USER),
            // Ad events are already deduplicated per serve token; this caps automation.
            new Rule("ad-events", "POST", "/api/v1/ads/impressions", 600, Duration.ofHours(1), Key.USER),
            new Rule("ad-events", "POST", "/api/v1/ads/clicks", 600, Duration.ofHours(1), Key.USER),
            // Profile enumeration.
            new Rule("profile-lookup", "GET", "/api/v1/social/profiles/*", 600, Duration.ofHours(1), Key.USER),
            new Rule("profile-lookup", "GET", "/api/v1/feed/authors", 300, Duration.ofHours(1), Key.USER),
            new Rule("account-deletion", "POST", "/api/v1/me/account-deletion", 5, Duration.ofHours(1), Key.USER),
            // On-demand translation calls a paid provider on every cache miss; the
            // text length is capped separately (diasporum.translation.max-chars).
            new Rule("translate", "POST", "/api/v1/translations", 100, Duration.ofHours(1), Key.USER),
            // Public website event pages: unauthenticated, so limited per client IP. The website's
            // server renders from one address, hence the generous allowance.
            new Rule("public-event-cover", "GET", "/api/v1/public/events/*/cover", 600, Duration.ofMinutes(1), Key.IP),
            new Rule("public-events", "GET", "/api/v1/public/events/**", 300, Duration.ofMinutes(1), Key.IP),
            // Holding inventory: tickets and shop stock (PAY-P2-7; caps on live holds also apply).
            new Rule("inventory-hold", "POST", "/api/v1/events/*/tickets/reserve", 30, Duration.ofHours(1), Key.USER),
            new Rule("inventory-hold", "POST", "/api/v1/ticket-orders", 30, Duration.ofHours(1), Key.USER),
            new Rule("inventory-hold", "POST", "/api/v1/shop/me/checkout/*/place", 30, Duration.ofHours(1), Key.USER));

    private static final AntPathMatcher PATHS = new AntPathMatcher();

    private final RateLimiter limiter;
    private final boolean enabled;

    public RateLimitFilter(RateLimiter limiter, boolean enabled) {
        this.limiter = limiter;
        this.enabled = enabled;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !enabled || match(request) == null;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
            FilterChain chain) throws ServletException, IOException {
        Rule rule = match(request);
        String subject = subject(rule, request);
        RateLimiter.Decision decision = limiter.tryAcquire(rule.bucket(), subject, rule.limit(), rule.window());
        if (decision.allowed()) {
            chain.doFilter(request, response);
            return;
        }
        response.setStatus(429);
        response.setHeader("Retry-After", Long.toString(decision.retryAfterSeconds()));
        response.setContentType("application/json");
        response.getWriter().write("{\"status\":429,\"code\":\"RATE_LIMITED\",\"message\":\"Too many requests\","
                + "\"path\":\"" + request.getRequestURI().replace("\"", "") + "\",\"timestamp\":\""
                + Instant.now() + "\",\"fieldErrors\":{}}");
    }

    static Rule match(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        for (Rule r : RULES) {
            if (r.method().equalsIgnoreCase(request.getMethod()) && PATHS.match(r.pattern(), path)) {
                return r;
            }
        }
        return null;
    }

    private static String subject(Rule rule, HttpServletRequest request) {
        if (rule.key() == Key.USER) {
            Authentication auth = SecurityContextHolder.getContext().getAuthentication();
            if (auth != null && auth.getPrincipal() instanceof DiasporumUserPrincipal p) {
                return "user:" + p.userId();
            }
        }
        return "ip:" + request.getRemoteAddr();
    }
}
