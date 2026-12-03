package com.diasporum.backend.translation.internal.infrastructure.provider;

/**
 * A machine-translation backend (Google Cloud Translate, OpenAI, …). Adapters
 * are plain beans created by {@code TranslationConfig} based on
 * {@code diasporum.translation.provider} — provider SDKs never leak past this
 * package.
 */
public interface TranslationProvider {

    /** Stable key persisted in {@code content_translations.provider}. */
    String name();

    /** True when the adapter has everything it needs to call out (API key). */
    boolean configured();

    /**
     * Translate {@code text} into {@code targetLanguageCode} (ISO 639-1).
     *
     * @throws org.springframework.web.server.ResponseStatusException
     *         BAD_GATEWAY / TRANSLATION_FAILED on provider or parsing errors.
     */
    ProviderResult translate(String text, String targetLanguageCode);

    record ProviderResult(String translatedText, String detectedSourceLanguage,
            String providerResponseId, Double confidence) {
    }
}
