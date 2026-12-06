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
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.transaction.annotation.Transactional;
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
        return service(providers, new TranslationSettings(5000, "openai"));
    }

    private TranslationService service(List<TranslationProvider> providers,
            TranslationSettings settings) {
        return new TranslationService(repository, feed, taxonomy, providers,
                settings);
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

    // ---- provider call must not run inside a transaction -----------------

    @Test
    void translateIsNotTransactional() throws Exception {
        // A transaction around translate() would hold a pooled DB connection
        // for the whole (up to 30 s) provider call.
        assertTrue(TranslationService.class
                .getAnnotation(Transactional.class) == null);
        for (var m : TranslationService.class.getDeclaredMethods()) {
            assertTrue(m.getAnnotation(Transactional.class) == null,
                    m.getName() + " must not be @Transactional");
        }
    }

    // ---- cost guards ------------------------------------------------------

    @Test
    void textOverTheCapIsRefusedWithoutCallingTheProvider() {
        viewablePost("x".repeat(101));
        var provider = stubProvider("am", "y");

        var e = assertThrows(ResponseStatusException.class,
                () -> service(List.of(provider), new TranslationSettings(100, "openai"))
                        .translate(VIEWER, "FEED_POST", POST_ID, "body", "en"));

        assertEquals(HttpStatus.BAD_REQUEST, e.getStatusCode());
        assertEquals("TEXT_TOO_LONG", e.getReason());
        verify(provider, never()).translate(anyString(), anyString());
    }

    @Test
    void textExactlyAtTheCapIsTranslated() {
        viewablePost("x".repeat(100));
        var provider = stubProvider("am", "y");

        var view = service(List.of(provider), new TranslationSettings(100, "openai"))
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        assertEquals("y", view.translatedText());
    }

    @Test
    void alreadyCachedLongPostStillServes() {
        viewablePost("x".repeat(500));
        var provider = stubProvider("am", "y");
        when(repository.find("FEED_POST", POST_ID, "body", "en"))
                .thenReturn(Optional.of(new ContentTranslationRepository
                        .CachedTranslation("am", "cached", "google",
                                sha256("x".repeat(500)), null)));

        var view = service(List.of(provider), new TranslationSettings(100, "openai"))
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        assertTrue(view.cached());
    }

    @Test
    void sameLanguagePostIsPaidForOnlyOnce() {
        viewablePost("Already english");
        var provider = stubProvider("en", "Already english");
        var service = service(List.of(provider));

        var first = service.translate(VIEWER, "FEED_POST", POST_ID, "body", "en");
        var second = service.translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        assertEquals("Already english", first.translatedText());
        assertEquals("Already english", second.translatedText());
        assertEquals("en", second.sourceLanguageCode());
        verify(provider, org.mockito.Mockito.times(1))
                .translate(anyString(), anyString());
    }

    @Test
    void unknownSourceLanguagePostIsPaidForOnlyOnce() {
        viewablePost("???");
        var provider = stubProvider("xx", "!!!");
        when(taxonomy.isLanguageActive("xx")).thenReturn(false);
        var service = service(List.of(provider));

        service.translate(VIEWER, "FEED_POST", POST_ID, "body", "en");
        var second = service.translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        assertEquals("!!!", second.translatedText());
        assertTrue(second.cached());
        verify(provider, org.mockito.Mockito.times(1))
                .translate(anyString(), anyString());
    }

    @Test
    void editedPostIsNotServedFromTheInMemoryResult() {
        viewablePost("Already english");
        var provider = stubProvider("en", "Already english");
        var service = service(List.of(provider));
        service.translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        viewablePost("Edited, still english");
        service.translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        verify(provider, org.mockito.Mockito.times(2))
                .translate(anyString(), anyString());
    }

    @Test
    void concurrentIdenticalMissesShareOneProviderCall() throws Exception {
        viewablePost("Selam");
        var calls = new AtomicInteger();
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var provider = mock(TranslationProvider.class);
        when(provider.configured()).thenReturn(true);
        when(provider.name()).thenReturn("google");
        when(provider.translate(anyString(), anyString())).thenAnswer(inv -> {
            calls.incrementAndGet();
            entered.countDown();
            release.await(10, TimeUnit.SECONDS);
            return new TranslationProvider.ProviderResult("Hello", "am", "r", null);
        });
        var service = service(List.of(provider));

        var pool = Executors.newFixedThreadPool(2);
        try {
            var a = pool.submit(() -> service.translate(VIEWER, "FEED_POST",
                    POST_ID, "body", "en"));
            assertTrue(entered.await(10, TimeUnit.SECONDS));
            var b = pool.submit(() -> service.translate(VIEWER, "FEED_POST",
                    POST_ID, "body", "en"));
            Thread.sleep(300); // let b reach the in-flight map
            release.countDown();
            assertEquals("Hello", a.get(10, TimeUnit.SECONDS).translatedText());
            assertEquals("Hello", b.get(10, TimeUnit.SECONDS).translatedText());
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
        assertEquals(1, calls.get());
        verify(repository, org.mockito.Mockito.times(1)).upsert(anyString(),
                any(), anyString(), anyString(), anyString(), anyString(),
                anyString(), any(), anyString(), any());
    }

    @Test
    void providerFailureReachesTheCallerAndIsNotRemembered() {
        viewablePost("Selam");
        var provider = mock(TranslationProvider.class);
        when(provider.configured()).thenReturn(true);
        when(provider.name()).thenReturn("google");
        when(provider.translate(anyString(), anyString()))
                .thenThrow(new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                        "TRANSLATION_FAILED"))
                .thenReturn(new TranslationProvider.ProviderResult("Hello", "am",
                        null, null));
        var service = service(List.of(provider));

        var e = assertThrows(ResponseStatusException.class, () -> service
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en"));
        assertEquals(HttpStatus.BAD_GATEWAY, e.getStatusCode());
        // The next request retries instead of replaying the failure.
        assertEquals("Hello", service
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en")
                .translatedText());
    }

    @Test
    void cacheWriteFailureStillServesThePaidTranslation() {
        viewablePost("Selam");
        var provider = stubProvider("am", "Hello");
        org.mockito.Mockito.doThrow(new DataAccessResourceFailureException("db"))
                .when(repository).upsert(anyString(), any(), anyString(),
                        anyString(), anyString(), anyString(), anyString(),
                        any(), anyString(), any());
        var service = service(List.of(provider));

        assertEquals("Hello", service
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en")
                .translatedText());
        assertTrue(service.translate(VIEWER, "FEED_POST", POST_ID, "body", "en")
                .cached());
        verify(provider, org.mockito.Mockito.times(1))
                .translate(anyString(), anyString());
    }

    // ---- authorization ----------------------------------------------------

    @Test
    void cachedTranslationIsNeverReadForAViewerWhoCannotSeeThePost() {
        when(taxonomy.isLanguageActive("en")).thenReturn(true);
        when(feed.canView(VIEWER, POST_ID)).thenReturn(false);
        when(repository.find("FEED_POST", POST_ID, "body", "en"))
                .thenReturn(Optional.of(new ContentTranslationRepository
                        .CachedTranslation("am", "secret", "google",
                                sha256("Selam"), null)));

        var e = assertThrows(ResponseStatusException.class,
                () -> service(List.of(stubProvider("am", "x")))
                        .translate(VIEWER, "FEED_POST", POST_ID, "body", "en"));

        assertEquals("POST_NOT_FOUND", e.getReason());
        verify(repository, never()).find(anyString(), any(), anyString(),
                anyString());
    }

    @Test
    void inMemoryResultIsNotServedAfterTheViewerLosesAccess() {
        viewablePost("Already english");
        var service = service(List.of(stubProvider("en", "Already english")));
        service.translate(VIEWER, "FEED_POST", POST_ID, "body", "en");

        when(feed.canView(VIEWER, POST_ID)).thenReturn(false); // e.g. blocked since
        var e = assertThrows(ResponseStatusException.class, () -> service
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en"));
        assertEquals("POST_NOT_FOUND", e.getReason());
    }

    // ---- fields and language codes ---------------------------------------

    @Test
    void titleFieldTranslatesTheTitleNotTheBody() {
        when(feed.canView(VIEWER, POST_ID)).thenReturn(true);
        when(feed.post(POST_ID)).thenReturn(Optional.of(new FeedApi.PostView(
                POST_ID, UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
                "GENERAL", "PUBLISHED", "COMMUNITY", "Selam title", "the body",
                Instant.now())));
        when(taxonomy.isLanguageActive(anyString())).thenReturn(true);
        var provider = stubProvider("am", "Hello title");

        var view = service(List.of(provider))
                .translate(VIEWER, "FEED_POST", POST_ID, "title", "en");

        assertEquals("Hello title", view.translatedText());
        verify(provider).translate("Selam title", "en");
    }

    @Test
    void blankTitleIsNothingToTranslate() {
        viewablePost("body only"); // title is null
        var e = assertThrows(ResponseStatusException.class,
                () -> service(List.of(stubProvider("am", "x")))
                        .translate(VIEWER, "FEED_POST", POST_ID, "title", "en"));
        assertEquals("NOTHING_TO_TRANSLATE", e.getReason());
    }

    @Test
    void regionalTargetCodesResolveToTheTaxonomyCode() {
        viewablePost("Ola");
        var provider = stubProvider("pt", "x");
        for (String requested : List.of("pt-BR", "PT_br", " pt ")) {
            var view = service(List.of(provider))
                    .translate(VIEWER, "FEED_POST", POST_ID, "body", requested);
            assertEquals("pt", view.targetLanguageCode());
        }
        verify(taxonomy, org.mockito.Mockito.atLeastOnce())
                .isLanguageActive("pt");
    }

    @Test
    void languageCodeNormalisation() {
        assertEquals("tl", TranslationService.normalizeLanguage("fil"));
        assertEquals("zh", TranslationService.normalizeLanguage("zh-CN"));
        assertEquals("zh", TranslationService.normalizeLanguage("zh_TW"));
        assertEquals("pt", TranslationService.normalizeLanguage("pt-BR"));
        assertEquals("he", TranslationService.normalizeLanguage("iw"));
        assertEquals("id", TranslationService.normalizeLanguage("in"));
        assertEquals("no", TranslationService.normalizeLanguage("no"));
        assertEquals(null, TranslationService.normalizeLanguage(" "));
        assertEquals(null, TranslationService.normalizeLanguage(null));
    }

    @Test
    void hebrewDetectedAsIwIsStoredAsHe() {
        viewablePost("Shalom");
        var provider = stubProvider("iw", "Hello");
        var view = service(List.of(provider))
                .translate(VIEWER, "FEED_POST", POST_ID, "body", "en");
        assertEquals("he", view.sourceLanguageCode());
    }

    @Test
    void turkishDefaultLocaleDoesNotBreakFieldMatching() {
        Locale previous = Locale.getDefault();
        Locale.setDefault(Locale.forLanguageTag("tr-TR"));
        try {
            when(feed.canView(VIEWER, POST_ID)).thenReturn(true);
            when(feed.post(POST_ID)).thenReturn(Optional.of(new FeedApi.PostView(
                    POST_ID, UUID.randomUUID(), UUID.randomUUID(),
                    UUID.randomUUID(), "GENERAL", "PUBLISHED", "COMMUNITY",
                    "Baslik", "Govde", Instant.now())));
            when(taxonomy.isLanguageActive(anyString())).thenReturn(true);
            var view = service(List.of(stubProvider("tr", "Title")))
                    .translate(VIEWER, "feed_post", POST_ID, "TITLE", "EN");
            assertEquals("title", view.fieldName());
            assertEquals("FEED_POST", view.contentType());
        } finally {
            Locale.setDefault(previous);
        }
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
