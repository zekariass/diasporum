package com.diasporum.backend.translation;

import java.util.UUID;

/**
 * Public API of the translation module: on-demand translation of user-facing
 * content fields, cached durably per (content, field, target language) in
 * {@code content_translations}. Never {@code translation.internal.*}.
 */
public interface TranslationApi {

    /** True when a configured translation provider bean exists. */
    boolean available();

    /**
     * Translate one content field into {@code targetLanguageCode} for the
     * given viewer. A cached row is returned when it is fresh and the source
     * text hash still matches; otherwise the configured provider is called and
     * the row upserted.
     *
     * @throws org.springframework.web.server.ResponseStatusException
     *         CONTENT_TYPE_UNSUPPORTED / FIELD_UNSUPPORTED /
     *         LANGUAGE_NOT_SUPPORTED / NOTHING_TO_TRANSLATE / TEXT_TOO_LONG (400),
     *         POST_NOT_FOUND (404), TRANSLATION_UNAVAILABLE / TRANSLATION_BUSY (503),
     *         TRANSLATION_TIMEOUT (504),
     *         TRANSLATION_FAILED (502)
     */
    TranslationView translate(UUID viewerId, String contentType, UUID contentId,
            String fieldName, String targetLanguageCode);

    /** A resolved translation. {@code cached} marks a durable-cache hit;
     *  {@code sourceLanguageCode} may be null when the provider could not
     *  report/detect a language we know (the result is still served, just not
     *  persisted). */
    record TranslationView(String contentType, UUID contentId, String fieldName,
            String sourceLanguageCode, String targetLanguageCode,
            String translatedText, String provider, boolean cached) {
    }
}
