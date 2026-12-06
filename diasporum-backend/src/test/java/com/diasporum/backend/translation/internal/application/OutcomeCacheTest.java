package com.diasporum.backend.translation.internal.application;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class OutcomeCacheTest {

    private final AtomicReference<Instant> now =
            new AtomicReference<>(Instant.parse("2026-12-06T00:00:00Z"));
    private final Clock clock = new Clock() {
        @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now.get(); }
    };

    private static OutcomeCache.Entry entry(String text) {
        return new OutcomeCache.Entry("en", text, "google");
    }

    @Test
    void entriesExpireAfterTheTtl() {
        var cache = new OutcomeCache(clock, Duration.ofHours(1), 10);
        cache.put("k", entry("a"));
        now.set(now.get().plusSeconds(3599));
        assertNotNull(cache.get("k"));
        now.set(now.get().plusSeconds(2));
        assertNull(cache.get("k"));
    }

    @Test
    void leastRecentlyUsedEntryIsEvictedAtCapacity() {
        var cache = new OutcomeCache(clock, Duration.ofHours(1), 2);
        cache.put("a", entry("1"));
        cache.put("b", entry("2"));
        cache.get("a"); // a is now most recent
        cache.put("c", entry("3"));
        assertNull(cache.get("b"));
        assertEquals("1", cache.get("a").translatedText());
        assertEquals("3", cache.get("c").translatedText());
    }
}
