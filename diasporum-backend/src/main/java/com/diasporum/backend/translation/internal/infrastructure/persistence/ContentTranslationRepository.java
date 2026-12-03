package com.diasporum.backend.translation.internal.infrastructure.persistence;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** {@code content_translations} (V31) — durable per-content translation cache. */
@Repository
public class ContentTranslationRepository {

    private static final String FIND = "SELECT source_language_code,"
            + " translated_text, provider, content_hash, expires_at"
            + " FROM content_translations"
            + " WHERE content_type=? AND content_id=? AND field_name=?"
            + " AND target_language_code=?";

    /** Arbitrates on ux_content_translations_target — edits re-translate by
     *  writing the new content hash alongside the new text. */
    private static final String UPSERT = "INSERT INTO content_translations("
            + "content_type,content_id,field_name,source_language_code,"
            + "target_language_code,translated_text,provider,provider_response_id,"
            + "content_hash,confidence_score) VALUES(?,?,?,?,?,?,?,?,?,?)"
            + " ON CONFLICT(content_type,content_id,field_name,target_language_code)"
            + " DO UPDATE SET source_language_code=EXCLUDED.source_language_code,"
            + " translated_text=EXCLUDED.translated_text,"
            + " provider=EXCLUDED.provider,"
            + " provider_response_id=EXCLUDED.provider_response_id,"
            + " content_hash=EXCLUDED.content_hash,"
            + " confidence_score=EXCLUDED.confidence_score,"
            + " created_at=now(), expires_at=NULL";

    private final JdbcTemplate jdbc;

    public ContentTranslationRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<CachedTranslation> find(String contentType, UUID contentId,
            String fieldName, String targetLanguageCode) {
        return jdbc.query(FIND, (rs, i) -> new CachedTranslation(
                        rs.getString("source_language_code"),
                        rs.getString("translated_text"),
                        rs.getString("provider"),
                        rs.getString("content_hash"),
                        rs.getTimestamp("expires_at") == null ? null
                                : rs.getTimestamp("expires_at").toInstant()),
                contentType, contentId, fieldName, targetLanguageCode)
                .stream().findFirst();
    }

    public void upsert(String contentType, UUID contentId, String fieldName,
            String sourceLanguageCode, String targetLanguageCode,
            String translatedText, String provider, String providerResponseId,
            String contentHash, Double confidence) {
        jdbc.update(UPSERT, contentType, contentId, fieldName,
                sourceLanguageCode, targetLanguageCode, translatedText,
                provider, providerResponseId, contentHash, confidence);
    }

    public record CachedTranslation(String sourceLanguageCode,
            String translatedText, String provider, String contentHash,
            Instant expiresAt) {
        public boolean fresh() {
            return expiresAt == null || expiresAt.isAfter(Instant.now());
        }
    }
}
