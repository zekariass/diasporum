package com.diasporum.backend.translation.internal.application;

import java.time.Clock;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Small in-memory, per-instance cache for results the durable
 * {@code content_translations} table cannot hold: a post already in the target
 * language (CHECK source &lt;&gt; target) and a source language the taxonomy
 * does not know (FK). Without it every request for such a post would pay the
 * provider again. Bounded (LRU) and time-limited; not shared between
 * instances and lost on restart, which only costs one extra provider call.
 *
 * <p>Keys include the source-text hash, so an edit never serves a stale
 * entry; entries are only ever read after the caller passed the visibility
 * check.</p>
 */
final class OutcomeCache {

    /** {@code translatedText} is null for "already in the target language". */
    record Entry(String sourceLanguageCode, String translatedText,
            String provider) {
    }

    private record Stamped(Entry entry, long expiresAtMillis) {
    }

    private final Clock clock;
    private final long ttlMillis;
    private final Map<String, Stamped> map;

    OutcomeCache(Clock clock, Duration ttl, int maxEntries) {
        this.clock = clock;
        this.ttlMillis = ttl.toMillis();
        this.map = new LinkedHashMap<>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Stamped> eldest) {
                return size() > maxEntries;
            }
        };
    }

    synchronized Entry get(String key) {
        Stamped s = map.get(key);
        if (s == null) {
            return null;
        }
        if (s.expiresAtMillis() <= clock.millis()) {
            map.remove(key);
            return null;
        }
        return s.entry();
    }

    synchronized void put(String key, Entry entry) {
        map.put(key, new Stamped(entry, clock.millis() + ttlMillis));
    }
}
