package com.diasporum.backend.translation.internal.config;

import com.diasporum.backend.translation.internal.application.TranslationSettings;
import com.diasporum.backend.translation.internal.infrastructure.provider.GoogleTranslateProvider;
import com.diasporum.backend.translation.internal.infrastructure.provider.OpenAiTranslationProvider;
import com.diasporum.backend.translation.internal.infrastructure.provider.TranslationProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Translation provider wiring — {@code diasporum.translation.provider} picks
 * the adapter ({@code google} | {@code openai} | unset = none). With no
 * provider, cached translations still serve and misses fail closed with
 * 503 TRANSLATION_UNAVAILABLE.
 */
@Configuration
public class TranslationConfig {

    @Bean
    TranslationSettings translationSettings(
            @Value("${diasporum.translation.max-chars:5000}") int maxChars,
            @Value("${diasporum.translation.provider:}") String provider) {
        return new TranslationSettings(maxChars, provider);
    }

    @Bean
    @ConditionalOnProperty(name = "diasporum.translation.provider",
            havingValue = "google")
    TranslationProvider googleTranslateProvider(
            @Value("${diasporum.translation.google.api-key:}") String apiKey,
            @Value("${diasporum.translation.google.api-base:https://translation.googleapis.com}") String apiBase) {
        return new GoogleTranslateProvider(apiKey, apiBase);
    }

    @Bean
    @ConditionalOnProperty(name = "diasporum.translation.provider",
            havingValue = "openai")
    TranslationProvider openAiTranslationProvider(
            @Value("${diasporum.translation.openai.api-key:}") String apiKey,
            @Value("${diasporum.translation.openai.api-base:https://api.openai.com}") String apiBase,
            @Value("${diasporum.translation.openai.model:}") String model) {
        return new OpenAiTranslationProvider(apiKey, apiBase, model);
    }
}
