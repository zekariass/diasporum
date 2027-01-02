package com.diasporum.backend.shopmarketplace.internal.infrastructure.config;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * The shop marketplace owns its scheduling: {@code MarketplaceJobs} must not depend on another
 * module happening to enable it. {@code @EnableScheduling} is idempotent across modules.
 * Tests switch it off (pom.xml) and call the jobs themselves: a job reading while a test clears its
 * tables is a deadlock now and then.
 */
@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "diasporum.scheduling.enabled", matchIfMissing = true)
public class ShopSchedulingConfig {
}
