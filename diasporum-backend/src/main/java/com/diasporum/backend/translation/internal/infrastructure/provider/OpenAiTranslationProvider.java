package com.diasporum.backend.translation.internal.infrastructure.provider;

import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/**
 * OpenAI Chat Completions translation — the model returns a JSON object with
 * the detected source language and the translated text (response_format
 * json_object).
 */
public class OpenAiTranslationProvider implements TranslationProvider {

    private static final String SYSTEM_PROMPT = "You are a translation engine"
            + " for a community social app. Translate the user's text into the"
            + " requested target language. Preserve hashtags (#tag), markdown"
            + " markers, links, @mentions, emojis and line breaks exactly."
            + " Reply with a JSON object only: {\"source_language\":\"<ISO"
            + " 639-1 code of the source text>\",\"translated_text\":\"<the"
            + " translation>\"}.";

    private final String apiKey;
    private final String apiBase;
    private final String model;

    public OpenAiTranslationProvider(String apiKey, String apiBase,
            String model) {
        this.apiKey = apiKey;
        this.apiBase = apiBase == null ? "" : apiBase.replaceAll("/+$", "");
        this.model = model;
    }

    @Override
    public String name() {
        return "openai";
    }

    @Override
    public boolean configured() {
        return apiKey != null && !apiKey.isBlank();
    }

    @Override
    public ProviderResult translate(String text, String targetLanguageCode) {
        var res = TranslationHttp.postJson(apiBase + "/v1/chat/completions",
                Map.of("Authorization", "Bearer " + apiKey),
                Map.of("model", model,
                        "temperature", 0,
                        "response_format", Map.of("type", "json_object"),
                        "messages", List.of(
                                Map.of("role", "system",
                                        "content", SYSTEM_PROMPT),
                                Map.of("role", "user",
                                        "content", "Target language: "
                                                + targetLanguageCode
                                                + "\n\n" + text))));
        var choices = TranslationHttp.arr(res.get("choices"));
        if (choices.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "TRANSLATION_FAILED");
        }
        var message = TranslationHttp.cast(
                TranslationHttp.cast(choices.get(0)).get("message"));
        var content = TranslationHttp.parse(
                TranslationHttp.str(message.get("content")));
        String translated = TranslationHttp.str(content.get("translated_text"));
        String source = TranslationHttp.str(content.get("source_language"));
        return new ProviderResult(translated, source,
                TranslationHttp.str(res.get("id")), null);
    }
}
