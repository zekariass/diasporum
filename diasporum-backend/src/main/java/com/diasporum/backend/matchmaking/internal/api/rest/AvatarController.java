package com.diasporum.backend.matchmaking.internal.api.rest;

import java.time.Duration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Platform avatar artwork. Public, because it is the same for everyone and image
 * views load it without a token; which avatar a member uses is never public.
 */
@RestController
@RequestMapping("/api/v1/matchmaking/avatars")
public class AvatarController {

    @GetMapping("/{key:[a-z0-9-]+}.png")
    public ResponseEntity<Resource> avatar(@PathVariable String key) {
        var image = new ClassPathResource("matchmaking/avatars/" + key + ".png");
        if (!image.exists()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "MATCHMAKING_AVATAR_NOT_FOUND");
        }
        return ResponseEntity.ok().contentType(MediaType.IMAGE_PNG)
                .cacheControl(CacheControl.maxAge(Duration.ofDays(30)).cachePublic())
                .body(image);
    }
}
