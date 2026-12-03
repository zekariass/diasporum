package com.diasporum.backend.administration.internal.api.rest;

import com.diasporum.backend.administration.internal.application.AdminAccessService;
import com.diasporum.backend.administration.internal.application.AdminAccessService.AdminAccessView;
import com.diasporum.backend.security.DiasporumUserPrincipal;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Admin-console probe: 200 with the admin's identity, 403 PLATFORM_ADMIN_REQUIRED otherwise. */
@RestController
@RequestMapping("/api/v1/admin")
public class AdminAccessController {

    private final AdminAccessService service;

    public AdminAccessController(AdminAccessService service) {
        this.service = service;
    }

    @GetMapping("/access")
    public AdminAccessView access(@AuthenticationPrincipal DiasporumUserPrincipal principal) {
        return service.access(principal.userId(), principal.email());
    }
}
