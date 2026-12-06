package com.diasporum.backend.translation.internal.infrastructure.provider;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Against a local stub server only; real Google endpoints are never called. */
class GoogleTranslateProviderTest {

    private static final String OK = "{\"data\":{\"translations\":[{"
            + "\"translatedText\":\"Hello\",\"detectedSourceLanguage\":\"am\"}]}}";

    @Test
    void sendsPlainTextFormatAndReturnsDetectedLanguage() throws Exception {
        try (var server = new StubProviderServer().reply(200, OK)) {
            var provider = new GoogleTranslateProvider("k&=1", server.base());
            String text = "**bold** [label](https://x.test/a?b=1&c=2) #tag @user\n- item\n> quote";

            var result = provider.translate(text, "en");

            assertEquals("Hello", result.translatedText());
            assertEquals("am", result.detectedSourceLanguage());
            var body = server.lastJson();
            // format=text: no HTML escaping of the response, '<' in a post is not markup.
            assertEquals("text", body.get("format"));
            assertEquals("en", body.get("target"));
            assertEquals(List.of(text), body.get("q"));
            assertFalse(body.containsKey("source"));
            // The key is URL-encoded in the query string.
            assertTrue(server.lastPath.get().contains("key=k%26%3D1"));
        }
    }

    @Test
    void textWithEntityLikeContentIsReturnedVerbatim() throws Exception {
        // With format=text the provider does not escape; we must not unescape.
        String reply = "{\"data\":{\"translations\":[{\"translatedText\":"
                + "\"Tom &amp; Jerry <b>\",\"detectedSourceLanguage\":\"en\"}]}}";
        try (var server = new StubProviderServer().reply(200, reply)) {
            var result = new GoogleTranslateProvider("k", server.base())
                    .translate("x", "am");
            assertEquals("Tom &amp; Jerry <b>", result.translatedText());
        }
    }

    @Test
    void configuredNeedsAKey() {
        assertFalse(new GoogleTranslateProvider(" ", "http://x").configured());
        assertFalse(new GoogleTranslateProvider(null, "http://x").configured());
        assertTrue(new GoogleTranslateProvider("k", "http://x").configured());
    }

    @Test
    void emptyTranslationListIsBadGateway() throws Exception {
        try (var server = new StubProviderServer()
                .reply(200, "{\"data\":{\"translations\":[]}}")) {
            var e = assertThrows(ResponseStatusException.class,
                    () -> new GoogleTranslateProvider("k", server.base())
                            .translate("x", "en"));
            assertEquals(HttpStatus.BAD_GATEWAY, e.getStatusCode());
        }
    }

    @Test
    void providerErrorsMapToSafeCodesWithoutLeakingTheBody() throws Exception {
        String leak = "{\"error\":{\"message\":\"API key not valid: k-SECRET\"}}";
        assertFailure(429, leak, HttpStatus.SERVICE_UNAVAILABLE, "TRANSLATION_BUSY");
        assertFailure(403, leak, HttpStatus.SERVICE_UNAVAILABLE, "TRANSLATION_UNAVAILABLE");
        assertFailure(401, leak, HttpStatus.SERVICE_UNAVAILABLE, "TRANSLATION_UNAVAILABLE");
        assertFailure(400, leak, HttpStatus.BAD_GATEWAY, "TRANSLATION_FAILED");
        assertFailure(500, leak, HttpStatus.BAD_GATEWAY, "TRANSLATION_FAILED");
        assertFailure(503, leak, HttpStatus.BAD_GATEWAY, "TRANSLATION_FAILED");
    }

    @Test
    void connectionRefusedIsBadGateway() {
        var e = assertThrows(ResponseStatusException.class,
                () -> new GoogleTranslateProvider("k", "http://127.0.0.1:1")
                        .translate("x", "en"));
        assertEquals(HttpStatus.BAD_GATEWAY, e.getStatusCode());
        assertEquals("TRANSLATION_FAILED", e.getReason());
    }

    private static void assertFailure(int status, String body,
            HttpStatus expected, String code) throws Exception {
        try (var server = new StubProviderServer().reply(status, body)) {
            var e = assertThrows(ResponseStatusException.class,
                    () -> new GoogleTranslateProvider("k-SECRET", server.base())
                            .translate("x", "en"));
            assertEquals(expected, e.getStatusCode());
            assertEquals(code, e.getReason());
            assertFalse(String.valueOf(e.getMessage()).contains("SECRET"));
        }
    }
}
