package com.diasporum.backend.security.internal.ratelimit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** Translation calls a paid provider, so the endpoint is throttled per user. */
class TranslationRateLimitRuleTest {

    @Test
    void translationsAreLimitedPerUser() {
        var rule = RateLimitFilter.match(
                new MockHttpServletRequest("POST", "/api/v1/translations"));

        assertNotNull(rule);
        assertEquals("translate", rule.bucket());
        assertEquals(RateLimitFilter.Key.USER, rule.key());
        assertEquals(100, rule.limit());
        assertEquals(Duration.ofHours(1), rule.window());
    }

    @Test
    void otherMethodsAreNotThrottledByTheTranslationRule() {
        assertNull(RateLimitFilter.match(
                new MockHttpServletRequest("GET", "/api/v1/translations")));
    }
}
