package com.diasporum.backend.businessdirectory;

import java.util.UUID;

/**
 * Domain event of the business directory: a member saved a business listing for the first
 * time (published synchronously inside the saving transaction; re-saving publishes nothing).
 */
public record BusinessSavedEvent(UUID userId, UUID businessId) {
}
