package com.diasporum.backend.translation.internal.application;

/**
 * Translation limits and wiring facts.
 *
 * @param maxChars       longest source text sent to a paid provider; longer
 *                       text is refused with 400 TEXT_TOO_LONG
 *                       ({@code diasporum.translation.max-chars})
 * @param providerSetting raw {@code diasporum.translation.provider} value, only
 *                       used to warn about an unknown or unusable setting
 */
public record TranslationSettings(int maxChars, String providerSetting) {

    public static final int DEFAULT_MAX_CHARS = 5000;

    public TranslationSettings {
        if (maxChars <= 0) {
            maxChars = DEFAULT_MAX_CHARS;
        }
        providerSetting = providerSetting == null ? "" : providerSetting.trim();
    }

    public static TranslationSettings defaults() {
        return new TranslationSettings(DEFAULT_MAX_CHARS, "");
    }
}
