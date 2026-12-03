package com.diasporum.backend.translation.internal.application;

import com.diasporum.backend.feed.FeedApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import com.diasporum.backend.translation.TranslationApi;
import com.diasporum.backend.translation.internal.infrastructure.persistence.ContentTranslationRepository;
import com.diasporum.backend.translation.internal.infrastructure.provider.TranslationProvider;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * On-demand translation orchestration: resolve source text through the owning
 * module's public API, serve the durable {@code content_translations} cache
 * when the source hash still matches, otherwise call the configured provider
 * and upsert the row.
 *
 * <p>Supported content today: {@code FEED_POST} fields {@code body}/{@code title}.
 * Additional content types plug in by extending {@link #sourceText} — the
 * cache table already accepts them (V31 CHECK constraint).
 */
@Service
public class TranslationService implements TranslationApi {

    private static final Set<String> CONTENT_TYPES = Set.of("FEED_POST");
    private static final Set<String> FEED_POST_FIELDS = Set.of("body", "title");

    private final ContentTranslationRepository repository;
    private final FeedApi feed;
    private final TaxonomyApi taxonomy;
    private final TranslationProvider provider; // null when none configured

    public TranslationService(ContentTranslationRepository repository,
            FeedApi feed, TaxonomyApi taxonomy,
            List<TranslationProvider> providers) {
        this.repository = repository;
        this.feed = feed;
        this.taxonomy = taxonomy;
        this.provider = providers.stream()
                .filter(TranslationProvider::configured)
                .findFirst()
                .orElse(null);
    }

    @Override
    public boolean available() {
        return provider != null;
    }

    @Override
    @Transactional
    public TranslationView translate(UUID viewerId, String contentType,
            UUID contentId, String fieldName, String targetLanguageCode) {
        String type = contentType == null ? "" : contentType.trim().toUpperCase();
        if (!CONTENT_TYPES.contains(type)) {
            throw bad("CONTENT_TYPE_UNSUPPORTED");
        }
        String field = fieldName == null || fieldName.isBlank()
                ? "body" : fieldName.trim().toLowerCase();
        if (!FEED_POST_FIELDS.contains(field)) {
            throw bad("FIELD_UNSUPPORTED");
        }
        String target = targetLanguageCode == null
                ? "" : targetLanguageCode.trim().toLowerCase();
        if (!taxonomy.isLanguageActive(target)) {
            throw bad("LANGUAGE_NOT_SUPPORTED");
        }

        String text = sourceText(viewerId, type, contentId, field);
        if (text == null || text.isBlank()) {
            throw bad("NOTHING_TO_TRANSLATE");
        }
        String hash = sha256(text);

        var cached = repository.find(type, contentId, field, target);
        if (cached.isPresent() && hash.equals(cached.get().contentHash())
                && cached.get().fresh()) {
            var c = cached.get();
            return new TranslationView(type, contentId, field,
                    c.sourceLanguageCode(), target, c.translatedText(),
                    c.provider(), true);
        }

        TranslationProvider p = provider;
        if (p == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "TRANSLATION_UNAVAILABLE");
        }
        TranslationProvider.ProviderResult result = p.translate(text, target);
        if (result.translatedText() == null || result.translatedText().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "TRANSLATION_FAILED");
        }

        String source = normalizeLanguage(result.detectedSourceLanguage());
        // Provider detected the post is already in the target language — serve
        // the original; the CHECK(source<>target) row can't be persisted anyway.
        if (target.equals(source)) {
            return new TranslationView(type, contentId, field, source, target,
                    text, p.name(), false);
        }
        // Unknown source code: the languages FK can't be satisfied, so the
        // result is served but deliberately not cached.
        if (source == null || !taxonomy.isLanguageActive(source)) {
            return new TranslationView(type, contentId, field, source, target,
                    result.translatedText(), p.name(), false);
        }
        repository.upsert(type, contentId, field, source, target,
                result.translatedText(), p.name(), result.providerResponseId(),
                hash, result.confidence());
        return new TranslationView(type, contentId, field, source, target,
                result.translatedText(), p.name(), false);
    }

    private String sourceText(UUID viewerId, String type, UUID contentId,
            String field) {
        if (!feed.canView(viewerId, contentId)) {
            throw notFound("POST_NOT_FOUND");
        }
        var post = feed.post(contentId)
                .orElseThrow(() -> notFound("POST_NOT_FOUND"));
        return "title".equals(field) ? post.title() : post.body();
    }

    /** Provider codes → our {@code languages.language_code}: lowercase,
     *  region suffix stripped, known aliases applied. */
    private static String normalizeLanguage(String code) {
        if (code == null) {
            return null;
        }
        String c = code.trim().toLowerCase().replace('_', '-');
        if (c.isEmpty()) {
            return null;
        }
        c = c.split("-", 2)[0];
        // Google returns 'fil' for Filipino; the taxonomy seeds Tagalog as 'tl'.
        return "fil".equals(c) ? "tl" : c;
    }

    private static String sha256(String text) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(text.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static ResponseStatusException bad(String code) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
    }

    private static ResponseStatusException notFound(String code) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, code);
    }
}
