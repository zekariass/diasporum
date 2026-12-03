package com.diasporum.backend.translation.internal.application;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.diasporum.backend.feed.FeedApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import com.diasporum.backend.translation.internal.infrastructure.persistence.ContentTranslationRepository;
import com.diasporum.backend.translation.internal.infrastructure.provider.TranslationProvider;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * TranslationService orchestration: cache-hit short-circuit, provider call +
 * durable upsert on miss/stale hash, fail-closed semantics and language-code
 * normalization. JdbcTemplate-free — repository and APIs are stubbed.
 */
class TranslationServiceTest {

    private static final UUID VIEWER = UUID.randomUUID();
    private static final UUID POST_ID = UUID.randomUUID();

    private final ContentTranslationRepository repository =
            mock(ContentTranslationRepository.class);
    private final FeedApi feed = mock(FeedApi.class);
    private final TaxonomyApi taxonomy = mock(TaxonomyApi.class);

    private TranslationService service(List<TranslationProvider> providers) {
        return new TranslationService(repository, feed, taxonomy, providers);
    }

    private TranslationProvider stubProvider(String detectedSource,
            String translated) {
        var p = mock(TranslationProvider.class);
        when(p.configured()).thenReturn(true);
        when(p.name()).thenReturn("google");
        when(p.translate(anyString(), anyString()))
                .thenReturn(new TranslationProvider.ProviderResult(
                        translated, detectedSource, "resp-1", null));
        return p;
    }

    private void viewablePost(String body) {
        when(feed.canView(VIEWER, POST_ID)).thenReturn(true);
        when(feed.post(POST_ID)).thenReturn(Optional.of(new FeedApi.PostView(
                POST_ID, UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                "GENERAL", "PUBLISHED", "COMMUNITY", null, body,
                Instant.now())));
        when(taxonomy.isLanguageActive(anyString())).thenReturn(true);
    }

    @Test
    void cacheHitSkipsProvider() {
        viewablePost("Selam");
        var provider = stubProvider("am", "Hello");
        String hash = sha256("Selam");
        when(repository.find("FEED_POST", POST_ID, "body", "en"))
                .thenReturn(Optional.of(new ContentTranslationRepository
                        .CachedTranslation("am", "Hello", "google", hash, null)));

        var view = service(List.of(provider))
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        assertTrue(view.cached());
        assertEquals("Hello", view.translatedText());
        assertEquals("am", view.sourceLanguageCode());
        verify(provider, never()).translate(anyString(), anyString());
        verify(repository, never()).upsert(anyString(), any(), anyString(),
                anyString(), anyString(), anyString(), anyString(), any(),
                anyString(), any());
    }

    @Test
    void cacheMissTranslatesAndUpserts() {
        viewablePost("Selam");
        var provider = stubProvider("am", "Hello");

        var view = service(List.of(provider))
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        assertFalse(view.cached());
        assertEquals("Hello", view.translatedText());
        assertEquals("am", view.sourceLanguageCode());
        verify(provider).translate("Selam", "en");
        verify(repository).upsert(eq("FEED_POST"), eq(POST_ID), eq("body"),
                eq("am"), eq("en"), eq("Hello"), eq("google"), eq("resp-1"),
                eq(sha256("Selam")), any());
    }

    @Test
    void staleHashRetranslates() {
        viewablePost("Selam v2");
        var provider = stubProvider("am", "Hello v2");
        when(repository.find("FEED_POST", POST_ID, "body", "en"))
                .thenReturn(Optional.of(new ContentTranslationRepository
                        .CachedTranslation("am", "Hello", "google",
                                sha256("Selam"), null)));

        var view = service(List.of(provider))
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        assertFalse(view.cached());
        assertEquals("Hello v2", view.translatedText());
    }

    @Test
    void noProviderFailsClosedUnlessCached() {
        viewablePost("Selam");
        var e = assertThrows(ResponseStatusException.class,
                () -> service(List.of())
                        .translate(VIEWER, "FEED_POST", POST_ID, "body", "en"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, e.getStatusCode());
        assertEquals("TRANSLATION_UNAVAILABLE", e.getReason());
    }

    @Test
    void sourceEqualsTargetServesOriginalUncached() {
        viewablePost("Already english");
        var provider = stubProvider("en", "Already english");

        var view = service(List.of(provider))
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        assertEquals("Already english", view.translatedText());
        assertEquals("en", view.sourceLanguageCode());
        verify(repository, never()).upsert(anyString(), any(), anyString(),
                anyString(), anyString(), anyString(), anyString(), any(),
                anyString(), any());
    }

    @Test
    void unknownDetectedLanguageIsServedButNotCached() {
        viewablePost("???");
        var provider = stubProvider("xx-unknown", "???!"); // normalize → "xx-unknown"→"xx"
        when(taxonomy.isLanguageActive("en")).thenReturn(true);
        when(taxonomy.isLanguageActive("xx")).thenReturn(false);

        var view = service(List.of(provider))
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        assertEquals("???!", view.translatedText());
        assertEquals("xx", view.sourceLanguageCode());
        verify(repository, never()).upsert(anyString(), any(), anyString(),
                anyString(), anyString(), anyString(), anyString(), any(),
                anyString(), anyDouble());
    }

    @Test
    void googleFilipinoAliasMapsToTagalog() {
        viewablePost("Kamusta");
        var provider = stubProvider("fil", "Hello");

        var view = service(List.of(provider))
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        assertEquals("tl", view.sourceLanguageCode());
        verify(repository).upsert(eq("FEED_POST"), eq(POST_ID), eq("body"),
                eq("tl"), eq("en"), eq("Hello"), anyString(), any(),
                anyString(), any());
    }

    @Test
    void unviewablePostIsNotFound() {
        when(taxonomy.isLanguageActive("en")).thenReturn(true);
        when(feed.canView(VIEWER, POST_ID)).thenReturn(false);

        var e = assertThrows(ResponseStatusException.class,
                () -> service(List.of(stubProvider("am", "x")))
                        .translate(VIEWER, "FEED_POST", POST_ID, "body", "en"));
        assertEquals(HttpStatus.NOT_FOUND, e.getStatusCode());
        assertEquals("POST_NOT_FOUND", e.getReason());
    }

    @Test
    void inactiveTargetLanguageRejected() {
        when(taxonomy.isLanguageActive("zz")).thenReturn(false);
        var e = assertThrows(ResponseStatusException.class,
                () -> service(List.of(stubProvider("am", "x")))
                        .translate(VIEWER, "FEED_POST", POST_ID, "body", "zz"));
        assertEquals(HttpStatus.BAD_REQUEST, e.getStatusCode());
        assertEquals("LANGUAGE_NOT_SUPPORTED", e.getReason());
    }

    @Test
    void unsupportedFieldRejected() {
        when(taxonomy.isLanguageActive("en")).thenReturn(true);
        var e = assertThrows(ResponseStatusException.class,
                () -> service(List.of(stubProvider("am", "x")))
                        .translate(VIEWER, "FEED_POST", POST_ID, "meta", "en"));
        assertEquals(HttpStatus.BAD_REQUEST, e.getStatusCode());
        assertEquals("FIELD_UNSUPPORTED", e.getReason());
    }

    @Test
    void emptyBodyRejected() {
        viewablePost("  ");
        var e = assertThrows(ResponseStatusException.class,
                () -> service(List.of(stubProvider("am", "x")))
                        .translate(VIEWER, "FEED_POST", POST_ID, "body", "en"));
        assertEquals(HttpStatus.BAD_REQUEST, e.getStatusCode());
        assertEquals("NOTHING_TO_TRANSLATE", e.getReason());
    }

    private static String sha256(String text) {
        try {
            return java.util.HexFormat.of().formatHex(java.security.MessageDigest
                    .getInstance("SHA-256")
                    .digest(text.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
