package com.diasporum.backend.notifications.internal.api.rest;

import com.diasporum.backend.notifications.internal.application.DeviceTokenService;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * The authenticated user's push devices. The app registers its Expo push
 * token after sign-in (and whenever the token changes) and unregisters it on
 * sign-out. Unregistering is a POST because mobile HTTP clients cannot send a
 * DELETE body.
 */
@RestController
@RequestMapping("/api/v1/notifications/devices")
public class DeviceTokenController {

    private final DeviceTokenService devices;

    public DeviceTokenController(DeviceTokenService devices) {
        this.devices = devices;
    }

    /** {@code platform}: IOS or ANDROID. {@code deviceId} and {@code appVersion} are optional. */
    public record RegisterDeviceRequest(@NotBlank @Size(max = 255) String token,
            @NotBlank @Size(max = 20) String platform,
            @Size(max = 200) String deviceId,
            @Size(max = 50) String appVersion) {
    }

    public record UnregisterDeviceRequest(@NotBlank @Size(max = 255) String token) {
    }

    @PutMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void register(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @Valid @RequestBody RegisterDeviceRequest request) {
        devices.register(principal.userId(), principal.sessionId(), request.token(),
                request.platform(), request.deviceId(), request.appVersion());
    }

    /** Idempotent: an unknown token, or one owned by someone else, is a no-op (still 204). */
    @PostMapping("/unregister")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unregister(@AuthenticationPrincipal DiasporumUserPrincipal principal,
            @Valid @RequestBody UnregisterDeviceRequest request) {
        devices.unregister(principal.userId(), request.token());
    }
}
