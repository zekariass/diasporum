package com.diasporum.backend.security.internal.ratelimit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** The public event pages need no login, so they are limited per client IP. */
class PublicEventsRateLimitRuleTest {

    @Test
    void listAndDetailAreLimitedPerIp() {
        for (String path : new String[]{"/api/v1/public/events",
                "/api/v1/public/events/3f2b0a52-5b0e-4f7e-9d8a-1f0c7c2f9a11"}) {
            var rule = RateLimitFilter.match(
                    new MockHttpServletRequest("GET", path));
            assertNotNull(rule, path);
            assertEquals("public-events", rule.bucket());
            assertEquals(RateLimitFilter.Key.IP, rule.key());
        }
    }

    @Test
    void coverImagesHaveTheirOwnBucket() {
        var rule = RateLimitFilter.match(new MockHttpServletRequest("GET",
                "/api/v1/public/events/3f2b0a52-5b0e-4f7e-9d8a-1f0c7c2f9a11/cover"));
        assertNotNull(rule);
        assertEquals("public-event-cover", rule.bucket());
        assertEquals(RateLimitFilter.Key.IP, rule.key());
    }

    @Test
    void otherMethodsAndPathsAreNotCaught() {
        assertNull(RateLimitFilter.match(
                new MockHttpServletRequest("POST", "/api/v1/public/events")));
        assertNull(RateLimitFilter.match(
                new MockHttpServletRequest("GET", "/api/v1/events")));
    }
}
