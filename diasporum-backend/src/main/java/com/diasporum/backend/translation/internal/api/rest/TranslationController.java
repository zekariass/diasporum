package com.diasporum.backend.translation.internal.api.rest;

import com.diasporum.backend.security.DiasporumUserPrincipal;
import com.diasporum.backend.translation.TranslationApi;
import com.diasporum.backend.translation.internal.application.TranslationService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * On-demand translation — {@code POST /api/v1/translations} is idempotent:
 * repeated calls for unchanged content hit the durable cache.
 */
@RestController
@RequestMapping("/api/v1/translations")
public class TranslationController {

    private final TranslationService service;

    public TranslationController(TranslationService service) {
        this.service = service;
    }

    @PostMapping
    public TranslationApi.TranslationView translate(
            @AuthenticationPrincipal DiasporumUserPrincipal principal,
            @Valid @RequestBody TranslationRequest request) {
        return service.translate(principal.userId(), request.contentType(),
                request.contentId(), request.fieldName(),
                request.targetLanguageCode());
    }

    public record TranslationRequest(
            @NotBlank String contentType,
            @NotNull UUID contentId,
            @NotBlank String targetLanguageCode,
            String fieldName) {
    }
}
