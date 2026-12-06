package com.diasporum.backend.translation.internal.application;

import com.diasporum.backend.feed.FeedApi;
import com.diasporum.backend.taxonomy.TaxonomyApi;
import com.diasporum.backend.translation.TranslationApi;
import com.diasporum.backend.translation.internal.infrastructure.persistence.ContentTranslationRepository;
import com.diasporum.backend.translation.internal.infrastructure.provider.TranslationProvider;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * On-demand translation orchestration: resolve source text through the owning
 * module's public API (which enforces who may see the post), serve the durable
 * {@code content_translations} cache when the source hash still matches,
 * otherwise call the configured provider and upsert the row.
 *
 * <p><b>No transaction on purpose.</b> The provider call can take up to 30 s;
 * wrapping it in a transaction would pin a pooled DB connection for that long.
 * Every repository call here is a single statement that commits on its own, so
 * the flow is read, then provider call without a connection, then one short
 * write.</p>
 *
 * <p>Supported content today: {@code FEED_POST} fields {@code body}/{@code title}.
 * Additional content types plug in by extending {@link #sourceText} — the
 * cache table already accepts them (V31 CHECK constraint).
 */
@Service
public class TranslationService implements TranslationApi {

    private static final Logger log = LoggerFactory.getLogger(TranslationService.class);

    private static final Set<String> CONTENT_TYPES = Set.of("FEED_POST");
    private static final Set<String> FEED_POST_FIELDS = Set.of("body", "title");
    /** Retired ISO 639 codes some providers still emit, mapped to the current ones. */
    private static final Map<String, String> LANGUAGE_ALIASES = Map.of(
            "fil", "tl", // Google returns 'fil' for Filipino; the taxonomy seeds Tagalog as 'tl'
            "iw", "he",
            "in", "id",
            "ji", "yi",
            "jw", "jv",
            "mo", "ro");
    private static final Set<String> KNOWN_PROVIDERS = Set.of("google", "openai");

    private final ContentTranslationRepository repository;
    private final FeedApi feed;
    private final TaxonomyApi taxonomy;
    private final TranslationProvider provider; // null when none configured
    private final TranslationSettings settings;
    private final OutcomeCache outcomes;
    /** Identical concurrent misses share one provider call. */
    private final ConcurrentMap<String, CompletableFuture<OutcomeCache.Entry>> inFlight =
            new ConcurrentHashMap<>();

    @Autowired
    public TranslationService(ContentTranslationRepository repository,
            FeedApi feed, TaxonomyApi taxonomy,
            List<TranslationProvider> providers, TranslationSettings settings) {
        this(repository, feed, taxonomy, providers, settings, Clock.systemUTC());
    }

    TranslationService(ContentTranslationRepository repository,
            FeedApi feed, TaxonomyApi taxonomy,
            List<TranslationProvider> providers, TranslationSettings settings,
            Clock clock) {
        this.repository = repository;
        this.feed = feed;
        this.taxonomy = taxonomy;
        this.settings = settings;
        this.provider = providers.stream()
                .filter(TranslationProvider::configured)
                .findFirst()
                .orElse(null);
        this.outcomes = new OutcomeCache(clock, Duration.ofHours(24), 500);
        warnIfMisconfigured();
    }

    private void warnIfMisconfigured() {
        String setting = settings.providerSetting().toLowerCase(Locale.ROOT);
        if (provider != null) {
            log.info("Translation enabled with provider '{}' (max {} chars)",
                    provider.name(), settings.maxChars());
        } else if (setting.isEmpty() || "none".equals(setting)) {
            log.info("Translation disabled: no provider configured");
        } else if (!KNOWN_PROVIDERS.contains(setting)) {
            log.warn("Translation disabled: unknown diasporum.translation.provider"
                    + " '{}' (expected google or openai)", setting);
        } else {
            log.warn("Translation disabled: provider '{}' has no API key", setting);
        }
    }

    @Override
    public boolean available() {
        return provider != null;
    }

    @Override
    public TranslationView translate(UUID viewerId, String contentType,
            UUID contentId, String fieldName, String targetLanguageCode) {
        String type = contentType == null
                ? "" : contentType.trim().toUpperCase(Locale.ROOT);
        if (!CONTENT_TYPES.contains(type)) {
            throw bad("CONTENT_TYPE_UNSUPPORTED");
        }
        String field = fieldName == null || fieldName.isBlank()
                ? "body" : fieldName.trim().toLowerCase(Locale.ROOT);
        if (!FEED_POST_FIELDS.contains(field)) {
            throw bad("FIELD_UNSUPPORTED");
        }
        // 'pt-BR' / 'zh_CN' / 'iw' resolve to the taxonomy's base codes.
        String target = normalizeLanguage(targetLanguageCode);
        if (target == null || !taxonomy.isLanguageActive(target)) {
            throw bad("LANGUAGE_NOT_SUPPORTED");
        }

        // Visibility is decided before any cache is consulted, so a cached
        // translation can never reach a viewer who cannot see the post.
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

        String key = type + '|' + contentId + '|' + field + '|' + target + '|' + hash;
        var memo = outcomes.get(key);
        if (memo != null) {
            return view(type, contentId, field, target, text, memo, true);
        }

        TranslationProvider p = provider;
        if (p == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "TRANSLATION_UNAVAILABLE");
        }
        // Cost guard: a paid provider is never sent more than max-chars.
        if (text.length() > settings.maxChars()) {
            throw bad("TEXT_TOO_LONG");
        }
        var entry = singleFlight(key, () -> translateAndStore(p, type, contentId,
                field, target, text, hash, key));
        return view(type, contentId, field, target, text, entry, false);
    }

    private static TranslationView view(String type, UUID contentId, String field,
            String target, String originalText, OutcomeCache.Entry e, boolean cached) {
        return new TranslationView(type, contentId, field, e.sourceLanguageCode(),
                target, e.translatedText() == null ? originalText : e.translatedText(),
                e.provider(), cached);
    }

    /** Provider call plus the one short write. Runs without a transaction. */
    private OutcomeCache.Entry translateAndStore(TranslationProvider p,
            String type, UUID contentId, String field, String target,
            String text, String hash, String key) {
        TranslationProvider.ProviderResult result = p.translate(text, target);
        if (result == null || result.translatedText() == null
                || result.translatedText().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "TRANSLATION_FAILED");
        }
        String source = normalizeLanguage(result.detectedSourceLanguage());
        // Already in the target language: serve the original. The table's
        // CHECK(source<>target) cannot hold the row, so remember it in memory.
        if (target.equals(source)) {
            var e = new OutcomeCache.Entry(source, null, p.name());
            outcomes.put(key, e);
            return e;
        }
        var entry = new OutcomeCache.Entry(source, result.translatedText(), p.name());
        // Unknown source code: the languages FK cannot be satisfied, so the row
        // is not persisted; memoise it instead.
        if (source == null || !taxonomy.isLanguageActive(source)) {
            outcomes.put(key, entry);
            return entry;
        }
        try {
            repository.upsert(type, contentId, field, source, target,
                    result.translatedText(), p.name(), result.providerResponseId(),
                    hash, result.confidence());
        } catch (DataAccessException e) {
            // The translation was paid for: serve it and keep it in memory.
            log.warn("Could not persist translation cache row: {}",
                    e.getClass().getSimpleName());
            outcomes.put(key, entry);
        }
        return entry;
    }

    private OutcomeCache.Entry singleFlight(String key,
            java.util.function.Supplier<OutcomeCache.Entry> work) {
        var mine = new CompletableFuture<OutcomeCache.Entry>();
        var existing = inFlight.putIfAbsent(key, mine);
        if (existing != null) {
            try {
                return existing.join();
            } catch (CompletionException e) {
                if (e.getCause() instanceof RuntimeException re) {
                    throw re;
                }
                throw e;
            }
        }
        try {
            var result = work.get();
            mine.complete(result);
            return result;
        } catch (RuntimeException e) {
            mine.completeExceptionally(e);
            throw e;
        } finally {
            inFlight.remove(key, mine);
        }
    }

    private String sourceText(UUID viewerId, String type, UUID contentId,
            String field) {
        // FeedApi.canView: the post exists and is not DELETED, non-PUBLISHED
        // statuses (draft, pending review, hidden, removed) only for the author
        // and community moderators, no block either way, and a community the
        // viewer may read. Anything else is reported as not found.
        if (!feed.canView(viewerId, contentId)) {
            throw notFound("POST_NOT_FOUND");
        }
        var post = feed.post(contentId)
                .orElseThrow(() -> notFound("POST_NOT_FOUND"));
        return "title".equals(field) ? post.title() : post.body();
    }

    /** Provider/request codes → our {@code languages.language_code}: lowercase,
     *  region suffix stripped ({@code pt-BR}, {@code zh_CN}), retired codes
     *  mapped ({@code iw}→{@code he}, {@code fil}→{@code tl}). */
    static String normalizeLanguage(String code) {
        if (code == null) {
            return null;
        }
        String c = code.trim().toLowerCase(Locale.ROOT).replace('_', '-');
        if (c.isEmpty()) {
            return null;
        }
        c = c.split("-", 2)[0];
        return LANGUAGE_ALIASES.getOrDefault(c, c);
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
