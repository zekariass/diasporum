package com.diasporum.backend.translation.internal.infrastructure.provider;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * Google Cloud Translation API v2 (basic) — API-key auth, auto source-language
 * detection when {@code source} is omitted.
 * {@code POST https://translation.googleapis.com/language/translate/v2?key=…}
 */
public class GoogleTranslateProvider implements TranslationProvider {

    private final String apiKey;
    private final String apiBase;

    public GoogleTranslateProvider(String apiKey, String apiBase) {
        this.apiKey = apiKey;
        this.apiBase = apiBase == null ? "" : apiBase.replaceAll("/+$", "");
    }

    @Override
    public String name() {
        return "google";
    }

    @Override
    public boolean configured() {
        return apiKey != null && !apiKey.isBlank();
    }

    /**
     * {@code format=text} is deliberate: post text is plain markdown-lite, not
     * HTML. The v2 default ({@code html}) would HTML-escape the response
     * ({@code &#39;}, {@code &amp;}) and treat {@code <} in a post as markup.
     * Do not add an unescape step: with {@code text} the response is not
     * escaped, so unescaping would corrupt a post that literally contains
     * {@code &amp;}.
     */
    @Override
    public ProviderResult translate(String text, String targetLanguageCode) {
        var res = TranslationHttp.postJson(
                apiBase + "/language/translate/v2?key="
                        + URLEncoder.encode(apiKey, StandardCharsets.UTF_8),
                Map.of(),
                Map.of("q", List.of(text),
                        "target", targetLanguageCode,
                        "format", "text"));
        var translations = TranslationHttp.arr(
                TranslationHttp.cast(res.get("data")).get("translations"));
        if (translations.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "TRANSLATION_FAILED");
        }
        var first = TranslationHttp.cast(translations.get(0));
        return new ProviderResult(
                TranslationHttp.str(first.get("translatedText")),
                TranslationHttp.str(first.get("detectedSourceLanguage")),
                null, null);
    }
}
