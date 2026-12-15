package com.diasporum.backend.events.internal.api.rest;

import com.diasporum.backend.events.internal.application.PublicEventService;
import com.diasporum.backend.events.internal.application.PublicEventService.PublicEventDetail;
import com.diasporum.backend.events.internal.application.PublicEventService.PublicEventPage;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Unauthenticated, read-only event pages for the public website. Nothing here
 * depends on the caller, so responses are cacheable by a CDN. See
 * {@code docs/events/public-api.md} for the JSON shape.
 */
@RestController
@RequestMapping("/api/v1/public/events")
public class PublicEventController {

    private static final CacheControl DATA_CACHE = CacheControl
            .maxAge(Duration.ofSeconds(60)).cachePublic()
            .sMaxAge(Duration.ofSeconds(60))
            .staleWhileRevalidate(Duration.ofSeconds(120));
    /** Shorter than the signed URL lifetime, so a cached redirect never
     * points at an expired link. */
    private static final CacheControl COVER_CACHE = CacheControl
            .maxAge(Duration.ofSeconds(45)).cachePublic();

    private final PublicEventService service;

    public PublicEventController(PublicEventService service) {
        this.service = service;
    }

    @GetMapping
    public ResponseEntity<PublicEventPage> list(
            @RequestParam(required = false) String country,
            @RequestParam(required = false) UUID countryId,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) UUID categoryId,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "20") int size) {
        return ResponseEntity.ok().cacheControl(DATA_CACHE).body(
                service.list(country, countryId, category, categoryId, search,
                        from, to, cursor, size));
    }

    @GetMapping("/{eventId}")
    public ResponseEntity<PublicEventDetail> detail(
            @PathVariable UUID eventId) {
        return ResponseEntity.ok().cacheControl(DATA_CACHE)
                .body(service.detail(eventId));
    }

    /** Redirects to a fresh signed URL of the cover image. */
    @GetMapping("/{eventId}/cover")
    public ResponseEntity<Void> cover(@PathVariable UUID eventId) {
        String url = service.coverUrl(eventId);
        return ResponseEntity.status(HttpStatus.FOUND)
                .cacheControl(COVER_CACHE)
                .header(HttpHeaders.LOCATION, URI.create(url).toString())
                .build();
    }
}
